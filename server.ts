import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

interface KnownRuleInput {
  merchantPattern: string;
  displayName: string;
  category: string;
  type: 'expense' | 'income';
  isFixedBill?: boolean;
}

interface ParsedTransaction {
  date: string;
  merchant: string;
  rawDescription: string;
  amount: number;
  type: 'expense' | 'income';
  category: string;
  paymentMethod: 'bank' | 'card';
  isRecurring: boolean;
  cadence: 'monthly' | 'biweekly' | 'weekly' | 'frequent' | 'one_time';
}

interface SuggestedRule {
  merchantPattern: string;
  displayName: string;
  category: string;
  type: 'expense' | 'income';
  expectedAmount: number;
  cadence: 'monthly' | 'biweekly' | 'weekly' | 'frequent';
  isFixedBill: boolean;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function splitTextIntoChunks(text: string, maxLinesPerChunk: number): string[] {
  const sheetSections = text.split(/(?=^--- Sheet: .+? ---$)/m).filter((s) => s.trim().length > 0);
  if (sheetSections.length > 1) {
    return sheetSections.flatMap((section) => splitTextIntoChunks(section.trim(), maxLinesPerChunk));
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length <= maxLinesPerChunk + 5) {
    return [lines.join('\n')];
  }

  const sheetBanner = lines[0]?.startsWith('--- Sheet:') ? lines[0] : '';
  const headerIdx = sheetBanner ? 1 : 0;
  const headerLine = [sheetBanner, lines[headerIdx] ?? ''].filter(Boolean).join('\n');
  const startIdx = headerIdx + 1;

  const chunks: string[] = [];
  for (let i = startIdx; i < lines.length; i += maxLinesPerChunk) {
    const slice = lines.slice(i, i + maxLinesPerChunk);
    if (slice.length > 0) {
      chunks.push(`${headerLine}\n${slice.join('\n')}`);
    }
  }
  return chunks.length > 0 ? chunks : [text];
}

const STATEMENT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedPeriod: {
      type: Type.STRING,
      description: 'Statement period as YYYY-MM (single month) or "YYYY-MM to YYYY-MM" when the opening and closing dates span multiple calendar months (e.g., "2026-09 to 2026-10" for Sep 11 – Oct 10, 2026).',
    },
    detectedAccountType: {
      type: Type.STRING,
      description: 'Auto-detected account type from statement headers/content: either "bank" (chequing/savings/joint deposit account) or "card" (Visa, Mastercard, Amex, or other credit card).',
    },
    detectedAccountName: {
      type: Type.STRING,
      description: 'Clean institution and account/card name detected from the statement (e.g., "RBC VIP Chequing (9350)", "RBC Avion Visa (8128)", "CIBC Costco Mastercard", "Amex Cobalt (...006)", "Amex Aeroplan Reserve (...009)", "RBC ION Visa (1645)"). If multiple accounts appear in this chunk, separate them with " + ". Keep under 75 chars.',
    },
    transactions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          date: {
            type: Type.STRING,
            description: 'Transaction date strictly in YYYY-MM-DD format.',
          },
          merchant: {
            type: Type.STRING,
            description: 'Clean, normalized human-readable merchant, restaurant, or payer name (max 80 chars).',
          },
          rawDescription: {
            type: Type.STRING,
            description: 'Original statement line description (max 200 chars).',
          },
          amount: {
            type: Type.NUMBER,
            description: 'Positive numeric transaction amount (always > 0).',
          },
          type: {
            type: Type.STRING,
            description: 'Either "expense" or "income".',
          },
          category: {
            type: Type.STRING,
            description: 'Best matching category from the provided allowed category list.',
          },
          paymentMethod: {
            type: Type.STRING,
            description: 'Either "bank" or "card".',
          },
          isRecurring: {
            type: Type.BOOLEAN,
            description: 'True if this appears to be a recurring bill, subscription, paycheck, or frequent restaurant/grocer.',
          },
          cadence: {
            type: Type.STRING,
            description: 'One of: monthly, biweekly, weekly, frequent, one_time.',
          },
        },
        required: [
          'date',
          'merchant',
          'rawDescription',
          'amount',
          'type',
          'category',
          'paymentMethod',
          'isRecurring',
          'cadence',
        ],
      },
    },
    suggestedRules: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          merchantPattern: {
            type: Type.STRING,
            description: 'Uppercase substring or normalized token from raw statement text to match future imports.',
          },
          displayName: {
            type: Type.STRING,
            description: 'Clean merchant or restaurant display name.',
          },
          category: {
            type: Type.STRING,
            description: 'Category from allowed category list.',
          },
          type: {
            type: Type.STRING,
            description: 'Either "expense" or "income".',
          },
          expectedAmount: {
            type: Type.NUMBER,
            description: 'Typical amount seen for this merchant or bill.',
          },
          cadence: {
            type: Type.STRING,
            description: 'One of: monthly, biweekly, weekly, frequent.',
          },
          isFixedBill: {
            type: Type.BOOLEAN,
            description: 'True if fixed recurring bill/utility/rent/subscription; false for variable spots like restaurants.',
          },
        },
        required: [
          'merchantPattern',
          'displayName',
          'category',
          'type',
          'expectedAmount',
          'cadence',
          'isFixedBill',
        ],
      },
    },
  },
  required: [
    'detectedPeriod',
    'detectedAccountType',
    'detectedAccountName',
    'transactions',
    'suggestedRules',
  ],
};

function inferAccountMetadataFallback(
  fileName: string,
  textSample: string,
  txs: ParsedTransaction[]
): { accountType: 'bank' | 'card'; accountName: string } {
  const hay = `${fileName} ${textSample.slice(0, 60000)}`.toUpperCase();
  const detectedNames: string[] = [];
  let hasBank = false;
  let hasCard = false;

  if (hay.includes('9350') || hay.includes('CHEQUING') || hay.includes('VIP BANKING')) {
    detectedNames.push('RBC VIP Chequing (9350)');
    hasBank = true;
  }
  if (hay.includes('8128') || hay.includes('AVION')) {
    detectedNames.push('RBC Avion Visa (8128)');
    hasCard = true;
  }
  if (hay.includes('1645') || hay.includes('ION VISA')) {
    detectedNames.push('RBC ION Visa (1645)');
    hasCard = true;
  }
  if (hay.includes('COSTCO') || (hay.includes('CIBC') && hay.includes('MASTERCARD'))) {
    detectedNames.push('CIBC Costco Mastercard');
    hasCard = true;
  }
  if (hay.includes('AMEX') || hay.includes('AMERICAN EXPRESS')) {
    const has006 = /(?:^|[^0-9])(?:\d{1,2})?006(?:[^0-9]|$)/.test(hay) || hay.includes('COBALT');
    const has009 = /(?:^|[^0-9])(?:\d{1,2})?009(?:[^0-9]|$)/.test(hay) || hay.includes('AEROPLAN');
    if (has006) {
      detectedNames.push('Amex Cobalt (...006)');
    }
    if (has009) {
      detectedNames.push('Amex Aeroplan Reserve (...009)');
    }
    if (!has006 && !has009) {
      const productMatch = hay.match(
        /(PLATINUM|GOLD|SIMPLY\s*CASH|MARRIOTT|BONVOY|BUSINESS\s*EDGE|GREEN)/
      );
      const digitsMatch = hay.match(/(?:\.\.\.|X|\*|\(|ENDING\s*(?:IN)?\s*|#|-)(\d{3,5})\)?/);
      const product = productMatch
        ? ` ${productMatch[1]
            .replace(/\s+/g, ' ')
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase())}`
        : '';
      const rawDigits = digitsMatch?.[1] || '';
      const digits = rawDigits ? ` (...${rawDigits})` : '';
      detectedNames.push(`Amex${product}${digits || ' Card'}`.trim());
    }
    hasCard = true;
  }

  if (detectedNames.length > 0) {
    return {
      accountType: hasCard && !hasBank ? 'card' : hasBank && !hasCard ? 'bank' : 'card',
      accountName: detectedNames.join(' + ').slice(0, 80),
    };
  }

  const cardSignals =
    hay.includes('VISA') ||
    hay.includes('MASTERCARD') ||
    hay.includes('CREDIT CARD') ||
    hay.includes('MINIMUM PAYMENT') ||
    hay.includes('CREDIT LIMIT');
  const cardCount = txs.filter((t) => t.paymentMethod === 'card').length;
  const isCard = cardSignals || cardCount > txs.length / 2;
  return {
    accountType: isCard ? 'card' : 'bank',
    accountName: isCard ? 'Credit Card Statement' : 'Chequing Statement',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/statements/parse', async (req, res) => {
    try {
      const {
        fileName,
        mimeType,
        base64Data,
        textData,
        accountType,
        categories,
        knownRules,
      } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        textData?: string;
        accountType?: 'bank' | 'card';
        categories?: string[];
        knownRules?: KnownRuleInput[];
      };

      if (!textData && !base64Data) {
        res.status(400).json({ error: 'Please provide statement file data or pasted statement text.' });
        return;
      }

      const ai = getGeminiClient();
      const allowedCategories =
        Array.isArray(categories) && categories.length > 0
          ? categories
          : [
              'Housing & Utilities',
              'Groceries',
              'Dining & Restaurants',
              'Transportation & Fuel',
              'Healthcare & Pharmacy',
              'Subscriptions & Media',
              'Shopping & Household',
              'Personal Care & Wellness',
              'Travel & Entertainment',
              'Income & Paychecks',
              'Savings & Transfers',
            ];

      const rulesContext =
        Array.isArray(knownRules) && knownRules.length > 0
          ? knownRules
              .slice(0, 120)
              .map(
                (r) =>
                  `- Match "${r.merchantPattern}" -> "${r.displayName}" (${r.category}, ${r.type}${r.isFixedBill ? ', fixed bill' : ''})`
              )
              .join('\n')
          : 'None yet.';

      const defaultPaymentMethod =
        accountType === 'card' ? 'card' : accountType === 'bank' ? 'bank' : null;

      const systemInstruction = [
        'You are a precise household financial ledger parser.',
        'Extract every real financial transaction (debits, credits, deposits, card charges, restaurant visits, utility bills, transfers) from the provided bank or credit card statement.',
        'First inspect the file name, document header, bank/card logos, column headers, and account digits to automatically determine:',
        '- detectedPeriod: Statement billing period in YYYY-MM (or "YYYY-MM to YYYY-MM" when opening/closing dates span two or more months, e.g. "2026-09 to 2026-10").',
        '- detectedAccountType: "bank" for chequing/savings/joint bank accounts (payroll deposits, e-transfers, bill payments, withdrawals) OR "card" for credit card statements (Visa, Mastercard, Amex, credit limit, statement balance, card purchases).',
        '- detectedAccountName: a concise account name such as "RBC VIP Chequing (9350)", "RBC Avion Visa (8128)", "CIBC Costco Mastercard", "Amex Cobalt (...006)", "Amex Aeroplan Reserve (...009)", or "RBC ION Visa (1645)". For American Express statements, always include the card product name and/or last 3-5 card digits (e.g. "...006" or "...009") if visible so multiple Amex cards can be told apart. If multiple accounts appear in the file, join them with " + ".',
        `Allowed categories (use ONLY exact names from this list): ${allowedCategories.join(', ')}.`,
        'Known household merchant & bill rules (apply these consistently when descriptions match):',
        rulesContext,
        'Rules:',
        '1. Normalize messy bank strings (e.g., "TST* SWEETGREEN #0412" -> merchant: "Sweetgreen", category: "Dining & Restaurants"; "PG&E WEBPAY" -> merchant: "PG&E Electric", category: "Housing & Utilities", isRecurring: true).',
        '2. Salaries, direct deposits, payroll, EI, refunds, or reimbursements must have type: "income" and category: "Income & Paychecks" (unless clearly an internal transfer).',
        '3. Credit card bill payments from a checking account or internal transfers should use category: "Savings & Transfers" and type: "expense" or "income" matching direction so they are not double-counted.',
        '4. Format every date strictly as YYYY-MM-DD. Always return positive numbers for amount.',
        defaultPaymentMethod
          ? `5. Set each row's paymentMethod accurately ("bank" for chequing/savings rows, "card" for Visa/Mastercard/Amex rows). Only fall back to "${defaultPaymentMethod}" if the statement gives no account clue.`
          : '5. Set every transaction paymentMethod accurately ("bank" for chequing/savings rows, "card" for credit card rows) based on each row or section.',
        '6. In suggestedRules, include recurring bills, subscriptions, paychecks, and frequently visited restaurants/grocers you identify so future months categorize automatically.',
        '7. Never fabricate transactions that are not present in the source statement, and do not skip or truncate rows when there are many transactions.',
      ].join('\n');

      const allTransactions: ParsedTransaction[] = [];
      const suggestedRulesMap = new Map<string, SuggestedRule>();
      const detectedPeriods: string[] = [];
      const detectedAccountNames = new Set<string>();
      const detectedTypes = new Set<'bank' | 'card'>();

      const recordChunkAccount = (name?: string, type?: string) => {
        if (type === 'card' || type === 'bank') {
          detectedTypes.add(type);
        }
        if (name) {
          for (const part of name.split('+')) {
            const clean = part.trim().slice(0, 60);
            if (clean) detectedAccountNames.add(clean);
          }
        }
      };

      if (textData && textData.trim().length > 0) {
        const chunks = splitTextIntoChunks(textData, 85);
        for (const chunk of chunks) {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Statement file: ${fileName || 'uploaded_statement.csv'}\n\n${chunk}`,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: STATEMENT_RESPONSE_SCHEMA,
              maxOutputTokens: 65536,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });

          const parsed = JSON.parse((response.text ?? '{}').trim()) as {
            detectedPeriod?: string;
            detectedAccountType?: string;
            detectedAccountName?: string;
            transactions?: ParsedTransaction[];
            suggestedRules?: SuggestedRule[];
          };

          if (parsed.detectedPeriod) {
            detectedPeriods.push(parsed.detectedPeriod.trim());
          }
          recordChunkAccount(parsed.detectedAccountName, parsed.detectedAccountType);
          if (Array.isArray(parsed.transactions)) {
            allTransactions.push(...parsed.transactions);
          }
          if (Array.isArray(parsed.suggestedRules)) {
            for (const rule of parsed.suggestedRules) {
              const key = `${rule.merchantPattern.toUpperCase()}::${rule.category}`;
              if (!suggestedRulesMap.has(key)) {
                suggestedRulesMap.set(key, rule);
              }
            }
          }
        }
      } else if (base64Data) {
        const safeMime = mimeType || 'application/pdf';
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: base64Data,
                },
              },
              {
                text: `Extract all transactions and recurring merchants/restaurants from this statement (${fileName || 'statement'}).`,
              },
            ],
          },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: STATEMENT_RESPONSE_SCHEMA,
            maxOutputTokens: 65536,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          detectedPeriod?: string;
          detectedAccountType?: string;
          detectedAccountName?: string;
          transactions?: ParsedTransaction[];
          suggestedRules?: SuggestedRule[];
        };

        if (parsed.detectedPeriod) {
          detectedPeriods.push(parsed.detectedPeriod.trim());
        }
        recordChunkAccount(parsed.detectedAccountName, parsed.detectedAccountType);
        if (Array.isArray(parsed.transactions)) {
          allTransactions.push(...parsed.transactions);
        }
        if (Array.isArray(parsed.suggestedRules)) {
          for (const rule of parsed.suggestedRules) {
            const key = `${rule.merchantPattern.toUpperCase()}::${rule.category}`;
            if (!suggestedRulesMap.has(key)) {
              suggestedRulesMap.set(key, rule);
            }
          }
        }
      }

      const fallbackMeta = inferAccountMetadataFallback(
        fileName || '',
        textData || '',
        allTransactions
      );
      const resolvedAccountType: 'bank' | 'card' =
        detectedTypes.has('card') && !detectedTypes.has('bank')
          ? 'card'
          : detectedTypes.has('bank') && !detectedTypes.has('card')
            ? 'bank'
            : detectedTypes.size > 0
              ? fallbackMeta.accountType
              : accountType || fallbackMeta.accountType;

      const joinedModelNames = Array.from(detectedAccountNames).join(' + ');
      const genericModelNames = new Set([
        '',
        'AMEX',
        'AMEX CARD',
        'AMERICAN EXPRESS',
        'AMERICAN EXPRESS CARD',
        'CREDIT CARD STATEMENT',
        'CHEQUING STATEMENT',
        'BANK STATEMENT',
      ]);
      const modelHasDigits = /(?:006|009|\d{4,5})/.test(joinedModelNames);
      const fallbackHasDigits = /(?:006|009|\d{4,5}|CIBC|COSTCO)/.test(
        fallbackMeta.accountName.toUpperCase()
      );
      const isGenericAmexWithoutDigits =
        joinedModelNames.toUpperCase().includes('AMEX') &&
        !modelHasDigits &&
        /(?:006|009)/.test(fallbackMeta.accountName);
      const resolvedAccountName = (
        !genericModelNames.has(joinedModelNames.toUpperCase()) &&
        !isGenericAmexWithoutDigits &&
        !(joinedModelNames.length < 6 && fallbackHasDigits)
          ? joinedModelNames
          : fallbackMeta.accountName
      ).slice(0, 80);

      // Merge all YYYY-MM tokens detected across chunk headers
      const headerMonths = detectedPeriods
        .flatMap((p) => p.match(/\b20\d{2}-\d{2}\b/g) || [])
        .sort();
      const detectedPeriod =
        headerMonths.length >= 2 && headerMonths[0] !== headerMonths[headerMonths.length - 1]
          ? `${headerMonths[0]} to ${headerMonths[headerMonths.length - 1]}`
          : detectedPeriods[0] || '';

      const normalizedTransactions = allTransactions
        .filter((tx) => Number.isFinite(Number(tx.amount)) && Number(tx.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(tx.date))
        .map((tx) => ({
          date: tx.date,
          merchant: String(tx.merchant || 'Unknown Merchant').slice(0, 120),
          rawDescription: String(tx.rawDescription || tx.merchant || '').slice(0, 240),
          amount: Math.round(Math.abs(Number(tx.amount)) * 100) / 100,
          type: tx.type === 'income' ? ('income' as const) : ('expense' as const),
          category: allowedCategories.includes(tx.category)
            ? tx.category
            : tx.type === 'income'
              ? 'Income & Paychecks'
              : 'Shopping & Household',
          paymentMethod:
            tx.paymentMethod === 'card' || tx.paymentMethod === 'bank'
              ? tx.paymentMethod
              : resolvedAccountType,
          isRecurring: Boolean(tx.isRecurring),
          cadence: tx.cadence || 'one_time',
        }));

      const normalizedRules = Array.from(suggestedRulesMap.values()).map((r) => ({
        merchantPattern: String(r.merchantPattern || r.displayName).slice(0, 120),
        displayName: String(r.displayName || r.merchantPattern).slice(0, 80),
        category: allowedCategories.includes(r.category)
          ? r.category
          : r.type === 'income'
            ? 'Income & Paychecks'
            : 'Dining & Restaurants',
        type: r.type === 'income' ? ('income' as const) : ('expense' as const),
        expectedAmount: Math.round(Math.abs(Number(r.expectedAmount || 0)) * 100) / 100,
        cadence: (['monthly', 'biweekly', 'weekly', 'frequent'].includes(r.cadence)
          ? r.cadence
          : 'monthly') as 'monthly' | 'biweekly' | 'weekly' | 'frequent',
        isFixedBill: Boolean(r.isFixedBill),
      }));

      res.json({
        detectedPeriod: detectedPeriod || (normalizedTransactions[0]?.date.slice(0, 7) ?? '2027-01'),
        detectedAccountType: resolvedAccountType,
        detectedAccountName: resolvedAccountName,
        transactions: normalizedTransactions,
        suggestedRules: normalizedRules,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to parse bank statement.';
      console.error('Statement parsing error:', error);
      const statusCode = message.includes('RESOURCE_EXHAUSTED') || message.includes('429') ? 429 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HearthLedger server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

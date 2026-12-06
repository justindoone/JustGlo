import { getCurrentCalendarMonth } from './categories';
import { BudgetTransaction, StatementUpload } from '../types/budget';

export interface TrackedAccountSpec {
  id: string;
  label: string;
  accountType: 'bank' | 'card';
  labelKeywords: string[];
  txMerchantKeywords: string[];
  paymentHintKeywords?: string[];
  isAmexSlot?: boolean;
  amexSlotIndex?: number; // 0 or 1
  specificIdentifier?: string; // e.g., "(1004)" or "COBALT"
}

export const DEFAULT_NON_AMEX_ACCOUNTS: TrackedAccountSpec[] = [
  {
    id: 'rbc_chequing_9350',
    label: 'RBC VIP Chequing (9350)',
    accountType: 'bank',
    labelKeywords: ['9350', 'CHEQUING', 'VIP', 'RBC VIP'],
    txMerchantKeywords: [
      'EVOLVE FUNDS',
      'CARMA',
      'INTACT INS',
      'CITY OF TORONTO',
      'GREYBROOK',
      'AFFIRM CANADA',
      'RANJIE GUO',
    ],
  },
  {
    id: 'rbc_avion_8128',
    label: 'RBC Avion Visa (8128)',
    accountType: 'card',
    labelKeywords: ['8128', 'AVION'],
    txMerchantKeywords: [
      'LAO CAI',
      'FOODY WORLD',
      'T&T SUPERMARKET',
      'LITTLE KICKERS',
      'GOOGLE *CLOUD',
      'THE BAGEL STOP',
    ],
  },
  {
    id: 'cibc_costco',
    label: 'CIBC Costco Mastercard',
    accountType: 'card',
    labelKeywords: ['CIBC', 'COSTCO'],
    txMerchantKeywords: [
      'COSTCO WHOLESALE',
      'COSTCO BUSINESS',
      'CATHAYPA',
      'CATHAY PACIFIC',
      'BASKIN ROBBINS',
      'PARKING TICKET',
    ],
  },
];

export const OPTIONAL_ION_ACCOUNT: TrackedAccountSpec = {
  id: 'rbc_ion_1645',
  label: 'RBC ION Visa (1645)',
  accountType: 'card',
  labelKeywords: ['1645', 'ION'],
  txMerchantKeywords: ['ION VISA', '1645'],
};

export const DEFAULT_TRACKED_ACCOUNTS: TrackedAccountSpec[] = [
  ...DEFAULT_NON_AMEX_ACCOUNTS.slice(0, 3),
  {
    id: 'amex_006',
    label: 'Amex Cobalt (...006)',
    accountType: 'card',
    labelKeywords: ['006', 'COBALT'],
    txMerchantKeywords: [],
    paymentHintKeywords: ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'],
    isAmexSlot: true,
    amexSlotIndex: 0,
    specificIdentifier: '006',
  },
  {
    id: 'amex_009',
    label: 'Amex Aeroplan Reserve (...009)',
    accountType: 'card',
    labelKeywords: ['009', 'AEROPLAN'],
    txMerchantKeywords: [],
    paymentHintKeywords: ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'],
    isAmexSlot: true,
    amexSlotIndex: 1,
    specificIdentifier: '009',
  },
];

export interface AccountMonthStatus {
  account: TrackedAccountSpec;
  status: 'covered' | 'no_activity' | 'missing';
  hint?: string;
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

export function extractNormalizedMonths(text: string): string[] {
  const found = new Set<string>();
  const clean = text.trim();
  if (!clean) return [];

  // Match YYYY-MM or YYYY/MM or YYYY-M
  const numericMatches = clean.matchAll(/\b(20\d{2})[-/](\d{1,2})\b/g);
  for (const m of numericMatches) {
    const mm = Number(m[2]);
    if (mm >= 1 && mm <= 12) {
      found.add(`${m[1]}-${String(mm).padStart(2, '0')}`);
    }
  }

  // Match MM/YYYY or MM-YYYY
  const mmYyyyMatches = clean.matchAll(/\b(\d{1,2})[-/](20\d{2})\b/g);
  for (const m of mmYyyyMatches) {
    const mm = Number(m[1]);
    if (mm >= 1 && mm <= 12) {
      found.add(`${m[2]}-${String(mm).padStart(2, '0')}`);
    }
  }

  // Match "Oct 2026", "October 2026", "Oct '26", "Oct 15, 2026"
  const namedYearMatches = clean.matchAll(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[^0-9]{0,12}['’]?(20\d{2}|\d{2})\b/gi
  );
  for (const m of namedYearMatches) {
    const mm = MONTH_NAME_MAP[m[1].toLowerCase()];
    const rawYear = m[2];
    const yyyy = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    if (mm) found.add(`${yyyy}-${mm}`);
  }

  // Match "Sep - Oct 2026" where first month omits year
  const trailingYearMatch = clean.match(/\b(20\d{2})\b/);
  if (trailingYearMatch) {
    const yyyy = trailingYearMatch[1];
    const bareMonthMatches = clean.matchAll(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi
    );
    for (const m of bareMonthMatches) {
      const mm = MONTH_NAME_MAP[m[1].toLowerCase()];
      if (mm) found.add(`${yyyy}-${mm}`);
    }
  }

  return Array.from(found).sort();
}

export function periodCoversMonth(periodLabel: string, month: string): boolean {
  const clean = periodLabel.trim();
  if (!clean) return false;
  if (clean.includes(month)) return true;

  const months = extractNormalizedMonths(clean);
  if (months.includes(month)) return true;

  if (
    months.length >= 2 &&
    /(?:\bto\b|-|–|—)/i.test(clean) &&
    month >= months[0] &&
    month <= months[months.length - 1]
  ) {
    return true;
  }
  return false;
}

function extractAmexIdentity(text: string): { key: string; displayLabel: string } | null {
  const upper = text.toUpperCase();
  if (!upper.includes('AMEX') && !upper.includes('AMERICAN EXPRESS')) {
    return null;
  }

  // Match 3-5 trailing digits such as "...006", "(006)", "x009", "ending 006", "71006", etc.
  const explicitKnownEnding = upper.match(/(?:\.\.\.|X|\*|\(|ENDING\s*(?:IN)?\s*|#|-|_|\b\d{1,2})?(006|009)(?:\)|_|-|\b)/);
  const digitsMatch =
    explicitKnownEnding ||
    upper.match(/(?:\.\.\.|X|\*|\(|ENDING\s*(?:IN)?\s*|#|-)(\d{3,5})\)?/);

  const productMatch = upper.match(
    /(COBALT|PLATINUM|GOLD|AEROPLAN(?:\s*RESERVE)?|SIMPLY\s*CASH|MARRIOTT|BONVOY|BUSINESS\s*EDGE|GREEN)/
  );

  if (digitsMatch || productMatch) {
    const product = productMatch
      ? ` ${productMatch[1]
          .replace(/\s+/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase())}`
      : '';
    const rawDigits = digitsMatch?.[1] || '';
    const normalizedKey =
      rawDigits.endsWith('006')
        ? '006'
        : rawDigits.endsWith('009')
          ? '009'
          : rawDigits || (productMatch?.[1] || '');
    const digitsLabel = rawDigits ? ` (...${normalizedKey})` : '';
    return {
      key: normalizedKey,
      displayLabel: `Amex${product}${digitsLabel}`.trim(),
    };
  }
  return null;
}

function looksLikeFinancialAccountName(label: string): boolean {
  const upper = label.toUpperCase();
  if (/\(\.{0,3}\d{3,5}\)/.test(upper)) return true;
  const accountKeywords = [
    'RBC',
    'CIBC',
    'TD ',
    'BMO',
    'SCOTIA',
    'AMEX',
    'AMERICAN EXPRESS',
    'VISA',
    'MASTERCARD',
    'CHEQUING',
    'CHECKING',
    'SAVINGS',
    'CREDIT',
    'TANGERINE',
    'SIMPLII',
    'WEALTHSIMPLE',
    'EQ BANK',
    'ROGERS',
    'MBNA',
  ];
  return accountKeywords.some((kw) => upper.includes(kw));
}

export function buildTrackedAccounts(
  statements: StatementUpload[],
  transactions: BudgetTransaction[] = []
): TrackedAccountSpec[] {
  const nonAmexAccounts = [...DEFAULT_NON_AMEX_ACCOUNTS];
  const hasIonActivity =
    statements.some((st) => `${st.accountLabel} ${st.fileName}`.toUpperCase().match(/\b(1645|ION)\b/)) ||
    transactions.some((tx) =>
      `${tx.merchant} ${tx.rawDescription} ${tx.notes || ''}`.toUpperCase().match(/\b(1645|ION VISA)\b/)
    );
  if (hasIonActivity) {
    nonAmexAccounts.push(OPTIONAL_ION_ACCOUNT);
  }
  const discoveredAmex = new Map<string, TrackedAccountSpec>([
    [
      '006',
      {
        id: 'amex_006',
        label: 'Amex Cobalt (...006)',
        accountType: 'card',
        labelKeywords: ['006', 'COBALT'],
        txMerchantKeywords: [],
        paymentHintKeywords: ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'],
        isAmexSlot: true,
        amexSlotIndex: 0,
        specificIdentifier: '006',
      },
    ],
    [
      '009',
      {
        id: 'amex_009',
        label: 'Amex Aeroplan Reserve (...009)',
        accountType: 'card',
        labelKeywords: ['009', 'AEROPLAN'],
        txMerchantKeywords: [],
        paymentHintKeywords: ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'],
        isAmexSlot: true,
        amexSlotIndex: 1,
        specificIdentifier: '009',
      },
    ],
  ]);

  for (const st of statements) {
    if (st.isBaseline && st.fileName.includes('Provided Baseline')) continue;
    const combined = `${st.accountLabel} ${st.fileName}`;
    const upper = combined.toUpperCase();

    // Handle distinct Amex cards first (enriching ...006 / ...009 with product name if discovered)
    if (upper.includes('AMEX') || upper.includes('AMERICAN EXPRESS')) {
      const ident = extractAmexIdentity(combined);
      if (ident) {
        const existingSlot = discoveredAmex.get(ident.key);
        if (existingSlot) {
          if (ident.displayLabel.length > existingSlot.label.length) {
            existingSlot.label = ident.displayLabel;
          }
        } else {
          const slotIdx = discoveredAmex.size;
          discoveredAmex.set(ident.key, {
            id: `amex_${ident.key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
            label: ident.displayLabel,
            accountType: 'card',
            labelKeywords: ident.key.split('_').filter(Boolean),
            txMerchantKeywords: [],
            paymentHintKeywords: ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'],
            isAmexSlot: true,
            amexSlotIndex: slotIdx,
            specificIdentifier: ident.key,
          });
        }
      }
      continue;
    }

    const matched = nonAmexAccounts.some((acc) =>
      acc.labelKeywords.some((kw) => upper.includes(kw))
    );
    if (!matched && looksLikeFinancialAccountName(st.accountLabel)) {
      const looksLikeCard =
        upper.includes('VISA') ||
        upper.includes('MASTERCARD') ||
        upper.includes('CREDIT') ||
        upper.includes('CARD');
      nonAmexAccounts.push({
        id: `custom_${st.accountLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        label: st.accountLabel.trim(),
        accountType: looksLikeCard ? 'card' : 'bank',
        labelKeywords: [st.accountLabel.trim().toUpperCase()],
        txMerchantKeywords: [],
      });
    }
  }

  const amexSlots: TrackedAccountSpec[] = Array.from(discoveredAmex.values());

  return [
    ...nonAmexAccounts.slice(0, 3),
    ...amexSlots,
    ...nonAmexAccounts.slice(3),
  ];
}

export function getMonthAccountStatuses(params: {
  month: string;
  transactions: BudgetTransaction[];
  statements: StatementUpload[];
  currency?: string;
}): AccountMonthStatus[] {
  const { month, transactions, statements } = params;
  const accounts = buildTrackedAccounts(statements, transactions);
  const monthTxs = transactions.filter((t) => t.month === month);
  const monthStatementIdsFromTxs = new Set(
    monthTxs.map((t) => t.statementId).filter(Boolean)
  );

  // Match statements covering this month either by periodLabel OR by actual linked transactions in that month
  const monthStmts = statements.filter(
    (st) => periodCoversMonth(st.periodLabel, month) || monthStatementIdsFromTxs.has(st.id)
  );
  const monthAmexStmts = monthStmts.filter((st) => {
    if (st.isBaseline && st.fileName.includes('Provided Baseline')) return false;
    const hay = `${st.accountLabel} ${st.fileName}`.toUpperCase();
    return (
      hay.includes('AMEX') ||
      hay.includes('AMERICAN EXPRESS') ||
      hay.includes('COBALT') ||
      hay.includes('AEROPLAN') ||
      /(?:^|[^0-9])(006|009)(?:[^0-9]|$)/.test(hay)
    );
  });
  const monthAmexPayments = monthTxs.filter((tx) => {
    if (tx.paymentMethod !== 'bank') return false;
    const hay = `${tx.merchant} ${tx.rawDescription}`.toUpperCase();
    return ['AMEX BILL PYMT', 'DR AMEX', 'AMERICAN EXPRESS', 'AMEX'].some((kw) =>
      hay.includes(kw)
    );
  });

  // Track which generic Amex statements have already satisfied a slot
  const claimedAmexStmtIds = new Set<string>();
  let amexPaymentHintCursor = 0;

  return accounts.map((acc) => {
    if (acc.isAmexSlot) {
      // Match specific identifier (e.g. 006 / 009) first, otherwise claim next unclaimed generic Amex statement
      let matchedStmt = acc.specificIdentifier
        ? monthAmexStmts.find((st) => {
            if (claimedAmexStmtIds.has(st.id)) return false;
            const hay = `${st.accountLabel} ${st.fileName}`.toUpperCase();
            return acc.labelKeywords.some((kw) =>
              new RegExp(`(?:^|[^0-9])${kw}(?:[^0-9]|$)`).test(hay) || hay.includes(kw)
            );
          })
        : undefined;

      if (!matchedStmt) {
        // Explicit slot label like "Amex Card #1" or generic Amex upload without last-3 digits
        matchedStmt = monthAmexStmts.find((st) => {
          if (claimedAmexStmtIds.has(st.id)) return false;
          const hay = `${st.accountLabel} ${st.fileName}`.toUpperCase();
          // Don't let an explicit 009 upload accidentally satisfy 006 (or vice versa)
          const hasOtherKnownEnding = ['006', '009'].some(
            (ending) =>
              ending !== acc.specificIdentifier &&
              new RegExp(`(?:^|[^0-9])${ending}(?:[^0-9]|$)`).test(hay)
          );
          if (hasOtherKnownEnding) return false;
          return true;
        });
      }

      if (matchedStmt) {
        claimedAmexStmtIds.add(matchedStmt.id);
        if (
          matchedStmt.transactionCount === 0 &&
          matchedStmt.fileName.toLowerCase().includes('no activity')
        ) {
          return { account: acc, status: 'no_activity', hint: 'Marked no activity' };
        }
        return { account: acc, status: 'covered', hint: 'Statement uploaded' };
      }

      // Not covered yet: check if there's an unmatched Amex bill payment in chequing
      const paymentTx = monthAmexPayments[amexPaymentHintCursor];
      if (paymentTx) {
        amexPaymentHintCursor += 1;
        return {
          account: acc,
          status: 'missing',
          hint: `$${paymentTx.amount.toLocaleString('en-CA', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} card payment on ${paymentTx.date} — no statement uploaded`,
        };
      }

      return {
        account: acc,
        status: 'missing',
        hint: 'No Amex statement found',
      };
    }

    // Non-Amex accounts
    const matchingStmts = monthStmts.filter((st) => {
      const hay = `${st.accountLabel} ${st.fileName}`.toUpperCase();
      if (acc.labelKeywords.some((kw) => hay.includes(kw))) {
        return true;
      }

      // Generic Visa / RBC card / CIBC Mastercard upload fallback
      const isVisaSlot = acc.id === 'rbc_avion_8128' || acc.id === 'rbc_ion_1645';
      const isCibcSlot = acc.id === 'cibc_costco';
      if ((isVisaSlot || isCibcSlot) && !(st.isBaseline && st.fileName.includes('Provided Baseline'))) {
        const linkedCardTxs = monthTxs.filter(
          (tx) => tx.statementId === st.id && tx.paymentMethod === 'card'
        );
        const isPureAmex =
          (hay.includes('AMEX') ||
            hay.includes('AMERICAN EXPRESS') ||
            hay.includes('COBALT') ||
            hay.includes('AEROPLAN') ||
            /(?:^|[^0-9])(006|009)(?:[^0-9]|$)/.test(hay)) &&
          !hay.includes('VISA') &&
          !hay.includes('MASTERCARD');
        if (isPureAmex) return false;

        const isChequingOnly =
          (hay.includes('CHEQUING') || hay.includes('9350') || hay.includes('VIP BANKING')) &&
          !hay.includes('VISA') &&
          !hay.includes('MASTERCARD') &&
          !hay.includes('CIBC') &&
          linkedCardTxs.length === 0;
        if (isChequingOnly) return false;

        if (isCibcSlot) {
          if (hay.includes('MASTERCARD') && !hay.includes('RBC') && !hay.includes('VISA')) {
            return true;
          }
          return false;
        }

        const otherVisaKeywords = acc.id === 'rbc_avion_8128' ? ['1645', 'ION'] : ['8128', 'AVION'];
        const belongsExclusivelyToOtherVisa =
          otherVisaKeywords.some((kw) => hay.includes(kw)) &&
          !acc.labelKeywords.some((kw) => hay.includes(kw));
        if (belongsExclusivelyToOtherVisa) return false;

        if (hay.includes('VISA')) return true;

        // Legacy default "RBC Joint / CIBC Card", combined RBC export with card rows, or custom label with card rows
        const looksLikeCostcoOnly =
          hay.includes('COSTCO') ||
          hay.includes('MASTERCARD') ||
          (hay.includes('CIBC') && !hay.includes('RBC'));
        if (!looksLikeCostcoOnly && (hay.includes('RBC') || linkedCardTxs.length > 0)) {
          return true;
        }
      }

      return false;
    });

    const explicitNoActivity = matchingStmts.some(
      (st) => st.transactionCount === 0 && st.fileName.toLowerCase().includes('no activity')
    );
    if (explicitNoActivity) {
      return { account: acc, status: 'no_activity', hint: 'Marked no activity' };
    }

    if (matchingStmts.length > 0) {
      return { account: acc, status: 'covered', hint: 'Statement uploaded' };
    }

    const hasAccountTx = monthTxs.some((tx) => {
      if (acc.accountType === 'bank' && tx.paymentMethod !== 'bank') return false;
      if (acc.accountType === 'card' && tx.paymentMethod !== 'card') return false;
      const hay = `${tx.merchant} ${tx.rawDescription} ${tx.notes || ''}`.toUpperCase();
      if (acc.txMerchantKeywords.some((kw) => hay.includes(kw))) return true;
      return acc.labelKeywords.some((kw) => kw.length >= 4 && hay.includes(kw));
    });

    if (hasAccountTx) {
      return { account: acc, status: 'covered', hint: 'Transactions recorded' };
    }

    return {
      account: acc,
      status: 'missing',
      hint: `No ${acc.accountType === 'bank' ? 'chequing' : 'card'} statement found`,
    };
  });
}

export function listTrackedMonths(
  transactions: BudgetTransaction[],
  statements: StatementUpload[],
  fallbackMonth = getCurrentCalendarMonth()
): string[] {
  const foundMonths: string[] = [];
  for (const tx of transactions) {
    if (/^\d{4}-\d{2}$/.test(tx.month)) foundMonths.push(tx.month);
  }
  for (const st of statements) {
    const matches = extractNormalizedMonths(st.periodLabel);
    if (matches.length > 0) foundMonths.push(...matches);
  }
  if (foundMonths.length === 0) return [fallbackMonth];
  foundMonths.sort();
  const start = foundMonths[0];
  const end = foundMonths[foundMonths.length - 1];

  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const result: string[] = [];
  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 36) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return result.reverse();
}

export type StatementSortMode = 'period_desc' | 'account_asc' | 'uploaded_desc';

export function extractPeriodSortKey(periodLabel: string): string {
  const matches = periodLabel.match(/\d{4}-\d{2}/g);
  if (!matches || matches.length === 0) return '0000-00';
  return matches[matches.length - 1];
}

function getCreatedAtMillis(st: StatementUpload): number {
  const ts = st.createdAt as { seconds?: number; toMillis?: () => number } | undefined;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function sortStatements(
  statements: StatementUpload[],
  mode: StatementSortMode = 'period_desc'
): StatementUpload[] {
  const copy = [...statements];
  copy.sort((a, b) => {
    if (mode === 'uploaded_desc') {
      return getCreatedAtMillis(b) - getCreatedAtMillis(a);
    }
    if (mode === 'account_asc') {
      const acctCmp = a.accountLabel.localeCompare(b.accountLabel);
      if (acctCmp !== 0) return acctCmp;
      return extractPeriodSortKey(b.periodLabel).localeCompare(
        extractPeriodSortKey(a.periodLabel)
      );
    }
    // Default: period_desc (newest statement month first, baseline ranges after single months of same end period)
    const pCmp = extractPeriodSortKey(b.periodLabel).localeCompare(
      extractPeriodSortKey(a.periodLabel)
    );
    if (pCmp !== 0) return pCmp;
    if (a.isBaseline !== b.isBaseline) return a.isBaseline ? 1 : -1;
    const acctCmp = a.accountLabel.localeCompare(b.accountLabel);
    if (acctCmp !== 0) return acctCmp;
    return getCreatedAtMillis(b) - getCreatedAtMillis(a);
  });
  return copy;
}

function normalizeStatementFileBase(fileName: string): string {
  return fileName
    .split('·')[0]
    .trim()
    .toLowerCase();
}

function extractPeriodSpanKey(periodLabel: string): string {
  const matches = periodLabel.match(/\d{4}-\d{2}/g);
  if (!matches || matches.length === 0) return periodLabel.trim().toLowerCase();
  const sorted = [...matches].sort();
  return `${sorted[0]}..${sorted[sorted.length - 1]}`;
}

function hasSpecificAccountIdentity(label: string): boolean {
  const upper = label.toUpperCase();
  if (/(?:^|[^0-9])(9350|8128|1645|006|009|\d{4,5})(?:[^0-9]|$)/.test(upper)) {
    return true;
  }
  const specificProducts = [
    'COBALT',
    'AEROPLAN',
    'PLATINUM',
    'AVION',
    'ION',
    'COSTCO',
    'CIBC',
    'CHEQUING',
    'VIP',
  ];
  return specificProducts.some((kw) => upper.includes(kw));
}

export function findMatchingStatementsForOverwrite(params: {
  statements: StatementUpload[];
  periodLabel: string;
  accountLabel: string;
  fileName: string;
  detectedAccounts: Array<{ name: string; type: 'bank' | 'card' }>;
}): StatementUpload[] {
  const { statements, periodLabel, accountLabel, fileName, detectedAccounts } = params;
  const incomingFileBase = normalizeStatementFileBase(fileName);
  const incomingSpanKey = extractPeriodSpanKey(periodLabel);
  const incomingAccountUpper = accountLabel.trim().toUpperCase();
  const detectedNamesUpper = detectedAccounts.map((a) => a.name.trim().toUpperCase()).filter(Boolean);

  return statements.filter((st) => {
    // Never automatically wipe a multi-month combined baseline when uploading a single month
    if (st.isBaseline && st.fileName.includes('Provided Baseline')) return false;

    const stSpanKey = extractPeriodSpanKey(st.periodLabel);
    if (stSpanKey !== incomingSpanKey && st.periodLabel.trim() !== periodLabel.trim()) {
      return false;
    }

    const stFileBase = normalizeStatementFileBase(st.fileName);
    const stAccountUpper = st.accountLabel.trim().toUpperCase();
    const stCombinedUpper = `${st.accountLabel} ${st.fileName}`.toUpperCase();

    // If both incoming and existing identify specific financial accounts that clearly differ, never overwrite
    if (detectedNamesUpper.length > 0 && looksLikeFinancialAccountName(stCombinedUpper)) {
      const existingDigits: string[] = stCombinedUpper.match(/(?:006|009|\b\d{4,5}\b)/g) ?? [];
      const incomingDigits: string[] = detectedNamesUpper.join(' ').match(/(?:006|009|\b\d{4,5}\b)/g) ?? [];
      if (
        existingDigits.length > 0 &&
        incomingDigits.length > 0 &&
        !incomingDigits.some((d) => existingDigits.includes(d))
      ) {
        return false;
      }
    }

    // 1. Same filename (excluding generic filenames like pasted_statement.txt or activity.csv)
    const genericFileNames = new Set([
      'pasted_statement.txt',
      'activity.csv',
      'activity.xlsx',
      'statement.csv',
      'statement.pdf',
      'transactions.csv',
    ]);
    if (
      !genericFileNames.has(incomingFileBase) &&
      stFileBase === incomingFileBase
    ) {
      return true;
    }

    // 2. Exact matching account label ONLY when it carries a specific card/account identifier
    // (never overwrite e.g. Amex Cobalt with Amex Reserve when both got labeled generic "Amex Card")
    if (
      stAccountUpper === incomingAccountUpper &&
      hasSpecificAccountIdentity(accountLabel)
    ) {
      return true;
    }

    // 3. Same specific detected account (e.g. both are "RBC VIP Chequing (9350)" or "Amex Cobalt (...006)")
    for (const det of detectedNamesUpper) {
      if (!hasSpecificAccountIdentity(det)) continue;
      if (stCombinedUpper.includes(det)) {
        return true;
      }
      if (
        st.fileName.toLowerCase().includes('no activity') &&
        (stAccountUpper.includes(det) || det.includes(stAccountUpper))
      ) {
        return true;
      }
    }

    return false;
  });
}

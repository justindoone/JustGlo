import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Check,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { ALL_CATEGORY_NAMES, formatCurrency, getCurrentCalendarMonth } from '../lib/categories';
import {
  extractNormalizedMonths,
  findMatchingStatementsForOverwrite,
} from '../lib/statementCoverage';
import {
  BudgetTransaction,
  ParsedStatementCandidate,
  RecurringRule,
  StatementUpload,
  SuggestedRuleCandidate,
  TransactionType,
} from '../types/budget';

interface StatementUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingRules: RecurringRule[];
  existingTransactions?: BudgetTransaction[];
  statements?: StatementUpload[];
  currency: string;
  initialAccountLabel?: string;
  initialAccountType?: 'bank' | 'card';
  onConfirmImport: (payload: {
    fileName: string;
    accountLabel: string;
    periodLabel: string;
    isBaseline: boolean;
    transactions: ParsedStatementCandidate[];
    rules: SuggestedRuleCandidate[];
    replaceStatementIds?: string[];
  }) => Promise<{ savedCount: number; newRulesCount: number; replacedCount?: number }>;
}

interface ParsedFileGroup {
  groupId: string;
  fileName: string;
  periodLabel: string;
  accountLabel: string;
  detectedAccounts: Array<{ name: string; type: 'bank' | 'card' }>;
}

type ModalCandidate = ParsedStatementCandidate & { fileGroupId: string };

const GENERIC_ACCOUNT_LABELS = new Set([
  '',
  'AMEX CARD',
  'AMERICAN EXPRESS',
  'AMERICAN EXPRESS CARD',
  'CREDIT CARD STATEMENT',
  'CHEQUING STATEMENT',
  'BANK STATEMENT',
  'HOUSEHOLD EXPENSES',
]);

function dedupeSelectedFiles(files: File[]): File[] {
  const seen = new Set<string>();
  const unique: File[] = [];
  for (const f of files) {
    const sig = `${f.name}::${f.size}::${f.lastModified}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(f);
    }
  }
  return unique;
}

export const StatementUploadModal: React.FC<StatementUploadModalProps> = ({
  isOpen,
  onClose,
  existingRules,
  existingTransactions = [],
  statements = [],
  currency,
  initialAccountLabel,
  initialAccountType,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [expenseName, setExpenseName] = useState('');
  const [isBaseline, setIsBaseline] = useState(false);

  const [pastedText, setPastedText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);

  const [parsing, setParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [fileGroups, setFileGroups] = useState<ParsedFileGroup[]>([]);
  const [candidates, setCandidates] = useState<ModalCandidate[]>([]);
  const [suggestedRules, setSuggestedRules] = useState<SuggestedRuleCandidate[]>([]);
  const [step, setStep] = useState<'upload' | 'review'>('upload');

  useEffect(() => {
    if (!isOpen) return;
    setExpenseName('');
  }, [isOpen, initialAccountLabel]);

  const resetModal = () => {
    setStep('upload');
    setCandidates([]);
    setSuggestedRules([]);
    setFileGroups([]);
    setSelectedFiles([]);
    setPastedText('');
    setExpenseName('');
    setParseProgress('');
    setSaveProgress('');
    setParseWarnings([]);
    setError(null);
    setDragActive(false);
  };

  const handleClose = () => {
    resetModal();
    onClose();
  };

  const readFilePayload = async (
    file: File
  ): Promise<{ textData?: string; base64Data?: string; mimeType: string }> => {
    const ext = file.name.toLowerCase();

    const isExcel =
      ext.endsWith('.xlsx') ||
      ext.endsWith('.xls') ||
      ext.endsWith('.xlsm') ||
      ext.endsWith('.ods') ||
      file.type.includes('spreadsheetml') ||
      file.type.includes('ms-excel');

    if (isExcel) {
      const buffer = await file.arrayBuffer();
      // cellDates: false prevents UTC-to-local timezone day shifts on Excel serial dates
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, cellNF: true });
      const sheetCsvs: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        for (const addr of Object.keys(sheet)) {
          if (addr.startsWith('!')) continue;
          const cell = sheet[addr] as XLSX.CellObject | undefined;
          if (
            cell &&
            cell.t === 'n' &&
            cell.z &&
            XLSX.SSF.is_date(String(cell.z))
          ) {
            cell.z = 'yyyy-mm-dd';
            delete cell.w;
          }
        }
        const csv = XLSX.utils.sheet_to_csv(sheet, {
          blankrows: false,
          dateNF: 'yyyy-mm-dd',
        });
        if (csv.trim().length > 0) {
          sheetCsvs.push(`--- Sheet: ${sheetName} ---\n${csv}`);
        }
      }
      if (sheetCsvs.length === 0) {
        throw new Error(`The Excel workbook "${file.name}" appears to be empty.`);
      }
      return { textData: sheetCsvs.join('\n\n'), mimeType: 'text/csv' };
    }

    const isText =
      ext.endsWith('.csv') ||
      ext.endsWith('.txt') ||
      ext.endsWith('.tsv') ||
      file.type.startsWith('text/') ||
      file.type === 'application/csv';

    if (isText) {
      const textData = await file.text();
      return { textData, mimeType: file.type || 'text/csv' };
    }

    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}.`));
      reader.readAsDataURL(file);
    });

    return {
      base64Data,
      mimeType: file.type || (ext.endsWith('.pdf') ? 'application/pdf' : 'image/png'),
    };
  };

  const resolveAccountForGroup = (
    detectedName: string | undefined,
    detectedType: string | undefined,
    allowInitialPreset: boolean
  ): { accountLabel: string; detectedAccounts: Array<{ name: string; type: 'bank' | 'card' }> } => {
    const cleanDetected = (detectedName || '').trim();
    const cleanType: 'bank' | 'card' = detectedType === 'card' ? 'card' : 'bank';
    const isGeneric = GENERIC_ACCOUNT_LABELS.has(cleanDetected.toUpperCase());

    if (cleanDetected && (!isGeneric || !allowInitialPreset || !initialAccountLabel)) {
      const splitAccounts = cleanDetected
        .split('+')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((name) => {
          const upper = name.toUpperCase();
          const partType: 'bank' | 'card' =
            upper.includes('CHEQUING') || upper.includes('SAVINGS') || upper.includes('9350')
              ? 'bank'
              : upper.includes('VISA') ||
                  upper.includes('MASTERCARD') ||
                  upper.includes('AMEX') ||
                  upper.includes('COSTCO') ||
                  upper.includes('CARD')
                ? 'card'
                : cleanType;
          return { name, type: partType };
        });
      return {
        accountLabel: cleanDetected,
        detectedAccounts: splitAccounts.length > 0 ? splitAccounts : [{ name: cleanDetected, type: cleanType }],
      };
    }

    if (allowInitialPreset && initialAccountLabel) {
      return {
        accountLabel: initialAccountLabel,
        detectedAccounts: [
          { name: initialAccountLabel, type: initialAccountType || cleanType },
        ],
      };
    }

    const fallbackLabel = cleanDetected || 'Household Expenses';
    return {
      accountLabel: fallbackLabel,
      detectedAccounts: [{ name: fallbackLabel, type: cleanType }],
    };
  };

  const resolvePeriodForGroup = (
    detectedPeriod: string | undefined,
    rows: Array<Omit<ParsedStatementCandidate, 'tempId' | 'selected'>>
  ): string => {
    const periodMonths = extractNormalizedMonths(detectedPeriod || '');
    const rowMonths = rows
      .map((r) => String(r.date || '').slice(0, 7))
      .filter((m) => /^\d{4}-\d{2}$/.test(m));
    const allMonths = Array.from(new Set([...periodMonths, ...rowMonths])).sort();
    if (allMonths.length >= 2 && allMonths[0] !== allMonths[allMonths.length - 1]) {
      return `${allMonths[0]} to ${allMonths[allMonths.length - 1]}`;
    }
    return (
      allMonths[0] ||
      (detectedPeriod || '').trim() ||
      rows[0]?.date.slice(0, 7) ||
      getCurrentCalendarMonth()
    );
  };

  const handleParse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setParseWarnings([]);

    if (selectedFiles.length === 0 && !pastedText.trim()) {
      setError(
        'Select one or more statement files (Excel, CSV, PDF, TXT, or image) or paste statement lines.'
      );
      return;
    }

    setParsing(true);
    try {
      const rulesMap = new Map<string, SuggestedRuleCandidate>();
      const knownRulesPayload = existingRules.map((r) => ({
        merchantPattern: r.merchantPattern,
        displayName: r.displayName,
        category: r.category,
        type: r.type,
        isFixedBill: r.isFixedBill,
      }));

      const parsedGroups: ParsedFileGroup[] = [];
      const rawGroupedRows: Array<{
        groupId: string;
        replaceIds: Set<string>;
        rows: Array<Omit<ParsedStatementCandidate, 'tempId' | 'selected'>>;
      }> = [];
      const warnings: string[] = [];

      const customSingleName = selectedFiles.length <= 1 ? expenseName.trim() : '';

      if (selectedFiles.length > 0) {
        const allowInitialPreset = selectedFiles.length === 1;
        for (let fIdx = 0; fIdx < selectedFiles.length; fIdx++) {
          const file = selectedFiles[fIdx];
          setParseProgress(`Parsing ${fIdx + 1} of ${selectedFiles.length}: ${file.name}...`);
          try {
            const fileData = await readFilePayload(file);
            const response = await fetch('/api/statements/parse', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileName: file.name,
                ...(allowInitialPreset && initialAccountType
                  ? { accountType: initialAccountType }
                  : {}),
                categories: ALL_CATEGORY_NAMES,
                knownRules: knownRulesPayload,
                ...fileData,
              }),
            });

            const data = await response.json();
            if (!response.ok) {
              throw new Error(data.error || `Unable to parse ${file.name}.`);
            }

            const fileRows = Array.isArray(data.transactions) ? data.transactions : [];
            if (fileRows.length === 0) {
              warnings.push(`${file.name}: No transactions found inside this file.`);
              continue;
            }

            const groupId = `grp_${fIdx}`;
            const { accountLabel, detectedAccounts } = resolveAccountForGroup(
              data.detectedAccountName,
              data.detectedAccountType,
              allowInitialPreset
            );
            const periodLabel = resolvePeriodForGroup(data.detectedPeriod, fileRows);

            const replaceIds = new Set(
              findMatchingStatementsForOverwrite({
                statements,
                periodLabel,
                accountLabel: customSingleName || accountLabel,
                fileName: file.name,
                detectedAccounts,
              }).map((s) => s.id)
            );

            parsedGroups.push({
              groupId,
              fileName: file.name,
              periodLabel,
              accountLabel: customSingleName || accountLabel,
              detectedAccounts,
            });
            rawGroupedRows.push({
              groupId,
              replaceIds,
              rows: fileRows,
            });

            for (const rule of data.suggestedRules || []) {
              const key = `${String(rule.merchantPattern || rule.displayName).toUpperCase()}::${rule.category}`;
              if (!rulesMap.has(key)) {
                rulesMap.set(key, {
                  ...rule,
                  tempId: `rule_${rulesMap.size}`,
                  selected: true,
                });
              }
            }
          } catch (fileErr) {
            const msg = fileErr instanceof Error ? fileErr.message : 'Unable to parse file.';
            warnings.push(`${file.name}: ${msg}`);
          }
        }
      } else {
        setParseProgress('Extracting pasted statement lines...');
        const response = await fetch('/api/statements/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'pasted_statement.txt',
            ...(initialAccountType ? { accountType: initialAccountType } : {}),
            categories: ALL_CATEGORY_NAMES,
            knownRules: knownRulesPayload,
            textData: pastedText.trim(),
            mimeType: 'text/plain',
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Unable to parse statement.');
        }

        const pasteRows = Array.isArray(data.transactions) ? data.transactions : [];
        if (pasteRows.length === 0) {
          throw new Error(
            'No valid transactions were found in the pasted lines. Please check the format.'
          );
        }

        const groupId = 'grp_paste';
        const { accountLabel, detectedAccounts } = resolveAccountForGroup(
          data.detectedAccountName,
          data.detectedAccountType,
          true
        );
        const periodLabel = resolvePeriodForGroup(data.detectedPeriod, pasteRows);
        const replaceIds = new Set(
          findMatchingStatementsForOverwrite({
            statements,
            periodLabel,
            accountLabel: customSingleName || accountLabel,
            fileName: 'pasted_statement.txt',
            detectedAccounts,
          }).map((s) => s.id)
        );

        parsedGroups.push({
          groupId,
          fileName: 'pasted_statement.txt',
          periodLabel,
          accountLabel: customSingleName || accountLabel,
          detectedAccounts,
        });
        rawGroupedRows.push({
          groupId,
          replaceIds,
          rows: pasteRows,
        });

        for (const rule of data.suggestedRules || []) {
          const key = `${String(rule.merchantPattern || rule.displayName).toUpperCase()}::${rule.category}`;
          if (!rulesMap.has(key)) {
            rulesMap.set(key, {
              ...rule,
              tempId: `rule_${rulesMap.size}`,
              selected: true,
            });
          }
        }
      }

      if (rawGroupedRows.length === 0) {
        throw new Error(
          warnings.length > 0
            ? warnings.join(' | ')
            : 'No valid transactions were found in the uploaded file(s).'
        );
      }

      // Count-based dedupe against existing Firestore transactions (preserves legitimate same-day repeat purchases!)
      const allReplaceIds = new Set<string>();
      for (const grp of rawGroupedRows) {
        grp.replaceIds.forEach((id) => allReplaceIds.add(id));
      }
      const existingCounts = new Map<string, number>();
      for (const t of existingTransactions) {
        if (t.statementId && allReplaceIds.has(t.statementId)) continue;
        const sig = `${t.date}|${t.amount.toFixed(2)}|${t.type}|${(t.merchant || '')
          .trim()
          .toUpperCase()
          .slice(0, 20)}`;
        existingCounts.set(sig, (existingCounts.get(sig) || 0) + 1);
      }

      const allParsedTxs: ModalCandidate[] = [];
      for (const grp of rawGroupedRows) {
        for (const tx of grp.rows) {
          const sig = `${tx.date}|${Number(tx.amount).toFixed(2)}|${tx.type}|${(tx.merchant || '')
            .trim()
            .toUpperCase()
            .slice(0, 20)}`;
          const availDupCount = existingCounts.get(sig) || 0;
          const isDup = availDupCount > 0;
          if (isDup) {
            existingCounts.set(sig, availDupCount - 1);
          }
          allParsedTxs.push({
            ...tx,
            fileGroupId: grp.groupId,
            tempId: `cand_${allParsedTxs.length}`,
            selected: !isDup,
          });
        }
      }

      setParseWarnings(warnings);
      setFileGroups(parsedGroups);
      setCandidates(allParsedTxs);
      setSuggestedRules(Array.from(rulesMap.values()));
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Statement parsing failed.');
    } finally {
      setParsing(false);
      setParseProgress('');
    }
  };

  const singleFileMode = fileGroups.length <= 1;

  const groupOverwriteMap = useMemo(() => {
    const map = new Map<string, StatementUpload[]>();
    if (step !== 'review') return map;
    const customSingle = singleFileMode ? expenseName.trim() : '';
    for (const grp of fileGroups) {
      const effectiveAccountLabel = customSingle || grp.accountLabel;
      const matches = findMatchingStatementsForOverwrite({
        statements,
        periodLabel: grp.periodLabel,
        accountLabel: effectiveAccountLabel,
        fileName: grp.fileName,
        detectedAccounts: grp.detectedAccounts,
      });
      map.set(grp.groupId, matches);
    }
    return map;
  }, [step, fileGroups, statements, expenseName, singleFileMode]);

  const statementsToOverwrite = useMemo(() => {
    const seen = new Set<string>();
    const list: StatementUpload[] = [];
    for (const matches of groupOverwriteMap.values()) {
      for (const st of matches) {
        if (!seen.has(st.id)) {
          seen.add(st.id);
          list.push(st);
        }
      }
    }
    return list;
  }, [groupOverwriteMap]);

  const handleConfirm = async () => {
    setError(null);
    const selectedCount = candidates.filter((c) => c.selected).length;
    if (selectedCount === 0) {
      setError('Select at least one transaction to import.');
      return;
    }

    setSaving(true);
    try {
      const customSingle = singleFileMode ? expenseName.trim() : '';
      const activeGroups = fileGroups.filter((grp) =>
        candidates.some((c) => c.fileGroupId === grp.groupId && c.selected)
      );
      const sentRuleKeys = new Set<string>();

      for (let i = 0; i < activeGroups.length; i++) {
        const grp = activeGroups[i];
        if (activeGroups.length > 1) {
          setSaveProgress(`Syncing ${i + 1} of ${activeGroups.length}: ${grp.fileName}...`);
        }

        const grpTxs = candidates
          .filter((c) => c.fileGroupId === grp.groupId && c.selected)
          .map(({ fileGroupId: _fg, ...rest }) => rest);

        const effectiveAccountLabel = customSingle || grp.accountLabel;
        const detectedTag = grp.detectedAccounts.map((a) => a.name).join(', ');
        const enrichedFileName =
          customSingle &&
          detectedTag &&
          !grp.fileName.toUpperCase().includes(detectedTag.toUpperCase())
            ? `${grp.fileName} · ${detectedTag}`
            : grp.fileName;

        const grpReplaceIds = (groupOverwriteMap.get(grp.groupId) || []).map((s) => s.id);

        // Send only rules not already persisted by an earlier group in this same upload session
        const rulesForThisCall = suggestedRules.filter((r) => {
          if (!r.selected) return false;
          const key = r.merchantPattern.toUpperCase();
          if (sentRuleKeys.has(key)) return false;
          sentRuleKeys.add(key);
          return true;
        });

        await onConfirmImport({
          fileName: enrichedFileName.slice(0, 140),
          accountLabel: effectiveAccountLabel.slice(0, 80),
          periodLabel: grp.periodLabel,
          isBaseline,
          transactions: grpTxs,
          rules: rulesForThisCall,
          replaceStatementIds: grpReplaceIds,
        });
      }
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save imported transactions.');
    } finally {
      setSaving(false);
      setSaveProgress('');
    }
  };

  const selectedTxs = candidates.filter((c) => c.selected);
  const reviewIncome = selectedTxs
    .filter((c) => c.type === 'income' && c.category !== 'Savings & Transfers')
    .reduce((acc, c) => acc + c.amount, 0);
  const reviewExpenses = selectedTxs
    .filter((c) => c.type === 'expense' && c.category !== 'Savings & Transfers')
    .reduce((acc, c) => acc + c.amount, 0);

  const summaryPeriodLabel = useMemo(() => {
    if (fileGroups.length === 0) return '';
    if (fileGroups.length === 1) return fileGroups[0].periodLabel;
    const months = fileGroups
      .flatMap((g) => extractNormalizedMonths(g.periodLabel))
      .sort();
    if (months.length >= 2 && months[0] !== months[months.length - 1]) {
      return `${months[0]} to ${months[months.length - 1]}`;
    }
    return months[0] || fileGroups[0].periodLabel;
  }, [fileGroups]);

  const summaryAccountLabel = useMemo(() => {
    if (fileGroups.length === 0) return initialAccountLabel || 'Household Expenses';
    if (fileGroups.length === 1) {
      return expenseName.trim() || fileGroups[0].accountLabel;
    }
    const uniqueAccounts = Array.from(new Set(fileGroups.map((g) => g.accountLabel)));
    return `${fileGroups.length} files · ${uniqueAccounts.join(', ')}`;
  }, [fileGroups, expenseName, initialAccountLabel]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-sheet)',
            }}
            className="border rounded-t-[24px] sm:rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stmt-modal-title"
          >
            {/* Mobile drag handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <span
                className="w-10 h-1 rounded-full"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
            </div>

            <div
              className="flex items-center justify-between px-5 sm:px-6 py-3.5 sm:py-4 border-b shrink-0"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2
                  id="stmt-modal-title"
                  className="text-base font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {step === 'upload'
                    ? 'Upload Bank or Card Statements'
                    : `Review Extracted Ledger (${selectedTxs.length} selected)`}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {step === 'upload'
                    ? 'Supports Excel (.xlsx, .xls), CSV, PDF, TXT, or statement screenshots.'
                    : 'Verify categories and learned merchants before syncing to your household.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
              {error && (
                <div
                  className="p-3 rounded-xl text-xs font-medium border"
                  style={{
                    backgroundColor: 'var(--negative-soft)',
                    borderColor: 'var(--negative)',
                    color: 'var(--negative)',
                  }}
                >
                  {error}
                </div>
              )}

              {parseWarnings.length > 0 && (
                <div
                  className="p-3.5 border rounded-xl text-xs space-y-1"
                  style={{
                    backgroundColor: 'var(--warning-soft)',
                    borderColor: 'var(--warning-border)',
                    color: 'var(--warning)',
                  }}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Some selected files were skipped:
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {parseWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {step === 'upload' ? (
                <form id="statement-parse-form" onSubmit={handleParse} className="space-y-4">
                  {initialAccountLabel && (
                    <div
                      className="flex items-center gap-2.5 px-3.5 py-2.5 border rounded-xl text-xs"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {initialAccountType === 'card' ? (
                        <CreditCard className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                      ) : (
                        <Landmark className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                      )}
                      <span>
                        Uploading statement for{' '}
                        <strong className="font-semibold">{initialAccountLabel}</strong>
                      </span>
                    </div>
                  )}

                  {selectedFiles.length <= 1 && (
                    <div>
                      <label
                        htmlFor="expense-name"
                        className="block text-xs font-semibold mb-1.5"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Label for Statement{' '}
                        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                          (optional)
                        </span>
                      </label>
                      <input
                        id="expense-name"
                        type="text"
                        maxLength={80}
                        value={expenseName}
                        onChange={(e) => setExpenseName(e.target.value)}
                        placeholder="e.g., November RBC Chequing — or leave blank to auto-detect"
                        className="jg-input"
                      />
                    </div>
                  )}

                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      const dropped = dedupeSelectedFiles(Array.from(e.dataTransfer.files || []));
                      if (dropped.length > 0) setSelectedFiles(dropped);
                    }}
                    style={{
                      backgroundColor: dragActive ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      borderColor: dragActive ? 'var(--accent)' : 'var(--border-strong)',
                    }}
                    className="border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt,.tsv,.pdf,image/*"
                      onChange={(e) => {
                        const files = dedupeSelectedFiles(Array.from(e.target.files || []));
                        setSelectedFiles(files);
                      }}
                      className="hidden"
                    />
                    <Upload className="w-6 h-6 mx-auto mb-2.5" style={{ color: 'var(--accent-text)' }} />
                    {selectedFiles.length > 0 ? (
                      <div className="space-y-1.5">
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {selectedFiles.length} {selectedFiles.length === 1 ? 'file' : 'files'} selected
                        </p>
                        <div
                          className="flex flex-wrap items-center justify-center gap-3 text-xs"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {selectedFiles.map((f) => (
                            <span key={`${f.name}-${f.lastModified}`} className="inline-flex items-center gap-1.5">
                              {f.name.match(/\.xlsx?$/i) ? (
                                <FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                              ) : (
                                <FileText className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                              )}
                              {f.name}
                            </span>
                          ))}
                        </div>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Tap or drop files to replace selection
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Tap to choose files or screenshots
                        </p>
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Select multiple statements at once · Excel, CSV, PDF, or images ({existingRules.length} active rules)
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="paste-statement"
                      className="block text-xs font-semibold mb-1.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Or paste rows / statement text
                    </label>
                    <textarea
                      id="paste-statement"
                      rows={3}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder="2026-11-21, COSTCO BUSINESS CENTER SCARBOROUGH ON, 200.67&#10;2026-11-30, COSTCO WHOLESALE W1316 EAST YORK ON, 309.82"
                      className="jg-input font-mono text-sm"
                    />
                  </div>

                  <label
                    className="flex items-center justify-between gap-3 px-4 py-3 border rounded-xl cursor-pointer min-h-[48px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-xs">
                      <span className="font-semibold block" style={{ color: 'var(--text-primary)' }}>
                        Mark as Historical Baseline Calibration
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        Appends history to calibrate averages without replacing existing months.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isBaseline}
                      onChange={(e) => setIsBaseline(e.target.checked)}
                      className="w-5 h-5 rounded accent-[var(--accent)] shrink-0"
                    />
                  </label>
                </form>
              ) : (
                <div className="space-y-5">
                  {statementsToOverwrite.length > 0 && (
                    <div
                      className="flex items-center gap-2.5 px-3.5 py-3 border rounded-xl text-xs"
                      style={{
                        backgroundColor: 'var(--warning-soft)',
                        borderColor: 'var(--warning-border)',
                        color: 'var(--warning)',
                      }}
                    >
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>
                        Existing upload found for{' '}
                        <strong className="font-semibold">
                          {statementsToOverwrite[0].accountLabel} ({statementsToOverwrite[0].periodLabel})
                        </strong>
                        . Importing will overwrite{' '}
                        {statementsToOverwrite.length === 1
                          ? 'that upload'
                          : `${statementsToOverwrite.length} matching uploads`}{' '}
                        cleanly without duplicates.
                      </span>
                    </div>
                  )}

                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 gap-4 border rounded-2xl p-4"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Detected Period &amp; Source
                      </div>
                      <div
                        className="text-sm font-semibold font-mono mt-0.5 truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {summaryPeriodLabel} · {summaryAccountLabel}
                      </div>
                      {fileGroups.length === 1 && fileGroups[0].detectedAccounts.length > 0 && (
                        <div
                          className="text-[11px] mt-1 flex items-center gap-1.5 truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {fileGroups[0].detectedAccounts[0].type === 'card' ? (
                            <CreditCard className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-text)' }} />
                          ) : (
                            <Landmark className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-text)' }} />
                          )}
                          <span className="truncate">
                            Auto-detected:{' '}
                            {fileGroups[0].detectedAccounts
                              .map((a) => `${a.name} (${a.type === 'card' ? 'Card' : 'Bank'})`)
                              .join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Extracted Deposits
                      </div>
                      <div
                        className="text-sm font-bold font-mono tabular-nums mt-0.5"
                        style={{ color: 'var(--positive)' }}
                      >
                        {formatCurrency(reviewIncome, currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Extracted Spending
                      </div>
                      <div
                        className="text-sm font-bold font-mono tabular-nums mt-0.5"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {formatCurrency(reviewExpenses, currency)}
                      </div>
                    </div>
                  </div>

                  {fileGroups.length > 1 && (
                    <div
                      className="border rounded-xl p-3.5 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Per-File Breakdown ({fileGroups.length} statements)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto">
                        {fileGroups.map((grp) => {
                          const grpCount = candidates.filter(
                            (c) => c.fileGroupId === grp.groupId && c.selected
                          ).length;
                          return (
                            <div
                              key={grp.groupId}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                  {grp.accountLabel}
                                </div>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                                  {grp.fileName} · {grp.periodLabel}
                                </div>
                              </div>
                              <span
                                className="font-mono text-[11px] font-semibold shrink-0"
                                style={{ color: 'var(--accent-text)' }}
                              >
                                {grpCount} rows
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {suggestedRules.length > 0 && (
                    <div
                      className="border rounded-xl overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div
                        className="px-4 py-3 border-b"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Learned Recurring Bills &amp; Frequent Spots ({suggestedRules.filter((r) => r.selected).length})
                        </h3>
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Save patterns so future uploads classify them automatically
                        </p>
                      </div>
                      <div className="divide-y max-h-44 overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
                        {suggestedRules.map((rule, idx) => (
                          <label
                            key={rule.tempId}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs cursor-pointer hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={rule.selected}
                                onChange={(e) => {
                                  const next = [...suggestedRules];
                                  next[idx] = { ...rule, selected: e.target.checked };
                                  setSuggestedRules(next);
                                }}
                                className="w-4 h-4 rounded accent-[var(--accent)]"
                              />
                              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {rule.displayName}
                              </span>
                              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                                · {rule.category} · {rule.isFixedBill ? 'Fixed Bill' : 'Frequent Spot'} ({rule.cadence})
                              </span>
                            </div>
                            <span
                              className="font-mono tabular-nums font-semibold shrink-0"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {formatCurrency(rule.expectedAmount, currency)}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    className="border rounded-xl overflow-hidden"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="overflow-x-auto max-h-72">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead
                          className="border-b sticky top-0 z-10"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <tr>
                            <th className="py-2.5 px-3 font-semibold w-8">
                              <input
                                type="checkbox"
                                checked={candidates.every((c) => c.selected)}
                                onChange={(e) =>
                                  setCandidates(
                                    candidates.map((c) => ({ ...c, selected: e.target.checked }))
                                  )
                                }
                                aria-label="Select all transactions"
                                className="w-4 h-4 rounded accent-[var(--accent)]"
                              />
                            </th>
                            <th className="py-2.5 px-3 font-semibold">Date</th>
                            <th className="py-2.5 px-3 font-semibold">Merchant</th>
                            <th className="py-2.5 px-3 font-semibold">Category</th>
                            <th className="py-2.5 px-3 font-semibold">Method</th>
                            <th className="py-2.5 px-3 font-semibold">Type</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                          {candidates.map((tx, idx) => (
                            <tr
                              key={tx.tempId}
                              className="hover:bg-[var(--bg-hover)]"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <td className="py-2 px-3">
                                <input
                                  type="checkbox"
                                  checked={tx.selected}
                                  onChange={(e) => {
                                    const next = [...candidates];
                                    next[idx] = { ...tx, selected: e.target.checked };
                                    setCandidates(next);
                                  }}
                                  className="w-4 h-4 rounded accent-[var(--accent)]"
                                />
                              </td>
                              <td
                                className="py-2 px-3 font-mono tabular-nums whitespace-nowrap"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {tx.date}
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={tx.merchant}
                                  maxLength={120}
                                  onChange={(e) => {
                                    const next = [...candidates];
                                    next[idx] = { ...tx, merchant: e.target.value };
                                    setCandidates(next);
                                  }}
                                  style={{ color: 'var(--text-primary)' }}
                                  className="w-full min-w-[140px] bg-transparent border border-transparent hover:border-[var(--border-strong)] focus:border-[var(--accent)] rounded px-1.5 py-1 font-medium focus:outline-none"
                                />
                                {tx.rawDescription !== tx.merchant && (
                                  <div
                                    className="text-[11px] px-1.5 truncate max-w-[240px]"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    {tx.rawDescription}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <select
                                  value={tx.category}
                                  onChange={(e) => {
                                    const next = [...candidates];
                                    next[idx] = { ...tx, category: e.target.value };
                                    setCandidates(next);
                                  }}
                                  style={{
                                    backgroundColor: 'var(--bg-input)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                  className="border rounded-lg px-2 py-1.5 focus:outline-none"
                                >
                                  {ALL_CATEGORY_NAMES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2 px-3">
                                <select
                                  value={tx.paymentMethod}
                                  onChange={(e) => {
                                    const next = [...candidates];
                                    next[idx] = {
                                      ...tx,
                                      paymentMethod: e.target.value as 'bank' | 'card',
                                    };
                                    setCandidates(next);
                                  }}
                                  aria-label="Payment method"
                                  style={{
                                    backgroundColor: 'var(--bg-input)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                  className="border rounded-lg px-2 py-1.5 focus:outline-none"
                                >
                                  <option value="bank">Bank</option>
                                  <option value="card">Card</option>
                                </select>
                              </td>
                              <td className="py-2 px-3">
                                <select
                                  value={tx.type}
                                  onChange={(e) => {
                                    const next = [...candidates];
                                    next[idx] = { ...tx, type: e.target.value as TransactionType };
                                    setCandidates(next);
                                  }}
                                  style={{
                                    backgroundColor: 'var(--bg-input)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                  className="border rounded-lg px-2 py-1.5 focus:outline-none"
                                >
                                  <option value="expense">Expense</option>
                                  <option value="income">Income</option>
                                </select>
                              </td>
                              <td
                                className="py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap"
                                style={{
                                  color: tx.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                                }}
                              >
                                {tx.type === 'income' ? '+' : '-'}
                                {formatCurrency(tx.amount, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div
              className="px-5 sm:px-6 py-3.5 sm:py-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {step === 'review' ? (
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    className="jg-btn-secondary"
                  >
                    Back
                  </button>
                  {saveProgress && (
                    <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                      {saveProgress}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-xs truncate hidden sm:inline" style={{ color: 'var(--text-secondary)' }}>
                  {parseProgress || 'Supports .xlsx, .xls, .csv, .pdf, .txt & screenshots'}
                </span>
              )}

              <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleClose}
                  className="jg-btn-secondary flex-1 sm:flex-initial"
                >
                  Cancel
                </button>

                {step === 'upload' ? (
                  <button
                    type="submit"
                    form="statement-parse-form"
                    disabled={parsing}
                    className="jg-btn-primary flex-1 sm:flex-initial"
                  >
                    {parsing && <Loader2 className="w-4 h-4 animate-spin" />}
                    {parsing ? 'Extracting...' : 'Extract & Review'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={saving}
                    className="jg-btn-primary flex-1 sm:flex-initial"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    {saving ? 'Syncing...' : `Import ${selectedTxs.length}`}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

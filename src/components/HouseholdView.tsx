import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Loader2,
  MinusCircle,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatCurrency, formatMonthLabel } from '../lib/categories';
import { BrandLogoMark } from '../lib/categoryIcons';
import { cropAndCompressFaceIcon } from '../lib/imageUtils';
import {
  PROVIDED_AMEX_BATCHES,
  PROVIDED_RBC_RECENT_BATCHES,
} from '../lib/providedStatements';
import {
  buildTrackedAccounts,
  getMonthAccountStatuses,
  listTrackedMonths,
  sortStatements,
  StatementSortMode,
} from '../lib/statementCoverage';
import { BudgetTransaction, CurrencyCode, Household, StatementUpload } from '../types/budget';

interface HouseholdViewProps {
  household: Household;
  statements: StatementUpload[];
  transactions: BudgetTransaction[];
  selectedMonth: string;
  theme: 'light' | 'dark';
  onChangeTheme: (theme: 'light' | 'dark') => void;
  onSaveSettings: (payload: {
    name: string;
    memberEmails: string[];
    targetStartMonth: string;
    currency: CurrencyCode;
  }) => Promise<void>;
  onUpdateIcon: (iconDataUrl: string) => Promise<void>;
  onImportProvidedStatements: () => Promise<void>;
  onOpenUploader: (accountLabel?: string, accountType?: 'bank' | 'card') => void;
  onMarkNoActivity: (accountLabel: string, month: string) => Promise<void>;
  onDeleteStatement: (statementId: string) => Promise<void>;
}

export const HouseholdView: React.FC<HouseholdViewProps> = ({
  household,
  statements,
  transactions,
  selectedMonth,
  theme,
  onChangeTheme,
  onSaveSettings,
  onUpdateIcon,
  onImportProvidedStatements,
  onOpenUploader,
  onMarkNoActivity,
  onDeleteStatement,
}) => {
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(household.name);
  const [partnerEmail, setPartnerEmail] = useState(
    household.memberEmails.find((e) => e !== household.memberEmails[0]) || ''
  );
  const [targetStartMonth, setTargetStartMonth] = useState(household.targetStartMonth);
  const [currency, setCurrency] = useState<CurrencyCode>(household.currency);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [updatingIcon, setUpdatingIcon] = useState(false);
  const [importingProvided, setImportingProvided] = useState(false);
  const [markingAccount, setMarkingAccount] = useState<string | null>(null);
  const [coverageMode, setCoverageMode] = useState<'all' | 'month'>('month');
  const [stmtSortMode, setStmtSortMode] = useState<StatementSortMode>('period_desc');
  const [confirmDeleteStmtId, setConfirmDeleteStmtId] = useState<string | null>(null);
  const [deletingStmtId, setDeletingStmtId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sortedStatements = useMemo(
    () => sortStatements(statements, stmtSortMode),
    [statements, stmtSortMode]
  );

  const alreadyImportedRbcCibc = statements.some((s) =>
    s.fileName.includes('RBC & CIBC Provided Baseline')
  );
  const alreadyImportedAmex = PROVIDED_AMEX_BATCHES.every((b) =>
    statements.some((s) => s.fileName === b.fileName)
  );
  const alreadyImportedRbcRecent = PROVIDED_RBC_RECENT_BATCHES.every((b) =>
    statements.some((s) => s.fileName === b.fileName)
  );
  const alreadyImportedProvided =
    alreadyImportedRbcCibc && alreadyImportedAmex && alreadyImportedRbcRecent;

  const trackedAccounts = useMemo(
    () => buildTrackedAccounts(statements, transactions),
    [statements, transactions]
  );

  const trackedMonths = useMemo(
    () => listTrackedMonths(transactions, statements, selectedMonth),
    [transactions, statements, selectedMonth]
  );

  const allMonthsMatrix = useMemo(
    () =>
      trackedMonths.map((m) => ({
        month: m,
        statuses: getMonthAccountStatuses({
          month: m,
          transactions,
          statements,
          currency,
        }),
      })),
    [trackedMonths, transactions, statements, currency]
  );

  const coverageStatuses = useMemo(
    () =>
      getMonthAccountStatuses({
        month: selectedMonth,
        transactions,
        statements,
        currency,
      }),
    [selectedMonth, transactions, statements, currency]
  );

  const coveredCount = coverageStatuses.filter((s) => s.status !== 'missing').length;
  const monthsWithMissingCount = allMonthsMatrix.filter((row) =>
    row.statuses.some((s) => s.status === 'missing')
  ).length;

  const missingSummaryByAccount = useMemo(() => {
    const ascMatrix = [...allMonthsMatrix].reverse();
    return trackedAccounts
      .map((acc) => {
        const missingMonths = ascMatrix
          .filter((row) =>
            row.statuses.some((s) => s.account.id === acc.id && s.status === 'missing')
          )
          .map((row) => row.month);
        if (missingMonths.length === 0) return null;

        const ranges: string[] = [];
        let start = missingMonths[0];
        let prev = missingMonths[0];
        const nextMonth = (m: string) => {
          const [y, mo] = m.split('-').map(Number);
          return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
        };
        const pushRange = (s: string, e: string) => {
          ranges.push(s === e ? formatMonthLabel(s) : `${formatMonthLabel(s)} – ${formatMonthLabel(e)}`);
        };
        for (let i = 1; i < missingMonths.length; i += 1) {
          const cur = missingMonths[i];
          if (cur === nextMonth(prev)) {
            prev = cur;
          } else {
            pushRange(start, prev);
            start = cur;
            prev = cur;
          }
        }
        pushRange(start, prev);
        return {
          account: acc,
          count: missingMonths.length,
          rangesLabel: ranges.join(', '),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [allMonthsMatrix, trackedAccounts]);

  const handleMarkNoActivity = async (accountLabel: string) => {
    setError(null);
    setMarkingAccount(accountLabel);
    try {
      await onMarkNoActivity(accountLabel, selectedMonth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark no activity.');
    } finally {
      setMarkingAccount(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const ownerEmail = household.memberEmails[0];
      const nextEmails = [ownerEmail];
      const cleanPartner = partnerEmail.trim().toLowerCase();
      if (cleanPartner && cleanPartner !== ownerEmail) {
        nextEmails.push(cleanPartner);
      }
      await onSaveSettings({
        name: name.trim() || 'Justin & Gloria',
        memberEmails: nextEmails,
        targetStartMonth,
        currency,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update household settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setUpdatingIcon(true);
    try {
      const compressed = await cropAndCompressFaceIcon(file);
      await onUpdateIcon(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update app icon.');
    } finally {
      setUpdatingIcon(false);
    }
  };

  const handleImportProvided = async () => {
    setError(null);
    setImportingProvided(true);
    try {
      await onImportProvidedStatements();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import provided statements.');
    } finally {
      setImportingProvided(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="jg-card p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
            >
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Shared Partner Sync &amp; Preferences
              </h2>
              <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Any Google account listed below syncs to Justin &amp; Gloria&apos;s shared budget across phones and computers.
              </p>
            </div>
          </div>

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

          {/* Custom App Icon */}
          <div
            className="pt-4 border-t flex flex-wrap items-center justify-between gap-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <BrandLogoMark
                className="w-12 h-12 shrink-0"
                iconDataUrl={household.iconDataUrl}
                alt={`${household.name} icon`}
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Household Photo Icon
                </div>
                <p className="text-xs mt-0.5 max-w-xs" style={{ color: 'var(--text-secondary)' }}>
                  Synced across header and browser tab for Justin &amp; Gloria.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={iconInputRef}
                type="file"
                accept="image/*"
                onChange={handleIconUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={updatingIcon}
                onClick={() => iconInputRef.current?.click()}
                className="jg-btn-secondary"
              >
                {updatingIcon ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                )}
                {updatingIcon ? 'Saving...' : household.iconDataUrl ? 'Change Photo' : 'Upload Photo'}
              </button>
              {household.iconDataUrl && (
                <button
                  type="button"
                  disabled={updatingIcon}
                  onClick={() => onUpdateIcon('')}
                  aria-label="Reset app icon to default"
                  className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1 px-2.5 text-xs font-medium rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Appearance Theme Toggle */}
          <div
            className="pt-4 border-t flex items-center justify-between gap-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Appearance
              </div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Dark mode is default; switch anytime for outdoor contrast.
              </p>
            </div>
            <div
              className="grid grid-cols-2 p-1 rounded-xl border shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all"
                style={
                  theme === 'dark'
                    ? {
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        boxShadow: 'var(--shadow-card)',
                      }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all"
                style={
                  theme === 'light'
                    ? {
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        boxShadow: 'var(--shadow-card)',
                      }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
            </div>
          </div>

          <form
            onSubmit={handleSave}
            className="space-y-4 pt-4 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <label
                htmlFor="hh-name"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Household Name
              </label>
              <input
                id="hh-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="jg-input"
              />
            </div>

            <div>
              <label
                htmlFor="hh-partner"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Partner&apos;s Google Email
              </label>
              <div className="relative">
                <UserPlus
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  id="hh-partner"
                  type="email"
                  maxLength={160}
                  value={partnerEmail}
                  onChange={(e) => setPartnerEmail(e.target.value)}
                  placeholder="gloria@gmail.com"
                  className="jg-input pl-10"
                />
              </div>
              <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
                Active synced members: {household.memberUids.length} of{' '}
                {household.memberEmails.length} invited accounts joined
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="hh-start"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Tracking Start Month
                </label>
                <input
                  id="hh-start"
                  type="month"
                  value={targetStartMonth}
                  onChange={(e) => setTargetStartMonth(e.target.value)}
                  className="jg-input font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="hh-curr"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Currency
                </label>
                <select
                  id="hh-curr"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="jg-input"
                >
                  <option value="CAD">CAD ($)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="AUD">AUD ($)</option>
                </select>
              </div>
            </div>

            <button type="submit" disabled={saving} className="jg-btn-primary w-full sm:w-auto">
              {saved ? <Check className="w-4 h-4" /> : null}
              {saved ? 'Settings Synced' : saving ? 'Saving...' : 'Save Household Settings'}
            </button>
          </form>
        </div>

        <div className="jg-card p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-start gap-2.5">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
              >
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Statement Calibration &amp; Imports
                </h2>
                <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Upload RBC, CIBC, Amex, or joint statements as Excel, CSV, PDF, or screenshots. Recurring bills and regular spots are detected automatically.
                </p>
              </div>
            </div>
          </div>

          <div
            className="p-4 sm:p-5 rounded-xl border space-y-3"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Provided RBC, CIBC &amp; Amex History (Dec 2025 – Dec 2026)
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Includes RBC VIP Banking, RBC Avion Visa, CIBC Costco Mastercard, and Amex Cobalt (...006) &amp; Aeroplan Reserve (...009) statements with learned recurring bills.
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleImportProvided}
                disabled={importingProvided || alreadyImportedProvided}
                className="jg-btn-primary"
              >
                {importingProvided && <Loader2 className="w-4 h-4 animate-spin" />}
                {alreadyImportedProvided
                  ? 'Provided Statements Loaded'
                  : importingProvided
                    ? 'Importing Statements...'
                    : alreadyImportedRbcCibc
                      ? 'Sync Provided Updates'
                      : 'Import Provided Statements'}
              </button>
              <button
                type="button"
                onClick={() => onOpenUploader()}
                className="jg-btn-secondary"
              >
                <Upload className="w-4 h-4" />
                Upload File or Screenshot
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Account Statement Coverage Tracker */}
      <div className="jg-card overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              {coverageMode === 'all'
                ? `Account Statement Coverage · ${trackedMonths.length} Months`
                : `Account Coverage · ${formatMonthLabel(selectedMonth)}`}
            </h2>
            <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {coverageMode === 'all'
                ? monthsWithMissingCount === 0
                  ? 'All tracked chequing and credit card accounts are covered across every month.'
                  : `${monthsWithMissingCount} of ${trackedMonths.length} months have missing statements — tap any Missing cell to upload.`
                : `${coveredCount} of ${coverageStatuses.length} accounts covered for ${formatMonthLabel(selectedMonth)}.`}
            </p>
          </div>
          <div
            className="flex items-center gap-1 p-1 rounded-xl border shrink-0 self-start sm:self-auto"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setCoverageMode('month')}
              style={
                coverageMode === 'month'
                  ? {
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
            >
              {formatMonthLabel(selectedMonth)}
            </button>
            <button
              type="button"
              onClick={() => setCoverageMode('all')}
              style={
                coverageMode === 'all'
                  ? {
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--accent-text)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
            >
              All Months
            </button>
          </div>
        </div>

        {missingSummaryByAccount.length > 0 && (
          <div
            className="px-5 py-3.5 border-b space-y-1.5"
            style={{
              backgroundColor: 'var(--warning-soft)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--warning)' }}
            >
              Missing Statements Overview
            </div>
            <div className="space-y-1">
              {missingSummaryByAccount.map((item) => (
                <div
                  key={item.account.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs"
                >
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {item.account.label}
                  </span>
                  <span className="tabular-nums font-medium" style={{ color: 'var(--warning)' }}>
                    {item.rangesLabel}{' '}
                    <span style={{ color: 'var(--text-secondary)' }}>
                      ({item.count} {item.count === 1 ? 'mo' : 'mos'})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {coverageMode === 'all' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead
                className="border-b"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <tr>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Month</th>
                  {trackedAccounts.map((acc) => (
                    <th
                      key={acc.id}
                      className="py-2.5 px-3 font-semibold text-center whitespace-nowrap"
                    >
                      {acc.label.replace(' Mastercard', '').replace(' Visa', '')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {allMonthsMatrix.map((row) => {
                  const isCurrentSelected = row.month === selectedMonth;
                  return (
                    <tr
                      key={row.month}
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: isCurrentSelected ? 'var(--accent-soft)' : undefined,
                      }}
                      className="transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <td
                        className="py-2.5 px-4 font-semibold whitespace-nowrap tabular-nums"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {formatMonthLabel(row.month)}
                      </td>
                      {row.statuses.map((cell) => (
                        <td key={cell.account.id} className="py-2.5 px-3 text-center whitespace-nowrap">
                          {cell.status === 'covered' ? (
                            <span
                              title={cell.hint}
                              className="inline-flex items-center gap-1 font-medium"
                              style={{ color: 'var(--positive)' }}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span className="hidden xl:inline">OK</span>
                            </span>
                          ) : cell.status === 'no_activity' ? (
                            <span
                              title={cell.hint}
                              className="inline-flex items-center gap-1"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <MinusCircle className="w-4 h-4" />
                              <span className="hidden xl:inline">None</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              title={cell.hint}
                              onClick={() =>
                                onOpenUploader(cell.account.label, cell.account.accountType)
                              }
                              style={{
                                backgroundColor: 'var(--warning-soft)',
                                borderColor: 'var(--warning-border)',
                                color: 'var(--warning)',
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border rounded-lg transition-colors"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Missing
                            </button>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {coverageStatuses.map((item) => {
              const isMissing = item.status === 'missing';
              const isNoActivity = item.status === 'no_activity';
              const busy = markingAccount === item.account.label;

              return (
                <div
                  key={item.account.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {item.account.accountType === 'bank' ? (
                        <Landmark className="w-4 h-4" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div
                        className="text-sm font-semibold truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {item.account.label}
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{
                          color:
                            isMissing && item.hint?.includes('card payment')
                              ? 'var(--warning)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {item.hint}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'covered' && (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-semibold"
                        style={{ color: 'var(--positive)' }}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Covered
                      </span>
                    )}
                    {isNoActivity && (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <MinusCircle className="w-4 h-4" />
                        No activity
                      </span>
                    )}
                    {isMissing && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleMarkNoActivity(item.account.label)}
                          className="jg-btn-secondary flex-1 sm:flex-initial"
                        >
                          {busy ? 'Saving...' : 'No activity'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenUploader(item.account.label, item.account.accountType)
                          }
                          className="jg-btn-primary flex-1 sm:flex-initial"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Uploaded Statements List */}
      <div className="jg-card overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Uploaded Statements ({statements.length})
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Sorted by period · re-uploading the same statement overwrites cleanly
            </p>
          </div>
          {statements.length > 1 && (
            <div
              className="flex items-center gap-1 p-1 rounded-xl border self-start sm:self-auto"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {(
                [
                  { id: 'period_desc', label: 'Period' },
                  { id: 'account_asc', label: 'Name' },
                  { id: 'uploaded_desc', label: 'Recent' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStmtSortMode(opt.id)}
                  style={
                    stmtSortMode === opt.id
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--accent-text)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {sortedStatements.length === 0 ? (
          <div className="p-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No bank statements uploaded yet. Import provided statements or upload an Excel/CSV/PDF file.
          </div>
        ) : (
          <>
            {/* Mobile Tap List */}
            <div className="md:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {sortedStatements.map((st) => {
                const isConfirming = confirmDeleteStmtId === st.id;
                const isDeleting = deletingStmtId === st.id;
                return (
                  <div
                    key={st.id}
                    className="px-4 py-3.5 space-y-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="text-sm font-semibold truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {st.accountLabel}
                        </div>
                        <div
                          className="text-xs truncate mt-0.5"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <span className="font-mono">{st.periodLabel}</span> · {st.transactionCount}{' '}
                          rows · {st.fileName}
                        </div>
                      </div>
                      {isConfirming ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={async () => {
                              setDeletingStmtId(st.id);
                              try {
                                await onDeleteStatement(st.id);
                              } finally {
                                setDeletingStmtId(null);
                                setConfirmDeleteStmtId(null);
                              }
                            }}
                            style={{
                              backgroundColor: 'var(--negative-soft)',
                              color: 'var(--negative)',
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg"
                          >
                            {isDeleting ? '...' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStmtId(null)}
                            className="px-2 py-1.5 text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteStmtId(st.id)}
                          aria-label={`Remove ${st.fileName}`}
                          className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span style={{ color: 'var(--positive)' }}>
                        In +{formatCurrency(st.totalIncome, currency)}
                      </span>
                      <span style={{ color: 'var(--text-primary)' }}>
                        Out -{formatCurrency(st.totalExpenses, currency)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead
                  className="border-b text-xs"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Statement</th>
                    <th className="py-2.5 px-4 font-semibold">Account</th>
                    <th className="py-2.5 px-4 font-semibold">Period</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Rows</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Income</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Spending</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {sortedStatements.map((st) => {
                    const isConfirming = confirmDeleteStmtId === st.id;
                    const isDeleting = deletingStmtId === st.id;
                    return (
                      <tr
                        key={st.id}
                        className="text-xs transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="py-3 px-4 font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {st.fileName}
                          <span className="font-normal ml-2" style={{ color: 'var(--text-muted)' }}>
                            · {st.isBaseline ? 'Baseline' : 'Monthly'} · by {st.uploadedByName}
                          </span>
                        </td>
                        <td className="py-3 px-4" style={{ color: 'var(--text-secondary)' }}>
                          {st.accountLabel}
                        </td>
                        <td
                          className="py-3 px-4 font-mono whitespace-nowrap"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {st.periodLabel}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono tabular-nums"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {st.transactionCount}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono tabular-nums font-semibold"
                          style={{ color: 'var(--positive)' }}
                        >
                          {formatCurrency(st.totalIncome, currency)}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono tabular-nums font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {formatCurrency(st.totalExpenses, currency)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isConfirming ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={async () => {
                                  setDeletingStmtId(st.id);
                                  try {
                                    await onDeleteStatement(st.id);
                                  } finally {
                                    setDeletingStmtId(null);
                                    setConfirmDeleteStmtId(null);
                                  }
                                }}
                                style={{
                                  backgroundColor: 'var(--negative-soft)',
                                  color: 'var(--negative)',
                                }}
                                className="px-2 py-1 text-[11px] font-semibold rounded-lg"
                              >
                                {isDeleting ? 'Removing...' : 'Remove'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStmtId(null)}
                                className="px-2 py-1 text-[11px]"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStmtId(st.id)}
                              aria-label={`Remove ${st.fileName}`}
                              className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

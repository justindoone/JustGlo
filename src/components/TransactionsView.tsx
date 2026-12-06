import React, { useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Search, Trash2 } from 'lucide-react';
import {
  ALL_CATEGORY_NAMES,
  classifyIncomeKind,
  formatCurrency,
  formatMonthLabel,
} from '../lib/categories';
import { getCategoryIcon, getMethodIcon } from '../lib/categoryIcons';
import { BudgetTransaction, PaymentMethod, TransactionType } from '../types/budget';

export interface TransactionsFilterPreset {
  type?: 'all' | TransactionType;
  category?: string;
  key: number;
}

interface TransactionsViewProps {
  transactions: BudgetTransaction[];
  availableMonths: string[];
  selectedMonth: string;
  onChangeMonth: (month: string) => void;
  currency: string;
  filterPreset?: TransactionsFilterPreset | null;
  onEditTransaction: (tx: BudgetTransaction) => void;
  onDeleteTransaction: (txId: string) => Promise<void>;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  availableMonths,
  selectedMonth,
  onChangeMonth,
  currency,
  filterPreset,
  onEditTransaction,
  onDeleteTransaction,
}) => {
  const [search, setSearch] = useState('');
  const [monthScope, setMonthScope] = useState<'selected' | 'all'>('selected');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>(
    filterPreset?.type ?? 'all'
  );
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>(
    filterPreset?.category ?? 'all'
  );

  useEffect(() => {
    if (!filterPreset) return;
    setMonthScope('selected');
    setTypeFilter(filterPreset.type ?? 'all');
    setCategoryFilter(filterPreset.category ?? 'all');
    setMethodFilter('all');
    setSearch('');
  }, [filterPreset]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (monthScope === 'selected' && tx.month !== selectedMonth) return false;
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (methodFilter !== 'all' && tx.paymentMethod !== methodFilter) return false;
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
        if (q) {
          const haystack = `${tx.merchant} ${tx.rawDescription} ${tx.category} ${tx.notes} ${tx.addedByName}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, monthScope, selectedMonth, typeFilter, methodFilter, categoryFilter, search]);

  const exportCsv = () => {
    const headers = [
      'Date',
      'Merchant',
      'Raw Description',
      'Category',
      'Type',
      'Method',
      'Amount',
      'Added By',
      'Notes',
    ];
    const escape = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((tx) =>
      [
        tx.date,
        tx.merchant,
        tx.rawDescription,
        tx.category,
        tx.type,
        tx.paymentMethod,
        tx.type === 'income' ? tx.amount.toFixed(2) : (-tx.amount).toFixed(2),
        tx.addedByName,
        tx.notes,
      ]
        .map(escape)
        .join(',')
    );
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `justglo-${monthScope === 'selected' ? selectedMonth : 'all-months'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getCategoryDisplay = (tx: BudgetTransaction) => {
    if (tx.type === 'income' && tx.category !== 'Savings & Transfers') {
      return classifyIncomeKind(tx.merchant, tx.rawDescription) === 'payroll'
        ? 'Income · Paycheck'
        : 'Reimbursement / Claim';
    }
    return tx.category;
  };

  return (
    <div className="jg-card overflow-hidden">
      <div
        className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Household Ledger ({filtered.length})
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {monthScope === 'selected' ? formatMonthLabel(selectedMonth) : 'All months'} · Bank, credit cards, and cash
          </p>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="jg-btn-secondary"
        >
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* Filter Bar */}
      <div
        className="px-4 sm:px-5 py-3.5 border-b grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="relative lg:col-span-2">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant, spot, or partner..."
            className="jg-input pl-10"
          />
        </div>

        <select
          aria-label="Filter by month"
          value={monthScope === 'all' ? 'ALL' : selectedMonth}
          onChange={(e) => {
            if (e.target.value === 'ALL') {
              setMonthScope('all');
            } else {
              setMonthScope('selected');
              onChangeMonth(e.target.value);
            }
          }}
          className="jg-input"
        >
          <option value="ALL">All Months</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="jg-input"
        >
          <option value="all">All Categories</option>
          {ALL_CATEGORY_NAMES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2.5">
          <select
            aria-label="Filter by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            className="jg-input"
          >
            <option value="all">All Types</option>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>

          <select
            aria-label="Filter by payment method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as typeof methodFilter)}
            className="jg-input"
          >
            <option value="all">Methods</option>
            <option value="bank">Bank</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-12 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          No transactions match the current filters.
        </div>
      ) : (
        <>
          {/* Mobile Tap List */}
          <div className="md:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {filtered.map((tx) => (
              <div
                key={tx.id}
                onClick={() => onEditTransaction(tx)}
                className="px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer active:bg-black/5 dark:active:bg-white/5 transition-colors"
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
                    {getCategoryIcon(tx.category, 'w-4 h-4')}
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-sm font-semibold truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {tx.merchant}
                    </div>
                    <div
                      className="text-xs truncate flex items-center gap-1.5 mt-0.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="font-mono tabular-nums">{tx.date}</span>
                      <span>·</span>
                      <span className="truncate">{getCategoryDisplay(tx)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right">
                    <div
                      className="font-mono tabular-nums text-sm font-semibold"
                      style={{
                        color: tx.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                      }}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </div>
                    <div
                      className="text-[11px] capitalize"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tx.paymentMethod}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTransaction(tx.id);
                    }}
                    aria-label={`Delete ${tx.merchant}`}
                    className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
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
                  <th className="py-2.5 px-4 font-semibold">Date</th>
                  <th className="py-2.5 px-4 font-semibold">Merchant &amp; Details</th>
                  <th className="py-2.5 px-4 font-semibold">Category</th>
                  <th className="py-2.5 px-4 font-semibold">Method</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filtered.map((tx) => (
                  <tr
                    key={tx.id}
                    className="transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td
                      className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {tx.date}
                    </td>
                    <td className="py-3 px-4 min-w-[220px]">
                      <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
                        {tx.merchant}
                      </div>
                      <div
                        className="text-[11px] truncate max-w-md"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Added by {tx.addedByName}
                        {tx.isRecurring ? ' · Recurring' : ''}
                        {tx.notes
                          ? ` · ${tx.notes}`
                          : tx.rawDescription && tx.rawDescription !== tx.merchant
                            ? ` · ${tx.rawDescription}`
                            : ''}
                      </div>
                    </td>
                    <td
                      className="py-3 px-4 text-xs whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="inline-flex items-center gap-2">
                        {getCategoryIcon(tx.category, 'w-3.5 h-3.5')}
                        {getCategoryDisplay(tx)}
                      </span>
                    </td>
                    <td
                      className="py-3 px-4 text-xs capitalize whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {getMethodIcon(tx.paymentMethod, 'w-3.5 h-3.5')}
                        {tx.paymentMethod}
                      </span>
                    </td>
                    <td
                      className="py-3 px-4 text-right font-mono tabular-nums text-sm font-semibold whitespace-nowrap"
                      style={{
                        color: tx.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                      }}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        aria-label={`Edit ${tx.merchant}`}
                        className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTransaction(tx.id)}
                        aria-label={`Delete ${tx.merchant}`}
                        className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors ml-1"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

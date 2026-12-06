import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  classifyIncomeKind,
  formatCurrency,
  formatMonthLabel,
} from '../lib/categories';
import { BudgetTransaction } from '../types/budget';
import { RollingNumber } from './RollingNumber';

interface MonthlySummaryViewProps {
  transactions: BudgetTransaction[];
  selectedMonth: string;
  currency: string;
  includeReimbursements: boolean;
  onToggleIncludeReimbursements: () => void;
  onSelectMonth: (month: string) => void;
  onInspectMonthIncome?: (month: string) => void;
}

interface MonthRow {
  month: string;
  income: number;
  grossIncome: number;
  payrollIn: number;
  reimbursementIn: number;
  expenses: number;
  cashOut: number;
  bankCardOut: number;
  net: number;
  grossNet: number;
  retentionPct: number;
  txCount: number;
}

export const MonthlySummaryView: React.FC<MonthlySummaryViewProps> = ({
  transactions,
  selectedMonth,
  currency,
  includeReimbursements,
  onToggleIncludeReimbursements,
  onSelectMonth,
  onInspectMonthIncome,
}) => {
  const rows: MonthRow[] = useMemo(() => {
    const map = new Map<string, BudgetTransaction[]>();
    for (const tx of transactions) {
      const list = map.get(tx.month) || [];
      list.push(tx);
      map.set(tx.month, list);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, mTxs]) => {
        const incomeTxs = mTxs.filter(
          (t) => t.type === 'income' && t.category !== 'Savings & Transfers'
        );
        const grossIncome = incomeTxs.reduce((acc, t) => acc + t.amount, 0);
        const payrollIn = incomeTxs
          .filter((t) => classifyIncomeKind(t.merchant, t.rawDescription) === 'payroll')
          .reduce((acc, t) => acc + t.amount, 0);
        const reimbursementIn = Math.max(0, grossIncome - payrollIn);
        const income = includeReimbursements ? grossIncome : payrollIn;

        const expenses = mTxs
          .filter((t) => t.type === 'expense' && t.category !== 'Savings & Transfers')
          .reduce((acc, t) => acc + t.amount, 0);
        const cashOut = mTxs
          .filter(
            (t) =>
              t.type === 'expense' &&
              t.paymentMethod === 'cash' &&
              t.category !== 'Savings & Transfers'
          )
          .reduce((acc, t) => acc + t.amount, 0);
        const bankCardOut = Math.max(0, expenses - cashOut);
        const net = income - expenses;
        const grossNet = grossIncome - expenses;
        const retentionPct = income > 0 ? Math.round((net / income) * 100) : 0;

        return {
          month,
          income: Math.round(income * 100) / 100,
          grossIncome: Math.round(grossIncome * 100) / 100,
          payrollIn: Math.round(payrollIn * 100) / 100,
          reimbursementIn: Math.round(reimbursementIn * 100) / 100,
          expenses: Math.round(expenses * 100) / 100,
          cashOut: Math.round(cashOut * 100) / 100,
          bankCardOut: Math.round(bankCardOut * 100) / 100,
          net: Math.round(net * 100) / 100,
          grossNet: Math.round(grossNet * 100) / 100,
          retentionPct,
          txCount: mTxs.length,
        };
      });
  }, [transactions, includeReimbursements]);

  const totals = useMemo(() => {
    const income = rows.reduce((acc, r) => acc + r.income, 0);
    const grossIncome = rows.reduce((acc, r) => acc + r.grossIncome, 0);
    const payrollIn = rows.reduce((acc, r) => acc + r.payrollIn, 0);
    const reimbursementIn = rows.reduce((acc, r) => acc + r.reimbursementIn, 0);
    const expenses = rows.reduce((acc, r) => acc + r.expenses, 0);
    const net = income - expenses;
    const grossNet = grossIncome - expenses;
    const avgIn = rows.length > 0 ? income / rows.length : 0;
    const avgOut = rows.length > 0 ? expenses / rows.length : 0;
    return {
      income,
      grossIncome,
      payrollIn,
      reimbursementIn,
      expenses,
      net,
      grossNet,
      avgIn,
      avgOut,
    };
  }, [rows]);

  return (
    <div className="space-y-5">
      {/* Unified Cumulative Strip */}
      <div
        className="jg-card grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x overflow-hidden"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="p-5 sm:p-6" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {includeReimbursements ? 'Total In (Incl. Reimb.)' : 'Paycheck Income'} · {rows.length}{' '}
            {rows.length === 1 ? 'month' : 'months'}
          </div>
          <div
            className="text-2xl font-bold font-display tabular-nums mt-1.5"
            style={{ color: 'var(--positive)' }}
          >
            <RollingNumber value={totals.income} currency={currency} />
          </div>
          <div className="text-xs mt-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {includeReimbursements
              ? `Paychecks ${formatCurrency(totals.payrollIn, currency)} · Claims ${formatCurrency(totals.reimbursementIn, currency)}`
              : `Reimb. & claims excluded: +${formatCurrency(totals.reimbursementIn, currency)}`}
          </div>
        </div>

        <div className="p-5 sm:p-6" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Total Out · Avg {formatCurrency(totals.avgOut, currency)}/mo
          </div>
          <div
            className="text-2xl font-bold font-display tabular-nums mt-1.5"
            style={{ color: 'var(--text-primary)' }}
          >
            <RollingNumber value={totals.expenses} currency={currency} />
          </div>
          <div className="text-xs mt-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
            Avg {includeReimbursements ? 'In' : 'Paychecks'}{' '}
            {formatCurrency(totals.avgIn, currency)} / month
          </div>
        </div>

        <div className="p-5 sm:p-6" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {includeReimbursements ? 'Cumulative Net Cash Flow' : 'Net on Paychecks'}
          </div>
          <div
            className="text-2xl font-bold font-display tabular-nums mt-1.5"
            style={{ color: totals.net >= 0 ? 'var(--positive)' : 'var(--negative)' }}
          >
            <RollingNumber value={totals.net} currency={currency} signed />
          </div>
          <div className="text-xs mt-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {!includeReimbursements && totals.reimbursementIn > 0
              ? `Incl. reimbursements: ${totals.grossNet >= 0 ? '+' : ''}${formatCurrency(totals.grossNet, currency)}`
              : totals.income > 0
                ? `${Math.round((totals.net / totals.income) * 100)}% overall net retention`
                : 'Upload statements or add income'}
          </div>
        </div>
      </div>

      <div className="jg-card overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Month-by-Month In, Out &amp; Net
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {includeReimbursements
                ? 'Counting work/insurance reimbursements inside Total In'
                : 'Reimbursements & claims excluded so your paycheck trend stays accurate'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleIncludeReimbursements}
            style={
              includeReimbursements
                ? {
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent-text)',
                  }
                : {
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }
            }
            className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            {includeReimbursements ? 'Reimb. Included' : 'Include Reimbursements'}
          </button>
        </div>

        {rows.length === 0 ? (
          <div className="p-12 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No monthly transactions yet. Import statements or log a cash expense to see your monthly In, Out, and Net summary.
          </div>
        ) : (
          <>
            {/* Mobile Tap List */}
            <div className="md:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {rows.map((row) => {
                const isSelected = row.month === selectedMonth;
                return (
                  <div
                    key={row.month}
                    onClick={() => onSelectMonth(row.month)}
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: isSelected ? 'var(--accent-soft)' : undefined,
                    }}
                    className="px-4 py-3.5 cursor-pointer space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {formatMonthLabel(row.month)}
                        </span>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          · {row.txCount} items
                        </span>
                      </div>
                      <span
                        className="text-sm font-mono tabular-nums font-bold"
                        style={{ color: row.net >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {row.net >= 0 ? '+' : ''}
                        {formatCurrency(row.net, currency)}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between text-xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          if (onInspectMonthIncome) {
                            e.stopPropagation();
                            onInspectMonthIncome(row.month);
                          }
                        }}
                        className="font-medium underline decoration-dotted underline-offset-2"
                        style={{ color: 'var(--positive)' }}
                      >
                        In +{formatCurrency(row.income, currency)}
                      </button>
                      <span>Out -{formatCurrency(row.expenses, currency)}</span>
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
                    <th className="py-3 px-5 font-semibold">Month</th>
                    <th className="py-3 px-4 font-semibold text-right">
                      {includeReimbursements ? 'Total In' : 'Paycheck Income'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-right">
                      {includeReimbursements ? 'Paychecks' : 'Reimb. (Excl.)'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-right">Total Out</th>
                    <th className="py-3 px-4 font-semibold text-right">Net</th>
                    <th className="py-3 px-5 font-semibold text-right">Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {rows.map((row) => {
                    const isSelected = row.month === selectedMonth;
                    return (
                      <tr
                        key={row.month}
                        onClick={() => onSelectMonth(row.month)}
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: isSelected ? 'var(--accent-soft)' : undefined,
                        }}
                        className="cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <td
                          className="py-3.5 px-5 font-semibold whitespace-nowrap"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span className="inline-flex items-center gap-2">
                            {formatMonthLabel(row.month)}
                            <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                              · {row.txCount} items
                            </span>
                            {isSelected && (
                              <ArrowUpRight className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                            )}
                          </span>
                        </td>
                        <td
                          className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap"
                          style={{ color: 'var(--positive)' }}
                          onClick={(e) => {
                            if (onInspectMonthIncome) {
                              e.stopPropagation();
                              onInspectMonthIncome(row.month);
                            }
                          }}
                          title="Click to inspect income items for this month"
                        >
                          <span className="hover:underline">
                            +{formatCurrency(row.income, currency)}
                          </span>
                        </td>
                        <td
                          className="py-3.5 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {includeReimbursements
                            ? formatCurrency(row.payrollIn, currency)
                            : formatCurrency(row.reimbursementIn, currency)}
                        </td>
                        <td
                          className="py-3.5 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          -{formatCurrency(row.expenses, currency)}
                        </td>
                        <td
                          className="py-3.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap"
                          style={{ color: row.net >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                        >
                          {row.net >= 0 ? '+' : ''}
                          {formatCurrency(row.net, currency)}
                        </td>
                        <td
                          className="py-3.5 px-5 text-right font-mono tabular-nums text-xs whitespace-nowrap"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {row.income > 0 ? `${row.retentionPct}%` : '—'}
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

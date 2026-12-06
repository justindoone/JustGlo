import React, { useState } from 'react';
import { Plus, Repeat, Trash2 } from 'lucide-react';
import { ALL_CATEGORY_NAMES, formatCurrency } from '../lib/categories';
import { getCategoryIcon } from '../lib/categoryIcons';
import { RecurringRule, RuleCadence, TransactionType } from '../types/budget';

interface RecurringRulesViewProps {
  rules: RecurringRule[];
  currency: string;
  onAddRule: (rule: {
    merchantPattern: string;
    displayName: string;
    category: string;
    type: TransactionType;
    expectedAmount: number;
    cadence: RuleCadence;
    isFixedBill: boolean;
  }) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
}

export const RecurringRulesView: React.FC<RecurringRulesViewProps> = ({
  rules,
  currency,
  onAddRule,
  onDeleteRule,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'bills' | 'restaurants' | 'income'>('all');
  const [merchantPattern, setMerchantPattern] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [category, setCategory] = useState('Dining & Restaurants');
  const [type, setType] = useState<TransactionType>('expense');
  const [expectedAmount, setExpectedAmount] = useState('');
  const [cadence, setCadence] = useState<RuleCadence>('monthly');
  const [isFixedBill, setIsFixedBill] = useState(false);
  const [adding, setAdding] = useState(false);

  const filteredRules = rules.filter((r) => {
    if (filterMode === 'bills') return r.isFixedBill && r.type === 'expense';
    if (filterMode === 'restaurants') return !r.isFixedBill && r.type === 'expense';
    if (filterMode === 'income') return r.type === 'income';
    return true;
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantPattern.trim() || !displayName.trim()) return;
    setAdding(true);
    try {
      await onAddRule({
        merchantPattern: merchantPattern.trim().toUpperCase(),
        displayName: displayName.trim(),
        category,
        type,
        expectedAmount: Number(expectedAmount) || 0,
        cadence,
        isFixedBill,
      });
      setMerchantPattern('');
      setDisplayName('');
      setExpectedAmount('');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="jg-card p-5 sm:p-6">
        <div className="flex items-start gap-2.5 mb-5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            <Repeat className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Add Merchant or Recurring Bill Rule
            </h2>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Teach JustGlo to recognize restaurant names, groceries, or fixed bills on future statement uploads.
            </p>
          </div>
        </div>

        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-4">
              <span
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Entry Type
              </span>
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  style={
                    type === 'expense'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  className="min-h-[36px] text-xs font-semibold rounded-lg transition-all"
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('income');
                    setCategory('Income & Paychecks');
                  }}
                  style={
                    type === 'income'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--positive)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  className="min-h-[36px] text-xs font-semibold rounded-lg transition-all"
                >
                  Income
                </button>
              </div>
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="rule-pattern"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Statement Keyword
              </label>
              <input
                id="rule-pattern"
                type="text"
                required
                maxLength={120}
                value={merchantPattern}
                onChange={(e) => setMerchantPattern(e.target.value)}
                placeholder="e.g., PHO HUNG"
                className="jg-input font-mono uppercase"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="rule-display"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Clean Display Name
              </label>
              <input
                id="rule-display"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g., Pho Hung"
                className="jg-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
            <div className="sm:col-span-4">
              <label
                htmlFor="rule-cat"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Category
              </label>
              <select
                id="rule-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="jg-input"
              >
                {ALL_CATEGORY_NAMES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:col-span-5">
              <div>
                <label
                  htmlFor="rule-amt"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Typical Amount
                </label>
                <div className="relative">
                  <span
                    className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm pointer-events-none"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    $
                  </span>
                  <input
                    id="rule-amt"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={expectedAmount}
                    onChange={(e) => setExpectedAmount(e.target.value)}
                    placeholder="0.00"
                    className="jg-input pl-7 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="rule-cadence"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Frequency
                </label>
                <select
                  id="rule-cadence"
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value as RuleCadence)}
                  className="jg-input"
                >
                  <option value="monthly">Monthly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="weekly">Weekly</option>
                  <option value="frequent">Frequent</option>
                </select>
              </div>
            </div>

            <div className="sm:col-span-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <label
                className="flex items-center justify-between sm:justify-start gap-2 px-3 min-h-[44px] sm:min-h-[40px] rounded-xl border cursor-pointer select-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="text-xs font-medium whitespace-nowrap">Fixed Bill</span>
                <input
                  type="checkbox"
                  checked={isFixedBill}
                  onChange={(e) => setIsFixedBill(e.target.checked)}
                  className="w-4 h-4 rounded accent-[var(--accent)]"
                />
              </label>

              <button type="submit" disabled={adding} className="jg-btn-primary flex-1">
                <Plus className="w-4 h-4" />
                Save Rule
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="jg-card overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Learned Merchants &amp; Bills ({rules.length})
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Automatically matched whenever you upload a new statement
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-xl border overflow-x-auto"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {[
              { id: 'all', label: 'All' },
              { id: 'bills', label: 'Bills' },
              { id: 'restaurants', label: 'Spots' },
              { id: 'income', label: 'Income' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id as typeof filterMode)}
                style={
                  filterMode === tab.id
                    ? {
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--accent-text)',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                      }
                    : { color: 'var(--text-secondary)' }
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0"
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredRules.length === 0 ? (
          <div className="p-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No recurring rules in this view yet. Upload statements or add one above.
          </div>
        ) : (
          <>
            {/* Mobile Tap List */}
            <div className="md:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {filteredRules.map((rule) => (
                <div
                  key={rule.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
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
                      {getCategoryIcon(rule.category, 'w-4 h-4')}
                    </div>
                    <div className="min-w-0">
                      <div
                        className="text-sm font-semibold truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {rule.displayName}
                      </div>
                      <div
                        className="text-xs truncate mt-0.5"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span className="capitalize">{rule.cadence}</span> ·{' '}
                        {rule.isFixedBill
                          ? 'Fixed Bill'
                          : rule.type === 'income'
                            ? 'Payroll / Deposit'
                            : 'Regular Spot'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className="font-mono tabular-nums text-sm font-semibold"
                      style={{
                        color: rule.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                      }}
                    >
                      {formatCurrency(rule.expectedAmount, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      aria-label={`Delete rule ${rule.displayName}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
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
                    <th className="py-3 px-4 font-semibold">Merchant</th>
                    <th className="py-3 px-4 font-semibold">Statement Pattern</th>
                    <th className="py-3 px-4 font-semibold">Category</th>
                    <th className="py-3 px-4 font-semibold">Cadence</th>
                    <th className="py-3 px-4 font-semibold text-right">Typical Amount</th>
                    <th className="py-3 px-4 font-semibold text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {filteredRules.map((rule) => (
                    <tr
                      key={rule.id}
                      className="transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-3 px-4 font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {rule.displayName}
                        <span
                          className="text-xs font-normal ml-2"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          ·{' '}
                          {rule.isFixedBill
                            ? 'Fixed Bill'
                            : rule.type === 'income'
                              ? 'Payroll / Deposit'
                              : 'Frequent Spot'}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 font-mono text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {rule.merchantPattern}
                      </td>
                      <td className="py-3 px-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <span className="inline-flex items-center gap-2">
                          {getCategoryIcon(rule.category, 'w-3.5 h-3.5')}
                          {rule.category}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-xs capitalize"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {rule.cadence}
                      </td>
                      <td
                        className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold"
                        style={{
                          color: rule.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                        }}
                      >
                        {formatCurrency(rule.expectedAmount, currency)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteRule(rule.id)}
                          aria-label={`Delete rule ${rule.displayName}`}
                          className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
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
    </div>
  );
};

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Banknote, Check, CreditCard, Landmark, X } from 'lucide-react';
import { ALL_CATEGORY_NAMES } from '../lib/categories';
import { BudgetTransaction, PaymentMethod, TransactionType } from '../types/budget';

interface CashExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultMonth: string;
  editingTx: BudgetTransaction | null;
  onSave: (payload: {
    id?: string;
    date: string;
    merchant: string;
    amount: number;
    type: TransactionType;
    category: string;
    paymentMethod: PaymentMethod;
    isRecurring: boolean;
    notes: string;
  }) => Promise<void>;
}

export const CashExpenseModal: React.FC<CashExpenseModalProps> = ({
  isOpen,
  onClose,
  defaultMonth,
  editingTx,
  onSave,
}) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const initialDate =
    editingTx?.date || (todayStr.startsWith(defaultMonth) ? todayStr : `${defaultMonth}-01`);

  const [merchant, setMerchant] = useState(editingTx?.merchant || '');
  const [amount, setAmount] = useState(editingTx ? String(editingTx.amount) : '');
  const [category, setCategory] = useState(editingTx?.category || 'Dining & Restaurants');
  const [date, setDate] = useState(initialDate);
  const [type, setType] = useState<TransactionType>(editingTx?.type || 'expense');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    editingTx?.paymentMethod || 'cash'
  );
  const [isRecurring, setIsRecurring] = useState(editingTx?.isRecurring || false);
  const [notes, setNotes] = useState(editingTx?.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number(amount);
    if (!merchant.trim()) {
      setError('Please enter a name or merchant.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid positive dollar amount.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Please select a valid date.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        id: editingTx?.id,
        date,
        merchant: merchant.trim(),
        amount: Math.round(parsedAmount * 100) / 100,
        type,
        category,
        paymentMethod,
        isRecurring,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSaving(false);
    }
  };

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
            className="border w-full sm:max-w-md rounded-t-[24px] sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cash-modal-title"
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <span
                className="w-10 h-1 rounded-full"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
            </div>

            <div
              className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b shrink-0"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2
                  id="cash-modal-title"
                  className="text-base font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {editingTx ? 'Edit Transaction' : 'Log Cash Entry'}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Syncs live for both Justin and Gloria
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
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

              {/* Segmented Expense vs Income Switch */}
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
                  className="min-h-[40px] text-sm font-semibold rounded-lg transition-all"
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('income');
                    if (category !== 'Income & Paychecks') {
                      setCategory('Income & Paychecks');
                    }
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
                  className="min-h-[40px] text-sm font-semibold rounded-lg transition-all"
                >
                  Income
                </button>
              </div>

              {/* Prominent Amount & Date Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="tx-amount"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Amount
                  </label>
                  <div className="relative">
                    <span
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base font-medium pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      $
                    </span>
                    <input
                      id="tx-amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="jg-input pl-8 font-mono tabular-nums font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="tx-date"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Date
                  </label>
                  <input
                    id="tx-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="jg-input font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="tx-merchant"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Merchant or Payee
                </label>
                <input
                  id="tx-merchant"
                  type="text"
                  required
                  maxLength={120}
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="e.g., Farmers Market, Babysitter, Haircut"
                  className="jg-input"
                />
              </div>

              <div>
                <label
                  htmlFor="tx-category"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Category
                </label>
                <select
                  id="tx-category"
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

              <div>
                <span
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Payment Method
                </span>
                <div
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(
                    [
                      { id: 'cash', label: 'Cash', icon: <Banknote className="w-4 h-4" /> },
                      { id: 'card', label: 'Card', icon: <CreditCard className="w-4 h-4" /> },
                      { id: 'bank', label: 'Bank', icon: <Landmark className="w-4 h-4" /> },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      style={
                        paymentMethod === m.id
                          ? {
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--accent-text)',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                            }
                          : { color: 'var(--text-secondary)' }
                      }
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-all"
                    >
                      {m.icon}
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="tx-notes"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Note <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(optional)</span>
                </label>
                <input
                  id="tx-notes"
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional note for your partner"
                  className="jg-input"
                />
              </div>

              <label
                className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border cursor-pointer select-none min-h-[48px]"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    Recurring expense or regular spot
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Flags this entry in recurring tracking
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="w-5 h-5 rounded accent-[var(--accent)] shrink-0"
                />
              </label>

              <div
                className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-4 border-t pb-[max(0.25rem,env(safe-area-inset-bottom))]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <button type="button" onClick={onClose} className="jg-btn-secondary w-full sm:w-auto">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="jg-btn-primary w-full sm:w-auto">
                  <Check className="w-4 h-4" />
                  {saving ? 'Saving...' : editingTx ? 'Save Changes' : 'Add Entry'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

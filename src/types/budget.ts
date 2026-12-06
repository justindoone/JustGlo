export type CurrencyCode = 'USD' | 'CAD' | 'EUR' | 'GBP' | 'AUD';
export type TransactionType = 'expense' | 'income';
export type PaymentMethod = 'bank' | 'card' | 'cash';
export type RuleCadence = 'monthly' | 'biweekly' | 'weekly' | 'frequent';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  activeHouseholdId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Household {
  id: string;
  name: string;
  ownerId: string;
  memberUids: string[];
  memberEmails: string[];
  targetStartMonth: string; // YYYY-MM
  currency: CurrencyCode;
  iconDataUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BudgetTransaction {
  id: string;
  householdId: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  merchant: string;
  rawDescription: string;
  amount: number;
  type: TransactionType;
  category: string;
  paymentMethod: PaymentMethod;
  isRecurring: boolean;
  notes: string;
  statementId: string;
  addedByUid: string;
  addedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BudgetCategory {
  id: string;
  householdId: string;
  category: string;
  monthlyLimit: number;
  alertThresholdPct: number;
  colorToken: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecurringRule {
  id: string;
  householdId: string;
  merchantPattern: string;
  displayName: string;
  category: string;
  type: TransactionType;
  expectedAmount: number;
  cadence: RuleCadence;
  isFixedBill: boolean;
  autoDetected: boolean;
  lastSeenDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StatementUpload {
  id: string;
  householdId: string;
  fileName: string;
  accountLabel: string;
  periodLabel: string;
  isBaseline: boolean;
  transactionCount: number;
  totalIncome: number;
  totalExpenses: number;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParsedStatementCandidate {
  tempId: string;
  selected: boolean;
  date: string;
  merchant: string;
  rawDescription: string;
  amount: number;
  type: TransactionType;
  category: string;
  paymentMethod: 'bank' | 'card';
  isRecurring: boolean;
  cadence: RuleCadence | 'one_time';
}

export interface SuggestedRuleCandidate {
  tempId: string;
  selected: boolean;
  merchantPattern: string;
  displayName: string;
  category: string;
  type: TransactionType;
  expectedAmount: number;
  cadence: RuleCadence;
  isFixedBill: boolean;
}

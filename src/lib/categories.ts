export interface DefaultCategorySpec {
  id: string;
  category: string;
  defaultLimit: number;
  colorToken: string;
  description: string;
  isNonOperating?: boolean;
}

export const DEFAULT_CATEGORIES: DefaultCategorySpec[] = [
  {
    id: 'housing_utilities',
    category: 'Housing & Utilities',
    defaultLimit: 1200,
    colorToken: 'slate',
    description: 'Property tax, City of Toronto, Carma utilities, internet',
  },
  {
    id: 'groceries',
    category: 'Groceries',
    defaultLimit: 750,
    colorToken: 'emerald',
    description: 'Costco Wholesale, Wellesley Fruit, Fresh Picked, T&T, Foody World',
  },
  {
    id: 'dining_restaurants',
    category: 'Dining & Restaurants',
    defaultLimit: 450,
    colorToken: 'amber',
    description: 'Restaurants, cafes, bubble tea, takeout, bakeries',
  },
  {
    id: 'transportation_fuel',
    category: 'Transportation & Fuel',
    defaultLimit: 450,
    colorToken: 'sky',
    description: 'Intact auto insurance, auto service, parking, transit, fuel',
  },
  {
    id: 'healthcare_pharmacy',
    category: 'Healthcare & Pharmacy',
    defaultLimit: 200,
    colorToken: 'rose',
    description: 'Copays, prescriptions, dental, vision',
  },
  {
    id: 'subscriptions_media',
    category: 'Subscriptions & Media',
    defaultLimit: 120,
    colorToken: 'indigo',
    description: 'Audible, Kindle, Google Cloud, streaming, music',
  },
  {
    id: 'shopping_household',
    category: 'Shopping & Household',
    defaultLimit: 450,
    colorToken: 'teal',
    description: 'Amazon, Affirm installments, home supplies, lessons',
  },
  {
    id: 'personal_care',
    category: 'Personal Care & Wellness',
    defaultLimit: 500,
    colorToken: 'violet',
    description: 'ATM cash, e-Transfers to individuals, personal spending',
  },
  {
    id: 'travel_entertainment',
    category: 'Travel & Entertainment',
    defaultLimit: 500,
    colorToken: 'cyan',
    description: 'Flights (Cathay Pacific), Turo, hotels, events',
  },
  {
    id: 'income_paychecks',
    category: 'Income & Paychecks',
    defaultLimit: 0,
    colorToken: 'emerald',
    description: 'Payroll deposits, tax refunds, insurance reimbursements',
    isNonOperating: true,
  },
  {
    id: 'savings_transfers',
    category: 'Savings & Transfers',
    defaultLimit: 0,
    colorToken: 'slate',
    description: 'Credit card payments, TFSA, Wealthsimple, partner transfers',
    isNonOperating: true,
  },
];

export const CATEGORY_COLOR_HEX: Record<string, string> = {
  slate: '#64748b',
  emerald: '#0f766e',
  amber: '#d97706',
  sky: '#0284c7',
  rose: '#e11d48',
  indigo: '#4f46e5',
  teal: '#0d9488',
  violet: '#7c3aed',
  cyan: '#0891b2',
};

export const EXPENSE_CATEGORIES = DEFAULT_CATEGORIES.filter((c) => !c.isNonOperating).map((c) => c.category);
export const ALL_CATEGORY_NAMES = DEFAULT_CATEGORIES.map((c) => c.category);

export function formatCurrency(amount: number, currency = 'CAD'): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatCompactCurrency(amount: number, currency = 'CAD'): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (!y || !m) return monthStr;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function getCurrentCalendarMonth(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthOptions(txMonths: string[] = []): string[] {
  const currentMonth = getCurrentCalendarMonth();
  const nextMonth = getAdjacentMonth(currentMonth, 1);
  const baseMonths = [
    '2026-09',
    '2026-10',
    '2026-11',
    '2026-12',
    '2027-01',
    '2027-02',
    '2027-03',
    '2027-04',
    '2027-05',
    '2027-06',
    '2027-07',
    '2027-08',
    '2027-09',
    '2027-10',
    '2027-11',
    '2027-12',
  ];
  const merged = new Set([
    ...txMonths.filter((m) => /^\d{4}-\d{2}$/.test(m)),
    ...baseMonths,
    currentMonth,
    nextMonth,
  ]);
  return Array.from(merged).sort();
}

export type IncomeKind = 'payroll' | 'reimbursement';

export function classifyIncomeKind(merchant: string, rawDescription = ''): IncomeKind {
  const hay = `${merchant} ${rawDescription}`.toUpperCase();
  if (
    hay.includes('PAYROLL') ||
    hay.includes('SALARY') ||
    hay.includes('DIRECT DEPOSIT') ||
    hay.includes('EI CANADA') ||
    hay.includes('THE CMI GROUP') ||
    /\bCMI\b/.test(hay)
  ) {
    return 'payroll';
  }
  return 'reimbursement';
}

export function getAdjacentMonth(monthStr: string, offset: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (!y || !m) return monthStr;
  const d = new Date(y, m - 1 + offset, 1);
  const nextY = d.getFullYear();
  const nextM = String(d.getMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

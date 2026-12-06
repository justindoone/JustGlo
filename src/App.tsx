import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Plus,
  RefreshCw,
  Repeat,
  Settings,
  Upload,
  Wallet,
} from 'lucide-react';
import { CashExpenseModal } from './components/CashExpenseModal';
import {
  CategoryBreakdownItem,
  CategorySpendingBreakdown,
  MonthlyCashFlowChart,
  MonthlyTrendPoint,
} from './components/MonthlyCharts';
import { HouseholdView } from './components/HouseholdView';
import { MonthlySummaryView } from './components/MonthlySummaryView';
import { RecurringRulesView } from './components/RecurringRulesView';
import { RollingNumber } from './components/RollingNumber';
import { StatementUploadModal } from './components/StatementUploadModal';
import {
  TransactionsFilterPreset,
  TransactionsView,
} from './components/TransactionsView';
import {
  classifyIncomeKind,
  DEFAULT_CATEGORIES,
  formatCurrency,
  formatMonthLabel,
  getAdjacentMonth,
  getCurrentCalendarMonth,
  getMonthOptions,
} from './lib/categories';
import { BrandLogoMark, getCategoryIcon, getMethodIcon } from './lib/categoryIcons';
import { cropAndCompressFaceIcon, updateBrowserFavicon } from './lib/imageUtils';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  addTransaction,
  createHousehold,
  deleteRecurringRule,
  deleteStatementAndTransactions,
  deleteTransaction,
  ensureUserProfile,
  findOrJoinHousehold,
  importStatementBatch,
  markStatementNoActivity,
  updateHouseholdIcon,
  updateHouseholdSettings,
  updateTransaction,
  upsertRecurringRule,
} from './lib/firestoreService';
import {
  PROVIDED_AMEX_BATCHES,
  PROVIDED_AMEX_RULES,
  PROVIDED_BASELINE_RULES,
  PROVIDED_BASELINE_TRANSACTIONS,
  PROVIDED_RBC_RECENT_BATCHES,
  PROVIDED_RBC_RECENT_RULES,
} from './lib/providedStatements';
import { getMonthAccountStatuses } from './lib/statementCoverage';
import {
  BudgetCategory,
  BudgetTransaction,
  CurrencyCode,
  Household,
  PaymentMethod,
  RecurringRule,
  RuleCadence,
  StatementUpload,
  TransactionType,
} from './types/budget';

type NavTab = 'overview' | 'monthly' | 'transactions' | 'recurring' | 'household';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [loadingHousehold, setLoadingHousehold] = useState(false);
  const [household, setHousehold] = useState<Household | null>(null);

  // Household onboarding form state
  const [setupName, setSetupName] = useState('Justin & Gloria');
  const [setupPartnerEmail, setSetupPartnerEmail] = useState('');
  const [setupStartMonth, setSetupStartMonth] = useState('2027-01');
  const [setupCurrency, setSetupCurrency] = useState<CurrencyCode>('CAD');
  const [creatingHousehold, setCreatingHousehold] = useState(false);

  // Synced Firestore collections
  const [transactions, setTransactions] = useState<BudgetTransaction[]>([]);
  const [budgets, setBudgets] = useState<BudgetCategory[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [statements, setStatements] = useState<StatementUpload[]>([]);

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentCalendarMonth());
  const [includeReimbursements, setIncludeReimbursements] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('justglo_theme') === 'light') {
      return 'light';
    }
    return 'dark';
  });
  const [showAllMissing, setShowAllMissing] = useState(false);
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<BudgetTransaction | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadPreset, setUploadPreset] = useState<{
    label?: string;
    type?: 'bank' | 'card';
  }>({});
  const [markingNoActivityKey, setMarkingNoActivityKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [importingStarter, setImportingStarter] = useState(false);
  const [txFilterPreset, setTxFilterPreset] = useState<TransactionsFilterPreset | null>(null);
  const [snapshotsReady, setSnapshotsReady] = useState({ tx: false, stmts: false, rules: false });
  const amexAutoSyncStartedRef = useRef<string | null>(null);
  const rbcNovDecAutoSyncStartedRef = useRef<string | null>(null);
  const hasManualMonthChangeRef = useRef(false);
  const initialMonthResolvedForHouseholdRef = useRef<string | null>(null);
  const sidebarIconInputRef = useRef<HTMLInputElement | null>(null);

  const applyTheme = (next: 'light' | 'dark') => {
    setTheme(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('justglo_theme', next);
    }
  };

  const selectMonthManually = (month: string) => {
    hasManualMonthChangeRef.current = true;
    setSelectedMonth(month);
  };

  const openUploaderForAccount = (label?: string, type?: 'bank' | 'card') => {
    setUploadPreset({ label, type });
    setUploadModalOpen(true);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  // 1. Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setLoadingHousehold(true);
        try {
          await ensureUserProfile(nextUser);
          const hh = await findOrJoinHousehold(nextUser);
          setHousehold(hh);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to load household.');
        } finally {
          setLoadingHousehold(false);
        }
      } else {
        setHousehold(null);
        setTransactions([]);
        setBudgets([]);
        setRecurringRules([]);
        setStatements([]);
      }
    });
    return unsub;
  }, []);

  // 2. Real-time household listeners (gated on authReady + user + household.id)
  const householdId = household?.id || '';
  useEffect(() => {
    setSnapshotsReady({ tx: false, stmts: false, rules: false });
    if (!authReady || !user || !householdId) return;

    const hhPath = `households/${householdId}`;
    const unsubHh = onSnapshot(
      doc(db, 'households', householdId),
      (snap) => {
        if (snap.exists()) {
          setHousehold({ id: snap.id, ...(snap.data() as Omit<Household, 'id'>) });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, hhPath)
    );

    const txPath = `households/${householdId}/transactions`;
    const txQuery = query(
      collection(db, 'households', householdId, 'transactions'),
      orderBy('date', 'desc'),
      limit(5000)
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BudgetTransaction, 'id'>) }))
        );
        setSnapshotsReady((prev) => (prev.tx ? prev : { ...prev, tx: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, txPath)
    );

    const budgetsPath = `households/${householdId}/budgets`;
    const budgetsQuery = query(collection(db, 'households', householdId, 'budgets'), limit(30));
    const unsubBudgets = onSnapshot(
      budgetsQuery,
      (snap) => {
        setBudgets(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BudgetCategory, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, budgetsPath)
    );

    const rulesPath = `households/${householdId}/recurringRules`;
    const rulesQuery = query(collection(db, 'households', householdId, 'recurringRules'), limit(200));
    const unsubRules = onSnapshot(
      rulesQuery,
      (snap) => {
        setRecurringRules(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecurringRule, 'id'>) }))
        );
        setSnapshotsReady((prev) => (prev.rules ? prev : { ...prev, rules: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, rulesPath)
    );

    const stmtsPath = `households/${householdId}/statements`;
    const stmtsQuery = query(
      collection(db, 'households', householdId, 'statements'),
      orderBy('createdAt', 'desc'),
      limit(250)
    );
    const unsubStmts = onSnapshot(
      stmtsQuery,
      (snap) => {
        setStatements(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StatementUpload, 'id'>) }))
        );
        setSnapshotsReady((prev) => (prev.stmts ? prev : { ...prev, stmts: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, stmtsPath)
    );

    return () => {
      unsubHh();
      unsubTx();
      unsubBudgets();
      unsubRules();
      unsubStmts();
    };
  }, [authReady, user, householdId]);

  const syncProvidedAmexBatches = async (opts?: { force?: boolean; silentIfNone?: boolean }) => {
    if (!user || !household) return 0;
    const missingBatches = PROVIDED_AMEX_BATCHES.filter(
      (b) => !statements.some((s) => s.fileName === b.fileName)
    );
    if (missingBatches.length === 0) return 0;

    // Count existing Firestore transactions so duplicate-prevention preserves legitimate same-day repeats
    const existingCounts = new Map<string, number>();
    for (const tx of transactions) {
      const key = `${tx.date}|${tx.amount.toFixed(2)}|${tx.type}|${tx.merchant.slice(0, 8).toLowerCase()}`;
      existingCounts.set(key, (existingCounts.get(key) || 0) + 1);
    }

    let importedTotal = 0;
    let combinedRules = [...recurringRules];
    for (let i = 0; i < missingBatches.length; i += 1) {
      const batch = missingBatches[i];
      const filteredTxs = batch.transactions.filter((tx) => {
        if (opts?.force) return true;
        const key = `${tx.date}|${tx.amount.toFixed(2)}|${tx.type}|${tx.merchant.slice(0, 8).toLowerCase()}`;
        const count = existingCounts.get(key) || 0;
        if (count > 0) {
          existingCounts.set(key, count - 1);
          return false;
        }
        return true;
      });
      const result = await importStatementBatch({
        householdId: household.id,
        user,
        fileName: batch.fileName,
        accountLabel: batch.accountLabel,
        periodLabel: batch.periodLabel,
        isBaseline: batch.isBaseline,
        transactions: filteredTxs,
        rules: i === 0 ? PROVIDED_AMEX_RULES : [],
        existingRules: combinedRules,
      });
      importedTotal += result.savedCount;
      if (i === 0 && result.newRulesCount > 0) {
        combinedRules = [
          ...combinedRules,
          ...PROVIDED_AMEX_RULES.map((r) => ({
            id: r.tempId,
            householdId: household.id,
            merchantPattern: r.merchantPattern,
            displayName: r.displayName,
            category: r.category,
            type: r.type,
            expectedAmount: r.expectedAmount,
            cadence: r.cadence,
            isFixedBill: r.isFixedBill,
            autoDetected: true,
            lastSeenDate: '2026-11-16',
          })),
        ];
      }
    }

    if (importedTotal > 0 || !opts?.silentIfNone) {
      showToast(
        `Synced ${missingBatches.length} Amex statements (${importedTotal} transactions for Cobalt ...006 & Aeroplan Reserve ...009).`
      );
    }
    return importedTotal;
  };

  // Automatically sync provided Sep-Nov 2026 Amex statements once per household
  useEffect(() => {
    if (!authReady || !user || !householdId) return;
    if (!snapshotsReady.tx || !snapshotsReady.stmts || !snapshotsReady.rules) return;
    if (amexAutoSyncStartedRef.current === householdId) return;

    const storageKey = `justglo_provided_amex_v1_${householdId}`;
    const alreadySyncedLocally =
      typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === '1';
    const allBatchesInFirestore = PROVIDED_AMEX_BATCHES.every((b) =>
      statements.some((s) => s.fileName === b.fileName)
    );

    if (allBatchesInFirestore) {
      if (typeof window !== 'undefined') window.localStorage.setItem(storageKey, '1');
      amexAutoSyncStartedRef.current = householdId;
      return;
    }

    if (alreadySyncedLocally) {
      amexAutoSyncStartedRef.current = householdId;
      return;
    }

    amexAutoSyncStartedRef.current = householdId;
    void syncProvidedAmexBatches({ silentIfNone: true })
      .then(() => {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(storageKey, '1');
        }
      })
      .catch(() => {
        amexAutoSyncStartedRef.current = null;
      });
  });

  const syncProvidedRbcRecentBatches = async (opts?: { force?: boolean; silentIfNone?: boolean }) => {
    if (!user || !household) return 0;
    const missingBatches = PROVIDED_RBC_RECENT_BATCHES.filter(
      (b) => !statements.some((s) => s.fileName === b.fileName)
    );
    if (missingBatches.length === 0) return 0;

    const existingCounts = new Map<string, number>();
    for (const tx of transactions) {
      const key = `${tx.date}|${tx.amount.toFixed(2)}|${tx.type}|${tx.merchant.slice(0, 8).toLowerCase()}`;
      existingCounts.set(key, (existingCounts.get(key) || 0) + 1);
    }

    let importedTotal = 0;
    let combinedRules = [...recurringRules];
    for (let i = 0; i < missingBatches.length; i += 1) {
      const batch = missingBatches[i];
      const filteredTxs = batch.transactions.filter((tx) => {
        if (opts?.force) return true;
        const key = `${tx.date}|${tx.amount.toFixed(2)}|${tx.type}|${tx.merchant.slice(0, 8).toLowerCase()}`;
        const count = existingCounts.get(key) || 0;
        if (count > 0) {
          existingCounts.set(key, count - 1);
          return false;
        }
        return true;
      });
      const result = await importStatementBatch({
        householdId: household.id,
        user,
        fileName: batch.fileName,
        accountLabel: batch.accountLabel,
        periodLabel: batch.periodLabel,
        isBaseline: batch.isBaseline,
        transactions: filteredTxs,
        rules: i === 0 ? PROVIDED_RBC_RECENT_RULES : [],
        existingRules: combinedRules,
      });
      importedTotal += result.savedCount;
      if (i === 0 && result.newRulesCount > 0) {
        combinedRules = [
          ...combinedRules,
          ...PROVIDED_RBC_RECENT_RULES.map((r) => ({
            id: r.tempId,
            householdId: household.id,
            merchantPattern: r.merchantPattern,
            displayName: r.displayName,
            category: r.category,
            type: r.type,
            expectedAmount: r.expectedAmount,
            cadence: r.cadence,
            isFixedBill: r.isFixedBill,
            autoDetected: true,
            lastSeenDate: '2026-11-30',
          })),
        ];
      }
    }

    if (importedTotal > 0 || !opts?.silentIfNone) {
      showToast(
        `Added ${importedTotal} RBC VIP Chequing (9350) entries for Nov–Dec 2026 (including CMI paychecks).`
      );
    }
    return importedTotal;
  };

  // Automatically sync provided Nov 6 – Dec 1, 2026 RBC VIP Chequing entries once per household
  useEffect(() => {
    if (!authReady || !user || !householdId) return;
    if (!snapshotsReady.tx || !snapshotsReady.stmts || !snapshotsReady.rules) return;
    if (rbcNovDecAutoSyncStartedRef.current === householdId) return;

    const storageKey = `justglo_provided_rbc_nov_dec_v1_${householdId}`;
    const alreadySyncedLocally =
      typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === '1';
    const allBatchesInFirestore = PROVIDED_RBC_RECENT_BATCHES.every((b) =>
      statements.some((s) => s.fileName === b.fileName)
    );

    if (allBatchesInFirestore) {
      if (typeof window !== 'undefined') window.localStorage.setItem(storageKey, '1');
      rbcNovDecAutoSyncStartedRef.current = householdId;
      return;
    }

    if (alreadySyncedLocally) {
      rbcNovDecAutoSyncStartedRef.current = householdId;
      return;
    }

    rbcNovDecAutoSyncStartedRef.current = householdId;
    void syncProvidedRbcRecentBatches({ silentIfNone: true })
      .then(() => {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(storageKey, '1');
        }
      })
      .catch(() => {
        rbcNovDecAutoSyncStartedRef.current = null;
      });
  });

  useEffect(() => {
    if (!householdId) {
      hasManualMonthChangeRef.current = false;
      initialMonthResolvedForHouseholdRef.current = null;
      return;
    }
    if (!snapshotsReady.tx) return;
    if (initialMonthResolvedForHouseholdRef.current === householdId) return;
    initialMonthResolvedForHouseholdRef.current = householdId;
    if (hasManualMonthChangeRef.current) return;

    const calMonth = getCurrentCalendarMonth();
    const validMonths = Array.from(
      new Set(transactions.map((t) => t.month).filter((m) => /^\d{4}-\d{2}$/.test(m)))
    ).sort();
    if (validMonths.length === 0 || validMonths.includes(calMonth)) {
      setSelectedMonth(calMonth);
      return;
    }
    const pastOrCurrent = validMonths.filter((m) => m <= calMonth);
    const bestDefault =
      pastOrCurrent.length > 0
        ? pastOrCurrent[pastOrCurrent.length - 1]
        : validMonths[validMonths.length - 1];
    if (bestDefault) {
      setSelectedMonth(bestDefault);
    }
  }, [householdId, snapshotsReady.tx, transactions]);

  useEffect(() => {
    updateBrowserFavicon(household?.iconDataUrl);
  }, [household?.iconDataUrl]);

  const availableMonths = useMemo(() => {
    const txMonths = transactions.map((t) => t.month);
    return getMonthOptions(txMonths);
  }, [transactions]);

  const currency = household?.currency || 'CAD';

  // Monthly aggregates for selectedMonth
  const monthTxs = useMemo(
    () => transactions.filter((t) => t.month === selectedMonth),
    [transactions, selectedMonth]
  );

  const monthIncomeTxs = useMemo(
    () =>
      monthTxs.filter(
        (t) => t.type === 'income' && t.category !== 'Savings & Transfers'
      ),
    [monthTxs]
  );

  const monthlyGrossIncome = useMemo(
    () => monthIncomeTxs.reduce((acc, t) => acc + t.amount, 0),
    [monthIncomeTxs]
  );

  const monthPayrollTxs = useMemo(
    () =>
      monthIncomeTxs.filter(
        (t) => classifyIncomeKind(t.merchant, t.rawDescription) === 'payroll'
      ),
    [monthIncomeTxs]
  );

  const monthlyPayrollIncome = useMemo(
    () => monthPayrollTxs.reduce((acc, t) => acc + t.amount, 0),
    [monthPayrollTxs]
  );

  const monthlyReimbursementIncome = Math.max(0, monthlyGrossIncome - monthlyPayrollIncome);
  const monthlyIncome = includeReimbursements ? monthlyGrossIncome : monthlyPayrollIncome;

  const topIncomeSource = useMemo(() => {
    const sourceList = includeReimbursements
      ? monthIncomeTxs
      : monthPayrollTxs.length > 0
        ? monthPayrollTxs
        : monthIncomeTxs;
    if (sourceList.length === 0) return null;
    const byMerchant = new Map<string, number>();
    for (const tx of sourceList) {
      byMerchant.set(tx.merchant, (byMerchant.get(tx.merchant) || 0) + tx.amount);
    }
    const sorted = Array.from(byMerchant.entries()).sort((a, b) => b[1] - a[1]);
    return { merchant: sorted[0][0], amount: sorted[0][1] };
  }, [includeReimbursements, monthIncomeTxs, monthPayrollTxs]);

  const monthlyExpenses = useMemo(
    () =>
      monthTxs
        .filter((t) => t.type === 'expense' && t.category !== 'Savings & Transfers')
        .reduce((acc, t) => acc + t.amount, 0),
    [monthTxs]
  );

  const monthlyCashSpend = useMemo(
    () =>
      monthTxs
        .filter(
          (t) =>
            t.type === 'expense' &&
            t.paymentMethod === 'cash' &&
            t.category !== 'Savings & Transfers'
        )
        .reduce((acc, t) => acc + t.amount, 0),
    [monthTxs]
  );

  const monthlyNet = monthlyIncome - monthlyExpenses;
  const monthlyGrossNet = monthlyGrossIncome - monthlyExpenses;
  const savingsRatePct =
    monthlyIncome > 0 ? Math.round(((monthlyIncome - monthlyExpenses) / monthlyIncome) * 100) : 0;

  const prevMonthStr = getAdjacentMonth(selectedMonth, -1);
  const prevMonthSummary = useMemo(() => {
    const prevTxs = transactions.filter((t) => t.month === prevMonthStr);
    if (prevTxs.length === 0) return null;
    const inc = prevTxs
      .filter((t) => {
        if (t.type !== 'income' || t.category === 'Savings & Transfers') return false;
        if (includeReimbursements) return true;
        return classifyIncomeKind(t.merchant, t.rawDescription) === 'payroll';
      })
      .reduce((acc, t) => acc + t.amount, 0);
    const exp = prevTxs
      .filter((t) => t.type === 'expense' && t.category !== 'Savings & Transfers')
      .reduce((acc, t) => acc + t.amount, 0);
    return { net: inc - exp, label: formatMonthLabel(prevMonthStr) };
  }, [transactions, prevMonthStr, includeReimbursements]);

  const monthAccountStatuses = useMemo(
    () =>
      getMonthAccountStatuses({
        month: selectedMonth,
        transactions,
        statements,
        currency,
      }),
    [selectedMonth, transactions, statements, currency]
  );

  const currentCalendarMonth = getCurrentCalendarMonth();
  const shouldCheckCoverage =
    transactions.length > 0 &&
    (selectedMonth <= currentCalendarMonth || monthTxs.length > 0);
  const missingAccounts = shouldCheckCoverage
    ? monthAccountStatuses.filter((s) => s.status === 'missing')
    : [];
  const coveredAccountCount = monthAccountStatuses.length - missingAccounts.length;

  const openLedgerFiltered = (opts: {
    month?: string;
    type?: 'all' | TransactionType;
    category?: string;
  }) => {
    if (opts.month) selectMonthManually(opts.month);
    setTxFilterPreset({
      type: opts.type ?? 'all',
      category: opts.category ?? 'all',
      key: Date.now(),
    });
    setActiveTab('transactions');
  };

  // Category breakdown for selectedMonth
  const categoryBreakdown: CategoryBreakdownItem[] = useMemo(() => {
    const operatingDefaults = DEFAULT_CATEGORIES.filter((c) => !c.isNonOperating);
    const budgetByCat = new Map(budgets.map((b) => [b.category, b]));

    return operatingDefaults
      .map((spec) => {
        const b = budgetByCat.get(spec.category);
        const catTxs = monthTxs.filter(
          (t) => t.type === 'expense' && t.category === spec.category
        );
        const spent = catTxs.reduce((acc, t) => acc + t.amount, 0);
        return {
          category: spec.category,
          spent: Math.round(spent * 100) / 100,
          limit: b ? b.monthlyLimit : spec.defaultLimit,
          alertThresholdPct: b ? b.alertThresholdPct : 85,
          colorToken: b ? b.colorToken : spec.colorToken,
          txCount: catTxs.length,
        };
      })
      .sort((a, b) => b.spent - a.spent);
  }, [budgets, monthTxs]);

  // Trend window showing months with data (plus selectedMonth), up to 8 months
  const trendData: MonthlyTrendPoint[] = useMemo(() => {
    const monthsWithData = Array.from(new Set(transactions.map((t) => t.month))).sort();
    let windowMonths: string[] = [];

    if (monthsWithData.length > 0) {
      const targetSet = new Set(monthsWithData);
      if (selectedMonth) targetSet.add(selectedMonth);
      const sorted = Array.from(targetSet).sort();
      const idx = sorted.indexOf(selectedMonth);
      const maxWindow = 8;
      const start = Math.max(0, Math.min(idx - 5, sorted.length - maxWindow));
      windowMonths = sorted.slice(start, start + maxWindow);
    } else {
      windowMonths = [-3, -2, -1, 0].map((offset) =>
        getAdjacentMonth(currentCalendarMonth, offset)
      );
    }

    return windowMonths.map((m) => {
      const mTxs = transactions.filter((t) => t.month === m);
      const mIncomeTxs = mTxs.filter(
        (t) => t.type === 'income' && t.category !== 'Savings & Transfers'
      );
      const totalIncome = mIncomeTxs.reduce((acc, t) => acc + t.amount, 0);
      const payrollIncome = mIncomeTxs
        .filter((t) => classifyIncomeKind(t.merchant, t.rawDescription) === 'payroll')
        .reduce((acc, t) => acc + t.amount, 0);
      const reimbursementIncome = Math.max(0, totalIncome - payrollIncome);
      const income = includeReimbursements ? totalIncome : payrollIncome;
      const expenses = mTxs
        .filter((t) => t.type === 'expense' && t.category !== 'Savings & Transfers')
        .reduce((acc, t) => acc + t.amount, 0);
      const cashExpenses = mTxs
        .filter(
          (t) =>
            t.type === 'expense' &&
            t.paymentMethod === 'cash' &&
            t.category !== 'Savings & Transfers'
        )
        .reduce((acc, t) => acc + t.amount, 0);
      return { month: m, income, reimbursementIncome, expenses, cashExpenses };
    });
  }, [transactions, selectedMonth, includeReimbursements]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleCreateHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreatingHousehold(true);
    setAuthError(null);
    try {
      const hh = await createHousehold({
        user,
        name: setupName,
        partnerEmail: setupPartnerEmail,
        targetStartMonth: setupStartMonth,
        currency: setupCurrency,
      });
      setHousehold(hh);
      selectMonthManually(setupStartMonth);
      showToast('Shared household created and synced to the cloud.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to create household.');
    } finally {
      setCreatingHousehold(false);
    }
  };

  const handleSaveCashOrEdit = async (payload: {
    id?: string;
    date: string;
    merchant: string;
    amount: number;
    type: TransactionType;
    category: string;
    paymentMethod: PaymentMethod;
    isRecurring: boolean;
    notes: string;
  }) => {
    if (!user || !household) return;
    if (payload.id) {
      await updateTransaction({
        householdId: household.id,
        transactionId: payload.id,
        date: payload.date,
        merchant: payload.merchant,
        amount: payload.amount,
        type: payload.type,
        category: payload.category,
        paymentMethod: payload.paymentMethod,
        isRecurring: payload.isRecurring,
        notes: payload.notes,
      });
      showToast(`Updated ${payload.merchant}`);
    } else {
      await addTransaction({
        householdId: household.id,
        user,
        date: payload.date,
        merchant: payload.merchant,
        amount: payload.amount,
        type: payload.type,
        category: payload.category,
        paymentMethod: payload.paymentMethod,
        isRecurring: payload.isRecurring,
        notes: payload.notes,
      });
      selectMonthManually(payload.date.slice(0, 7));
      showToast(`Added ${payload.paymentMethod} ${payload.type}: ${payload.merchant}`);
    }
  };

  const handleConfirmStatementImport = async (payload: {
    fileName: string;
    accountLabel: string;
    periodLabel: string;
    isBaseline: boolean;
    transactions: Parameters<typeof importStatementBatch>[0]['transactions'];
    rules: Parameters<typeof importStatementBatch>[0]['rules'];
    replaceStatementIds?: string[];
  }) => {
    if (!user || !household) return { savedCount: 0, newRulesCount: 0, replacedCount: 0 };
    const result = await importStatementBatch({
      householdId: household.id,
      user,
      fileName: payload.fileName,
      accountLabel: payload.accountLabel,
      periodLabel: payload.periodLabel,
      isBaseline: payload.isBaseline,
      transactions: payload.transactions,
      rules: payload.rules,
      existingRules: recurringRules,
      replaceStatementIds: payload.replaceStatementIds,
    });
    const selectedMonths = Array.from(
      new Set(
        payload.transactions
          .filter((t) => t.selected && /^\d{4}-\d{2}/.test(t.date))
          .map((t) => t.date.slice(0, 7))
      )
    ).sort();
    const targetMonth = selectedMonths[selectedMonths.length - 1];
    if (targetMonth) {
      selectMonthManually(targetMonth);
    }
    showToast(
      result.replacedCount > 0
        ? `Overwrote previous upload and synced ${result.savedCount} transactions.`
        : `Imported ${result.savedCount} transactions and saved ${result.newRulesCount} recurring rules.`
    );
    return result;
  };

  const handleDeleteStatement = async (statementId: string) => {
    if (!household) return;
    const removedCount = await deleteStatementAndTransactions(household.id, statementId);
    showToast(
      removedCount > 0
        ? `Removed statement and ${removedCount} linked transactions.`
        : 'Removed statement entry.'
    );
  };

  const handleImportProvidedStatements = async () => {
    if (!user || !household) return;
    setImportingStarter(true);
    try {
      let savedCount = 0;
      let newRulesCount = 0;
      const hasRbcCibc = statements.some((s) =>
        s.fileName.includes('RBC & CIBC Provided Baseline')
      );
      if (!hasRbcCibc) {
        const result = await importStatementBatch({
          householdId: household.id,
          user,
          fileName: 'RBC & CIBC Provided Baseline (Dec 2025 – Nov 2026)',
          accountLabel: 'RBC VIP + Avion + CIBC Costco',
          periodLabel: '2025-12 to 2026-11',
          isBaseline: true,
          transactions: PROVIDED_BASELINE_TRANSACTIONS,
          rules: PROVIDED_BASELINE_RULES,
          existingRules: recurringRules,
        });
        savedCount += result.savedCount;
        newRulesCount += result.newRulesCount;
      }

      const amexCount = await syncProvidedAmexBatches({ force: true, silentIfNone: true });
      savedCount += amexCount;
      const rbcRecentCount = await syncProvidedRbcRecentBatches({
        force: true,
        silentIfNone: true,
      });
      savedCount += rbcRecentCount;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(`justglo_provided_amex_v1_${household.id}`, '1');
        window.localStorage.setItem(`justglo_provided_rbc_nov_dec_v1_${household.id}`, '1');
      }

      const calMonth = getCurrentCalendarMonth();
      const importedMonths = Array.from(
        new Set(
          [
            ...PROVIDED_BASELINE_TRANSACTIONS.map((t) => t.date.slice(0, 7)),
            ...PROVIDED_AMEX_BATCHES.flatMap((b) =>
              b.transactions.map((t) => t.date.slice(0, 7))
            ),
            ...PROVIDED_RBC_RECENT_BATCHES.flatMap((b) =>
              b.transactions.map((t) => t.date.slice(0, 7))
            ),
          ].filter((m) => /^\d{4}-\d{2}$/.test(m) && m <= calMonth)
        )
      ).sort();
      selectMonthManually(importedMonths[importedMonths.length - 1] || calMonth);
      showToast(
        `Loaded ${savedCount} transactions across your RBC, CIBC, and Amex statements${
          newRulesCount > 0 ? ` and learned ${newRulesCount} recurring rules` : ''
        }.`
      );
    } finally {
      setImportingStarter(false);
    }
  };

  const handleQuickIconChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !household) return;
    try {
      const compressed = await cropAndCompressFaceIcon(file);
      await updateHouseholdIcon(household.id, compressed);
      showToast('Updated household icon for you and Gloria.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update icon.');
    }
  };

  const handleMarkNoActivity = async (accountLabel: string, month: string) => {
    if (!user || !household) return;
    const key = `${accountLabel}|${month}`;
    setMarkingNoActivityKey(key);
    try {
      await markStatementNoActivity({
        householdId: household.id,
        user,
        accountLabel,
        periodLabel: month,
      });
      showToast(`Marked ${accountLabel} as no activity for ${formatMonthLabel(month)}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save confirmation.');
    } finally {
      setMarkingNoActivityKey(null);
    }
  };

  if (!authReady || loadingHousehold) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="jg-card px-6 py-5 flex items-center gap-3 text-sm font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <BrandLogoMark className="w-8 h-8 shrink-0" />
            <span>Connecting to JustGlo cloud sync...</span>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }

  // Unauthenticated Sign-In View
  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="min-h-screen flex items-center justify-center p-5 sm:p-6"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="jg-card max-w-lg w-full p-6 sm:p-8 space-y-6"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-3.5">
                <BrandLogoMark className="w-11 h-11 shrink-0" />
                <div>
                  <h1
                    className="text-2xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    JustGlo
                  </h1>
                  <p className="text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                    Justin &amp; Gloria&apos;s Shared Cash Flow
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                A calm shared ledger for Justin and Gloria with live cloud sync, automatic Excel, CSV, and PDF statement parsing, cash expense logging, and monthly cash flow tracking.
              </p>
            </div>

            <div
              className="border-t border-b py-4 space-y-3 text-xs"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                <span>Real-time cloud sync across both partners&apos; phones and computers</span>
              </div>
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                <span>Upload Excel, CSV, PDF, or screenshots to recognize bills &amp; spots</span>
              </div>
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                <span>Separate paycheck income from reimbursements automatically</span>
              </div>
            </div>

            {authError && (
              <div
                className="p-3 rounded-xl text-xs font-medium border"
                style={{
                  backgroundColor: 'var(--negative-soft)',
                  borderColor: 'var(--negative)',
                  color: 'var(--negative)',
                }}
              >
                {authError}
              </div>
            )}

            <button type="button" onClick={handleSignIn} className="jg-btn-primary w-full">
              Continue with Google
            </button>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }

  // First-time Household Setup View
  if (!household) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="min-h-screen flex items-center justify-center p-5 sm:p-6"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="jg-card max-w-lg w-full p-6 sm:p-8 space-y-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <BrandLogoMark className="w-10 h-10 shrink-0" />
                <div>
                  <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                    Set Up Your Household
                  </h1>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Signed in as {user.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="text-xs font-medium py-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                Sign out
              </button>
            </div>

            {authError && (
              <div
                className="p-3 rounded-xl text-xs font-medium border"
                style={{
                  backgroundColor: 'var(--negative-soft)',
                  borderColor: 'var(--negative)',
                  color: 'var(--negative)',
                }}
              >
                {authError}
              </div>
            )}

            <form onSubmit={handleCreateHousehold} className="space-y-4">
              <div>
                <label
                  htmlFor="setup-name"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Household Name
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  maxLength={80}
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  className="jg-input"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-partner"
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Partner&apos;s Google Email (optional)
                </label>
                <input
                  id="setup-partner"
                  type="email"
                  maxLength={160}
                  value={setupPartnerEmail}
                  onChange={(e) => setSetupPartnerEmail(e.target.value)}
                  placeholder="gloria@gmail.com"
                  className="jg-input"
                />
                <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
                  When your partner signs in with this Google account, they connect automatically.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="setup-start"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Target Start Month
                  </label>
                  <input
                    id="setup-start"
                    type="month"
                    value={setupStartMonth}
                    onChange={(e) => setSetupStartMonth(e.target.value)}
                    className="jg-input font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="setup-curr"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Currency
                  </label>
                  <select
                    id="setup-curr"
                    value={setupCurrency}
                    onChange={(e) => setSetupCurrency(e.target.value as CurrencyCode)}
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

              <button type="submit" disabled={creatingHousehold} className="jg-btn-primary w-full">
                {creatingHousehold ? 'Creating Shared Workspace...' : 'Create Shared Budget'}
              </button>
            </form>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
    mobileIcon: React.ReactNode;
  }> = [
    {
      id: 'overview',
      label: 'Overview',
      mobileLabel: 'Home',
      icon: <LayoutDashboard className="w-4 h-4" />,
      mobileIcon: <LayoutDashboard className="w-5 h-5" />,
    },
    {
      id: 'monthly',
      label: 'Monthly In & Out',
      mobileLabel: 'Monthly',
      icon: <BarChart3 className="w-4 h-4" />,
      mobileIcon: <BarChart3 className="w-5 h-5" />,
    },
    {
      id: 'transactions',
      label: 'Transactions',
      mobileLabel: 'Ledger',
      icon: <ListOrdered className="w-4 h-4" />,
      mobileIcon: <ListOrdered className="w-5 h-5" />,
    },
    {
      id: 'recurring',
      label: 'Recurring & Spots',
      mobileLabel: 'Rules',
      icon: <Repeat className="w-4 h-4" />,
      mobileIcon: <Repeat className="w-5 h-5" />,
    },
    {
      id: 'household',
      label: 'Household & Imports',
      mobileLabel: 'Accounts',
      icon: <Settings className="w-4 h-4" />,
      mobileIcon: <Settings className="w-5 h-5" />,
    },
  ];

  const tabTitles: Record<NavTab, string> = {
    overview: 'Overview',
    monthly: 'Monthly In & Out',
    transactions: 'Household Ledger',
    recurring: 'Recurring & Spots',
    household: 'Accounts & Imports',
  };

  const currentMonthIdx = availableMonths.indexOf(selectedMonth);
  const canStepPrev = currentMonthIdx > 0;
  const canStepNext = currentMonthIdx >= 0 && currentMonthIdx < availableMonths.length - 1;
  const topExpenseCategory = categoryBreakdown.find((c) => c.spent > 0) || null;
  const retentionBarRatio =
    monthlyIncome > 0
      ? Math.max(0, Math.min(100, Math.round((monthlyExpenses / monthlyIncome) * 100)))
      : 0;
  const visibleMissingAccounts = showAllMissing ? missingAccounts : missingAccounts.slice(0, 2);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="min-h-screen flex"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <input
          ref={sidebarIconInputRef}
          type="file"
          accept="image/*"
          onChange={handleQuickIconChange}
          className="hidden"
        />

        {/* Desktop Sidebar */}
        <aside
          className="hidden lg:flex lg:w-64 lg:flex-col border-r shrink-0 sticky top-0 h-screen"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="px-5 py-5 border-b flex items-center gap-3.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => sidebarIconInputRef.current?.click()}
              title="Click to upload a custom photo icon"
              aria-label="Upload custom household icon"
              className="relative group shrink-0 rounded-xl focus:outline-none"
            >
              <BrandLogoMark
                className="w-10 h-10"
                iconDataUrl={household.iconDataUrl}
                alt={`${household.name} icon`}
              />
              <span className="absolute inset-0 rounded-xl bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Camera className="w-3.5 h-3.5 text-white" />
              </span>
            </button>
            <div className="min-w-0">
              <div
                className="text-base font-bold tracking-tight whitespace-nowrap"
                style={{ color: 'var(--text-primary)' }}
              >
                JustGlo
              </div>
              <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                {household.name}
              </div>
            </div>
          </div>

          <nav className="flex-1 p-3 space-y-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const showMissingCount = item.id === 'household' && missingAccounts.length > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className="relative w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap"
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                >
                  {active && (
                    <motion.span
                      layoutId="activeNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--border-subtle)',
                      }}
                      className="absolute inset-0 rounded-xl border"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5">
                    <span style={{ color: active ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                      {item.icon}
                    </span>
                    {item.label}
                  </span>
                  {showMissingCount && (
                    <span
                      className="relative z-10 text-xs font-mono font-bold tabular-nums"
                      style={{ color: 'var(--warning)' }}
                    >
                      {missingAccounts.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div
            className="p-4 border-t space-y-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="text-xs min-w-0">
              <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {user.displayName || 'Household Member'}
              </div>
              <div className="truncate" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="jg-btn-secondary w-full"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Sticky Compact Top Bar (<= 56px on mobile) */}
          <header
            className="sticky top-0 z-30 border-b backdrop-blur-md px-3.5 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4"
            style={{
              backgroundColor:
                theme === 'light' ? 'rgba(245, 244, 239, 0.88)' : 'rgba(18, 20, 23, 0.88)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* Left: Mobile Brand + Month Control OR Desktop Title + Month Control */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className="lg:hidden shrink-0 rounded-xl focus:outline-none"
                aria-label="Go to Overview"
              >
                <BrandLogoMark
                  className="w-8 h-8"
                  iconDataUrl={household.iconDataUrl}
                  alt={`${household.name} icon`}
                />
              </button>

              <span
                className="hidden lg:inline font-semibold text-base whitespace-nowrap tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                {tabTitles[activeTab]}
              </span>

              <span className="hidden lg:inline" style={{ color: 'var(--border-strong)' }}>
                /
              </span>

              <div
                className="inline-flex items-center rounded-xl border p-0.5 shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  disabled={!canStepPrev}
                  onClick={() =>
                    canStepPrev && selectMonthManually(availableMonths[currentMonthIdx - 1])
                  }
                  aria-label="Previous month"
                  className="min-h-[34px] min-w-[30px] flex items-center justify-center rounded-lg disabled:opacity-30 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="inline-flex items-center gap-1 px-1">
                  <Calendar
                    className="w-3.5 h-3.5 hidden sm:inline"
                    style={{ color: 'var(--accent-text)' }}
                  />
                  <select
                    aria-label="Active month"
                    value={selectedMonth}
                    onChange={(e) => selectMonthManually(e.target.value)}
                    style={{ color: 'var(--text-primary)' }}
                    className="text-xs sm:text-sm font-semibold bg-transparent focus:outline-none cursor-pointer pr-0.5"
                  >
                    {availableMonths.map((m) => (
                      <option
                        key={m}
                        value={m}
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {formatMonthLabel(m)}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={!canStepNext}
                  onClick={() =>
                    canStepNext && selectMonthManually(availableMonths[currentMonthIdx + 1])
                  }
                  aria-label="Next month"
                  className="min-h-[34px] min-w-[30px] flex items-center justify-center rounded-lg disabled:opacity-30 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => window.location.reload()}
                aria-label="Reload app"
                title="Reload latest app update"
                className="hidden sm:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border transition-colors"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingTx(null);
                  setCashModalOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 sm:px-3.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <Plus className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                <span>
                  Cash <span className="hidden sm:inline">Entry</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => openUploaderForAccount()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 sm:px-4 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  Upload <span className="hidden sm:inline">Statement</span>
                </span>
              </button>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-8 pb-24 lg:pb-10 max-w-[1360px] w-full mx-auto space-y-5 sm:space-y-6">
            <AnimatePresence>
              {toast && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                  className="jg-card px-4 py-3 text-xs flex items-center justify-between gap-3"
                  style={{
                    borderColor: 'var(--accent)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                    {toast}
                  </span>
                  <button
                    type="button"
                    onClick={() => setToast(null)}
                    className="font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Dismiss
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'overview' && (
                  <div className="space-y-5 sm:space-y-6">
                    {/* Empty-state starter callout */}
                    {transactions.length === 0 && (
                      <div className="jg-card p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                        <div className="space-y-1.5 max-w-2xl">
                          <h2
                            className="text-base font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Load your baseline statements to get started
                          </h2>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            Import your RBC VIP Banking, RBC Avion Visa, CIBC Costco Mastercard, and Amex Cobalt &amp; Aeroplan Reserve statements in one tap, or upload your own files.
                          </p>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={handleImportProvidedStatements}
                            disabled={importingStarter}
                            className="jg-btn-primary"
                          >
                            <FileSpreadsheet className="w-4 h-4" />
                            {importingStarter
                              ? 'Importing Statements...'
                              : 'Import Provided Statements'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openUploaderForAccount()}
                            className="jg-btn-secondary"
                          >
                            <Upload className="w-4 h-4" />
                            Upload Excel / PDF / CSV
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Signature Unified Cash-Flow Hero Band */}
                    <section
                      className="jg-card grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x overflow-hidden"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {/* Focal Net Cash Flow Anchor */}
                      <div
                        className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <div
                            className="flex items-center justify-between gap-3 text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span>{formatMonthLabel(selectedMonth)} · Net Cash Flow</span>
                            {prevMonthSummary && (
                              <span className="tabular-nums font-mono" style={{ color: 'var(--text-muted)' }}>
                                <RollingNumber
                                  value={monthlyNet - prevMonthSummary.net}
                                  currency={currency}
                                  signed
                                  compact
                                />{' '}
                                vs {prevMonthSummary.label.split(' ')[0]}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-3xl sm:text-[40px] leading-none font-bold font-display tabular-nums tracking-tight mt-3"
                            style={{ color: monthlyNet >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                          >
                            <RollingNumber value={monthlyNet} currency={currency} signed />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div
                            className="h-2 w-full rounded-full overflow-hidden flex"
                            style={{ backgroundColor: 'var(--accent-soft)' }}
                          >
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${retentionBarRatio}%`,
                                backgroundColor: 'var(--chart-out-top)',
                              }}
                            />
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${Math.max(0, 100 - retentionBarRatio)}%`,
                                backgroundColor: 'var(--positive)',
                              }}
                            />
                          </div>
                          <div
                            className="flex items-center justify-between text-xs tabular-nums"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span>
                              {monthlyIncome > 0
                                ? `${savingsRatePct}% retained from ${
                                    includeReimbursements ? 'total In' : 'paychecks'
                                  }`
                                : 'No paycheck logged'}
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {monthTxs.length} {monthTxs.length === 1 ? 'entry' : 'entries'}
                            </span>
                          </div>
                          {!includeReimbursements && monthlyReimbursementIncome > 0 && (
                            <div
                              className="text-xs font-mono tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Incl. reimbursements:{' '}
                              <RollingNumber value={monthlyGrossNet} currency={currency} signed />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Money In Channel + Paychecks vs Reimbursements */}
                      <div
                        className="lg:col-span-4 p-5 sm:p-6 flex flex-col justify-between gap-4"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                              {includeReimbursements ? 'Money In · All Deposits' : 'Income · Paychecks'}
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => setIncludeReimbursements((v) => !v)}
                                className="text-[11px] font-semibold transition-colors underline decoration-dotted underline-offset-2"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {includeReimbursements ? 'Exclude reimb.' : 'Include reimb.'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openLedgerFiltered({ type: 'income' })}
                                className="inline-flex items-center gap-1 font-semibold transition-colors"
                                style={{ color: 'var(--accent-text)' }}
                              >
                                Inspect In
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div
                            className="text-2xl font-bold font-display tabular-nums mt-1.5"
                            style={{ color: 'var(--positive)' }}
                          >
                            <RollingNumber value={monthlyIncome} currency={currency} />
                          </div>
                        </div>

                        <div className="space-y-2.5 text-xs">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between tabular-nums">
                              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Paychecks
                              </span>
                              <span
                                className="font-mono font-semibold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                <RollingNumber value={monthlyPayrollIncome} currency={currency} />
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full rounded-full overflow-hidden"
                              style={{ backgroundColor: 'var(--bg-subtle)' }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  backgroundColor: 'var(--positive)',
                                  width: `${
                                    monthlyGrossIncome > 0
                                      ? Math.round((monthlyPayrollIncome / monthlyGrossIncome) * 100)
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between tabular-nums">
                              <span style={{ color: 'var(--text-secondary)' }}>
                                Reimbursements &amp; Claims{' '}
                                <span style={{ color: 'var(--text-muted)' }}>
                                  ({includeReimbursements ? 'included' : 'excluded'})
                                </span>
                              </span>
                              <span
                                className="font-mono font-medium"
                                style={{
                                  color: includeReimbursements
                                    ? 'var(--text-primary)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                <RollingNumber value={monthlyReimbursementIncome} currency={currency} />
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full rounded-full overflow-hidden"
                              style={{ backgroundColor: 'var(--bg-subtle)' }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  backgroundColor: includeReimbursements
                                    ? 'var(--accent)'
                                    : 'var(--border-strong)',
                                  width: `${
                                    monthlyGrossIncome > 0
                                      ? Math.round(
                                          (monthlyReimbursementIncome / monthlyGrossIncome) * 100
                                        )
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                          </div>

                          {topIncomeSource && (
                            <div className="pt-0.5 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {includeReimbursements ? 'Largest deposit' : 'Top paycheck'}:{' '}
                              {topIncomeSource.merchant} (
                              {formatCurrency(topIncomeSource.amount, currency)})
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Money Out Channel */}
                      <div
                        className="lg:col-span-3 p-5 sm:p-6 flex flex-col justify-between gap-4"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Money Out
                            </span>
                            <button
                              type="button"
                              onClick={() => openLedgerFiltered({ type: 'expense' })}
                              className="inline-flex items-center gap-1 font-semibold transition-colors"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              Inspect Out
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div
                            className="text-2xl font-bold font-display tabular-nums mt-1.5"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <RollingNumber value={monthlyExpenses} currency={currency} />
                          </div>
                        </div>

                        <div className="space-y-2 text-xs">
                          <div className="flex items-center justify-between tabular-nums">
                            <span style={{ color: 'var(--text-secondary)' }}>Bank &amp; Card</span>
                            <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                              <RollingNumber
                                value={Math.max(0, monthlyExpenses - monthlyCashSpend)}
                                currency={currency}
                              />
                            </span>
                          </div>
                          <div className="flex items-center justify-between tabular-nums">
                            <span style={{ color: 'var(--text-secondary)' }}>Cash</span>
                            <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                              <RollingNumber value={monthlyCashSpend} currency={currency} />
                            </span>
                          </div>
                          {topExpenseCategory && (
                            <div className="pt-0.5 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                              Top: {topExpenseCategory.category.split(' & ')[0]} (
                              {formatCurrency(topExpenseCategory.spent, currency)})
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Compact Missing Statements Strip */}
                    {missingAccounts.length > 0 && (
                      <div
                        className="jg-card overflow-hidden"
                        style={{ borderColor: 'var(--warning-border)' }}
                      >
                        <div
                          className="px-4 sm:px-6 py-3 border-b flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--warning-soft)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <AlertTriangle
                              className="w-4 h-4 shrink-0"
                              style={{ color: 'var(--warning)' }}
                            />
                            <span
                              className="text-xs font-semibold truncate"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {missingAccounts.length} missing{' '}
                              {missingAccounts.length === 1 ? 'statement' : 'statements'} ·{' '}
                              {formatMonthLabel(selectedMonth)}
                            </span>
                            <span
                              className="hidden sm:inline text-xs tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              ({coveredAccountCount}/{monthAccountStatuses.length} covered)
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('household')}
                            className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0"
                            style={{ color: 'var(--accent-text)' }}
                          >
                            All Accounts
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                          {visibleMissingAccounts.map((item) => {
                            const rowKey = `${item.account.label}|${selectedMonth}`;
                            const isBusy = markingNoActivityKey === rowKey;
                            const isPaymentHint = item.hint?.includes('card payment');
                            return (
                              <div
                                key={item.account.id}
                                className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3"
                                style={{ borderColor: 'var(--border-subtle)' }}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div
                                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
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
                                      className="text-xs sm:text-sm font-semibold truncate"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {item.account.label}
                                    </div>
                                    <div
                                      className="text-xs truncate"
                                      style={{
                                        color: isPaymentHint
                                          ? 'var(--warning)'
                                          : 'var(--text-secondary)',
                                      }}
                                    >
                                      {item.hint}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleMarkNoActivity(item.account.label, selectedMonth)
                                    }
                                    className="min-h-[36px] px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      borderColor: 'var(--border-subtle)',
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {isBusy ? '...' : 'None'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openUploaderForAccount(
                                        item.account.label,
                                        item.account.accountType
                                      )
                                    }
                                    className="min-h-[36px] inline-flex items-center gap-1 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                                    style={{
                                      backgroundColor: 'var(--accent)',
                                      color: 'var(--accent-fg)',
                                    }}
                                  >
                                    <Upload className="w-3 h-3" />
                                    Upload
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {missingAccounts.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setShowAllMissing((v) => !v)}
                            className="w-full py-2.5 text-xs font-semibold border-t flex items-center justify-center gap-1 transition-colors hover:bg-[var(--bg-hover)]"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {showAllMissing ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" />
                                Show fewer
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" />
                                Show {missingAccounts.length - 2} more missing accounts
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Charts Split */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 items-stretch">
                      <MonthlyCashFlowChart
                        data={trendData}
                        selectedMonth={selectedMonth}
                        onSelectMonth={selectMonthManually}
                        currency={currency}
                        includeReimbursements={includeReimbursements}
                        onToggleIncludeReimbursements={() => setIncludeReimbursements((v) => !v)}
                      />
                      <CategorySpendingBreakdown
                        items={categoryBreakdown}
                        monthLabel={formatMonthLabel(selectedMonth)}
                        currency={currency}
                        onViewMonthlySummary={() => setActiveTab('monthly')}
                        onSelectCategory={(category) =>
                          openLedgerFiltered({ type: 'expense', category })
                        }
                      />
                    </div>

                    {/* Recent Transactions */}
                    <div className="jg-card overflow-hidden">
                      <div
                        className="px-5 sm:px-6 py-4 border-b flex items-center justify-between gap-3"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <h2
                            className="text-base font-semibold tracking-tight"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Recent Activity · {formatMonthLabel(selectedMonth)}
                          </h2>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            Tap any entry to edit or inspect details
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openLedgerFiltered({ type: 'all' })}
                          className="inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                          style={{ color: 'var(--accent-text)' }}
                        >
                          Full Ledger
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {monthTxs.length === 0 ? (
                        <div className="p-10 text-center space-y-3">
                          <Wallet
                            className="w-6 h-6 mx-auto"
                            style={{ color: 'var(--text-muted)' }}
                          />
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            No transactions logged for {formatMonthLabel(selectedMonth)} yet.
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTx(null);
                                setCashModalOpen(true);
                              }}
                              className="jg-btn-secondary"
                            >
                              Log Cash Entry
                            </button>
                            <button
                              type="button"
                              onClick={() => openUploaderForAccount()}
                              className="jg-btn-primary"
                            >
                              Upload Statement
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                          {monthTxs.slice(0, 8).map((tx) => (
                            <div
                              key={tx.id}
                              onClick={() => {
                                setEditingTx(tx);
                                setCashModalOpen(true);
                              }}
                              className="px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3.5 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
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
                                    <span className="truncate">{tx.category}</span>
                                    <span className="hidden sm:inline">·</span>
                                    <span className="hidden sm:inline-flex items-center gap-1 capitalize">
                                      {getMethodIcon(tx.paymentMethod, 'w-3 h-3')}
                                      {tx.paymentMethod}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div
                                className="text-sm font-mono tabular-nums font-semibold shrink-0"
                                style={{
                                  color:
                                    tx.type === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                                }}
                              >
                                {tx.type === 'income' ? '+' : '-'}
                                {formatCurrency(tx.amount, currency)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'monthly' && (
                  <MonthlySummaryView
                    transactions={transactions}
                    selectedMonth={selectedMonth}
                    currency={currency}
                    includeReimbursements={includeReimbursements}
                    onToggleIncludeReimbursements={() => setIncludeReimbursements((v) => !v)}
                    onSelectMonth={(month) => {
                      selectMonthManually(month);
                      setActiveTab('overview');
                    }}
                    onInspectMonthIncome={(month) =>
                      openLedgerFiltered({ month, type: 'income' })
                    }
                  />
                )}

                {activeTab === 'transactions' && (
                  <TransactionsView
                    transactions={transactions}
                    availableMonths={availableMonths}
                    selectedMonth={selectedMonth}
                    onChangeMonth={selectMonthManually}
                    currency={currency}
                    filterPreset={txFilterPreset}
                    onEditTransaction={(tx) => {
                      setEditingTx(tx);
                      setCashModalOpen(true);
                    }}
                    onDeleteTransaction={async (txId) => {
                      await deleteTransaction(household.id, txId);
                      showToast('Transaction deleted.');
                    }}
                  />
                )}

                {activeTab === 'recurring' && (
                  <RecurringRulesView
                    rules={recurringRules}
                    currency={currency}
                    onAddRule={async (rule) => {
                      await upsertRecurringRule({
                        householdId: household.id,
                        merchantPattern: rule.merchantPattern,
                        displayName: rule.displayName,
                        category: rule.category,
                        type: rule.type,
                        expectedAmount: rule.expectedAmount,
                        cadence: rule.cadence as RuleCadence,
                        isFixedBill: rule.isFixedBill,
                        autoDetected: false,
                        lastSeenDate: new Date().toISOString().slice(0, 10),
                      });
                      showToast(`Saved rule for ${rule.displayName}.`);
                    }}
                    onDeleteRule={async (ruleId) => {
                      await deleteRecurringRule(household.id, ruleId);
                      showToast('Recurring rule removed.');
                    }}
                  />
                )}

                {activeTab === 'household' && (
                  <div className="space-y-5">
                    <HouseholdView
                      household={household}
                      statements={statements}
                      transactions={transactions}
                      selectedMonth={selectedMonth}
                      theme={theme}
                      onChangeTheme={applyTheme}
                      onSaveSettings={async (payload) => {
                        await updateHouseholdSettings({
                          householdId: household.id,
                          ...payload,
                        });
                        showToast('Household sync settings saved.');
                      }}
                      onUpdateIcon={async (iconDataUrl) => {
                        await updateHouseholdIcon(household.id, iconDataUrl);
                        showToast(
                          iconDataUrl
                            ? 'Updated household icon for you and Gloria.'
                            : 'Reset household icon to default.'
                        );
                      }}
                      onImportProvidedStatements={handleImportProvidedStatements}
                      onOpenUploader={openUploaderForAccount}
                      onMarkNoActivity={handleMarkNoActivity}
                      onDeleteStatement={handleDeleteStatement}
                    />

                    {/* Mobile Session & Reload Controls */}
                    <div className="lg:hidden jg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs min-w-0">
                        <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {user.displayName || 'Household Member'}
                        </div>
                        <div className="truncate" style={{ color: 'var(--text-muted)' }}>
                          {user.email}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => window.location.reload()}
                          className="jg-btn-secondary"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Reload App
                        </button>
                        <button
                          type="button"
                          onClick={() => signOut(auth)}
                          className="jg-btn-secondary"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Sign Out
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          {/* Mobile Fixed Bottom Tab Bar */}
          <nav
            aria-label="Primary navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
            style={{
              backgroundColor:
                theme === 'light' ? 'rgba(255, 255, 255, 0.92)' : 'rgba(25, 28, 33, 0.92)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="grid grid-cols-5 h-[58px]">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                const hasBadge = item.id === 'household' && missingAccounts.length > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className="relative flex flex-col items-center justify-center gap-0.5 transition-colors focus:outline-none"
                    style={{ color: active ? 'var(--accent-text)' : 'var(--text-muted)' }}
                  >
                    <span className="relative">
                      {item.mobileIcon}
                      {hasBadge && (
                        <span
                          className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full"
                          style={{ backgroundColor: 'var(--warning)' }}
                        />
                      )}
                    </span>
                    <span
                      className={`text-[10px] tracking-tight ${
                        active ? 'font-bold' : 'font-medium'
                      }`}
                    >
                      {item.mobileLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>

        {/* Modals */}
        <CashExpenseModal
          key={editingTx?.id || (cashModalOpen ? 'new' : 'closed')}
          isOpen={cashModalOpen}
          onClose={() => {
            setCashModalOpen(false);
            setEditingTx(null);
          }}
          defaultMonth={selectedMonth}
          editingTx={editingTx}
          onSave={handleSaveCashOrEdit}
        />

        <StatementUploadModal
          isOpen={uploadModalOpen}
          onClose={() => {
            setUploadModalOpen(false);
            setUploadPreset({});
          }}
          existingRules={recurringRules}
          existingTransactions={transactions}
          statements={statements}
          currency={currency}
          initialAccountLabel={uploadPreset.label}
          initialAccountType={uploadPreset.type}
          onConfirmImport={handleConfirmStatementImport}
        />
      </div>
    </MotionConfig>
  );
}

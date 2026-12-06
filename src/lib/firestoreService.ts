import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_CATEGORIES, getCurrentCalendarMonth } from './categories';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BudgetCategory,
  CurrencyCode,
  Household,
  ParsedStatementCandidate,
  PaymentMethod,
  RecurringRule,
  RuleCadence,
  SuggestedRuleCandidate,
  TransactionType,
  UserProfile,
} from '../types/budget';

const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PATTERN = /^\d{4}-\d{2}$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 && ID_PATTERN.test(cleaned) ? cleaned : `id_${Date.now()}`;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

function clampString(val: string, maxLen: number, fallback = ''): string {
  const trimmed = (val || '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizeAmount(val: number): number {
  const num = Math.round(Math.abs(Number(val)) * 100) / 100;
  if (!Number.isFinite(num) || num <= 0) return 0.01;
  return Math.min(num, 10000000);
}

function sanitizeDate(dateStr: string): string {
  if (DATE_PATTERN.test(dateStr)) return dateStr;
  return new Date().toISOString().slice(0, 10);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: user.uid,
      email: clampString((user.email || '').toLowerCase(), 160, 'unknown@example.com'),
      displayName: clampString(user.displayName || user.email?.split('@')[0] || 'Member', 80, 'Member'),
      activeHouseholdId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function findOrJoinHousehold(user: User): Promise<Household | null> {
  const email = (user.email || '').trim().toLowerCase();
  const path = 'households';
  try {
    // 1. Check households where user UID is already an active member
    const uidQuery = query(
      collection(db, 'households'),
      where('memberUids', 'array-contains', user.uid),
      limit(5)
    );
    const uidSnap = await getDocs(uidQuery);
    if (!uidSnap.empty) {
      const firstDoc = uidSnap.docs[0];
      return { id: firstDoc.id, ...(firstDoc.data() as Omit<Household, 'id'>) };
    }

    // 2. Check if user's verified email was invited by their partner
    if (email) {
      const emailQuery = query(
        collection(db, 'households'),
        where('memberEmails', 'array-contains', email),
        limit(5)
      );
      const emailSnap = await getDocs(emailQuery);
      if (!emailSnap.empty) {
        const invitedDoc = emailSnap.docs[0];
        const data = invitedDoc.data() as Omit<Household, 'id'>;
        if (!data.memberUids.includes(user.uid) && data.memberUids.length < 5) {
          const nextUids = [...data.memberUids, user.uid];
          await updateDoc(doc(db, 'households', invitedDoc.id), {
            memberUids: nextUids,
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'users', user.uid), {
            activeHouseholdId: invitedDoc.id,
            updatedAt: serverTimestamp(),
          });
          return {
            id: invitedDoc.id,
            ...data,
            memberUids: nextUids,
          };
        }
        return { id: invitedDoc.id, ...data };
      }
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createHousehold(params: {
  user: User;
  name: string;
  partnerEmail: string;
  targetStartMonth: string;
  currency: CurrencyCode;
}): Promise<Household> {
  const { user, name, partnerEmail, targetStartMonth, currency } = params;
  const householdId = makeDocId('hh');
  const ownerEmail = clampString((user.email || '').toLowerCase(), 160);
  const cleanPartner = clampString(partnerEmail.toLowerCase(), 160);
  const memberEmails = cleanPartner && cleanPartner !== ownerEmail ? [ownerEmail, cleanPartner] : [ownerEmail];
  const validStartMonth = MONTH_PATTERN.test(targetStartMonth) ? targetStartMonth : '2027-01';

  const householdPayload = {
    name: clampString(name, 80, 'Our Household Budget'),
    ownerId: user.uid,
    memberUids: [user.uid],
    memberEmails,
    targetStartMonth: validStartMonth,
    currency,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'households', householdId), householdPayload);

    // Seed default monthly category budgets (9 operating categories) in one atomic batch
    const batch = writeBatch(db);
    for (const cat of DEFAULT_CATEGORIES) {
      if (cat.isNonOperating) continue;
      const budgetRef = doc(db, 'households', householdId, 'budgets', sanitizeId(cat.id));
      batch.set(budgetRef, {
        householdId,
        category: cat.category,
        monthlyLimit: cat.defaultLimit,
        alertThresholdPct: 85,
        colorToken: cat.colorToken,
        updatedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'users', user.uid), {
      activeHouseholdId: householdId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: householdId,
      ...householdPayload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `households/${householdId}`);
  }
}

export async function updateHouseholdSettings(params: {
  householdId: string;
  name: string;
  memberEmails: string[];
  targetStartMonth: string;
  currency: CurrencyCode;
}): Promise<void> {
  const { householdId, name, memberEmails, targetStartMonth, currency } = params;
  const cleanEmails = Array.from(
    new Set(memberEmails.map((e) => clampString(e.toLowerCase(), 160)).filter(Boolean))
  ).slice(0, 5);
  const validMonth = MONTH_PATTERN.test(targetStartMonth) ? targetStartMonth : '2027-01';
  const path = `households/${householdId}`;

  try {
    await updateDoc(doc(db, 'households', householdId), {
      name: clampString(name, 80, 'Household Budget'),
      memberEmails: cleanEmails,
      targetStartMonth: validMonth,
      currency,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHouseholdIcon(
  householdId: string,
  iconDataUrl: string
): Promise<void> {
  const path = `households/${householdId}`;
  try {
    await updateDoc(doc(db, 'households', householdId), {
      iconDataUrl,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addTransaction(params: {
  householdId: string;
  user: User;
  date: string;
  merchant: string;
  rawDescription?: string;
  amount: number;
  type: TransactionType;
  category: string;
  paymentMethod: PaymentMethod;
  isRecurring: boolean;
  notes?: string;
  statementId?: string;
}): Promise<string> {
  const {
    householdId,
    user,
    date,
    merchant,
    rawDescription,
    amount,
    type,
    category,
    paymentMethod,
    isRecurring,
    notes,
    statementId,
  } = params;

  const txId = makeDocId('tx');
  const safeDate = sanitizeDate(date);
  const path = `households/${householdId}/transactions/${txId}`;

  try {
    await setDoc(doc(db, 'households', householdId, 'transactions', txId), {
      householdId,
      date: safeDate,
      month: safeDate.slice(0, 7),
      merchant: clampString(merchant, 120, 'Cash Expense'),
      rawDescription: clampString(rawDescription || merchant, 240),
      amount: sanitizeAmount(amount),
      type,
      category: clampString(category, 60, 'Personal Care & Wellness'),
      paymentMethod,
      isRecurring,
      notes: clampString(notes || '', 300),
      statementId: statementId ? sanitizeId(statementId) : '',
      addedByUid: user.uid,
      addedByName: clampString(user.displayName || user.email?.split('@')[0] || 'Member', 80, 'Member'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return txId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTransaction(params: {
  householdId: string;
  transactionId: string;
  date: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  category: string;
  paymentMethod: PaymentMethod;
  isRecurring: boolean;
  notes: string;
}): Promise<void> {
  const { householdId, transactionId, date, merchant, amount, type, category, paymentMethod, isRecurring, notes } =
    params;
  const safeDate = sanitizeDate(date);
  const path = `households/${householdId}/transactions/${transactionId}`;

  try {
    await updateDoc(doc(db, 'households', householdId, 'transactions', transactionId), {
      date: safeDate,
      month: safeDate.slice(0, 7),
      merchant: clampString(merchant, 120, 'Transaction'),
      amount: sanitizeAmount(amount),
      type,
      category: clampString(category, 60, 'Shopping & Household'),
      paymentMethod,
      isRecurring,
      notes: clampString(notes, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransaction(householdId: string, transactionId: string): Promise<void> {
  const path = `households/${householdId}/transactions/${transactionId}`;
  try {
    await deleteDoc(doc(db, 'households', householdId, 'transactions', transactionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveBudgetLimit(params: {
  householdId: string;
  user: User;
  budget: BudgetCategory;
  monthlyLimit: number;
  alertThresholdPct: number;
}): Promise<void> {
  const { householdId, user, budget, monthlyLimit, alertThresholdPct } = params;
  const safeLimit = Math.max(0, Math.min(10000000, Math.round(Number(monthlyLimit) * 100) / 100));
  const safeThreshold = Math.max(1, Math.min(100, Math.round(Number(alertThresholdPct))));
  const path = `households/${householdId}/budgets/${budget.id}`;

  try {
    await updateDoc(doc(db, 'households', householdId, 'budgets', budget.id), {
      category: clampString(budget.category, 60),
      monthlyLimit: safeLimit,
      alertThresholdPct: safeThreshold,
      colorToken: clampString(budget.colorToken, 30, 'slate'),
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertRecurringRule(params: {
  householdId: string;
  ruleId?: string;
  merchantPattern: string;
  displayName: string;
  category: string;
  type: TransactionType;
  expectedAmount: number;
  cadence: RuleCadence;
  isFixedBill: boolean;
  autoDetected: boolean;
  lastSeenDate: string;
}): Promise<void> {
  const {
    householdId,
    ruleId,
    merchantPattern,
    displayName,
    category,
    type,
    expectedAmount,
    cadence,
    isFixedBill,
    autoDetected,
    lastSeenDate,
  } = params;
  const targetId = ruleId ? sanitizeId(ruleId) : makeDocId('rule');
  const path = `households/${householdId}/recurringRules/${targetId}`;
  const safeAmount = Math.max(0, Math.min(10000000, Math.round(Number(expectedAmount) * 100) / 100));
  const safeDate = sanitizeDate(lastSeenDate);

  try {
    if (ruleId) {
      await updateDoc(doc(db, 'households', householdId, 'recurringRules', targetId), {
        merchantPattern: clampString(merchantPattern, 120),
        displayName: clampString(displayName, 80),
        category: clampString(category, 60),
        type,
        expectedAmount: safeAmount,
        cadence,
        isFixedBill,
        lastSeenDate: safeDate,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'households', householdId, 'recurringRules', targetId), {
        householdId,
        merchantPattern: clampString(merchantPattern, 120),
        displayName: clampString(displayName, 80),
        category: clampString(category, 60),
        type,
        expectedAmount: safeAmount,
        cadence,
        isFixedBill,
        autoDetected,
        lastSeenDate: safeDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRecurringRule(householdId: string, ruleId: string): Promise<void> {
  const path = `households/${householdId}/recurringRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'households', householdId, 'recurringRules', ruleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importStatementBatch(params: {
  householdId: string;
  user: User;
  fileName: string;
  accountLabel: string;
  periodLabel: string;
  isBaseline: boolean;
  transactions: ParsedStatementCandidate[];
  rules: SuggestedRuleCandidate[];
  existingRules: RecurringRule[];
  replaceStatementIds?: string[];
}): Promise<{ savedCount: number; newRulesCount: number; replacedCount: number }> {
  const {
    householdId,
    user,
    fileName,
    accountLabel,
    periodLabel,
    isBaseline,
    transactions,
    rules,
    existingRules,
    replaceStatementIds = [],
  } = params;

  const selectedTxs = transactions.filter((t) => t.selected);
  const selectedRules = rules.filter((r) => r.selected);
  const statementId = makeDocId('stmt');
  const addedByName = clampString(user.displayName || user.email?.split('@')[0] || 'Member', 80, 'Member');

  let totalIncome = 0;
  let totalExpenses = 0;
  for (const tx of selectedTxs) {
    if (tx.type === 'income') {
      totalIncome += sanitizeAmount(tx.amount);
    } else if (tx.category !== 'Savings & Transfers') {
      totalExpenses += sanitizeAmount(tx.amount);
    }
  }

  // Determine genuinely new recurring rules to persist
  const existingPatterns = new Set(existingRules.map((r) => r.merchantPattern.toUpperCase()));
  const newRules = selectedRules.filter((r) => !existingPatterns.has(r.merchantPattern.toUpperCase()));

  const path = `households/${householdId}/statements/${statementId}`;
  try {
    const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    // 0. If overwriting an existing upload, remove old statement header(s) and their transactions
    const uniqueReplaceIds = Array.from(new Set(replaceStatementIds.filter(Boolean)));
    for (const oldStmtId of uniqueReplaceIds) {
      const oldTxSnap = await getDocs(
        query(
          collection(db, 'households', householdId, 'transactions'),
          where('statementId', '==', oldStmtId)
        )
      );
      oldTxSnap.forEach((txDoc) => {
        operations.push((batch) => {
          batch.delete(txDoc.ref);
        });
      });
      operations.push((batch) => {
        batch.delete(doc(db, 'households', householdId, 'statements', oldStmtId));
      });
    }

    operations.push((batch) => {
      batch.set(doc(db, 'households', householdId, 'statements', statementId), {
        householdId,
        fileName: clampString(fileName, 140, 'statement.csv'),
        accountLabel: clampString(accountLabel, 80, 'Joint Account'),
        periodLabel: clampString(periodLabel, 40, '2027-01'),
        isBaseline,
        transactionCount: selectedTxs.length,
        totalIncome: Math.round(totalIncome * 100) / 100,
        totalExpenses: Math.round(totalExpenses * 100) / 100,
        uploadedByUid: user.uid,
        uploadedByName: addedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    for (const rule of newRules) {
      const ruleId = makeDocId('rule');
      const safePattern = clampString(
        rule.merchantPattern || rule.displayName,
        120,
        'RECURRING_MERCHANT'
      );
      const safeDisplayName = clampString(
        rule.displayName || safePattern,
        80,
        'Recurring Merchant'
      );
      const matchingTx = selectedTxs.find(
        (t) =>
          t.merchant.toLowerCase().includes(safeDisplayName.toLowerCase()) ||
          t.rawDescription.toUpperCase().includes(safePattern.toUpperCase())
      );
      operations.push((batch) => {
        batch.set(doc(db, 'households', householdId, 'recurringRules', ruleId), {
          householdId,
          merchantPattern: safePattern,
          displayName: safeDisplayName,
          category: clampString(rule.category, 60, 'Shopping & Household'),
          type: rule.type,
          expectedAmount: Math.max(0, Math.min(10000000, Math.round(rule.expectedAmount * 100) / 100)),
          cadence: rule.cadence,
          isFixedBill: rule.isFixedBill,
          autoDetected: true,
          lastSeenDate: sanitizeDate(matchingTx?.date || `${periodLabel.slice(0, 7)}-01`),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    for (const tx of selectedTxs) {
      const txId = makeDocId('tx');
      const safeDate = sanitizeDate(tx.date);
      operations.push((batch) => {
        batch.set(doc(db, 'households', householdId, 'transactions', txId), {
          householdId,
          date: safeDate,
          month: safeDate.slice(0, 7),
          merchant: clampString(tx.merchant, 120, 'Merchant'),
          rawDescription: clampString(tx.rawDescription, 240),
          amount: sanitizeAmount(tx.amount),
          type: tx.type,
          category: clampString(tx.category, 60, 'Shopping & Household'),
          paymentMethod: tx.paymentMethod,
          isRecurring: tx.isRecurring,
          notes: isBaseline ? 'Baseline calibration import' : '',
          statementId,
          addedByUid: user.uid,
          addedByName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    for (let i = 0; i < operations.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = operations.slice(i, i + 400);
      for (const op of chunk) {
        op(batch);
      }
      await batch.commit();
    }

    return {
      savedCount: selectedTxs.length,
      newRulesCount: newRules.length,
      replacedCount: uniqueReplaceIds.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStatementAndTransactions(
  householdId: string,
  statementId: string
): Promise<number> {
  const path = `households/${householdId}/statements/${statementId}`;
  try {
    const oldTxSnap = await getDocs(
      query(
        collection(db, 'households', householdId, 'transactions'),
        where('statementId', '==', statementId)
      )
    );
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    oldTxSnap.forEach((txDoc) => {
      ops.push((batch) => batch.delete(txDoc.ref));
    });
    ops.push((batch) =>
      batch.delete(doc(db, 'households', householdId, 'statements', statementId))
    );

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        op(batch);
      }
      await batch.commit();
    }
    return oldTxSnap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markStatementNoActivity(params: {
  householdId: string;
  user: User;
  accountLabel: string;
  periodLabel: string;
}): Promise<void> {
  const { householdId, user, accountLabel, periodLabel } = params;
  const statementId = makeDocId('stmt_zero');
  const uploadedByName = clampString(
    user.displayName || user.email?.split('@')[0] || 'Member',
    80,
    'Member'
  );
  const path = `households/${householdId}/statements/${statementId}`;
  try {
    await setDoc(doc(db, 'households', householdId, 'statements', statementId), {
      householdId,
      fileName: 'No activity confirmed',
      accountLabel: clampString(accountLabel, 80, 'Account'),
      periodLabel: clampString(periodLabel, 40, getCurrentCalendarMonth()),
      isBaseline: false,
      transactionCount: 0,
      totalIncome: 0,
      totalExpenses: 0,
      uploadedByUid: user.uid,
      uploadedByName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

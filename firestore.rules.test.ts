/**
 * Security rules verification specification for the Dirty Dozen payloads.
 * Intended to run against the Firestore Emulator with @firebase/rules-unit-testing.
 */

export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '01_unverified_email_spoof',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'partner_1', email: 'partner@example.com', email_verified: false },
    path: 'households/hh_1',
  },
  {
    name: '02_ghost_field_shadow_update',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/tx_1',
    payload: { isAdmin: true, amount: 42.5 },
  },
  {
    name: '03_cross_household_injection',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'member_A', email_verified: true },
    path: 'households/hh_B/transactions/tx_1',
  },
  {
    name: '04_uid_spoofing_on_create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'member_A', email_verified: true },
    path: 'households/hh_A/transactions/tx_1',
    payload: { addedByUid: 'member_B' },
  },
  {
    name: '05_path_id_poisoning',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/' + 'a'.repeat(150),
  },
  {
    name: '06_timestamp_forgery',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/tx_1',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    name: '07_household_list_scraping',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'stranger', email: 'stranger@example.com', email_verified: true },
    operation: 'list',
    path: 'households',
  },
  {
    name: '08_user_pii_scrape',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_A', email_verified: true },
    path: 'users/user_B',
  },
  {
    name: '09_household_takeover',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'invited_partner', email: 'wife@example.com', email_verified: true },
    path: 'households/hh_1',
    payload: { ownerId: 'invited_partner' },
  },
  {
    name: '10_negative_amount_poisoning',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/tx_1',
    payload: { amount: -100 },
  },
  {
    name: '11_malformed_date_pattern',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/tx_1',
    payload: { date: '2027/01/05' },
  },
  {
    name: '12_subcollection_household_mismatch',
    expected: 'PERMISSION_DENIED',
    path: 'households/hh_1/transactions/tx_1',
    payload: { householdId: 'hh_2' },
  },
] as const;

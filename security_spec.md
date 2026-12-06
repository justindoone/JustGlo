# Firestore Security Specification

## 1. Data Invariants
1. **Private PII Isolation**: A `/users/{userId}` document can only be read, created, or updated by `request.auth.uid == userId` with a verified email. Listing `/users` is strictly denied.
2. **Verified Partner Membership**: All household data lives under `/households/{householdId}`. Access to any subcollection (`transactions`, `budgets`, `recurringRules`, `statements`) requires `isHouseholdMember(householdId)` via `get()` on the parent household document's `memberUids`.
3. **Bounded Membership Arrays**: `memberUids` and `memberEmails` are strictly bounded to at most 5 entries and type-checked. An invited partner can only join by adding their own verified `request.auth.uid` when their verified email is already in `memberEmails`.
4. **Immutable Ownership & Timestamps**: `ownerId`, `householdId`, `addedByUid`, `uploadedByUid`, and `createdAt` are immutable after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
5. **Strict Key & Size Enforcement**: Every create enforces `hasAll` and `hasOnly`; every update enforces `affectedKeys().hasOnly(...)` per named action and calls the full entity validator (`isValid*`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: Caller has matching partner email in token with `email_verified: false` -> `PERMISSION_DENIED`.
2. **Ghost Field Injection (Shadow Update)**: Transaction create/update includes `{ isAdmin: true }` -> `PERMISSION_DENIED`.
3. **Cross-Household Transaction Injection**: Member of Household A attempts to create a transaction in `/households/B/transactions/tx1` -> `PERMISSION_DENIED`.
4. **UID Spoofing on Create**: User A sets `addedByUid: "user_B"` on a new transaction -> `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Document ID contains spaces or >128 characters -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: Payload passes backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
7. **Unauthorized Household List Scraping**: Non-member queries `/households` without matching `memberUids` or `memberEmails` -> `PERMISSION_DENIED`.
8. **User Profile PII Scrape**: Signed-in user attempts `get` or `list` on another user's `/users/{otherUid}` -> `PERMISSION_DENIED`.
9. **Household Takeover via Update**: Non-owner invited partner tries to modify `ownerId` or overwrite `memberEmails` during join -> `PERMISSION_DENIED`.
10. **Negative or Extreme Amount Poisoning**: Transaction `amount: -50` or `amount: 999999999` -> `PERMISSION_DENIED`.
11. **Malformed Date Pattern**: Transaction `date: "Jan 1, 2027"` instead of `YYYY-MM-DD` -> `PERMISSION_DENIED`.
12. **Subcollection Orphan Write**: Transaction `householdId` field does not match parent `{householdId}` path variable -> `PERMISSION_DENIED`.

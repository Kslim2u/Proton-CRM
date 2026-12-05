# Security Specification — Proton Sales Management System

## 1. Data Invariants
1. **Verified Email Gate**: Unverified accounts (`request.auth.token.email_verified != true`) are denied all Firestore reads and writes.
2. **Self-Assigned Role Prevention**: Users cannot assign themselves `Admin` or `Manager` roles during registration (`users/{userId}` create enforces `role == 'Sales Advisor'` unless email is the verified bootstrapped admin `jasonlim5197@gmail.com`). Only an existing `Admin` can mutate `role` or `isActive`.
3. **PII Isolation**: Personal email and phone numbers in `users/{userId}` are readable only by the document owner, Managers, or Admins. Non-PII advisor directory records live separately in `teamDirectory/{userId}`.
4. **Ownership & Immutable Audit Trail**: Every record stores `ownerId`, `createdAt`, and `updatedAt`. `ownerId` and `createdAt` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on update.
5. **Prevent Duplicate Counting & Terminal Locking**: `salesReports` enforce `orderRef` format and integer quantities (`1..100`). Completed `tasks` (`status == 'Completed'`), `reminders` (`status == 'Completed'`), and delivered `bookings` (`currentStage == 'Delivered'`) cannot be mutated by non-Admins.
6. **Zero-Trust List Queries**: `allow list` rules evaluate `resource.data` against `request.auth.uid` (e.g., `request.auth.uid in resource.data.visibleToUids`, `ownerId`, `assignedAdvisorId`) and at most a single request-constant lookup on `users/$(request.auth.uid)` for active Manager/Admin RBAC, preventing O(n) read amplification and unauthorized collection scraping.
7. **Vehicle Model Catalog Integrity**: `carModels/{modelId}` stores non-PII vehicle names (`1..50` chars), requires verified email and `ownerId == request.auth.uid` on creation, and restricts deletion/updates to Admins, Managers, or the creating owner.
8. **Trade-In Valuation Integrity**: `tradeIns/{tradeInId}` enforces bounded `model`, `spec`, `year`, and `platform` strings, bounded numeric `offerPrice` (`>= 0`) and `profit`, immutable `ownerId`/`createdAt`, server timestamps, and zero-trust `visibleToUids` / `ownerId` / `assignedAdvisorId` access checks.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Bypass**: Creating a `leads` document when `request.auth.token.email_verified == false`.
2. **Self-Promotion to Admin**: Creating `users/{uid}` with `{ role: "Admin" }` from a non-bootstrapped email account.
3. **Privilege Escalation Update**: Updating own `users/{uid}` document with `affectedKeys` including `role` or `isActive`.
4. **Ghost Field / Shadow Update**: Creating or updating a `bookings` document with an undeclared field such as `isApprovedOverride: true`.
5. **Identity Spoofing**: Creating a `leads` document with `ownerId` set to another advisor's UID (`"other-uid-999"`).
6. **Immutable `createdAt` Tampering**: Updating a `vipCustomers` document while altering `createdAt` or setting `updatedAt` to a client-supplied past timestamp.
7. **ID Poisoning (Resource Exhaustion)**: Targeting a document path with an invalid or oversized ID (`"../bad$id"` or 500-character key).
8. **1MB String Exhaustion**: Writing a 500KB `remarks` string on `tasks` or `leads`.
9. **Terminal State Bypass**: A Sales Advisor updating a `bookings` document after `currentStage` has reached `'Delivered'`.
10. **Cross-Advisor PII Scraping**: A Sales Advisor calling `get` or `list` on another advisor's `users/{otherUid}` or `vipCustomers/{otherId}`.
11. **Array Type Poisoning**: Injecting a non-string or oversized array (> 20 items) into `visibleToUids` or `driveFiles`.
12. **Email Spoofing Admin Claim**: Authenticating with `email == 'jasonlim5197@gmail.com'` when `email_verified == false`.

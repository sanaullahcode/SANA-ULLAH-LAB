# TruthLens AI — Security Specification & Dirty Dozen Payload Audit

## 1. Core Data Invariants
1. **Default Deny:** Any collection or path not explicitly declared in `firestore.rules` is denied (`allow read, write: if false;`).
2. **Verified Identity:** Every read/write requires `request.auth != null` and `request.auth.token.email_verified == true`.
3. **No Self-Assigned Roles:** Newly registered users cannot assign themselves `admin` or `investigator` roles directly on `/users/{userId}` creation; default role is `analyst` unless promoted by an existing admin (`isAdmin()`).
4. **PII Isolation:** User email addresses are stored in `/users/{userId}/private/info`, accessible only to the owning user or an admin.
5. **Immutable Digital Evidence:** Once created, `/evidence/{evidenceId}` core cryptographic fields (`sha256Hash`, `originalFilename`, `sanitizedStorageKey`, `byteSize`, `ownerId`, `caseId`) cannot be mutated or deleted by non-admins.
6. **Append-Only Custody & Audit Logs:** `/evidence/{evidenceId}/custodyEvents/{eventId}` and `/auditLogs/{logId}` prohibit `update` and `delete` for all users (including admins) to guarantee tamper-evidence.
7. **Referential & Tenant Integrity:** An `/evidence/{evidenceId}` or `/analyses/{analysisId}` record cannot be created unless the parent `/cases/{caseId}` exists and belongs to the caller (or caller is an admin), and `ownerId == request.auth.uid`.
8. **Terminal State Locking:** Closed investigation cases (`status == 'closed'`) cannot be modified by non-admins.
9. **Temporal Integrity:** All `createdAt` and `updatedAt` fields must equal server `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write:** Request without `request.auth` to `/cases/case-1`.
2. **Unverified Email Spoof:** Authenticated token claiming admin email `sanaullahbarakxai@gmail.com` with `email_verified: false`.
3. **Self-Assigned Admin Privilege Escalation:** User creates `/users/{uid}` with `role: "admin"` instead of `"analyst"`.
4. **Shadow Update / Ghost Field Injection:** Update `/cases/{caseId}` with `{ title: "Updated", isVerified: true, updatedAt: request.time }`.
5. **Identity Spoofing on Case Creation:** Create `/cases/{caseId}` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`.
6. **ID Poisoning (Resource Exhaustion):** Document write using a 1,500-character ID or characters outside `^[a-zA-Z0-9_-]+$`.
7. **PII Cross-User Read:** User A requests `get` on `/users/userB/private/info`.
8. **Blanket Query Scraping:** `list` query on `/cases` without filtering `where("ownerId", "==", uid)` (when not admin).
9. **Orphaned Evidence Write:** Create `/evidence/{evidenceId}` referencing a non-existent `caseId: "fake-case-999"`.
10. **Tampering with Evidence SHA-256 Digest:** Non-admin attempts `update` on `/evidence/{evidenceId}` changing `sha256Hash`.
11. **Deleting Chain-of-Custody Event:** Any user (even admin) attempts `delete` or `update` on `/evidence/{id}/custodyEvents/{eventId}`.
12. **Client Timestamp Backdating:** Create `/cases/{caseId}` with `createdAt` set to a forged past timestamp instead of `request.time`.

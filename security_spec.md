# Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants & Relationship Mapping
- **Master Source of Truth**: `/users/{userId}` is the root workspace document for a verified authenticated student (`request.auth.uid == userId && request.auth.token.email_verified == true`).
- **Master Gate**: Every subcollection document under `/users/{userId}/topicProgress/{topicId}`, `/users/{userId}/studyLogs/{logId}`, `/users/{userId}/testRecords/{recordId}`, and `/users/{userId}/weeklyPlans/{planId}` requires:
  1. Authenticated, email-verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
  2. Strict schema validation (`isValid*`) including `ownerId == request.auth.uid`, ID regex (`^[a-zA-Z0-9_\-]+$`, `<= 128`), bounded string/list sizes, and exact `hasAll` / `hasOnly` key checks.
  3. Parent workspace existence via `exists(/databases/$(database)/documents/users/$(userId))` on create/update/delete (Master Gate).
  4. On `allow list`, zero `get()`/`exists()` calls (cost-optimized) with explicit `resource.data.ownerId == request.auth.uid`.
- **PII Isolation**: No email, phone, or address fields are stored in Firestore documents; all documents are strictly owner-only (`isOwner(userId)`).
- **Temporal Integrity & Immutability**: `createdAt == request.time` on create; `createdAt` and `ownerId` immutable on update; `updatedAt == request.time` on both create and update.

## 2. The "Dirty Dozen" Attack Payloads (All Must Result in PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read or write `/users/alice` with `auth == null`.
2. **Unverified Email Write**: Write `/users/alice` with `auth.uid == 'alice'` and `email_verified: false`.
3. **Cross-User Read/List (PII / Data Leak)**: `bob` attempts `get` or `list` on `/users/alice/topicProgress`.
4. **Identity Spoofing on Create**: `alice` creates `/users/alice/studyLogs/log-1` with `{ ownerId: "bob", ... }`.
5. **Shadow / Ghost Field Injection on Create**: `alice` creates `/users/alice` with an extra field `{ isAdmin: true }` or `{ role: "superadmin" }`.
6. **Shadow Field Injection on Update**: `alice` updates `/users/alice/weeklyPlans/plan-1` with `{ completed: true, hackedField: 1 }`.
7. **Immutable Field Tampering**: `alice` updates `/users/alice/testRecords/test-1` changing `createdAt` or `ownerId`.
8. **Client-Forged Timestamp**: `alice` creates `/users/alice/weeklyPlans/plan-1` with `updatedAt` set to a past client timestamp instead of `request.time`.
9. **Path ID Poisoning**: `alice` attempts to write `/users/alice/topicProgress/bad..id$with!spaces` or a 200-char ID.
10. **Denial-of-Wallet String / Array Bomb**: `alice` writes a 100KB `note` (> 40,000 chars) or 100 items in `completedSubtopics` (> 60).
11. **Value Poisoning on Allowed Key**: `alice` updates `/users/alice/weeklyPlans/plan-1` setting `dayIndex: 99` or `completed: "yes"` (wrong type/range).
12. **Orphaned Subcollection Write**: `alice` creates `/users/alice/testRecords/test-1` before `/users/alice` parent workspace exists.

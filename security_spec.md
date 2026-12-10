# HIROBA Ops. Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Verified Identity Required**: Every read and write requires an authenticated user with `request.auth.token.email_verified == true`.
2. **Master Gate Membership**: Access to `/events/{eventId}/entries/{entryId}` and `/events/{eventId}/members/{memberUid}` is strictly gated by membership in `/events/{eventId}/members/{request.auth.uid}` (or verified admin). Revoking membership immediately revokes all subcollection access.
3. **No Self-Assigned Owner/Admin Escalation**: A non-owner joining an event via `joinCode` may ONLY create a member record with `role == 'staff'` and `memberUid == request.auth.uid`. Nobody can write to `/admins/{uid}`.
4. **Immutable Append-Only Entries**: Operation logs in `/events/{eventId}/entries/{entryId}` cannot be updated after creation (`allow update: if false`), and `authorId` must equal `request.auth.uid` on creation.
5. **Temporal Integrity**: `createdAt`, `updatedAt`, and `joinedAt` MUST equal `request.time` (server timestamp). Client-forged timestamps are rejected.
6. **Strict Schema & Boundary Enforcement**: Every string checks `.size()`, all IDs match `^[a-zA-Z0-9_\-]+$`, `groups` is bounded `0..50` (`1..50` for reception), `children` and `adults` are `0..99`, `unitCost` is `0..100000`, and no ghost/shadow keys are permitted (`hasOnly`).
7. **PII Isolation**: No emails, phone numbers, or addresses are stored in Firestore documents.
8. **Secure List Queries**: No blanket `allow list: if isSignedIn()` exists anywhere.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)

1. **Unauthenticated Read** — Unauthenticated client attempts `get('/events/room1/entries/e1')`.
2. **Unverified Email Admin Spoof** — Attacker with `email: "konavroket@gmail.com"` and `email_verified: false` attempts to read `/events/room1`.
3. **Shadow Field Injection on Event Create** — Authenticated user creates `/events/room1` with extra ghost field `{"isAdmin": true}`.
4. **Owner Spoofing on Event Create** — User `uid-A` creates `/events/room1` setting `{"ownerId": "uid-B"}`.
5. **Forged Client Timestamp on Entry Create** — Member creates entry with `{"createdAt": "2020-01-01T00:00:00Z"}` instead of `serverTimestamp()`.
6. **Self-Assigned Owner Escalation on Join** — Non-owner `uid-B` joins `/events/room1/members/uid-B` with valid `joinCode` but sets `{"role": "owner"}`.
7. **Wrong Join Code Intrusion** — Outsider `uid-C` attempts to create `/events/room1/members/uid-C` with `{"joinCode": "WRONG1"}`.
8. **Non-Member Entry Write** — Outsider `uid-C` (not in `members`) attempts to write `/events/room1/entries/e99`.
9. **Entry Immutability Tampering** — Member attempts `update` on existing `/events/room1/entries/e1` to change `groups` from `1` to `99`.
10. **Out-of-Bounds Value Poisoning** — Member updates `/events/room1` setting `{"unitCost": 999999999}` or `{"unitCost": "free"}`.
11. **ID Poisoning / Oversized String** — User attempts to create `/events/bad$id!with*symbols` or sets `name` to a 500-character string.
12. **Privilege Escalation on `/admins`** — Authenticated user attempts to create `/admins/{myUid}` to grant themselves admin privileges.

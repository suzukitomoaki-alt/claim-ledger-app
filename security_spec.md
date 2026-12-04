# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & Email Verification**: All read and write operations require `request.auth != null` and `request.auth.token.email_verified == true`.
2. **Ownership & Admin Isolation**:
   - `/users/{userId}` contains PII (`email`). Only the owner (`request.auth.uid == userId`) or a verified admin may read or write their profile. Blanket reads and `list` queries across other users are prohibited.
   - `/claims/{claimId}` documents belong to their `authorId` (`authorId == request.auth.uid`). `allow list` restricts non-admin queries to `resource.data.authorId == request.auth.uid` without `get()`/`exists()`.
   - `/claims/{claimId}/activities/{activityId}` enforces the Master Gate against `/claims/{claimId}` using `exists()` and `get()`.
3. **Immutable Fields**: `authorId`, `reportNumber`, `createdAt` on `ClaimReport` cannot be modified after creation. `uid` and `createdAt` on `UserProfile` cannot be modified after creation.
4. **Ledger Field Integrity**:
   - `fiscalTerm` is an integer between `1` and `200`.
   - `recordType` is `'mistake'` or `'claim'`.
   - `receptionChannel` is `'email'`, `'phone'`, `'direct'`, or `'letter'`.
   - `specificItems` is a bounded list (1..24 items) containing only keys from the 24 approved category constants.
   - `companyLossAmount` is an integer `>= 0` and `<= 10000000000`.
5. **HStorage ExternalId Integrity (No Expiring URLs)**: `attachmentExternalIds` is strictly bounded to max 10 items (`list.size() <= 10`), every present element is validated against `^[A-Za-z0-9_-]{8,128}$`, and `attachmentFileNames` and `attachmentMimeTypes` lengths match `attachmentExternalIds` length.
6. **Google Drive View URL Integrity**: `driveFolderId` matches `^([A-Za-z0-9_-]{5,128})?$`, `driveFileUrls` is bounded to max 10 items with every URL restricted to `^https://(drive|docs)\.google\.com/.*$` (length 25..500), and `driveFileNames` length matches `driveFileUrls` length.
7. **Terminal State Locking**: Once `ClaimReport.status == 'closed'`, non-admin authors cannot modify the report.
8. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Write**: Creating `/claims/r1` without `request.auth` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Creating or reading as admin email with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Author Spoofing**: Creating `/claims/r2` with `authorId: "victim-uid"` != `request.auth.uid` -> `PERMISSION_DENIED`.
4. **Ghost / Shadow Field Injection**: Creating `/claims/r3` with an extra field `isApproved: true` -> `PERMISSION_DENIED`.
5. **PII Blanket Read**: User A attempting `get` or `list` on `/users/userB` -> `PERMISSION_DENIED`.
6. **Self-Assigned Admin Escalation**: Regular user writing `/admins/{uid}` -> `PERMISSION_DENIED`.
7. **Invalid ExternalId / Signed URL Poisoning**: Creating `/claims/r4` with `attachmentExternalIds: ["https://signed.url/expired?sig=abc"]` or 11 elements -> `PERMISSION_DENIED`.
8. **Invalid Specific Item / Negative Loss Amount**: Creating or updating a report with `specificItems: ["unknown_item"]` or `companyLossAmount: -5000` -> `PERMISSION_DENIED`.
9. **Closed Report Mutation**: Non-admin author updating a report whose `existing().status == 'closed'` -> `PERMISSION_DENIED`.
10. **Immortal Field Tampering**: Updating `authorId`, `reportNumber`, or `createdAt` on an existing report -> `PERMISSION_DENIED`.
11. **Client-Forged Timestamp**: Creating a report with `createdAt` in the past instead of `request.time` -> `PERMISSION_DENIED`.
12. **Orphaned Activity Write**: Creating `/claims/nonexistent/activities/a1` where parent report does not exist or belongs to another user -> `PERMISSION_DENIED`.

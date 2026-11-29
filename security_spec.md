# Security Specification — Sistem Administrasi Guru PAI SMK Negeri Karangpucung

## 1. Data Invariants

1. **Zero-Trust Default Deny**: Every path not explicitly matched under `/databases/{database}/documents` is rejected.
2. **Email Verification Gate**: All standard reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Bootstrapped & Registry Admin Isolation**: Admin privileges apply only when `(request.auth.token.email == 'datakeluarga12@gmail.com' && request.auth.token.email_verified == true)` or `exists(/databases/$(database)/documents/admins/$(request.auth.uid))`. Custom client token claims are never trusted.
4. **No Self-Promotion / RBAC Immutability**: A non-admin creating `users/{uid}` must have `role == 'guru'`, `aktif == true`, and `uid == request.auth.uid`. Non-admins updating their own profile may only modify `['nama_lengkap', 'nip', 'seeded', 'updatedAt']` and cannot alter `role`, `aktif`, `uid`, `email`, or `createdAt`.
5. **PII Isolation**: User profiles (`users/{uid}`) contain PII (`email`, `nip`) and may only be read by the owning user or an admin.
6. **Strict Ownership & Immutability**: Every `administrasi_items/{itemId}` document requires `ownerId == request.auth.uid` on creation, keeps `ownerId`, `sheet`, and `createdAt` immutable on updates, and limits `sharedRead == true` strictly to `KALENDER` and `CP`.
7. **Temporal & Schema Integrity**: `createdAt == request.time` on creation, `updatedAt == request.time` on creation and updates. Every string field and path variable is bounded by explicit `.size()` checks and `isValidId()` regex `^[a-zA-Z0-9_\-]+$`. No Ghost/Shadow keys allowed (`keys().hasAll(...) && keys().hasOnly(...)` on create; `affectedKeys().hasOnly(...)` on update).
8. **Secure List Queries**: `allow list` rules evaluate `resource.data` directly without `get()`/`exists()` DB lookups to prevent O(n) cost explosions and client-only filtering bypasses.
9. **CBT Cryptographic Token & Answer Isolation**: `/cbt_exams/{examId}` stores only `token_hash` and per-question SHA-256 `answer_digest` (never plaintext `token` or `kunci_jawaban`); plaintext secrets live exclusively in teacher-only `/cbt_exam_secrets/{examId}`. Unauthenticated student `list` queries on `/cbt_exams` and `/cbt_attempts` are denied.
10. **CBT Attempt Terminal State Locking & Token Gate**: Creating `/cbt_attempts/{attemptId}` verifies via `get()` that the referenced exam is `aktif == true`, has token menu enabled (`!('tampilkan_token' in exam) || exam.tampilkan_token == true`), and `incoming().token_hash == exam.token_hash`, starts strictly at `status == 'sedang_mengerjakan'`, `pelanggaran_count == 0`, and rejects student updates once terminal (`status in ['selesai', 'terkunci']`). Only the owning teacher or admin may unlock or delete attempts.
11. **Exact-NIS Student Lookup Isolation**: `/cbt_student_lookup/{nisId}` exposes only `{ nis, nama_siswa, kelas, tahun_pelajaran }` for single-document `get` by exact NIS (`isValidId(nisId)`). Unauthenticated `list` queries are forbidden to block student roster scraping, and writes are strictly restricted to verified teachers/admins.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Malicious Payload / Context | Expected Result |
|---|-------------------|---------------|-----------------------------|-----------------|
| 1 | `/users/{uid}` | **Privilege Escalation on Create** | Guru signs in and attempts `setDoc(/users/guruUid, { uid: 'guruUid', role: 'admin', aktif: true, ... })` | `PERMISSION_DENIED` |
| 2 | `/users/{uid}` | **Privilege Escalation on Update** | Guru attempts `updateDoc(/users/guruUid, { role: 'admin', updatedAt: serverTimestamp() })` | `PERMISSION_DENIED` |
| 3 | `/admins/{uid}` | **Unauthorized Admin Registry Write** | Non-admin user attempts `setDoc(/admins/guruUid, { uid: 'guruUid', ... })` | `PERMISSION_DENIED` |
| 4 | `/users/{otherUid}` | **PII Cross-User Read** | Guru A attempts `getDoc(/users/guruB)` or unfiltered `getDocs(/users)` | `PERMISSION_DENIED` |
| 5 | `/users/{uid}` | **Unverified Email Spoof** | Attacker with `email: 'datakeluarga12@gmail.com'`, `email_verified: false` attempts admin write | `PERMISSION_DENIED` |
| 6 | `/administrasi_items/{id}` | **Identity Spoofing on Create** | Guru A sends `ownerId: 'guruB'` when creating a Modul Ajar | `PERMISSION_DENIED` |
| 7 | `/administrasi_items/{id}` | **Shadow / Ghost Field Injection** | Guru A creates item with extra field `isApproved: true` | `PERMISSION_DENIED` |
| 8 | `/administrasi_items/{id}` | **Cross-Teacher Record Tampering** | Guru B attempts `updateDoc` or `deleteDoc` on Guru A's `MODUL_AJAR` | `PERMISSION_DENIED` |
| 9 | `/administrasi_items/{id}` | **Shared Read Forgery** | Guru A attempts creating `BANK_SOAL` with `sharedRead: true` to expose private exam bank | `PERMISSION_DENIED` |
| 10 | `/administrasi_items/{id}` | **Client Timestamp Tampering** | Guru A creates record with backdated `createdAt: new Date('2020-01-01')` instead of `request.time` | `PERMISSION_DENIED` |
| 11 | `/administrasi_items/{longId}` | **Path Variable / Resource Poisoning** | Attacker targets document ID > 128 chars or containing invalid symbols `../hack` | `PERMISSION_DENIED` |
| 12 | `/settings/school` | **Non-Admin School Config Hijack** | Guru attempts updating `settings/school` (`tahun_pelajaran_aktif`, `jadwal_mengajar`) | `PERMISSION_DENIED` |
| 13 | `/cbt_exam_secrets/{examId}` | **Student Secret Theft** | Unauthenticated student or another teacher attempts `getDoc(/cbt_exam_secrets/exam1)` | `PERMISSION_DENIED` |
| 14 | `/cbt_attempts/{attemptId}` | **Forged Token / Hidden Exam Bypass** | Student attempts `setDoc(/cbt_attempts/...)` with invalid `token_hash`, inactive exam, or `tampilkan_token == false` | `PERMISSION_DENIED` |
| 15 | `/cbt_attempts/{attemptId}` | **Post-Submit / Post-Lock Tampering** | Student updates attempt whose `status` is `'selesai'` or `'terkunci'` to raise `nilai_skor` or reset `pelanggaran_count` | `PERMISSION_DENIED` |
| 16 | `/cbt_attempts` | **Unauthenticated Exam Roster Scrape** | Unauthenticated client calls `getDocs(/cbt_attempts)` or `getDocs(/cbt_exams)` | `PERMISSION_DENIED` |
| 17 | `/user_invites/{inviteId}` | **Unauthorized User Invite Creation / Listing** | Non-admin user attempts creating a pre-registered user invite or listing other users' invites | `PERMISSION_DENIED` |
| 18 | `/cbt_student_lookup` | **Unauthenticated Student Roster Scrape** | Unauthenticated client calls `getDocs(/cbt_student_lookup)` or attempts to write student lookup entry | `PERMISSION_DENIED` |

# Enterprise Document Management System (EDMS) — Implementation Plan & Development Tracker

**Module:** Enterprise Document Management & Security (`DOC-01` to `DOC-16`)  
**Status:** `Completed through Phase 5 (Phase 6 Skipped / Deferred)`  
**Last Updated:** 2026-12-02  
**Target Codebase:** `Interlink/backend` (Express 5 + MySQL2 + Socket.IO) & `Interlink/frontend` (React 19 + Vite 8 + Tailwind CSS v4)

---

## 1. Phase Progress Overview

| Phase | Scope | Key Screens | Status | Progress | Target Notes |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Phase 1** | Core Repository, Private Vault, Quotas & Organization | `DOC-01`, `DOC-02`, `DOC-03`, `DOC-05` | ✅ Completed | 100% | Foundation, vault storage, folders, search, archive/trash |
| **Phase 2** | Classification, Granular Permissions, Sharing & Access Requests | `DOC-06`, `DOC-07`, `DOC-11`, `DOC-12` | ✅ Completed | 100% | 5 tiers, 13-action ACL, MFA step-up, instant revocation |
| **Phase 3** | Secure Document Viewer, Rendering & Anti-Exfiltration | `DOC-04`, `DOC-08` | ✅ Completed | 100% | Rendered previews, tokenized streams, dynamic watermarks |
| **Phase 4** | Version History, Approvals, Comments, Retention & Legal Hold | `DOC-09`, `DOC-10`, `DOC-15` | ✅ Completed | 100% | Revision diff/restore, workflows, expiry & legal holds |
| **Phase 5** | Audit Center, DLP Engine, MDM Posture & Enterprise Reports | `DOC-13`, `DOC-14`, Reports | ✅ Completed | 100% | Content-free forensic audit, DLP alerts, 8 reports |
| **Phase 6** | Mobile Secure Viewer, Hardening & Acceptance Verification | `DOC-16`, Security Tests | ⏭️ Skipped / Deferred | — | Skipped per user (mobile functionality not needed for now) |

> **Legend:** ⬜ Not Started · 🟡 In Progress · ✅ Completed · ⏭️ Skipped / Deferred · ⛔ Blocked

---

## 2. Architectural Guardrails & Codebase Integration

1. **Zero Public Storage Exposure (Critical):**
   - `backend/config/uploadConfig.js` and `backend/index.js` currently mount `/uploads` statically when `UPLOAD_SERVE_METHOD === 'express'`.
   - Protected EDMS files **must never** be stored in `uploads/` or exposed via `express.static`. Store binaries in an isolated `backend/private_vault/` (or private S3/R2/MinIO bucket) accessible only through authenticated, permission-checked streaming endpoints.
2. **Multi-Tenant & Multi-Company Scoping:**
   - All EDMS tables and queries must filter by `organization_id` (`tenant_id`) and `company_id`, respecting `verifyToken` and `x-company-id` header switching in `backend/middleware/authMiddleware.js`.
3. **RBAC Master Registration:**
   - Register EDMS masters in `backend/models/userTypeModel.js` (`MASTERS`) and `frontend/src/pages/admin/user/CreateUserType.jsx` (`PERMISSION_SECTIONS`):
     - `documents` (Document Center & workspace)
     - `document_approvals` (Approval Center)
     - `document_policies` (Classification & Watermark settings)
     - `document_audit` (Audit Center, DLP & Security Alerts, Reports)
     - `document_retention` (Retention, Archive & Legal Hold)
4. **UI/UX Compliance (`.cursorrules` & `UI_SPECIFICATION.md`):**
   - Strict tokens: Primary `#17365D`, Accent `#2878C7`, Canvas `#F6F8FB`, Text `#17212F` / `#5B6573`, Borders `#E2E8F0`, 4px spacing base.
   - All screens must implement all **6 UI states**: `loading skeleton`, `empty`, `no search results`, `error/retry`, `permission-denied`, and `success`.
   - **Strict Exclusion:** Do NOT implement purchase-request approvals anywhere.

---

## 3. Phase-by-Phase Development Checklist

### Phase 1 — Core Repository, Private Vault, Quotas & Organization
**Objective:** Build private storage, spaces (personal, department, team, project), nested folders, bulk drag-and-drop upload, metadata/labels/priority, quotas, file-type policies, advanced search, and archive/recovery.

#### 1.1 Database Schema (`backend/models/documentModel.js`)
- [x] `doc_teams` & `doc_team_members`: Team entities scoped by `organization_id`, `company_id` (alongside existing `departments` and `projects`).
- [x] `doc_spaces`: `space_type` (`personal`, `department`, `team`, `project`), owner/department/team/project FKs, `quota_bytes`, `used_bytes`.
- [x] `doc_folders`: `space_id`, `parent_folder_id`, `materialized_path`, `name`, `is_archived`, `deleted_at`.
- [x] `documents`: `space_id`, `folder_id`, `doc_code`, `title`, `description`, `current_version_id`, `classification_id`, `priority` (`low`, `medium`, `high`, `urgent`), `labels_json`, `custom_metadata_json`, `owner_id`, `status` (`scanning`, `active`, `pending_approval`, `rejected`, `archived`, `quarantined`), `is_archived`, `archived_at`, `deleted_at`, `purge_after_at`.
- [x] `document_versions`: `document_id`, `version_number`, `storage_key` (UUID), `original_filename`, `mime_type`, `extension`, `size_bytes`, `sha256_hash`, `scan_status` (`pending`, `clean`, `infected`, `unsupported`), `revision_notes`, `uploaded_by`.
- [x] `doc_storage_policies`: Per-tenant, company, department, or user `max_storage_bytes`, `max_file_size_bytes`, `allowed_extensions_json`, `blocked_extensions_json`, `unsupported_handling_mode` (`store_no_preview`, `block_upload`, `quarantine`).
- [x] Wire `initDocumentTables()` into `backend/index.js` startup.

#### 1.2 Backend Services & APIs
- [x] Create `backend/services/vaultStorageService.js` (isolated `backend/private_vault/{orgId}/{companyId}/{uuid}`, SHA-256 hashing, path traversal guard).
- [x] Create `backend/services/docUploadPolicyService.js` (file-type/extension allow/blocklists, max file size limits, and previewable/unsupported format policy validation).
- [x] Create `backend/middleware/docUploadMiddleware.js` (Multer temp staging, file-size limit, extension/MIME policy, atomic quota verification).
- [x] Create `backend/controllers/documentController.js` & `backend/routes/documentRoutes.js` and mount at `/api/documents` in `backend/index.js`:
  - [x] Spaces CRUD & auto-provisioning for personal/department/team/project spaces.
  - [x] Folder tree CRUD & drag-and-drop reparenting with cycle check.
  - [x] Single & bulk upload (`POST /api/documents/upload-batch`) + metadata/labels/priority updates.
  - [x] Advanced search (`GET /api/documents/search`) + integrate EDMS results into `searchAllRecords` in `backend/controllers/searchController.js`.
  - [x] Archive, soft-delete (Recycle Bin), and restore endpoints.
  - [x] Storage quota & file policy admin endpoints.
- [x] Register `documents` master in `backend/models/userTypeModel.js` and `frontend/src/pages/admin/user/CreateUserType.jsx`.

#### 1.3 Frontend Screens (`frontend/src/api/documentApi.js`, `frontend/src/pages/documents/`)
- [x] **`DOC-01` Document Center** (`/documents`): Left rail (`My Documents`, `Shared with Me`, `Department Docs`, `Team Spaces`, `Project Files`, `Archived`, `Trash`), quota meter, advanced filter bar, grid/list toggle.
- [x] **`DOC-02` Folder Explorer**: Breadcrumb navigation, nested tree, drag-and-drop move & upload.
- [x] **`DOC-03` Upload Document Modal**: Multi-file dropzone, classification/space/labels/priority/metadata editor, virus/malware scan progress indicator, unsupported format & quota feedback.
- [x] **`DOC-05` Document Details & Metadata** (`/documents/:id`): Lifecycle status, author, size, tags, priority, linked entities.
- [x] Add `Documents` navigation link in `frontend/src/components/Sidebar.jsx` and routes in `frontend/src/routes.jsx`.

#### Phase 1 Verification Gate
- [x] Uploaded files never appear under `/uploads` or any static Express path.
- [x] Uploads exceeding tenant/department/user quota or blocked extensions are rejected cleanly.
- [x] All 6 UI states implemented on `DOC-01`, `DOC-02`, `DOC-03`, `DOC-05`.

---

### Phase 2 — Classification Tiers, Granular Permissions, Sharing & Access Requests
**Objective:** Implement configurable classification tiers, 13-action granular ACLs, group/entity sharing, disabled-by-default public links, MFA step-up, access requests, and immediate revocation.

#### 2.1 Database Schema
- [x] `doc_classification_policies`: `Public`, `Internal`, `Confidential`, `Highly Confidential`, `Restricted` per tenant/company with `require_watermark`, `allow_download_default`, `allow_print_default`, `allow_copy_default`, `allow_external_share`, `require_mfa_view`, `require_mfa_download`, `require_managed_device`, `force_rendered_preview_only`, `session_ttl_seconds`.
- [x] `document_permissions` & `folder_permissions`: Principals (`user`, `department`, `team`, `project`, `user_type`) × 13 permissions:
  - `can_view`, `can_download_original`, `can_print`, `can_copy_text`, `can_edit`, `can_comment`, `can_share_internal`, `can_share_external`, `can_upload_version`, `can_delete`, `can_restore`, `can_manage_permissions`, `can_approve`
  - Plus `expires_at`, `granted_by`, `revoked_at`, `revoked_by`.
- [x] `doc_share_links`: `token_hash`, `link_type` (`internal`, `external_authenticated`), `is_public_enabled` (`DEFAULT FALSE`), `recipient_email`, `require_otp_mfa`, `allow_download`, `expires_at`, `view_count`, `revoked_at`.
- [x] `doc_mfa_challenges`: Short-lived OTP challenges for step-up authentication.
- [x] `doc_access_requests`: `document_id`, `requester_id`, `requested_permissions_json`, `justification`, `status`, `approver_id`, `grant_expires_at`, `decided_at`.
- [x] `doc_access_reviews` & `doc_access_review_items`: Periodic access review campaigns and reviewer decisions (`keep` / `revoke`).

#### 2.2 Backend Services & APIs
- [x] Create `backend/services/docPermissionService.js` (effective ACL resolver intersecting user/group/folder grants with `doc_classification_policies` ceiling).
- [x] Implement MFA step-up challenge & verification using `sendOtpEmail` in `backend/services/emailService.js`.
- [x] Implement immediate permission & share-link revocation APIs (`revoked_at = NOW()` + session invalidation + Socket.IO `doc_access_revoked` event in `backend/socket.js`).
- [x] Implement access request workflow APIs (submit request, owner/manager approve or deny, auto-grant with expiry).
- [x] Implement periodic access review campaign APIs.
- [x] Register `document_policies` master in `userTypeModel.js` & `CreateUserType.jsx`.

#### 2.3 Frontend Screens
- [x] **`DOC-06` Document Permissions Matrix**: Principals (`Employee`, `Department`, `Team`, `Project Members`) × 13 permissions grid, expiry date, effective-permission preview, instant revoke.
- [x] **`DOC-07` Classification Policies** (`/documents/settings/classifications`): Admin policy editor for the 5 classification tiers.
- [x] **`DOC-11` Document Sharing Dialog**: Internal sharing tab (employees/departments/teams/projects) + External authenticated sharing tab (public links disabled by default, mandatory expiry, MFA/password/download toggles, revocation table).
- [x] **`DOC-12` Document Access Request** & **Sharing/Access Requests Inbox** (`/documents/access-requests`): Request form on `403` and owner/manager approval queue + periodic access review UI.

#### Phase 2 Verification Gate
- [x] Public links are disabled by default and blocked for `Confidential`+ unless explicitly permitted by policy.
- [x] Revoking a permission immediately blocks subsequent API calls.
- [x] MFA step-up challenge triggers and enforces verification before granting access on MFA-gated tiers.

---

### Phase 3 — Secure Document Viewer, Rendering & Anti-Exfiltration Controls
**Objective:** Render restricted previews server-side without exposing original binaries, enforce UI/API anti-exfiltration controls, and apply configurable dynamic watermarks.

#### 3.1 Database Schema
- [x] `doc_viewer_sessions`: `id` (UUID), `user_id`, `organization_id`, `document_id`, `version_id`, `device_id`, `ip_address`, `session_token_hash`, `granted_capabilities_json`, `mfa_verified`, `expires_at`, `revoked_at`, `last_heartbeat_at`.
- [x] `doc_watermark_policies`: Per-tenant/company/classification watermark config (`tokens_json`, `privacy_mask_email`, `privacy_mask_ip`, `opacity`, `rotation_deg`, `font_size`, `density`, `color`).

#### 3.2 Backend Rendering & Streaming Pipeline
- [x] Create `backend/services/docRenderService.js`:
  - [x] PDF → metadata-stripped single-page server-watermarked PDF slices rendered on frontend `<canvas>` via `pdfjs-dist`.
  - [x] Images (`PNG`, `JPEG`, `WebP`) → EXIF-stripped stream (with server-side watermark SVG frame when watermarking is active).
  - [x] Office (`DOCX`, `XLSX`, `CSV`) & Text → server-side sanitized paginated HTML/sheet/text payloads (`mammoth` / `xlsx`) without exposing raw original binaries.
  - [x] Unsupported formats → safe metadata-only preview card; original download allowed only if `can_download_original && scan_status === 'clean'`.
- [x] Implement secure viewer endpoints:
  - [x] `POST /api/documents/:id/viewer-session` (ACL + classification + MFA check → short-lived session token + watermark payload).
  - [x] `GET /api/documents/viewer/:sessionId/page/:pageNum` (re-validates session & live ACL on every request; sets `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`).
  - [x] `GET /api/documents/:id/download` (strictly enforces `can_download_original`, classification, MFA; streams original with `Content-Disposition: attachment`).
  - [x] `POST /api/documents/viewer/:sessionId/telemetry` (logs observable client `print_attempt`, `copy_attempt`, `share_attempt`, `context_menu`, `visibility_blur`, `devtools_shortcut`, `watermark_tamper`).

#### 3.3 Frontend Screens
- [x] **`DOC-04` Secure Document Viewer** (`/documents/:id/view`):
  - [x] Page-by-page canvas/image viewer (no raw PDF `<iframe src>` or public URLs).
  - [x] Dynamic diagonal watermark overlay (`{user_name}`, `{employee_id}`, `{company_name}`, `{email}`, `{timestamp}`, `{doc_code}`, `{ip_address}`) with MutationObserver tamper guard.
  - [x] Conditional disabling of download/print/copy UI controls, right-click block, `user-select: none`, and `Ctrl/Cmd+P/S/C` interception with telemetry logging.
  - [x] Socket.IO `doc_access_revoked` listener that clears rendered state immediately on revocation.
  - [x] Side drawer for metadata & active security controls.
- [x] **`DOC-08` Dynamic Watermark Settings** (`/documents/settings/watermark`): Token picker, privacy toggles, opacity (10%–50%), angle, font size, live preview.

#### Phase 3 Verification Gate
- [x] A user without `download_original` cannot fetch original bytes via UI or direct API request (`403`).
- [x] Active viewer session fails immediately on the next page fetch and via Socket.IO push when permission is revoked.
- [x] Response headers on content endpoints prevent browser/proxy caching (`no-store, private`).

---

### Phase 4 — Version History, Approvals, Comments, Retention & Legal Hold
**Objective:** Manage full document revision lifecycle, multi-stage release approvals, retention policies, expiry reminders, archival, legal holds, and secure deletion.

#### 4.1 Database Schema
- [x] `doc_comments`: Threaded comments & page annotations (`document_id`, `version_id`, `page_number`, `user_id`, `body`, `parent_comment_id`, `resolved_at`).
- [x] `doc_approval_workflows` & `doc_approval_steps`: Multi-stage review definitions and per-document approval steps (`pending`, `approved`, `rejected`, `changes_requested`).
- [x] `doc_retention_policies`: Scope (`classification_id` / `folder_id`), `retention_days`, `expiry_reminder_days_json`, `post_retention_action` (`archive`, `require_review`, `secure_delete`).
- [x] `doc_legal_holds` & `doc_legal_hold_items`: Legal hold matters locking documents/folders against deletion or retention purge.

#### 4.2 Backend Services & Daemon
- [x] Version upload (`can_upload_version`), version comparison metadata/text diff, and non-destructive version restore (`can_edit`).
- [x] Multi-stage approval submission & decision endpoints (`can_approve`), with notifications via `notifyUser` (`notificationModel.js`).
- [x] Extend `startReminderDaemon` in `backend/services/reminderDaemon.js` with `runDocumentGovernanceSweep()`:
  - [x] Expiry reminder alerts (in-app + email).
  - [x] Auto-archival and secure deletion (`vaultStorageService.secureDeleteVersion()`), strictly skipping any item under active `doc_legal_holds`.
- [x] Register `document_approvals` and `document_retention` masters in `userTypeModel.js` & `CreateUserType.jsx`.

#### 4.3 Frontend Screens
- [x] **`DOC-09` Version History**: Revision timeline (`v1.0`, `v1.1`, `v2.0`), revision notes, side-by-side compare, upload new version, restore version.
- [x] **`DOC-10` Document Approval Center** (`/documents/approvals`): Pending review queue, multi-stage stepper, approve/reject/request-changes actions.
- [x] **`DOC-15` Retention, Archive & Legal Hold** (`/documents/governance/retention`): Retention rules, expiring documents view, archive browser, Legal Hold create/release manager.

#### Phase 4 Verification Gate
- [x] Documents under active Legal Hold cannot be soft-deleted, purged, or destroyed by users or retention sweeps.
- [x] Restoring an older version preserves prior version history and audit trail.

---

### Phase 5 — Audit Center, DLP Engine, MDM Posture & Enterprise Reports
**Objective:** Provide immutable forensic audit logging (without sensitive content), DLP anomaly detection, endpoint/MDM integration hooks, and all 8 governance reports.

#### 5.1 Database Schema
- [x] `doc_audit_logs`: Append-only table recording `organization_id`, `company_id`, `actor_user_id`, `actor_name`, `document_id`, `version_id`, `doc_code`, `action`, `outcome` (`success`, `denied`, `blocked`), `ip_address`, `device_id`, `device_trust_status`, `metadata_json` (strictly **no** file contents or body text), `created_at`.
- [x] `doc_dlp_policies`: Rules for unmanaged devices (`user_devices` + MDM posture), mass download/view velocity, off-hours spikes, external sharing of high-risk tiers.
- [x] `doc_security_alerts`: Detected incidents (`severity`, `rule_id`, `user_id`, `document_id`, `status`, `details_json`, `resolved_by`, `resolved_at`).
- [x] `device_mdm_posture`: Synced endpoint compliance state (`device_id`, `provider`, `is_managed`, `is_compliant`, `disk_encrypted`, `os_version`, `synced_at`).

#### 5.2 Backend Services & APIs
- [x] Create `backend/services/docAuditService.js` (immutable inserts for views, denials, download attempts/completions, detectable print/share attempts, permission changes, edits, versions, delete/restore, approvals; forwards summary events to `auditLogModel.js` where appropriate).
- [x] Create `backend/services/docDlpService.js` (real-time rule evaluation on viewer session, download, and sharing; triggers alerts and automatic session revocation when configured).
- [x] Create `backend/services/mdmIntegrationService.js` (authenticated webhook/API connector for Intune/Jamf/EDR posture updates).
- [x] Build 8 reporting endpoints (`GET /api/documents/reports/*`):
  1. Storage (tenant, company, department, space, user)
  2. Access history
  3. Sharing (internal & external links)
  4. Expiring documents
  5. Pending approvals
  6. Version activity
  7. Classification inventory
  8. Security & DLP incidents
- [x] Register `document_audit` master in `userTypeModel.js` & `CreateUserType.jsx` (role-limited access).

#### 5.3 Frontend Screens
- [x] **`DOC-13` Document Audit Log** (`/documents/audit`): Filterable forensic log, role-limited access guard, transparent monitoring & retention period notice banner.
- [x] **`DOC-14` DLP & Security Alerts** (`/documents/security/dlp`): Alert triage queue, rule configurator, MDM posture dashboard, one-click session/share revocation.
- [x] **Document Reports Hub** (`/documents/reports`): Interactive dashboard for all 8 enterprise reports.

#### Phase 5 Verification Gate
- [x] Audit log records every required action with actor, tenant, resource, action, time, and outcome, and contains zero sensitive document content.
- [x] Unmanaged device / velocity threshold triggers DLP alert and enforces configured block/MFA action.
- [x] Unauthorized users receive `403` (`permission-denied` UI state) on Audit Center and DLP screens.

---

### Phase 6 — Mobile Secure Viewer (`DOC-16`), Hardening & Acceptance Verification
**Objective:** Optimize the secure viewer for mobile form factors, expose native mobile security policy hooks, and execute full acceptance testing.

#### 6.1 Mobile Secure Viewer (`DOC-16`)
- [ ] Responsive mobile web secure viewer mode (`DOC-16`) with pinch-zoom, swipe pagination, compact dynamic watermark, long-press/copy suppression, and background/visibility blur curtain (`visibilitychange` / `blur`).
- [ ] Native mobile security policy contract on `POST /api/documents/:id/viewer-session` (`requireFlagSecure`, `iosScreenCaptureBlur`, `requireBiometricReauth`, `blockOfflineCache`) + header validation (`X-Client-Platform`, biometric assertion nonce) ready for Android (`FLAG_SECURE`) and iOS clients.

#### 6.2 End-to-End Acceptance & Security Verification (`backend/scripts/testDocumentSecurity.js`)
- [ ] **AC-1:** Restricted document returns `401`/`403`/`404` on unauthenticated public URLs, static paths, and disabled share links.
- [ ] **AC-2:** User without `download_original` cannot retrieve original bytes via UI or direct API (`GET /api/documents/:id/download` -> `403`; viewer returns rendered preview only).
- [ ] **AC-3:** Permission revocation invalidates active `doc_viewer_sessions` immediately, emits `doc_access_revoked`, and blocks subsequent page requests.
- [ ] **AC-4:** Audit events capture actor, tenant, resource, action, timestamp, and outcome without storing sensitive document content.
- [ ] Run `frontend` lint/build (`npm run lint`, `npm run build`) and backend test suite with zero regressions.

---

## 4. Key Screens Inventory (`DOC-01` to `DOC-16`)

| Screen ID | Screen Name | Route / Modal | Phase | Status |
| :--- | :--- | :--- | :---: | :---: |
| `DOC-01` | Document Center | `/documents` | Phase 1 | ✅ |
| `DOC-02` | Folder Explorer | `/documents/spaces/:spaceId` / nested view | Phase 1 | ✅ |
| `DOC-03` | Upload Document Modal | Modal in Document Center | Phase 1 | ✅ |
| `DOC-04` | Secure Document Viewer | `/documents/:id/view` | Phase 3 | ✅ |
| `DOC-05` | Document Details & Metadata | `/documents/:id` | Phase 1 | ✅ |
| `DOC-06` | Document Permissions Matrix | Tab / Modal on `DOC-05` | Phase 2 | ✅ |
| `DOC-07` | Classification Policies | `/documents/settings/classifications` | Phase 2 | ✅ |
| `DOC-08` | Dynamic Watermark Settings | `/documents/settings/watermark` | Phase 3 | ✅ |
| `DOC-09` | Version History | Tab on `DOC-05` & Drawer in `DOC-04` | Phase 4 | ✅ |
| `DOC-10` | Document Approval Center | `/documents/approvals` | Phase 4 | ✅ |
| `DOC-11` | Document Sharing Dialog | Modal on `DOC-01` / `DOC-05` | Phase 2 | ✅ |
| `DOC-12` | Document Access Request | `/documents/access-requests` & 403 prompt | Phase 2 | ✅ |
| `DOC-13` | Document Audit Log | `/documents/audit` | Phase 5 | ✅ |
| `DOC-14` | DLP & Security Alerts | `/documents/security/dlp` | Phase 5 | ✅ |
| `DOC-15` | Retention, Archive & Legal Hold | `/documents/governance/retention` | Phase 4 | ✅ |
| `DOC-16` | Mobile Secure Document Viewer | Mobile view on `/documents/:id/view` | Phase 6 | ⏭️ Deferred |

---

## 5. Development & Decision Log

| Date | Phase | Update / Decision | Author |
| :--- | :--- | :--- | :--- |
| 2026-12-02 | Planning | Created 6-phase EDMS implementation plan and development tracker aligned with `UI_SPECIFICATION.md` (`DOC-01`–`DOC-16`), `MULTI_TENANT_ARCHITECTURE.md`, and `.cursorrules`. | Antigravity |
| 2026-12-02 | Phase 1 | Implemented private vault (`vaultStorageService.js`), malware/signature scan (`malwareScanService.js`), Phase 1 MySQL schema (`documentModel.js`), `/api/documents` endpoints, RBAC `documents` master, universal search integration, and `DOC-01`, `DOC-02`, `DOC-03`, `DOC-05` UI screens. | Antigravity |
| 2026-12-02 | Phase 2 | Implemented governance tables (`docGovernanceModel.js`), 13-action ACL & classification policy evaluator (`docPermissionService.js`), MFA step-up OTP, authenticated sharing links, access request & periodic review workflows (`docGovernanceController.js`), `document_policies` RBAC master, and `DOC-06`, `DOC-07`, `DOC-11`, `DOC-12` UI screens. | Antigravity |
| 2026-12-02 | Phase 3 | Implemented `doc_watermark_policies` & `doc_viewer_telemetry`, dynamic watermark privacy engine (`docWatermarkService.js`), controlled server-side renderer (`docRenderService.js` with `pdf-lib`, `mammoth`, `xlsx`, EXIF stripping), tokenized viewer sessions & telemetry (`docViewerController.js`), and `DOC-04` (`pdfjs-dist` canvas viewer) + `DOC-08` Watermark Settings UI. | Antigravity |
| 2026-12-02 | Phase 4 | Implemented lifecycle tables (`docLifecycleModel.js`), version upload/compare/restore, threaded comments, multi-stage approvals, retention & legal hold APIs (`docLifecycleController.js`), daemon expiry/archival sweep (`docGovernanceSweepService.js`), `document_approvals`/`document_retention` RBAC masters, and `DOC-09`, `DOC-10`, `DOC-15` UI screens. | Antigravity |
| 2026-12-02 | Phase 5 | Implemented content-free `doc_audit_logs`, DLP rule engine, security alerts, and MDM endpoint posture (`docAuditDlpModel.js`, `docAuditService.js`, `docDlpService.js`, `mdmIntegrationService.js`), wired real-time audit/DLP hooks across document controllers, exposed 8 enterprise reports & `document_audit` RBAC master (`docAuditDlpController.js`), and built `DOC-13`, `DOC-14`, and Document Reports UI screens. | Antigravity |
| 2026-12-02 | Phase 6 | Skipped / deferred Phase 6 (`DOC-16` Mobile Secure Viewer and Phase 6 hardening script) per user decision because mobile functionality is not needed for now. | Antigravity |
| 2026-12-02 | Cleanup | Removed malware/ClamAV/magic-byte scanning and quarantine flow (`malwareScanService.js`, `ScanBadge`, `doc_scan_updated`), keeping file-type, extension, max-size, and unsupported-format policy checks in `docUploadPolicyService.js`. | Antigravity |
| 2026-12-02 | Cleanup | Removed optional AES-256-GCM at-rest vault encryption layer (`vaultStorageService.js` `.meta.json` ciphering/deciphering and UI encryption badge), retaining isolated `private_vault` storage. | Antigravity |
| 2026-12-02 | Cleanup | Removed extra share-link password protection and max-views limit from `docGovernanceController.js`, `docAuditDlpController.js`, `DocumentShareDialog.jsx`, and `SharedDocumentPage.jsx`. | Antigravity |
| 2026-12-02 | Cleanup | Removed extra CSV & JSON export buttons from `DocumentAuditCenterPage.jsx` (`DOC-13`) and `DocumentReportsPage.jsx`. | Antigravity |

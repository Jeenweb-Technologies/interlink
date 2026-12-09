# Employee Performance Management — Implementation Plan

**Module:** Employee Performance Management (`PERF-01` to `PERF-10`)  
**Status:** `Planned`  
**Last Updated:** 2026-12-07  
**Target Codebase:** `Interlink/backend` (Express 5 + MySQL2 + Socket.IO) & `Interlink/frontend` (React 19 + Vite 8 + Tailwind CSS v4)  
**Design & Governance Baseline:** [UI_SPECIFICATION.md](../UI_SPECIFICATION.md) & [.cursorrules](../.cursorrules)

---

## 1. Scope & Core Capabilities

This module delivers end-to-end employee performance management inside Interlink with strict multi-tenant (`organization_id`, `company_id`) isolation, role-restricted access to sensitive reviews, controlled peer-feedback anonymity, and configurable retention/employee-access governance:

- **Goal Setting, KPIs & OKRs:** Company → Department → Team → Individual alignment tree with ownership, period, baseline/target/current measurement, weighted progress rollups, and regular check-ins.
- **KPI Library:** Standardized organizational & department KPIs with unit types, scoring direction, default targets, and data-source links.
- **Review Cycles & Templates:** Configurable appraisal cycles (Annual, Semi-Annual, Quarterly, Probation) with weighted templates, self-assessment, manager evaluation, calibration, release, and employee acknowledgement.
- **Peer Feedback & Controlled Anonymity:** 360° requested feedback and continuous praise/coaching with cycle-level anonymity modes, minimum-response anti-deduction thresholds, and disclosure timing controls.
- **Skills / Competency Profiles & Development Plans:** Competency rubrics (1–5 scale), self vs. manager-verified proficiency gaps, career aspirations, and trackable learning goals.
- **1:1 Check-ins, Feedback History & Performance Dashboards:** Structured manager–employee check-in agendas, mood tracking, action items, historical feedback timeline, and role-scoped KPI dashboards.
- **Role-Restricted Access, Retention & Employee Access Policy:** Row-level and field-level redaction (private manager notes, HR calibration notes), configurable retention periods, post-retention archive/anonymize/purge actions, legal holds, and audit logging.
- **Reports & Exports:** Filterable analytics by Employee, Team (Manager), Department, and Review Cycle with XLSX and PDF exports.

> **Strict Exclusion:** Purchase-request approval is strictly excluded from all schemas, routes, workflows, and UI surfaces.
> **Existing Placeholders:** Empty directories already exist at `frontend/src/pages/performance` and `frontend/src/components/performance`.

---

## 2. RBAC, Privacy, Anonymity & Retention Architecture

### 2.1 Permission Masters (`user_type_permissions`)
Extend `MASTERS` in `backend/models/userTypeModel.js` and `PERMISSION_SECTIONS` in `frontend/src/pages/admin/user/UserGroupMaster.jsx` and `frontend/src/pages/admin/user/CreateUserType.jsx` under **Operations & HR**:

| Master Key | Label | Intended Capabilities |
| :--- | :--- | :--- |
| `performance` | Performance & Goals | Dashboard, own Goals/OKRs, self-assessment, 1:1 check-ins, own skills & development plan, giving/requesting peer feedback |
| `performance_reviews` | Performance Manager Reviews | Manager review queue, team check-ins, team competency verification (scoped by `users.manager_id` / `departments.head_user_id`) |
| `performance_admin` | Performance Cycles, KPIs & Policies | KPI library governance, review cycle setup, templates, calibration overrides, retention & disclosure policies |
| `performance_reports` | Performance Reports | Read-only scoped analytics and XLSX/PDF exports by employee, team, department, and cycle |

### 2.2 Role-Restricted Access Matrix (Server-Enforced)
Enforced at query and DTO-serialization time in `backend/services/perfAccessService.js` (never via UI hiding alone):

| Data / Field | Employee (Subject) | Direct Manager / Dept Head | HR / Performance Admin |
| :--- | :--- | :--- | :--- |
| Own Goals, Check-ins, Skills, Dev Plan | Read / Write | Read / Verify (Direct Reports) | Read / Administer |
| Self-Assessment | Read / Write (until submitted) | Read (after submission) | Read |
| Manager Ratings & Summary | Hidden until `released_to_employee = 1` | Read / Write | Read / Calibrate |
| `private_manager_notes` | **Never visible** | Read / Write (Author/Manager) | Read (Audit/HR) |
| `hr_confidential_notes` | **Never visible** | **Never visible** | Read / Write |
| Calibrated Score Override | Visible as final score after release | Read | Read / Write |
| Peer Feedback Identity | Controlled by `anonymity_mode` & threshold | Controlled by `anonymity_mode` | Visible for safety/compliance |

### 2.3 Peer Feedback Controlled Anonymity & Disclosure Rules
Configured per organization policy and snapshotted onto each review cycle (`perf_review_cycles`) and feedback request (`perf_feedback_requests`):
- **Anonymity Modes:**
  - `ANONYMOUS_TO_SUBJECT`: Employee sees ratings and comments with `author_user_id` and reviewer name stripped (optional relationship tag such as `Peer` or `Cross-functional` if enabled). Manager sees identity unless hidden.
  - `DOUBLE_BLIND_AGGREGATE`: Reviewer identity stripped for both Employee and Manager; visible only to HR Admin for abuse/compliance escalation.
  - `NAMED`: Reviewer identity visible to Employee and Manager.
- **Minimum Response Threshold (`min_anonymous_responses`, default `3`):**
  - If submitted anonymous peer feedback count for a subject/cycle is below `min_anonymous_responses`, individual anonymous entries are withheld from the subject (replaced by a privacy threshold notice) so the recipient cannot deduce who wrote a response.
- **Disclosure Timing (`disclosure_timing`):**
  - `IMMEDIATE_ON_SUBMIT` — Disclosed once submitted (subject to threshold).
  - `ON_MANAGER_RELEASE` — Disclosed when the manager/cycle releases the review.
  - `AFTER_CYCLE_LOCK` — Disclosed only after calibration & cycle lock.

### 2.4 Retention & Employee Access Policy (`perf_policies`)
Org/company-scoped governance record (`organization_id`, `company_id`) covering:
- **Retention Schedule:** `retention_months` (e.g., 36, 60, 84) and `post_retention_action` (`ARCHIVE_READONLY` | `ANONYMIZE_COMMENTS` | `PURGE_SENSITIVE_NOTES`).
- **Legal / Dispute Hold:** `legal_hold` flag on `perf_reviews` blocks automated retention actions (matching Interlink's `document_retention` pattern).
- **Employee Access Controls:**
  - `allow_employee_export` (boolean — whether employees can download PDF copies of released reviews).
  - `require_employee_acknowledgement` (boolean — formal sign-off workflow after release).
  - `former_employee_access_days` (number of days post-deactivation if applicable, or immediate revocation).
  - `hide_calibration_notes_from_employee` (always enforced as `true` for HR confidential notes).
- **Audit Trail:** All sensitive review reads, calibration overrides, policy updates, retention sweeps, and report exports log to `audit_logs` via `createAuditLog` (`backend/models/auditLogModel.js`).

---

## 3. MySQL 8.x Database Schema

Create `backend/models/performanceModel.js` exporting `initPerformanceTables()`, initialized in `backend/index.js` inside `startServer()` alongside existing HR/Ops modules. All tables include `organization_id` and `company_id` with appropriate indexes and foreign keys to `users(id)` and `departments(id)`.

### 3.1 Governance, Libraries & Templates
- **`perf_policies`**
  - `id`, `organization_id`, `company_id`, `default_anonymity_mode`, `min_anonymous_responses`, `default_disclosure_timing`, `retention_months`, `post_retention_action`, `allow_employee_export`, `require_employee_acknowledgement`, `former_employee_access_days`, `updated_by`, `created_at`, `updated_at`
- **`perf_kpi_library`**
  - `id`, `organization_id`, `company_id`, `code`, `name`, `description`, `category`, `department_id` (nullable = org-wide), `unit_type` (`PERCENT` | `CURRENCY` | `COUNT` | `SCORE` | `HOURS` | `BOOLEAN`), `direction` (`HIGHER_IS_BETTER` | `LOWER_IS_BETTER` | `TARGET_RANGE`), `default_target`, `calculation_formula`, `data_source` (`MANUAL` | `TASKS` | `TIMESHEETS` | `TICKETS`), `is_active`, `created_by`, `created_at`, `updated_at`
- **`perf_competencies`**
  - `id`, `organization_id`, `company_id`, `name`, `category` (`CORE` | `LEADERSHIP` | `TECHNICAL` | `FUNCTIONAL`), `description`, `proficiency_scale_json` (1–5 behavioral anchors), `department_id` (nullable), `is_active`, `created_at`, `updated_at`
- **`perf_review_templates`**
  - `id`, `organization_id`, `company_id`, `name`, `description`, `rating_scale_json`, `sections_json` (weighted sections: Goals, Competencies, Core Values, Open Questions), `allow_self_assessment`, `allow_peer_feedback`, `is_active`, `created_by`, `created_at`, `updated_at`

### 3.2 Goals, OKRs & Check-ins
- **`perf_goals`**
  - `id`, `organization_id`, `company_id`, `parent_goal_id` (self-FK for alignment tree), `goal_type` (`OBJECTIVE` | `KEY_RESULT` | `KPI_TARGET`), `title`, `description`, `owner_user_id`, `department_id`, `kpi_id` (nullable FK to `perf_kpi_library`), `period_label` (e.g., `2026-Q4`), `start_date`, `end_date`, `metric_unit`, `baseline_value`, `target_value`, `current_value`, `progress_pct` (0–100), `weight_pct`, `status` (`DRAFT` | `ON_TRACK` | `AT_RISK` | `BEHIND` | `COMPLETED` | `CANCELLED`), `visibility` (`PUBLIC` | `DEPARTMENT` | `PRIVATE`), `created_by`, `created_at`, `updated_at`
- **`perf_goal_checkins`**
  - `id`, `goal_id`, `user_id`, `previous_value`, `new_value`, `progress_pct`, `confidence_level` (`HIGH` | `MEDIUM` | `LOW`), `note`, `created_at`

### 3.3 Review Cycles, Appraisals & Peer Feedback
- **`perf_review_cycles`**
  - `id`, `organization_id`, `company_id`, `name`, `cycle_type` (`ANNUAL` | `SEMI_ANNUAL` | `QUARTERLY` | `PROBATION`), `template_id`, `scope_type` (`COMPANY` | `DEPARTMENTS`), `scope_department_ids_json`, `start_date`, `end_date`, `self_review_deadline`, `peer_feedback_deadline`, `manager_review_deadline`, `calibration_deadline`, `anonymity_mode`, `min_anonymous_responses`, `disclosure_timing`, `status` (`DRAFT` | `ACTIVE` | `CALIBRATION` | `RELEASED` | `ARCHIVED`), `created_by`, `created_at`, `updated_at`
- **`perf_reviews`**
  - `id`, `organization_id`, `company_id`, `cycle_id`, `employee_id`, `manager_id`, `department_id`, `status` (`NOT_STARTED` | `SELF_IN_PROGRESS` | `SELF_SUBMITTED` | `MANAGER_IN_PROGRESS` | `CALIBRATION` | `RELEASED` | `ACKNOWLEDGED`), `self_ratings_json`, `self_summary`, `self_submitted_at`, `manager_ratings_json`, `manager_summary`, `private_manager_notes`, `hr_confidential_notes`, `calculated_score`, `calibrated_score`, `final_rating_label`, `released_to_employee`, `released_at`, `acknowledged_at`, `employee_acknowledgement_comment`, `legal_hold`, `retained_until`, `created_at`, `updated_at`
- **`perf_feedback_requests`**
  - `id`, `organization_id`, `company_id`, `cycle_id` (nullable), `subject_user_id`, `requester_user_id`, `reviewer_user_id`, `relationship_type` (`PEER` | `UPWARD` | `CROSS_FUNCTIONAL`), `anonymity_mode`, `status` (`PENDING` | `SUBMITTED` | `DECLINED` | `EXPIRED`), `due_date`, `created_at`, `updated_at`
- **`perf_feedback_entries`**
  - `id`, `organization_id`, `company_id`, `request_id` (nullable), `cycle_id` (nullable), `subject_user_id`, `author_user_id`, `feedback_type` (`PEER_360` | `CONTINUOUS_PRAISE` | `CONTINUOUS_COACHING` | `CHECKIN_NOTE`), `anonymity_mode`, `visibility_scope` (`SUBJECT_AND_MANAGER` | `MANAGER_ONLY` | `PRIVATE_TO_AUTHOR`), `ratings_json`, `strengths`, `growth_areas`, `is_disclosed_to_subject`, `created_at`

### 3.4 Check-ins, Skills Profiles & Development Plans
- **`perf_one_on_one_checkins`**
  - `id`, `organization_id`, `company_id`, `employee_id`, `manager_id`, `scheduled_at`, `status` (`SCHEDULED` | `COMPLETED` | `CANCELLED`), `employee_talking_points_json`, `manager_notes`, `private_manager_notes`, `action_items_json`, `mood_score` (1–5), `meeting_id` (nullable), `created_at`, `updated_at`
- **`perf_user_skills`**
  - `id`, `organization_id`, `company_id`, `user_id`, `competency_id`, `self_level` (1–5), `manager_level` (1–5, nullable), `target_level` (1–5), `evidence_notes`, `verified_by`, `verified_at`, `updated_at`
- **`perf_development_plans`**
  - `id`, `organization_id`, `company_id`, `user_id`, `manager_id`, `review_id` (nullable), `title`, `period_label`, `career_aspiration`, `status` (`DRAFT` | `ACTIVE` | `COMPLETED` | `ARCHIVED`), `created_at`, `updated_at`
- **`perf_learning_goals`**
  - `id`, `plan_id`, `user_id`, `competency_id` (nullable), `title`, `description`, `activity_type` (`COURSE` | `MENTORSHIP` | `PROJECT` | `CERTIFICATION` | `READING`), `resource_url`, `target_date`, `progress_pct`, `status` (`NOT_STARTED` | `IN_PROGRESS` | `COMPLETED`), `completion_evidence`, `created_at`, `updated_at`

---

## 4. Backend Services, Controllers & API Routes

### 4.1 Backend Files
- `backend/models/performanceModel.js` — DDL initialization & data-access queries.
- `backend/services/perfAccessService.js` — Direct-manager/dept-head scope checks, review DTO redaction, and peer-feedback anonymity + minimum-threshold filtering.
- `backend/services/perfScoreService.js` — Weighted OKR rollup (auto-calculating parent Objective `progress_pct` from child Key Results) and weighted review score calculation.
- `backend/services/perfExportService.js` — XLSX (`xlsx`) and PDF (`pdf-lib`) report export builders.
- `backend/services/perfRetentionService.js` — Retention sweep (respecting `legal_hold`) + deadline/release notifications via `notifyUser` (`backend/models/notificationModel.js`).
- `backend/controllers/performanceController.js` — Input validation, transaction handling, `createAuditLog` integration.
- `backend/routes/performanceRoutes.js` — Mounted at `["/api/performance", "/performance"]` in `backend/index.js` using `verifyToken` + `verifyPermission`.

### 4.2 API Endpoints (`/api/performance`)

| Group | Endpoints | Permission / Access |
| :--- | :--- | :--- |
| **Dashboard & 1:1s** | `GET /dashboard`<br>`GET /checkins`, `POST /checkins`, `PUT /checkins/:id` | `performance` (scoped to self / direct reports) |
| **KPI Library** | `GET /kpis`<br>`POST /kpis`, `PUT /kpis/:id`, `DELETE /kpis/:id` | `GET`: `performance`<br>Mutations: `performance_admin` |
| **Goals & OKRs** | `GET /goals`, `POST /goals`, `PUT /goals/:id`, `DELETE /goals/:id`<br>`POST /goals/:id/checkins` | `performance` (owner, manager, or admin; visibility respected) |
| **Policies & Templates** | `GET /policies`, `PUT /policies`<br>`GET /templates`, `POST /templates`, `PUT /templates/:id` | `performance_admin` |
| **Review Cycles** | `GET /cycles`, `POST /cycles`, `PUT /cycles/:id`<br>`POST /cycles/:id/launch`, `POST /cycles/:id/release` | `GET`: `performance`<br>Mutations: `performance_admin` |
| **Appraisals** | `GET /reviews/my`<br>`GET /reviews/team`<br>`GET /reviews/:id`<br>`PUT /reviews/:id/self`, `POST /reviews/:id/acknowledge`<br>`PUT /reviews/:id/manager`<br>`PUT /reviews/:id/calibrate` | `my/self/acknowledge`: subject<br>`team/manager`: `performance_reviews` (scoped)<br>`calibrate`: `performance_admin` |
| **Peer Feedback** | `GET /feedback/requests`, `POST /feedback/requests`<br>`POST /feedback/requests/:id/submit`, `POST /feedback/requests/:id/decline`<br>`GET /feedback/history`, `POST /feedback/continuous` | `performance` + `perfAccessService` anonymity & threshold guards |
| **Skills & Dev Plans** | `GET /competencies`, `POST /competencies`, `PUT /competencies/:id`<br>`GET /skills/:userId?`, `PUT /skills/:userId`<br>`GET /development-plans/:userId?`, `POST /development-plans`, `PUT /development-plans/:id`<br>`POST /development-plans/:id/learning-goals`, `PUT /learning-goals/:goalId`, `DELETE /learning-goals/:goalId` | Competency CRUD: `performance_admin`<br>User skills/IDP: self + direct manager + admin |
| **Reports & Exports** | `GET /reports/summary` (`employeeId`, `managerId`, `departmentId`, `cycleId`)<br>`GET /reports/export` (`format=xlsx\|pdf`) | `performance_reports` (managers scoped to their team/dept; HR/Admin org-wide) |

---

## 5. Frontend Architecture & Key Screens

### 5.1 Screen IDs, Routes & Permissions (`frontend/src/routes.jsx`)

| Screen ID | Key Screen | Route | Permission Master | Page File (`frontend/src/pages/performance/`) |
| :--- | :--- | :--- | :--- | :--- |
| `PERF-01` | Performance Dashboard | `/performance` | `performance` (`read`) | `PerformanceDashboardPage.jsx` |
| `PERF-02` | Goals & OKRs | `/performance/goals` | `performance` (`read`) | `GoalsOkrsPage.jsx` |
| `PERF-03` | Self-Assessment | `/performance/self-assessment/:reviewId?` | `performance` (`read`) | `SelfAssessmentPage.jsx` |
| `PERF-04` | Performance Reports | `/performance/reports` | `performance_reports` (`read`) | `PerformanceReportsPage.jsx` |
| `PERF-05` | KPI Library | `/performance/kpis` | `performance` (`read`) | `KpiLibraryPage.jsx` |
| `PERF-06` | Review Cycle Setup | `/performance/cycles` | `performance_admin` (`read`) | `ReviewCycleSetupPage.jsx` |
| `PERF-07` | Manager Review | `/performance/manager-review/:reviewId?` | `performance_reviews` (`read`) | `ManagerReviewPage.jsx` |
| `PERF-08` | Peer Feedback | `/performance/feedback` | `performance` (`read`) | `PeerFeedbackPage.jsx` |
| `PERF-09` | Skills Profile | `/performance/skills/:userId?` | `performance` (`read`) | `SkillsProfilePage.jsx` |
| `PERF-10` | Development Plan | `/performance/development-plan/:userId?` | `performance` (`read`) | `DevelopmentPlanPage.jsx` |

### 5.2 Screen-by-Screen Functional Design

All 10 screens strictly use Interlink design tokens (`#17365D` primary navy, `#2878C7` accent blue, `#F6F8FB` canvas, `#17212F` / `#5B6573` typography, `#E2E8F0` borders, 4px spacing scale) and implement all 6 mandatory UI states: **loading skeleton**, **empty**, **no search results**, **error/retry**, **permission-denied**, and **success toast**.

1. **Performance Dashboard (`PERF-01`):**
   - Summary KPI cards: Active Cycle Countdown, Personal/Team Goal Attainment %, Pending Actions (Self-Reviews, Peer Requests, Manager Reviews), Next 1:1 Check-in.
   - Panels: My OKR Progress list with quick check-in action, 1:1 Check-in Timeline & Action Items, Recent Disclosed Feedback, and direct CTAs into active reviews.
2. **Goals & OKRs (`PERF-02`):**
   - Alignment **Tree View** (Company Objective → Department Goal → Individual Key Result) and **Table View** (`DataTable`).
   - Filters: Period (`2026-Q4`), Department, Owner, Status (`ON_TRACK`, `AT_RISK`, `BEHIND`, `COMPLETED`).
   - Create/Edit Goal drawer (with KPI Library link, parent objective selector, baseline/target, weight %) and inline Check-in slider with confidence rating & notes.
3. **KPI Library (`PERF-05`):**
   - Searchable catalog grouped by category and department (`unit_type`, `direction`, `default_target`, `data_source`).
   - Admin CRUD drawer + **"Adopt as Goal"** action that pre-populates a new Goal/KPI target.
4. **Review Cycle Setup (`PERF-06`):**
   - **Cycles Tab:** Lifecycle stepper (`DRAFT` → `ACTIVE` → `CALIBRATION` → `RELEASED` → `ARCHIVED`), participant scope, deadlines, anonymity & disclosure settings, Launch & Release confirmations.
   - **Templates Tab:** Weighted section builder (sections must total 100%), rating scale labels (1–5), competency inclusions.
   - **Retention & Access Policy Tab:** `retention_months`, `post_retention_action`, `min_anonymous_responses`, `allow_employee_export`, `require_employee_acknowledgement`, and legal-hold management.
5. **Self-Assessment (`PERF-03`):**
   - Multi-step wizard: (1) Goal & KPI Attainment Evidence → (2) Competency Self-Ratings → (3) Summary & Reflections → (4) Review & Submit.
   - Auto-save draft indicator, side-by-side OKR progress reference, and post-release Acknowledgement banner when `RELEASED`.
6. **Manager Review (`PERF-07`):**
   - Direct-report queue showing review status (`SELF_SUBMITTED`, `MANAGER_IN_PROGRESS`, `CALIBRATION`, `RELEASED`).
   - Split workspace: Employee Self-Assessment + OKR Attainment + Disclosed Peer Feedback alongside Manager Rating Form, Shared Manager Summary, clearly badged **Private Manager Notes (Hidden from Employee)**, and **HR Confidential Calibration Notes** (for HR/Admin).
7. **Peer Feedback (`PERF-08`):**
   - **Pending Requests Tab:** Shows explicit anonymity & threshold disclosure badge before submission (e.g., *"Anonymous to Subject — disclosed only after 3 responses"*).
   - **Request 360° Feedback Tab:** Nominate peers/cross-functional reviewers with due date.
   - **Feedback History & Praise Tab:** Continuous praise/coaching feed + disclosed 360° feedback summaries.
8. **Skills Profile (`PERF-09`):**
   - Competency matrix grouped by Core / Technical / Leadership / Functional showing `Self Level` vs. `Manager Verified Level` vs. `Target Level` gap bars + 1–5 behavioral rubric popover.
   - Manager report switcher + **"Create Learning Goal from Gap"** shortcut.
9. **Development Plan (`PERF-10`):**
   - Career aspiration banner, Active/Archived plan selector, and Learning Goals checklist (`COURSE`, `MENTORSHIP`, `PROJECT`, `CERTIFICATION`, `READING`) with progress %, target date, linked competency tag, and completion evidence.
10. **Performance Reports (`PERF-04`):**
    - Filter bar: **Employee**, **Team (Manager)**, **Department**, **Review Cycle**.
    - Visuals: Cycle Completion Funnel, Rating Distribution Histogram, Department Goal Attainment Comparison, Competency Gap Heatmap, and Drill-down `DataTable` (respecting role redaction) with **Export XLSX / PDF**.

### 5.3 Shared Frontend Components & Navigation
- `frontend/src/api/performanceApi.js` — Uses `apiClient` from `frontend/src/api/authApi.js`.
- `frontend/src/components/performance/`:
  - `PerformanceSubNav.jsx` — Permission-aware navigation bar across all 10 screens.
  - `StateContainer.jsx` — Standardized 6-state renderer (`loading`, `empty`, `no-results`, `error`, `permission-denied`, `children`).
  - `AnonymityBadge.jsx` — Displays active anonymity mode and minimum-threshold status.
  - `GoalProgressSlider.jsx` & `RatingScaleInput.jsx` — Reusable measurement & rating controls.
- `frontend/src/components/Sidebar.jsx` — Add **Performance** navigation group under Operations & HR, update `getPageMeta` titles, and register command-palette search entries.

---

## 6. Phased Delivery Roadmap

| Phase | Focus | Deliverables |
| :--- | :--- | :--- |
| **Phase 1: Schema, RBAC & Privacy Core** | Database tables, permissions, access & anonymity services | `performanceModel.js`, `perfAccessService.js`, `userTypeModel.js`, `UserGroupMaster.jsx`, `CreateUserType.jsx`, `backend/index.js` |
| **Phase 2: Goals, OKRs, KPI Library & Check-ins** | OKR rollup math, KPI governance, 1:1s, first 3 screens | `perfScoreService.js`, `performanceController.js`, `performanceRoutes.js`, `performanceApi.js`, `PerformanceDashboardPage`, `GoalsOkrsPage`, `KpiLibraryPage` |
| **Phase 3: Review Cycles, Policies & Appraisals** | Cycle lifecycle, templates, retention, self & manager appraisals | `perfRetentionService.js`, `ReviewCycleSetupPage`, `SelfAssessmentPage`, `ManagerReviewPage` |
| **Phase 4: Peer Feedback, Skills & Development Plans** | 360° anonymity threshold logic, competencies, IDP | `PeerFeedbackPage`, `SkillsProfilePage`, `DevelopmentPlanPage` |
| **Phase 5: Reports, Exports & Hardening** | Aggregations, XLSX/PDF export, navigation, full QA | `perfExportService.js`, `PerformanceReportsPage`, `Sidebar.jsx`, `routes.jsx`, end-to-end verification |

---

## 7. Verification & Acceptance Checklist

- **Privacy & Field-Level Security:**
  - Verify `GET /api/performance/reviews/:id` as Employee returns `403` for other employees, omits `private_manager_notes` and `hr_confidential_notes`, and hides `manager_ratings_json` while `released_to_employee = 0`.
  - Verify `GET /api/performance/feedback/history` strips `author_user_id` under `ANONYMOUS_TO_SUBJECT` / `DOUBLE_BLIND_AGGREGATE` and withholds individual anonymous entries when count `< min_anonymous_responses`.
- **RBAC & Multi-Tenant Isolation:**
  - Verify `organization_id` and `company_id` (`x-company-id`) scoping on all queries and mutations.
  - Verify manager routes strictly enforce `users.manager_id = req.user.id` or `departments.head_user_id = req.user.id`.
- **Retention & Audit Integrity:**
  - Verify policy updates, cycle launches/releases, calibration overrides, and report exports create entries in `audit_logs`.
  - Verify `legal_hold = 1` prevents retention archival/anonymization sweeps.
- **Frontend Quality Gates:**
  - Run `npm run lint` and `npm run build` inside `frontend/`.
  - Verify all 10 screens (`PERF-01`..`PERF-10`) implement all 6 UI states and pass responsive checks at `1440px`, `1024px`, and `390px` with zero dead controls.

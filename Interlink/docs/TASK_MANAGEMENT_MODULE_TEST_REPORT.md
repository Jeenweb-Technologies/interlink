# Task Management Module — QA Test & Bug Report

**Module Tested:** Task Management (`/tasks`, `/api/tasks`)  
**Test Scope:**
1. Functional & Security testing (Frontend views, drawers, timer, filters, bulk actions, Backend APIs, RBAC, multi-tenancy)
2. UI / Responsive layout testing (Sidebar **Open** vs **Collapsed** vs **Mobile Overlay**, Filter dropdown overlap with upper header, z-index stacking)
3. **Cross-Module Isolation Testing** — Impact when other modules are disabled by the Developer (`super_admin` / `developer`) account via `organization_modules`

**Verification Performed:** Full frontend & backend code audit, route/middleware entitlement tracing, responsive CSS/stacking-context analysis, `vite build` verification (passed), and ESLint static analysis (`41 errors, 2 warnings` in task module files).

---

## Executive Summary

| Severity | Count | Key Risk Areas |
| :--- | :---: | :--- |
| **HIGH** | **10** | Disabled-module `403` crashes (`projects`, `meetings`, `tasks` timer), filter dropdown overlapping header, sidebar-open toolbar overflow, missing backend RBAC `verifyPermission`, cross-tenant `bulkUpdateTasks` & sub-resource IDOR, global search leaking deleted/cross-tenant tasks, stopwatch pause/idle time ignored on save, duplicate `task_code` race condition |
| **MEDIUM** | **12** | Sidebar-open/mobile z-index overlap & table/bulk-bar layout issues, Gantt vertical scroll desync & bar/arrow offset, Calendar timezone ±1 day shift, broken `tickets` link when disabled, `TopBar` fallback calling disabled modules, dashboard workload miscounting done/deleted tasks, `cancelled` blocker inconsistency, missing labels for non-default tenants, missing Task Edit UI & Create Task buttons, broken `?openCreate=true` quick action, Assignee missing from active filter count |
| **LOW** | **8** | `DataTable` pagination & lexicographical sort bugs, Kanban column `+` ignoring column status, missing `cancelled` card & wrong `completed_this_week` timestamp on dashboard, backward cascade mismatch, raw enum toast & internal Screen IDs in UI, ESLint/React 19 hook errors, `"Timesheet"` wording when timesheets disabled |

---

## Developer Account Module-Disable Impact Matrix

When the Developer account disables other modules for an organization (`organization_modules.is_enabled = 0`), `requireModule(moduleKey)` returns **HTTP `403` (`MODULE_NOT_ENABLED`)** for those routes. Below is the verified impact on Task Management:

| Disabled Module | Breaks / Errors in Task Management? | Exact Impact |
| :--- | :---: | :--- |
| **`projects`** | **YES (HIGH)** | `TaskCreateDrawer` auto-selects `metadata.projects[0]` and calls `GET /api/projects/:id/members` → **`403`**. `TaskDetailDrawer` calls `GET /api/projects/:id/members` on project tasks → **`403`** and clears `projectMembers` to `[]`, breaking assignee editing. Backend `getTaskMetadata` / `getDashboardMetrics` still expose projects, UI still renders Project filters/columns/tables, and `syncProjectDurationAndCompletion` still mutates `projects` rows. |
| **`meetings`** | **YES (HIGH)** | `TasksPage` renders **"Start Meeting"** unconditionally without checking `hasModule("meetings")`. Clicking it calls `POST /api/meetings/instant` → **`403 MODULE_NOT_ENABLED`** error toast. |
| **`tickets`** | **YES (MEDIUM)** | `TaskDetailDrawer` renders clickable `<a href="/tickets/:id">Linked Ticket #...</a>` without checking `hasModule("tickets")`. Clicking causes a full reload and redirects to `/user/home`. |
| **`timesheets`** | **Minor UI Text (LOW)** | No API error (task time tracking uses `/api/tasks/...`). However, `TaskDetailDrawer` still labels the section `"Time Tracking & Timesheet"`. |
| **`tasks`** *(reverse check)* | **YES (HIGH)** | Global `TaskTimerProvider` (`main.jsx`) calls `GET /api/tasks/time/active` on every reload/login without checking `hasModule("tasks")` → **`403`**. Stale `localStorage` timer keeps `TaskFloatingTimer` rendered across the app. |
| **`analytics`**, **`reminders`**, **`announcements`**, **`polls`**, **`workflows`**, **`chat`**, **`notes`**, **`mail`**, **`knowledge_base`**, **`documents`**, **`attendance`**, **`performance`**, **`expenses`**, **`calendar`** | **No direct error in `/tasks`** | Task Management does not call their endpoints directly. *(Note: `TopBar` search fallback still calls `getProjects` / `getTasks` without checking `hasModule` — see `MED-03`.)* |

---

## HIGH Priority Bugs

### HIGH-01: Disabling `projects` Module Triggers `403` Errors & Breaks Assignee Selection in Task Drawers
- **Category:** Cross-Module Isolation / Functional
- **Files:**
  - `frontend/src/components/tasks/TaskCreateDrawer.jsx` (Lines 4, 91, 123, 299–313)
  - `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 17, 112–125, 144–161, 482–495)
  - `frontend/src/pages/tasks/TasksPage.jsx` (Lines 399–413)
  - `frontend/src/components/tasks/TaskDashboardView.jsx` (Lines 196–321)
  - `frontend/src/components/tasks/TaskListView.jsx` (Lines 144–159, 273)
  - `backend/controllers/taskController.js` (Lines 108–149, 821–824, 967–1008, 1248–1251, 1321–1324, 1364–1367, 1385–1392, 1447–1466)
- **Root Cause:**
  1. `GET /api/tasks/metadata` never checks `isModuleEnabledForOrg(tenantId, "projects")` and still returns rows from the `projects` table (including default seeded projects).
  2. `TaskCreateDrawer` line 123 auto-defaults `projectId` to `metadata.projects?.[0]?.id` and immediately calls `getProjectMembers(projectId)` (`GET /api/projects/:id/members`), which is blocked by `requireModule("projects")` (`backend/index.js:153`) with **`403 MODULE_NOT_ENABLED`**.
  3. In `TaskDetailDrawer`, opening any task that has a `project_id` calls `getProjectMembers(task.project_id)` → **`403`**, causing the `.catch()` block to set `projectMembers([])`. Because `availableUsers` evaluates `task?.project_id ? projectMembers : allUsers`, the assignee dropdown becomes empty (except already-assigned users), preventing adding any new assignees.
  4. Project filters, Project columns, `"View By: Project"`, project badges, and the `"Project Completion & Time Duration Log"` dashboard table remain visible when `projects` is disabled, and backend `syncProjectDurationAndCompletion()` still updates the `projects` table.
- **Expected Behavior:** When `projects` is disabled, task APIs should skip project queries/mutations and return `projects: []` / `project_durations: []`; task drawers must NOT call `getProjectMembers` and should fall back to company `users`; project UI filters/columns/sections should be hidden via `hasModule("projects")`.

---

### HIGH-02: Disabling `meetings` Module Leaves "Start Meeting" Button Active & Throws `403` Error
- **Category:** Cross-Module Isolation / UI
- **Files:**
  - `frontend/src/pages/tasks/TasksPage.jsx` (Lines 11, 88–105, 336–344)
  - `backend/routes/meetingRoutes.js` (Line 116)
- **Root Cause:** `TasksPage.jsx` does not use `usePermission()` and renders the green **"Start Meeting"** button unconditionally without checking `hasModule("meetings")` or `hasPermission("meetings", "write")`. Clicking it sends `POST /api/meetings/instant`, failing with **`403 MODULE_NOT_ENABLED`** and showing an error toast. *(Additionally, line 93 formats the title with the raw numeric ID `` `Task Review - Project ${selectedProject}` `` instead of the project name/code.)*
- **Expected Behavior:** Hide the "Start Meeting" button when `meetings` is disabled or the user lacks write permission.

---

### HIGH-03: Filter Button Dropdown Overlaps Upper Header & Gets Clipped Above Toolbar
- **Category:** UI / Layout (Reported Issue)
- **Files:**
  - `frontend/src/pages/tasks/TasksPage.jsx` (Lines 335, 380–381)
  - `frontend/src/components/Sidebar.jsx` (Lines 541, 2378)
- **Root Cause:**
  - The dropdown wrapper `<div className="relative shrink-0 flex items-center gap-2" ref={filterDropdownRef}>` (line 335) is a **flex container with `items-center`**.
  - The popover `<div className="absolute right-0 mt-2 w-72 ... z-50">` (line 381) **omits `top-full`**.
  - Under CSS Flexbox rules, an absolutely positioned child without an explicit `top` offset uses the container's `align-items: center` static position. Because the popover is ~380px tall inside a 36px flex row, ~180px shoots **upward**—covering the Filters button, overlapping the TasksPage header bar, and colliding into / clipping under the global `TopBar` upper header (`h-16`, `z-40`).
  - Furthermore, the popover uses `z-50` while `TopBar` uses `z-40` and mobile `Sidebar` uses `z-30`.
- **Expected Behavior:** Place `relative` directly on the Filters button container (not the flex row), add `top-full` to the popover, and use a z-index lower than `TopBar` / mobile `Sidebar` (e.g., `z-20` or `z-30` inside a local stacking context).

---

### HIGH-04: Missing RBAC Permission Checks (`verifyPermission`) on All Backend Task Routes & Frontend Controls
- **Category:** Security / Access Control
- **Files:**
  - `backend/routes/taskRoutes.js` (Lines 1–38)
  - `frontend/src/pages/tasks/TasksPage.jsx`
  - `frontend/src/components/tasks/TaskListView.jsx`
  - `frontend/src/components/tasks/TaskKanbanView.jsx`
  - `frontend/src/components/tasks/TaskDetailDrawer.jsx`
- **Root Cause:**
  - `taskRoutes.js` applies only `verifyToken` (and `requireModule("tasks")` in `index.js`), with **zero** `verifyPermission("tasks", "read" | "write" | "update" | "delete")` middleware on any endpoint.
  - Any authenticated non-admin user—even one whose User Type has `tasks` permissions revoked (`can_write = 0`, `can_update = 0`, `can_delete = 0`, or even `can_read = 0`)—can create, edit, bulk-update, and delete tasks via API.
  - Frontend task components never check `hasPermission("tasks", "write" | "update" | "delete")`, so read-only users still see and can trigger Create, Edit, Drag-and-Drop, Gantt Reschedule, Bulk Actions, and Delete buttons.
- **Expected Behavior:** Enforce `verifyPermission("tasks", ...)` on every route in `taskRoutes.js` and gate write/update/delete UI controls via `usePermission()`.

---

### HIGH-05: Cross-Tenant Mass Modification & Deletion Vulnerability in `POST /api/tasks/bulk`
- **Category:** Security / Multi-Tenant Isolation / Data Integrity
- **Files:** `backend/controllers/taskController.js` (Lines 851–878)
- **Root Cause:** `bulkUpdateTasks` executes raw `UPDATE tasks SET ... WHERE id IN (?)` and `INSERT IGNORE INTO task_assignees` with:
  - **No `tenant_id` or `company_id` filter** (Organization A can delete or alter Organization B's tasks by guessing IDs).
  - **No `verifyTaskAccess` check** (any non-admin user can bulk-delete tasks they do not own or access).
  - **No blocker verification** (bulk-setting status to `done` bypasses unfinished-predecessor validation).
  - **No `completed_at` update** and **no `syncProjectDurationAndCompletion` call**.
  - **No enum/value validation** on `action` or `value`.
- **Expected Behavior:** Scope all bulk operations to `tenant_id`, `company_id`, and user access scope; validate `action`/`value`; enforce blocker checks when marking `done`; update `completed_at` and sync project stats.

---

### HIGH-06: Broken Access Control (`verifyTaskAccess` Always Allows `read`) & Missing Auth/Tenant Checks on Task Sub-Resources
- **Category:** Security / Multi-Tenant Isolation
- **Files:** `backend/controllers/taskController.js` (Lines 37–39, 619, 1032–1373, 1491–1545)
- **Root Cause:**
  1. `verifyTaskAccess` (lines 37–39) unconditionally returns `true` whenever `requiredAction === 'read'`, contradicting `buildTaskScopeFilter` in `getTasks` and allowing any user in the company to read private tasks via `GET /api/tasks/:id`.
  2. These endpoints perform **no `verifyTaskAccess` and no `tenant_id` verification**, allowing cross-tenant tampering:
     - `addDependency` (line 1032, hardcodes `tenant_id = 1`) & `deleteDependency` (line 1077)
     - `addChecklistItem` (line 1089) & `toggleChecklistItem` (line 1107)
     - `addComment` (line 1126)
     - `startTimer` (line 1186, hardcodes `tenant_id = 1`), `logManualTime` (line 1260, hardcodes `tenant_id = 1`), & `deleteTimeEntry` (line 1341 — any user can delete any other user's/tenant's time entry)
     - `getSavedViews` / `createSavedView` (lines 1491–1519 — `OR is_shared = 1` leaks shared views across tenants; hardcodes `tenant_id = 1`)
     - `getTemplates` / `createTemplate` (lines 1522–1545 — `SELECT * FROM task_templates` leaks templates across all tenants; hardcodes `tenant_id = 1`)
     - `createTask` (line 619 — hardcodes `tenant_id = 1` in `task_dependencies`).
- **Expected Behavior:** Enforce tenant, company, and task-level access checks on every task and sub-resource endpoint, and always persist `req.user.organization_id` instead of hardcoded `1`.

---

### HIGH-07: Global Search Leaks Soft-Deleted Tasks and Cross-Tenant Tasks
- **Category:** Security / Multi-Tenant Isolation
- **Files:** `backend/controllers/searchController.js` (Lines 74–81)
- **Root Cause:** The Tasks search query executes:
  `SELECT id, title, task_code ... FROM tasks WHERE title LIKE ? OR task_code LIKE ? OR description LIKE ? LIMIT 8`
  with **no `deleted_at IS NULL`**, **no `tenant_id = ?`**, **no `company_id = ?`**, and **no non-admin user scope filter**.
- **Expected Behavior:** Filter by `deleted_at IS NULL`, `tenant_id`, `company_id`, and user task scope (matching `buildTaskScopeFilter`).

---

### HIGH-08: Stopwatch Pause & Idle-Time Deduction Are Completely Ignored When Saving Time
- **Category:** Functional / Data Accuracy
- **Files:**
  - `frontend/src/context/TaskTimerContext.jsx` (Lines 42–66, 160–175, 204–249)
  - `backend/controllers/taskController.js` (Lines 1186–1257)
  - `frontend/src/components/Sidebar.jsx` (Lines 527–531, 1342–1346)
- **Root Cause:**
  1. `pause()`, `resume()`, and `handleDeductIdleTime()` only adjust client-side state (`accumulatedSeconds`) and never sync with the backend.
  2. `stopAndSave()` sends `{ notes, is_billable: true }` without elapsed duration; backend `stopTimer` (line 1228) calculates `NOW() - start_time`. Pausing for 2 hours or clicking `"Deduct 30m"` still logs the full wall-clock time to the database.
  3. Switching from Task A's running timer to Task B in `startTimer` (lines 1192–1196) closes Task A's entry in `task_time_entries` without updating Task A's `actual_hours` or its project's `total_logged_hours`.
  4. When `getActiveTimer()` returns `data: null`, `TaskTimerContext` does not clear stale `localStorage` (`interlink_active_task_timer`), and `handleLogout` never removes it—causing ghost timers to persist across sessions/users.
- **Expected Behavior:** Persist pause/resume/idle adjustments server-side (or pass validated elapsed duration on stop), recalculate `actual_hours` when auto-stopping a previous timer, clear `localStorage` when server reports no active timer, and clear `STORAGE_KEY` on logout.

---

### HIGH-09: Global `TaskTimerProvider` Fires `403` on Every Page Load When `tasks` Module Is Disabled
- **Category:** Cross-Module Isolation / Global Shell
- **Files:**
  - `frontend/src/main.jsx` (Lines 20–23)
  - `frontend/src/context/TaskTimerContext.jsx` (Lines 32–83)
  - `frontend/src/components/tasks/TaskFloatingTimer.jsx` (Lines 5–33)
- **Root Cause:** `TaskTimerProvider` wraps the entire app and unconditionally calls `getActiveTimer()` (`GET /api/tasks/time/active`) on mount and `auth-change` without checking `hasModule("tasks")` or `hasPermission("tasks", "read")`. When the developer disables `tasks`, every login/refresh emits a `403 MODULE_NOT_ENABLED` error, and any cached `localStorage` timer keeps `TaskFloatingTimer` rendered across all modules.
- **Expected Behavior:** Check `!permissionLoading && hasModule("tasks") && hasPermission("tasks", "read")` before calling `getActiveTimer()` or rendering `TaskFloatingTimer`.

---

### HIGH-10: Top View-Switcher Toolbar Cramping & Horizontal Overflow When Sidebar Is Open (and Duplicate `task_code` Race Condition)
*(Split note: UI Toolbar Overflow is tracked here; see HIGH-10b below for duplicate `task_code`.)*

#### HIGH-10a: Top Toolbar Horizontal Overflow / Label Cramping When Sidebar Is Open vs Closed
- **Category:** UI / Responsive Layout (Sidebar Open/Close)
- **Files:**
  - `frontend/src/pages/tasks/TasksPage.jsx` (Lines 264–378)
  - `frontend/src/components/Sidebar.jsx` (Lines 1531–1536)
- **Root Cause:**
  - `TasksPage` top bar uses `<div className="flex items-center justify-between gap-4">` with **no `flex-wrap`**.
  - Desktop sidebar open (`w-64`, 256px) vs collapsed (`lg:w-20`, 80px) changes available width by **176px**.
  - At 1024px–1180px with **Sidebar Open** (720px–876px usable width after `px-6`), the 5-column equal grid (`grid-cols-5`) competes with `shrink-0` buttons (`Start Meeting` + `Filters` + clear `X` ≈ 281px), squeezing each tab to ~84px and aggressively truncating labels (`Dashb...`, `List...`, `Calen...`).
  - On tablet/mobile widths (`< 900px`), the non-wrapping row overflows past the right edge of the viewport, pushing the **Filters** button and its dropdown partially or completely off-screen.
- **Expected Behavior:** Add `flex-wrap` (and responsive grid/scroll behavior for tabs, e.g., `flex-wrap gap-2.5` or `overflow-x-auto` for the tab switcher and responsive icon-only/compact labels on narrow widths) so the toolbar adapts cleanly whether the sidebar is expanded, collapsed, or overlaid on mobile.

#### HIGH-10b: Race Condition & Cross-Tenant Collision in `task_code` Generation
- **Category:** Backend Data Integrity
- **Files:** `backend/controllers/taskController.js` (Lines 515–517)
- **Root Cause:** `SELECT COUNT(*) AS total FROM tasks` is unscoped by `tenant_id`, non-atomic under concurrent inserts, and collides with existing codes if rows are ever deleted or seeded with gaps.
- **Expected Behavior:** Scope sequence per tenant using an atomic counter table or `MAX(CAST(SUBSTRING(task_code, 5) AS UNSIGNED))` inside a transaction/lock with a `UNIQUE (tenant_id, task_code)` constraint.

---

## MEDIUM Priority Bugs

### MED-01: Mobile Open Sidebar (`z-30`) Covered by Task Dropdowns (`z-50`) & Bulk Edit Bar (`z-40`)
- **Category:** UI / Z-Index Stacking (Sidebar Open/Close)
- **Files:**
  - `frontend/src/components/Sidebar.jsx` (Lines 1525, 1532, 2378)
  - `frontend/src/pages/tasks/TasksPage.jsx` (Line 381)
  - `frontend/src/components/tasks/TaskListView.jsx` (Lines 265, 323)
  - `frontend/src/components/DataTable.jsx` (Line 317)
  - `frontend/src/components/tasks/TaskBadges.jsx` (Line 73)
- **Root Cause:** On `< 1024px` viewports, opening the mobile Sidebar mounts a backdrop at `z-20` and `<aside>` at `z-30`. Meanwhile, inside `<main>`, the Filters popover (`z-50`), View By popover (`z-50`), Column Chooser (`z-50`), Blocked tooltip (`z-50`), and Bulk Edit bar (`z-40`) sit in the root stacking context and render **on top of** the open sidebar and its backdrop.
- **Expected Behavior:** Establish a lower stacking context on the content pane or standardize in-page popovers to `z-10`/`z-20` while keeping mobile sidebar (`z-40`), TopBar (`z-40`), and modals/drawers (`z-50`) properly layered.

---

### MED-02: Disabling `tickets` Module Leaves Broken "Linked Ticket" Anchor in `TaskDetailDrawer`
- **Category:** Cross-Module Isolation
- **Files:** `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 380–388)
- **Root Cause:** Renders `<a href="/tickets/${task.ticket_id}">` without checking `hasModule("tickets")` or `hasPermission("tickets", "read")`. Clicking causes a full-page reload and redirects to `/user/home` when `tickets` is disabled.
- **Expected Behavior:** Hide or render as non-clickable text when `tickets` module is disabled, and use React Router `Link`/`navigate` when enabled.

---

### MED-03: `TopBar` Search Fallback Calls `getProjects` & `getTasks` Without Checking `hasModule`
- **Category:** Cross-Module Isolation
- **Files:** `frontend/src/components/Sidebar.jsx` (Lines 481–485)
- **Root Cause:** If `searchAllRecords()` returns non-success, `TopBar` falls back to `Promise.allSettled([getProjects(...), getTasks(...)])` unconditionally, issuing `403` requests if `projects` or `tasks` is disabled.
- **Expected Behavior:** Guard each fallback call with `hasModule("projects")` and `hasModule("tasks")`.

---

### MED-04: List View `DataTable` Horizontal Overflow & Floating Bulk Edit Bar Overlap (Sidebar Open vs Closed)
- **Category:** UI / Layout (Sidebar Open/Close)
- **Files:**
  - `frontend/src/components/tasks/TaskListView.jsx` (Lines 61–231, 322–396)
  - `frontend/src/components/DataTable.jsx` (Lines 279, 387)
- **Root Cause:**
  1. The 10 table columns total ~1,160px `minWidth`. On 1280px–1366px screens, collapsing the sidebar shows all columns, whereas **opening the sidebar** (`w-64`) pushes `Logged / Est` and `Action` (`View`) off-screen into horizontal scroll without sticky action columns.
  2. `DataTable` header uses viewport breakpoint `xl:flex-row` (1280px), which doesn't account for the 256px sidebar, cramping the header controls at 1280px–1366px when the sidebar is open.
  3. The Bulk Edit bar uses `absolute bottom-6 left-1/2 -translate-x-1/2` with no `flex-wrap`: on short lists it overlaps the pagination footer; on long lists it sits off-screen below the fold; when `TaskFloatingTimer` (`fixed bottom-6 right-6 z-50`) is active, the floating timer overlaps the Bulk Delete button.
- **Expected Behavior:** Use `fixed` or sticky bottom positioning with `flex-wrap max-w-[calc(100vw-2rem)]` (or an inline toolbar banner above the table) for bulk actions, and keep table actions accessible when sidebar is open.

---

### MED-05: `TaskGanttView` Split-Pane Vertical Scroll Desynchronization, Width Cramping & Arrow Alignment Bugs
- **Category:** UI / Functional
- **Files:** `frontend/src/components/tasks/TaskGanttView.jsx` (Lines 85, 148–154, 250–323)
- **Root Cause:**
  1. Left task list (`overflow-y-auto`, line 266) and right SVG timeline (`overflow-auto`, line 319) scroll independently with no scroll synchronization—scrolling vertically misaligns rows from their Gantt bars.
  2. Hardcoded `leftWidth = 280px` leaves cramped timeline space when Sidebar is open at 1024px (`440px` left) and consumes ~75% of mobile viewports.
  3. Dependency arrow `startX` (line 148) uses `getXForDate(predDue)` (left edge of due day) instead of the bar's right edge, causing arrows on 1-day tasks to start from the bar's left side.
  4. Line 154 checks `pred.status !== "done"` (forgetting `"cancelled"`), marking cancelled dependencies as blocked red arrows.
  5. `-1d` / `+1d` buttons use `opacity-0 group-hover:opacity-100`, making them unreachable on touch devices.
- **Expected Behavior:** Synchronize vertical scroll between left list and right canvas (or render inside one unified vertical scroll container with sticky left column), make `leftWidth` responsive, anchor arrow starts to bar right edges, and exclude `cancelled` predecessors.

---

### MED-06: `TaskCalendarView` Timezone Off-By-One Bug & Mobile 7-Column Cramping
- **Category:** Functional / UI
- **Files:** `frontend/src/components/tasks/TaskCalendarView.jsx` (Lines 35–40, 109–118)
- **Root Cause:**
  - Line 35 formats calendar cells in **local time** (`YYYY-MM-DD`), while line 39 computes `new Date(rawDate).toISOString().slice(0, 10)` in **UTC**. For users in UTC+5:30 (IST) or other non-UTC timezones, tasks due near midnight or early morning appear on the **wrong date** (±1 day).
  - The 7-column grid lacks `overflow-x-auto` / `min-w` protection, severely cramping cells on narrow screens or when the sidebar is open.
- **Expected Behavior:** Parse/format task dates using local calendar components (`getFullYear`, `getMonth`, `getDate`) consistently, and wrap the calendar grid in a horizontally scrollable container on small screens.

---

### MED-07: Dashboard Workload Query Miscounts `active_tasks` (Includes Done, Cancelled & Deleted Tasks)
- **Category:** Backend Logic / Data Accuracy
- **Files:** `backend/controllers/taskController.js` (Lines 920–941)
- **Root Cause:** Line 926 uses `COUNT(ta.task_id) AS active_tasks` after `LEFT JOIN task_assignees ta` and `LEFT JOIN tasks t ON ta.task_id = t.id AND t.deleted_at IS NULL AND t.status NOT IN ('done', 'cancelled') ...`. Even when `t` is `NULL` (task is done, cancelled, deleted, or in another company), `ta.task_id` is still non-null, so it gets counted as an active task! Also lacks non-admin scope restriction.
- **Expected Behavior:** Change `COUNT(ta.task_id)` to `COUNT(DISTINCT t.id)` and respect user visibility scope.

---

### MED-08: `getTaskById` Treats `cancelled` Predecessors as Active Blockers (Inconsistent with List & Backend Update)
- **Category:** Functional / Consistency
- **Files:**
  - `backend/controllers/taskController.js` (Line 461 vs Lines 312 & 682)
  - `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 221–227)
- **Root Cause:** `getTasks` (line 312) and `updateTask` (line 682) exclude both `'done'` and `'cancelled'` predecessors from active blockers, whereas `getTaskById` (line 461) only excludes `'done'`. As a result, `TaskDetailDrawer` displays the red Blocked Work Warning and blocks completing the task even when its predecessor is `cancelled`.
- **Expected Behavior:** Filter with `p.status !== 'done' && p.status !== 'cancelled'` in `getTaskById`.

---

### MED-09: New Client Organizations (`tenant_id > 1`) Have Zero Task Labels & No Way to Create Them
- **Category:** Multi-Tenant Functional
- **Files:**
  - `backend/models/taskModel.js` (Lines 286–300)
  - `backend/controllers/taskController.js` (Line 1468)
- **Root Cause:** `seedInitialMetadata` only inserts default labels for `tenant_id = 1`, and `getTaskMetadata` filters `WHERE tenant_id = ?`. Any new organization created via the Developer Console receives `labels: []` and has no API or UI to create labels.
- **Expected Behavior:** Auto-seed default labels on organization creation (or lazily in `getTaskMetadata` when empty for a tenant) and provide label management CRUD.

---

### MED-10: Missing Task Edit Capabilities in `TaskDetailDrawer`, Unsaved-Form Wipe & Missing Validation in `TaskCreateDrawer`
- **Category:** Functional / UX
- **Files:**
  - `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 462–564)
  - `frontend/src/components/tasks/TaskCreateDrawer.jsx` (Lines 22, 118–136, 200–224)
- **Root Cause:**
  1. `TaskDetailDrawer` provides no UI to edit Title, Description, Priority, Start Date, Due Date, Estimated Hours, Project, or Labels after creation (despite `PUT /api/tasks/:id` supporting them).
  2. `TaskCreateDrawer` resets all form fields in `useEffect(..., [isOpen, metadata])`—any `metadata` re-fetch while the drawer is open wipes user input.
  3. No validation preventing `dueDate < startDate` or negative `estimatedHours`.
  4. `selectedWatchers` state is sent in the create payload, but no Watchers selector UI exists.
- **Expected Behavior:** Add inline editing in `TaskDetailDrawer`, remove `metadata` from the reset effect dependency array, validate `dueDate >= startDate` and `estimatedHours >= 0`, and expose or remove unused `watchers` state.

---

### MED-11: Broken TopBar Quick Action (`?openCreate=true`), Missing Assignee in Filter Count, Dead Search State & Missing "+ Create Task" on 3 Views
- **Category:** Functional / Navigation / UX
- **Files:**
  - `frontend/src/pages/tasks/TasksPage.jsx` (Lines 37, 111–117, 256, 508–553)
  - `frontend/src/components/Sidebar.jsx` (Line 339)
  - `frontend/src/components/tasks/TaskListView.jsx` (Lines 12–21)
  - `frontend/src/components/tasks/TaskDashboardView.jsx` (Line 7)
- **Root Cause:**
  1. TopBar Quick Action navigates to `/tasks?openCreate=true`, but `TasksPage` only reads `taskId` and ignores `openCreate`.
  2. `activeFilterCount` (line 256) omits `selectedAssignee`, so filtering only by Assignee shows no count badge, no active button highlight, and no Reset button.
  3. `TasksPage` passes `search` / `onSearchChange` to `TaskListView`, which ignores them (using `DataTable`'s internal search instead), leaving Kanban, Calendar, Gantt, and Dashboard with no search bar at all.
  4. `TaskDashboardView` accepts `onOpenCreate` without rendering a button, and `TaskCalendarView` / `TaskGanttView` do not receive `onOpenCreate`—leaving users with no Create Task button on Dashboard, Calendar, or Gantt when tasks exist.
- **Expected Behavior:** Handle `?openCreate=true` in `TasksPage`, include `selectedAssignee` in `activeFilterCount`, wire a unified search input across all views, and place a persistent **"+ New Task"** button in the `TasksPage` top bar (gated by write permission).

---

### MED-12: `TaskDetailDrawer` "Open Blocker" Desyncs `activeDrawerTaskId` & URL, and `BlockedWorkBadge` Tooltip Clips in Scroll Containers
- **Category:** UI / State Sync
- **Files:**
  - `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 202–213, 447–452)
  - `frontend/src/components/tasks/TaskBadges.jsx` (Line 73)
- **Root Cause:**
  - Clicking **"Open Blocker"** calls `fetchDetail(b.id)` directly without updating the parent `selectedTaskIdForDetail`, URL `?taskId=`, or `activeDrawerTaskId`. Consequently, `TaskFloatingTimer` shows/hides for the wrong task ID.
  - `BlockedWorkBadge`'s hover tooltip (`bottom-full`) is clipped at the top edge of `DataTable`'s `overflow-x-auto` and `TaskKanbanView`'s `overflow-y-auto` containers on top-row items.
- **Expected Behavior:** Pass an `onSelectTask(id)` callback from `TasksPage` for "Open Blocker" so `taskId`, URL, and `activeDrawerTaskId` stay synchronized, and render hover tooltips in a portal or downward on top rows.

---

## LOW Priority Bugs

### LOW-01: `DataTable` Does Not Reset `currentPage` When External Filters Reduce Row Count
- **Files:** `frontend/src/components/DataTable.jsx` (Lines 157, 194–197)
- **Impact:** Being on Page 2+ and applying a filter from `TasksPage` that yields fewer rows leaves `currentPage` out of bounds, rendering `"No records found"` and broken ranges like `9–3 of 3`.

### LOW-02: `DataTable` Sorts Dates, Numbers, Task Codes & Priorities as Plain Strings
- **Files:** `frontend/src/components/DataTable.jsx` (Lines 180–189)
- **Impact:** Sorting `actual_hours` puts `"10.00"` before `"2.00"`, `priority` sorts alphabetically (`high`, `low`, `medium`, `urgent`) instead of by severity, and `task_code` sorts `TSK-10000` before `TSK-9999`.

### LOW-03: Kanban Column `+` Button Ignores That Column's Status
- **Files:** `frontend/src/components/tasks/TaskKanbanView.jsx` (Lines 81–89), `frontend/src/components/tasks/TaskCreateDrawer.jsx` (Lines 125, 384–386)
- **Impact:** Clicking `+` on `"In Progress"`, `"In Review"`, or `"Blocked"` (tooltip: `"Add task to In Progress"`) always opens `TaskCreateDrawer` defaulted to `"To Do"`, and the Initial Status dropdown only lists `todo`, `in_progress`, `backlog`.

### LOW-04: Dashboard Status Grid Omits `cancelled` & `completed_this_week` Uses `updated_at` Instead of `completed_at`
- **Files:** `frontend/src/components/tasks/TaskDashboardView.jsx` (Line 139), `backend/controllers/taskController.js` (Line 893)
- **Impact:** Cancelled tasks appear in Total Tasks & Priority Distribution but not in the 6-card Status Breakdown. Updating any field on a previously completed task falsely increments `"Completed This Week"` because SQL checks `YEARWEEK(t.updated_at, 1)` instead of `t.completed_at`.

### LOW-05: Dependency Auto-Cascade Ignores Backward Shifts (`-1d`), `dependency_type`/`lag_days`, & Shifts All Successors on Link
- **Files:** `backend/controllers/taskController.js` (Lines 76–105, 805, 1065), `frontend/src/components/tasks/TaskGanttView.jsx` (Lines 119–123)
- **Impact:** Clicking `-1d` in Gantt displays `"Shifted ... and cascaded dependent dates"` even though backend line 805 only cascades when `shiftDays > 0`. Also `addDependency` (line 1065) calls `cascadeSuccessorDates(predecessor_id, shiftDays)`, shifting *all* existing successors of the predecessor instead of only the newly linked successor, and `cascadeSuccessorDates` lacks a `visited` guard.

### LOW-06: Raw Status Enum in Toast, Internal Screen IDs in Production UI & Missing Comment Dates / Time Notes
- **Files:** `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Lines 232, 378, 761–805, 1016), `frontend/src/components/tasks/TaskCreateDrawer.jsx` (Line 253)
- **Impact:**
  - Status update toast prints raw keys (`in_progress`) instead of `getTaskStatusLabel(newStatus)`.
  - Drawer headers expose internal strings (`"Screen ID: TASK-03"`, `"Screen ID: TASK-04"`).
  - Manual time logger has no `notes` or `is_billable` input, and logged entries don't display notes/billable badges.
  - Comments show only time (`toLocaleTimeString`) without date.

### LOW-07: `"Time Tracking & Timesheet"` Heading Shown Even When `timesheets` Module Is Disabled
- **Files:** `frontend/src/components/tasks/TaskDetailDrawer.jsx` (Line 574)
- **Impact:** Minor confusing cross-module label when the Developer account disables `timesheets`.

### LOW-08: ESLint / React 19 Hook Violations Across Task Module (`41 errors, 2 warnings`)
- **Files:** `TasksPage.jsx`, `TaskCreateDrawer.jsx`, `TaskDetailDrawer.jsx`, `TaskBadges.jsx`, `TaskCalendarView.jsx`, `TaskGanttView.jsx`, `AssigneeMultiSelect.jsx`, `TaskTimerContext.jsx`
- **Impact:** `react-hooks/set-state-in-effect` cascading render warnings, missing hook dependencies (`defaultProjectId` in `TaskCreateDrawer.jsx:136`, `todayLocal` in `TaskGanttView.jsx:172`), unused `React` imports, and `react-refresh/only-export-components` errors in `TaskBadges.jsx`.

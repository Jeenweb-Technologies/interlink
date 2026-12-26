# UI & Z-Index Conflict Audit Report

This report documents all verified **z-index**, **stacking-context**, and **overlay/drawer** conflicts found in `frontend/src`, with exact file paths, line numbers, root causes, and recommended fixes.

---

## Executive Summary

The layout currently lacks a unified z-index scale. Two structural issues cause the majority of visual bugs:

1. **`LeftRail` creates a low `z-20` stacking context on desktop (`lg:z-20`)**, trapping its `z-[70]` popup menus underneath `DataTable` headers (`z-30`) and other page-level elements (`z-20`–`z-40`).
2. **`RightRail` uses an overly high `lg:z-[80]` stacking context on desktop**, causing the 72px right utility rail to render **on top of** all `z-50` right-side slide-over drawer forms, `z-50` modal backdrops, `z-[75]` overlays, and even the `z-[70]` full-screen `MeetingRoom`.

---

## 1. Sidebar (`LeftRail`) Popup Menus vs. `DataTable` Header & Page Content

### Root Cause
- In [`Sidebar.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/Sidebar.jsx#L660), the root layout container is a flex row (`flex h-screen w-full overflow-hidden`).
- [`LeftRail.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/LeftRail.jsx#L78) renders `<aside>` as a direct flex child with:
  ```jsx
  className="fixed lg:static inset-y-0 left-0 z-50 lg:z-20 w-[72px] ... lg:translate-x-0"
  ```
- In CSS Flexbox, a flex item with a non-`auto` `z-index` (`lg:z-20`)—as well as `lg:translate-x-0`—creates a **stacking context at `z-index: 20`** on desktop (`>= 1024px`).
- Both sidebar popup menus are rendered **inside** `<aside>`:
  - **Quick Create (`+`) Menu** ([`LeftRail.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/LeftRail.jsx#L97)): `z-[70]`
  - **User Avatar Menu** ([`LeftRail.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/LeftRail.jsx#L289)): `z-[70]`
- Because they are inside `LeftRail`'s `z-20` stacking context, their `z-[70]` cannot stack above sibling containers in the root stacking context.
- Meanwhile, the Center Workspace wrapper ([`Sidebar.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/Sidebar.jsx#L679)) and column ([`Sidebar.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/Sidebar.jsx#L696)) have `z-index: auto`, so elements inside `<main>` participate directly in the **root stacking context** and appear later in DOM order than `LeftRail`.

### Conflicting Elements That Render Over `LeftRail` Popups
| Component / File | Line | Z-Index | Conflict with `LeftRail` (`lg:z-20`) |
| :--- | :--- | :--- | :--- |
| [`DataTable.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/DataTable.jsx#L298) (Table Header) | `298` | `relative z-30` | Paints **above** `LeftRail` Quick Create & Avatar popups (`z-30 > z-20`). |
| [`DataTable.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/DataTable.jsx#L351) (Column Chooser) | `351` | `z-50` | Paints **above** `LeftRail` popups. |
| [`GlobalAnnouncementBanner.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/announcements/GlobalAnnouncementBanner.jsx#L337) | `337` | `z-40` | Paints **above** `LeftRail` popups. |
| [`DashboardSearchBar.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/DashboardSearchBar.jsx#L206) | `206` | `z-40` | Search results dropdown paints **above** `LeftRail` popups. |
| [`CreatePollPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/polls/CreatePollPage.jsx#L438) | `438` | `sticky top-0 z-40` | Sticky header paints **above** `LeftRail` popups. |
| [`TaskGanttView.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/tasks/TaskGanttView.jsx#L264) | `264` | `sticky top-0 z-30` | Gantt header paints **above** `LeftRail` popups. |
| [`UserHome.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/user/UserHome.jsx#L521) | `521`, `546`, `662` | `z-20` / `z-30` | Background/widget menus paint **above** `LeftRail` popups. |
| [`ReminderCenterPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/reminders/ReminderCenterPage.jsx#L512) | `512` | `z-30` | Hover menu paints **above** `LeftRail` popups. |
| [`TopBar.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/TopBar.jsx#L89) | `89` | `z-20` | Equal `z-20`, later in DOM order → paints **above** `LeftRail`. |
| [`TasksPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/tasks/TasksPage.jsx#L311) | `311` | `relative z-20` | Equal `z-20`, later in DOM order → paints **above** `LeftRail`. |

> **Note on `ModuleHoverFlyout`:** [`ModuleHoverFlyout.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/ModuleHoverFlyout.jsx#L222) is rendered *outside* `<aside>` as a sibling (`fixed z-[80]`) in both `LeftRail.jsx:327` and `RightRail.jsx:579`, so it escapes `LeftRail`'s `z-20` trap on desktop. However, it still collides at `z-[80]` with `RightRail` (`lg:z-[80]`) and `SearchModal` (`z-[80]`).

---

## 2. `TasksPage` Filter Popover vs. `DataTable` Header Conflict

### Root Cause
- [`TasksPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/tasks/TasksPage.jsx#L311) wraps the view-switcher bar and **Filters** button in `relative z-20`, and its **Filters** dropdown ([`TasksPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/tasks/TasksPage.jsx#L401)) uses `z-20`.
- Immediately below it, `TaskListView` renders `DataTable`, whose header ([`DataTable.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/DataTable.jsx#L298)) has `relative z-30`.
- **Impact:** When opening the **Filters** popover in Task List View (or Gantt View, where [`TaskGanttView.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/tasks/TaskGanttView.jsx#L264) has `z-30`), the dropdown is clipped/hidden behind the `DataTable` header (`z-20 < z-30`).

---

## 3. Side Drawer Forms & Overlays Conflict with `RightRail`

### Root Cause
- [`RightRail.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/RightRail.jsx#L158) renders `<aside>` with:
  ```jsx
  className="fixed lg:static inset-y-0 right-0 z-50 lg:z-[80] w-[72px] h-full backdrop-blur-md ..."
  ```
- On desktop (`lg:` and up), `RightRail` establishes a **root-level stacking context at `z-index: 80`**.
- All right-docked slide-over drawers (`flex justify-end`, anchored to `right: 0`) use `z-50` (`50 < 80`), causing **`RightRail` to overlap the rightmost 72px of every drawer**.

### Affected Side Drawer Forms
| Drawer Component | Line | Current Z-Index | Visual / Functional Impact |
| :--- | :--- | :--- | :--- |
| [`TaskCreateDrawer.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/tasks/TaskCreateDrawer.jsx#L263) | `263` | `z-50` | `RightRail` covers the drawer's Close (`X`) button, right-edge form fields, and bottom-right Create button. |
| [`TaskDetailDrawer.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/tasks/TaskDetailDrawer.jsx#L453) | `453` | `z-50` | `RightRail` covers the drawer's Close (`X`) button, header actions, and edit/save controls on the right edge. |
| [`NoteHistoryDrawer.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/notes/NoteHistoryDrawer.jsx#L78) | `78` | `z-50` | `RightRail` covers the right 72px of the drawer header and version preview/restore area. |
| [`AnnouncementCommentsDrawer.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/announcements/AnnouncementCommentsDrawer.jsx#L86) | `86` | `z-50` | `RightRail` covers the right 72px of the discussion drawer and Close (`X`) button. |
| [`WorkflowInboxPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/workflows/WorkflowInboxPage.jsx#L771) | `771` | `z-50` | Quick Preview slide-over drawer's Close (`X`) button and right edge are covered by `RightRail`. |
| [`ArticleViewPage.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/knowledge/ArticleViewPage.jsx#L608) | `608` | `z-50` | KB Version History drawer's Close (`X`) button and right edge are covered by `RightRail`. |

### Additional `RightRail` (`lg:z-[80]`) Overlay Conflicts
- **Full-Screen `MeetingRoom` ([`MeetingRoom.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/pages/meetings/MeetingRoom.jsx#L1723)):** Uses `fixed inset-0 z-[70]` (also lines `1397`, `1406`, `1438`). Because `70 < 80`, `RightRail` floats **on top of** the full-screen video meeting room on desktop.
- **60+ Full-Screen Modals (`fixed inset-0 z-50`):** Every standard modal backdrop (`z-50`) fails to dim `RightRail` (`lg:z-[80]`), leaving `RightRail` bright and interactive above modal overlays.
- **Higher-layer Overlays Below `RightRail`:**
  - [`AppsLauncherModal.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/AppsLauncherModal.jsx#L142) (`z-[75]`)
  - [`FloatingBookmarksPopup.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/chat/FloatingBookmarksPopup.jsx#L361) (`z-[75]`)
  - [`FloatingChatDock.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/chat/FloatingChatDock.jsx#L60) (`z-[60]`)
  - [`NoteConflictModal.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/notes/NoteConflictModal.jsx#L64) (`z-60`)
- **Reminder Toast Positioning ([`ReminderNotificationManager.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/reminders/ReminderNotificationManager.jsx#L210)):** Uses `z-50` and `lg:right-[70px]`, which is 2px inside `RightRail`'s `72px` width (`w-[72px]`) and stacks underneath `RightRail`.
- **Mobile `RightRail` Popups ([`RightRail.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/layout/RightRail.jsx#L158)):** On `<lg` viewports, `RightRail` drops to `z-50`, which traps its internal `z-[80]` (`orgOpen`, `notifOpen`) and `z-[70]` (`FloatingChatLauncher`) popups at `z-50`.

---

## 4. Additional Related UI / Stacking Observations

- **`DataTable` Scroll Container Clipping ([`DataTable.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/DataTable.jsx#L403)):** `<div className="overflow-x-auto flex-1">` wraps the `<table>`. Any `absolute`-positioned row action dropdown rendered inside a `<td>` will be clipped vertically/horizontally when the table has few rows.
- **Sticky / Floating Elements Sharing `z-50`:** [`TaskFloatingTimer.jsx`](file:///c:/Users/DELL/Desktop/interchat/interlink/Interlink/frontend/src/components/tasks/TaskFloatingTimer.jsx#L55) (`z-50`) shares the same layer as drawers and modals; relying solely on DOM portal order is fragile.

---

## 5. Recommended Fixes & Standardized Z-Index Scale

### Proposed Z-Index Hierarchy
| Layer | Z-Index | Components |
| :--- | :--- | :--- |
| **Page Content / Sticky Headers** | `z-10` – `z-20` | `DataTable` header (`z-10`), `TaskGanttView` / `ProjectGanttView` sticky headers (`z-10`–`z-20`), `TopBar` (`z-20`) |
| **Page Filter Popovers / Dropdowns** | `z-30` | `TasksPage` toolbar & Filters popover (`z-30`), `PollsSurveysPage` / `ProjectsPortfolioPage` dropdowns (`z-30`), `DataTable` column chooser (`z-20`) |
| **App Shell Navigation Rails (Desktop)** | `z-40` | `LeftRail` (`lg:z-40`), `RightRail` (`lg:z-40`), `GlobalAnnouncementBanner` (`z-30`) |
| **Rail Popups & Hover Flyouts** | `z-50` | `LeftRail` Quick Create & Avatar menus (or portal them), `RightRail` Org/Notif/ChatLauncher popups, `ModuleHoverFlyout` (`z-50`) |
| **Floating Utilities** | `z-[55]` | `FloatingChatDock`, `FloatingBookmarksPopup`, `TaskFloatingTimer`, `ReminderNotificationManager` (use `lg:right-[84px]`) |
| **Slide-Over Drawers & Modals** | `z-[70]` | `TaskCreateDrawer`, `TaskDetailDrawer`, `NoteHistoryDrawer`, `AnnouncementCommentsDrawer`, `WorkflowInboxPage` drawer, `ArticleViewPage` drawer, `AppsLauncherModal`, `SearchModal`, and all `fixed inset-0` modals |
| **Full-Screen Meeting & Critical Alerts** | `z-[80]` – `z-[100]` | `MeetingRoom` (`z-[80]`), `MeetingInviteManager` (`z-[100]`) |

### Immediate High-Impact Changes
1. **`LeftRail.jsx:78`:** Change `lg:z-20` to `lg:z-40` (or portal `quickAddOpen` / `avatarMenuOpen` to `document.body` like `ModuleHoverFlyout`), and remove unnecessary `lg:translate-x-0` stacking context side effects if not animating on desktop.
2. **`RightRail.jsx:158`:** Lower `lg:z-[80]` to `lg:z-40` so it sits **below** all `z-50` / `z-[70]` slide-over drawers, modals, and `MeetingRoom` (`z-[70]` / `z-[80]`).
3. **`DataTable.jsx:298`:** Lower header `relative z-30` to `relative z-10` (and column chooser from `z-50` to `z-20`).
4. **`TasksPage.jsx:311,401`:** Raise toolbar & Filters popover from `z-20` to `z-30` so it renders above `DataTable` (`z-10`) and `TaskGanttView` (`z-20`).
5. **All Slide-Over Drawers (`TaskCreateDrawer`, `TaskDetailDrawer`, `NoteHistoryDrawer`, `AnnouncementCommentsDrawer`, `WorkflowInboxPage` preview, `ArticleViewPage` version drawer):** Raise from `z-50` to `z-[70]` (alongside lowering `RightRail` to `lg:z-40`) so drawers always cover the full viewport cleanly without `RightRail` overlapping their right edge.
6. **`ReminderNotificationManager.jsx:210`:** Change `lg:right-[70px]` to `lg:right-[84px]` and `z-50` to `z-[75]` so reminder toasts clear the 72px `RightRail`.

# User Master Constraints Report

This report documents all database-level, backend API-level, and frontend UI-level constraints for creating and updating users in **User Master**, with dedicated details for the **Mobile Number (`mob_no` / `mobNo`)** and **Email (`email`)** fields.

---

## 1. Quick Summary of Key Constraints

| Constraint Type | Fields |
|---|---|
| **Primary Key** | `id` (`INT AUTO_INCREMENT`) |
| **Globally Unique** | `email` (DB `UNIQUE` + Backend check) |
| **Unique per Organization** | `username` (DB composite `UNIQUE INDEX uq_org_username (organization_id, username)`) |
| **Application-Level Unique** | `mob_no` (enforced in backend controller via `findUserByMobile()` when non-null) |
| **DB `NOT NULL`** | `id`, `name`, `username`, `email`, `password` |
| **Required on Create (Backend)** | `name`, `username`, `email`, `password` |
| **Required on Create (Frontend UI)** | `name`, `username`, `email`, `password`, `mobNo` (10 digits), at least 1 Company |

---

## 2. Mobile Number & Email Field Specifications

### Email (`email`)
- **Database (`users.email`)**: `VARCHAR(150) NOT NULL UNIQUE`
  - Cannot be `NULL`.
  - Must be **globally unique** across the entire `users` table (not scoped by organization).
  - Maximum length: **150 characters**.
- **Backend (`createUserByAdmin` / `updateUserByAdmin`)**:
  - Trimmed (`String(email || "").trim()`).
  - Required on create; if `email` is passed in update, it cannot be empty (HTTP `400`).
  - Duplicate check via `findUserByEmail(cleanEmail, excludeUserId)`: returns HTTP `409 Conflict` (`"Email is already registered to another user"`).
  - No regex format validation on the backend create/update endpoints; relies on HTML5 email validation and DB constraints.
- **Frontend (`CreateUser.jsx`)**:
  - `<input type="email" required />` — mandatory in both Create and Edit modes, validated by browser email input rules.
- **Import Template (`docs/User_Master_Import_Template.xlsx`)**:
  - Marked **Required: YES**, **Valid email (unique)**.

### Mobile Number (`mob_no` / `mobNo`)
- **Database (`users.mob_no`)**: `VARCHAR(20) DEFAULT NULL`
  - Nullable at the DB level (`DEFAULT NULL`).
  - No `UNIQUE` index is defined in `createUsersTable()` in `backend/models/userModel.js` (though `adminController.js` handles `ER_DUP_ENTRY` on `mob_no` if a DB index exists).
  - Maximum length: **20 characters**.
- **Backend (`createUserByAdmin` / `updateUserByAdmin`)**:
  - **Optional** at the API level (`null` if omitted or empty).
  - When provided (non-empty after `.trim()`):
    - **Format**: Must match `/^\d{10}$/` (**exactly 10 numeric digits**, no `+91`, spaces, or dashes). Otherwise returns HTTP `400 Bad Request` (`"Mobile number must be exactly 10 digits"`).
    - **Uniqueness**: Checked via `findUserByMobile(cleanMobNo, excludeUserId)`. If another user already has that number, returns HTTP `409 Conflict` (`"Mobile number is already registered to another user"`).
  - *(Note: `updateProfileController` in `authControllers.js` requires `mob_no` to always match `/^\d{10}$/` when a user updates their own profile.)*
- **Frontend (`CreateUser.jsx`)**:
  - `<input type="tel" inputMode="numeric" maxLength={10} pattern="[0-9]{10}" />`
  - `onChange` strips all non-digit characters and caps at 10 digits (`replace(/\D/g, "").slice(0, 10)`).
  - **Create Mode**: `required` is `true`; form submission fails if not exactly 10 digits.
  - **Edit Mode**: `required` is `false` (optional); if left blank it sends `null`, otherwise must be exactly 10 digits.
- **Import Template (`docs/User_Master_Import_Template.xlsx`)**:
  - Marked **Required: NO**, **Exactly 10 digits (unique)** (`No +91, spaces, or dashes; must be unique if provided`).

---

## 3. Complete Field-by-Field Constraints (`users` Table & User Master)

| Field (DB Column) | UI Label | Data Type / Length | Nullable / Default | Uniqueness | Validation & Business Rules |
|---|---|---|---|---|---|
| `id` | — | `INT` | `NOT NULL`, `AUTO_INCREMENT` | `PRIMARY KEY` | Auto-generated user ID |
| `name` | Full Name | `VARCHAR(100)` | `NOT NULL` | None | Required in UI & Backend (`trim()` applied) |
| `username` | Username | `VARCHAR(50)` | `NOT NULL` | Unique per org: `uq_org_username (organization_id, username)` | Required in UI & Backend; cannot be blank on update |
| `email` | Email Address | `VARCHAR(150)` | `NOT NULL` | `UNIQUE` (global) | Required in UI & Backend; HTML5 `type="email"` in UI; checked via `findUserByEmail()` |
| `password` | Password | `VARCHAR(255)` | `NOT NULL` | None | Required on Create (UI & Backend); optional on Edit (blank keeps existing); hashed with `bcryptjs` (salt rounds: 10) |
| `mob_no` | Mobile Number | `VARCHAR(20)` | `DEFAULT NULL` | Unique in Backend (`findUserByMobile()`) | Required in UI on Create, optional on Edit & Backend; must match `/^\d{10}$/` if provided |
| `role` | User Group (Role) | `VARCHAR(50)` | `DEFAULT 'user'` | None | UI options: `user`, `admin` |
| `user_type_id` | User Type | `INT` | `DEFAULT NULL` | None | Optional; references `user_types.id` |
| `designation` | Designation | `VARCHAR(150)` | `DEFAULT NULL` | None | Optional; trimmed |
| `employee_code` | Employee Code | `VARCHAR(50)` | `DEFAULT NULL` | None | Optional; trimmed |
| `manager_id` | Reporting Manager | `INT` | `DEFAULT NULL` | None | Optional; cannot be set to the user's own `id` on update |
| `date_of_join` | Date of Join | `DATE` | `DEFAULT NULL` | None | Optional; `YYYY-MM-DD` (`type="date"` in UI) |
| `department_id` | Departments | `INT` | `DEFAULT NULL` | None | Optional; multi-select in UI synced to `user_departments`, first selected ID stored in `users.department_id` |
| `organization_id` | — | `INT` | `DEFAULT 1` | Part of `uq_org_username` | Derived from authenticated admin's `req.user.organization_id` (fallback `1`) |
| `company_id` | Company Workspace Access | `INT` | `DEFAULT 1` | None | UI requires at least 1 company selected; synced to `user_companies` |
| `device_verification_required` | Require device verification | `BOOLEAN` | `DEFAULT TRUE` | None | Defaults to `true` on create |
| `device_id` | — | `VARCHAR(255)` | `DEFAULT NULL` | None | Managed during device approval/login |
| `modules` | — | `JSON` | `DEFAULT NULL` | None | Optional JSON |
| `sidebar_preferences` | — | `JSON` | `DEFAULT NULL` | None | Optional JSON |
| `active` | User account is active | `BOOLEAN` | `DEFAULT TRUE` | None | Defaults to `true` on create; toggleable in Edit mode |
| `created_at` | — | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP` | None | Auto-managed |
| `updated_at` | — | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | None | Auto-managed |

---

## 4. Source References
- Database Schema & Queries: `backend/models/userModel.js`
- Admin Create / Update & Error Handling: `backend/controllers/adminController.js`
- Frontend Form & Client Validation: `frontend/src/pages/admin/user/CreateUser.jsx`
- Profile Update Mobile/Email Checks: `backend/controllers/authControllers.js`
- Import Template Field Guide: `docs/User_Master_Import_Template.xlsx`

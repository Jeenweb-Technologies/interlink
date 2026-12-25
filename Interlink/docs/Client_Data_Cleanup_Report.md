# Client Data Cleanup Report for User Master Import

This report audits the attached client `Users` sheet (Rows 4–71, **67 employee records**, plus Row 2 sample `John Doe`) against the **User Master** constraints (`users` table, `adminController.js`, and `User_Master_Import_Template.xlsx`) for **direct SQL insertion into the live database**.

---

## Resolution Status Checklist

### Solved Through Discussion
- [x] **Sample & Blank Rows (Rows 2–3)**: Excluded from the SQL `INSERT` script.
- [x] **Red-Highlighted Rows (Rows 17 & 56)**: Confirmed to **include** both (`MADHUR JAYESH DALAL` and `AMAN VIJAYBHAI MAKWANA`).
- [x] **Username (`username`)**: Generate as `firstname.lastname` (lowercase, trimmed, ≤ 50 chars; add suffix if any collision).
- [x] **Password (`password`)**: Use common temporary password **`welcome@123`** for all SQL-inserted users (generate **one** `bcryptjs` 10-round hash and reuse it across all rows).
- [x] **Missing Managers (`manager_id`)** *(28 rows: `Kirit Patel`, `Amit patel`, `Arvind Patel`, `Anuj Patel`)*: Leave blank (`manager_id = NULL`).
- [x] **Existing Managers Workflow**: Create the sheet's managers (`jagat.mazmudar@epoxyhouse.com`, `mkt1@epoxyhouse.com`, `logistics@epoxyhouse.com`, `ecs2.hrd1@epoxyhouse.com`) **first via the software UI**, then exclude them from the bulk SQL `INSERT` and use their generated `users.id` as `manager_id` in SQL.
- [x] **Departments & Companies Setup**: User will create departments and companies in the DB first, then provide their exact `department_id` and `company_id` values to map `users`, `user_companies`, and `user_departments` in the SQL script.
- [x] **Date Format (`date_of_join`)**: Convert `M/D/YYYY` to `YYYY-MM-DD` before SQL insertion.
- [x] **Blank Default Columns (`role`, `user_type`, `active`)**: Default `role = 'user'`, `active = 1`, `device_verification_required = 1` in SQL.

- [x] **`email` & `mob_no` Made Nullable and Non-Unique in Code & DB**:
  - Updated `userModel.js` (auto-drops unique indexes on `email` & `mob_no` and sets both to `DEFAULT NULL`, including on active tenant DBs), `adminController.js`, `authControllers.js`, `superadminController.js`, and `CreateUser.jsx`.
  - **Duplicate Emails (5 groups / 12 rows)** & **Duplicate Mobile (`7600622029` on Rows 11 & 34)** are no longer blocked by uniqueness.
- [x] **Client Rule — Dummy Placeholders for Problematic `email` / `mob_no`**:
  - Any user with an invalid/missing `email` (e.g., the 9 `N/A` rows or malformed entries) or problematic `mob_no` will use a dummy placeholder for now (e.g., `firstname.lastname@epoxyhouse.com` or `0000000000` / `9999999999`).
- [x] **Client Rule — Slash-Separated `mob_no` (Rows 4, 7, 39, 40, 43, 69)**:
  - Keep **only one** 10-digit value (the first number before `/`).

- [x] **Trim Spaces in SQL Generation**: Extra spaces in `name`, `email`, and `mob_no` (including Row 42 `" 95612 93963"` → `9561293963`) will be trimmed automatically when generating the SQL `INSERT` script.

### Still To Do Before Running Live SQL
- [ ] **Provide DB IDs**: Supply the created `company_id`s, `department_id`s, `organization_id`, and the 4 manager `users.id`s (from creating them via UI first).
- [ ] **Confirm 2 Small Data Choices**: Row 27 (`ecs2.mkt@epoxyhouse.com, ksp@epoxyhouse.com` → keep first email?), Row 11 (`Bbi account1@epoxyhouse.com` → `bbi.account1@epoxyhouse.com`?), and whether `user_type_id` should stay `NULL` or use a default ID.

---

## 1. Program Changes Applied for `email` and `mob_no`

Both `email` and `mob_no` are now **nullable (`DEFAULT NULL`)** and **non-unique** across the database, backend, and frontend:
- **`backend/models/userModel.js`**: `email` and `mob_no` set to `DEFAULT NULL`, and `ensureEmailAndMobileNullableNonUnique()` automatically drops any unique indexes on `email` and `mob_no` (both at startup and on active tenant DBs during `createUser`).
- **`backend/controllers/adminController.js`**, **`backend/controllers/authControllers.js`**, **`backend/controllers/superadminController.js`**: Removed required checks on `email` and duplicate checks on `email` / `mob_no` (kept 10-digit format validation on `mob_no` when non-empty).
- **`frontend/src/pages/admin/user/CreateUser.jsx`**: Removed `required` from Email and Mobile Number inputs.

---

## 2. Remaining Data Cleanup Details

### A. `email` Field Issues
1. **9 `N/A` Rows** *(50, 52, 54, 58, 59, 61, 62, 65, 68)*:
   - Set to `NULL` (if we remove `NOT NULL` in code/DB) **or** use `firstname.lastname@epoxyhouse.com` placeholders.
2. **Malformed / Multi-Email / Whitespace (6 rows)**:
   - **Row 11 (`NILESHKUMAR S PATEL`)**: `Bbi account1@epoxyhouse.com` → change to `bbi.account1@epoxyhouse.com`.
   - **Row 21 (`SURESH R. PATEL`)**: `" sureshpatel@epoxyhouse.com"` → trim leading space.
   - **Row 27 (`MITA BISWANATH PAL`)**: `ecs2.mkt@epoxyhouse.com, ksp@epoxyhouse.com` → keep only one email.
   - **Rows 10, 13, 15**: Trim trailing spaces on `mkt1@epoxyhouse.com `, `mkt@epoxyhouse.com `, `mktecs6@epoxyhouse.com `.
3. **Duplicate Emails (5 groups — 12 rows)**:
   - `ecsaccount4@epoxyhouse.com`: **Row 5** (`DAXESH P SHAH`) & **Row 32** (`ZEEL RAMGOPAL SHAH`)
   - `ecsaccount@epoxyhouse.com` / `Ecsaccount@epoxyhouse.com`: **Row 8** (`JIGARKUMAR NANDKISHOR SHAH`) & **Row 19** (`JYOTIKA D PATIL`)
   - `ecsaccount1@epoxyhouse.com`: **Row 12** (`DHARMESH LALITCHANDRA PATEL`), **Row 16** (`DHRUV BHARATKUMAR SONEJI`), & **Row 18** (`MITESH M PATEL`)
   - `ecs2.store2@epoxyhouse.com`: **Row 53** (`SHAILESHBHAI FULSINGBHAI RATHVA`) & **Row 67** (`SAURABH PRAVINKUMAR SHAH`)
   - `ecs2.qc1@epoxyhouse.com`: **Row 56** (`AMAN VIJAYBHAI MAKWANA`), **Row 63** (`CHIRAGKUMAR NAGINBHAI PARMAR`), & **Row 66** (`SAURAV GHANSHYAMBHAI PATEL`)

### B. `mob_no` Field Issues
1. **Dual Numbers / Spaces (7 rows)**:
   - **Row 4**: `7383090400/7227052743` → keep one 10-digit number.
   - **Row 7**: `9909532507 / 9723675157` → keep one 10-digit number.
   - **Row 39**: `9979493280 / 9925498631` → keep one 10-digit number.
   - **Row 40**: `9725332308/7096101187` → keep one 10-digit number.
   - **Row 42**: `" 95612 93963"` → `9561293963`.
   - **Row 43**: `8735855420/9173313991` → keep one 10-digit number.
   - **Row 69**: `9328329384/7600189398` → keep one 10-digit number.
2. **Duplicate Mobile Number (1 pair)**:
   - `7600622029`: **Row 11** (`NILESHKUMAR S PATEL`) & **Row 34** (`DHARMENDRA D VALMIKI`) — set one to `NULL` or a different number.

### C. Direct SQL Insertion Notes
- **Password**: Single `bcryptjs` (10 rounds) hash of `welcome@123` reused across all SQL `INSERT` rows.
- **Managers First**: Create Rows **4** (`ecs2.hrd1@epoxyhouse.com`), **10** (`mkt1@epoxyhouse.com`), **26** (`logistics@epoxyhouse.com`), and **35** (`jagat.mazmudar@epoxyhouse.com`) via the UI first, exclude them from the SQL `INSERT`, and use their `users.id` as `manager_id` in the SQL `INSERT` for the remaining 63 users.
- **IDs & Junction Tables**: After creating departments and companies, use their exact IDs in `users.company_id`, `users.department_id`, `user_companies (user_id, company_id)`, and `user_departments`.

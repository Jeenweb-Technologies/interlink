# Client Data Cleanup Report for User Master Import

This report audits the attached client `Users` sheet (Rows 4–71, **67 employee records**, plus Row 2 sample `John Doe`) against the **User Master** constraints (`users` table, `adminController.js`, and `User_Master_Import_Template.xlsx`) for **direct SQL insertion into the live database**.

---

## Resolution Status Checklist

### Solved Through Discussion
- [x] **Sample & Blank Rows (Rows 2–3)**: Excluded from the SQL `INSERT` script.
- [x] **Red-Highlighted Rows (Rows 17 & 56)**: Confirmed to **include** both (`MADHUR JAYESH DALAL` and `AMAN VIJAYBHAI MAKWANA`).
- [x] **Username (`username`)**: Generate as `firstname.lastname` (lowercase, trimmed, ≤ 50 chars; add suffix if any collision).
- [x] **Password (`password`)**: Use common temporary password **`welcome@123`** for all SQL-inserted users (generate **one** `bcryptjs` 10-round hash and reuse it across all rows).
- [x] **Reporting Managers (`manager_id`)**: Leave `manager_id = NULL` for **all** SQL-inserted users (no reporting manager will be assigned during import; users/admins will assign them later on their own).
- [x] **Existing Managers Workflow**: The 4 managers (`jagat.mazmudar@epoxyhouse.com`, `mkt1@epoxyhouse.com`, `logistics@epoxyhouse.com`, `ecs2.hrd1@epoxyhouse.com`) are already created via the UI, so exclude them from the bulk SQL `INSERT` (remaining 63 users). No `manager_id` mapping is needed in SQL.
- [x] **Departments & Companies Setup**: Departments and companies are already created in the DB; provide their exact `department_id` and `company_id` values to map `users`, `user_companies`, and `user_departments` in the SQL script.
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
- [x] **Provide DB IDs**: Supplied `organization_id = 6`, `company_id`s (`9`–`14`), `department_id`s (`15`–`41`), and the 4 already-created manager records (`id` `21`–`24`, excluded from bulk SQL `INSERT`). See **Section 3** below.
- [x] **Resolved Email Choices (Rows 11 & 27)**: Row 11 uses `bbi.account1@epoxyhouse.com`; Row 27 uses `mkt@epoxyhouse.com`.
- [x] **Default `user_type_id`**: Use `user_type_id = 2` for all 63 bulk-inserted users (matching managers `21` and `22`; note that managers `23` and `24` currently have `NULL`).
- [x] **Provide Client `Users` Sheet (Rows 4–71)**: Processed all **68** rows (4 excluded UI managers + **64** bulk-inserted users) into `docs/bulk_insert_users.sql`.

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
   - **Row 27 (`MITA BISWANATH PAL`)**: `ecs2.mkt@epoxyhouse.com, ksp@epoxyhouse.com` → use `mkt@epoxyhouse.com`.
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
- **Managers & Reporting Manager (`manager_id`)**: Rows **4** (`ecs2.hrd1@epoxyhouse.com`), **10** (`mkt1@epoxyhouse.com`), **26** (`logistics@epoxyhouse.com`), and **35** (`jagat.mazmudar@epoxyhouse.com`) are already created via the UI, so exclude them from the SQL `INSERT`. For the remaining 63 users, set `manager_id = NULL` (no reporting manager assigned during import).
- **IDs & Junction Tables**: Use the mapped `organization_id` (`6`), `company_id`s (`9`–`14`), and `department_id`s (`15`–`41`) from **Section 3** in `users.company_id`, `users.department_id`, `user_companies (user_id, company_id)`, and `user_departments`.

---

## 3. Provided DB IDs & Mapping

- **`organization_id`**: `6`

### Already-Created Users (Exclude from Bulk SQL `INSERT`)
| `users.id` | Name | Email | `company_id` | `department_id` | `user_type_id` |
| --- | --- | --- | --- | --- | --- |
| `21` | `JAGAT GIRISHBHAI MAZMUDAR` | `jagat.mazmudar@epoxyhouse.com` | `9` (`ECSIPL-1`) | `15` (`Account`) | `2` |
| `22` | `ANJALI ASHISH PARMAR` | `ecs2.hrd1@epoxyhouse.com` | `10` (`ECSIPL-2`) | `21` (`H. R. D.`) | `2` |
| `23` | `RAHUL SURESHBHAI SAHLOT` | `mkt1@epoxyhouse.com` | `12` (`KSPPL`) | `35` (`Marketing`) | `NULL` |
| `24` | `BHARGAV SURYAKANT BHATT` | `logistics@epoxyhouse.com` | `12` (`KSPPL`) | `36` (`Logistics`) | `NULL` |

### Companies (`organization_id = 6`)
| `company_id` | Company Name |
| --- | --- |
| `9` | `ECSIPL-1` |
| `10` | `ECSIPL-2` |
| `11` | `ECSIPL-4` |
| `12` | `KSPPL` |
| `13` | `BMDPL` |
| `14` | `BBPL` |

*(Other existing companies in org `6`: `6` = `Epoxy House Main`, `7` = `ECS Industries - Unit 2`, `8` = `Epoxyhouse HO`.)*

### Departments by Company
- **`ECSIPL-1` (`company_id = 9`)**: `15` = `Account`, `16` = `Accounts & Finance`, `17` = `Marketing`, `18` = `Marketing & Sales`, `19` = `Logistics`, `20` = `Legal & Secretarial`
- **`ECSIPL-2` (`company_id = 10`)**: `21` = `H. R. D.`, `22` = `Marketing`, `23` = `Quality`, `24` = `Planning`, `25` = `Production`, `26` = `Store`, `27` = `Design`, `28` = `Account`, `29` = `Maintenance`, `30` = `Purchase`, `31` = `R & D`
- **`ECSIPL-4` (`company_id = 11`)**: `32` = `Marketing`, `33` = `Marketing & Sales`
- **`KSPPL` (`company_id = 12`)**: `34` = `Account`, `35` = `Marketing`, `36` = `Logistics`
- **`BMDPL` (`company_id = 13`)**: `37` = `Account`, `38` = `Marketing`
- **`BBPL` (`company_id = 14`)**: `39` = `Account`, `40` = `H. R. D.`, `41` = `Banking`

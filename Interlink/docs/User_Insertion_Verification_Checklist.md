# User Insertion Verification Checklist

Use this checklist to cross-check the live database after running [`docs/bulk_insert_users.sql`](bulk_insert_users.sql) (per [`docs/Client_Data_Cleanup_Report.md`](Client_Data_Cleanup_Report.md)).

---

## 1. Expected Row Counts

- **Bulk-inserted users (`id > 24`, `organization_id = 6`)**: **64**
- **UI-created managers (`id` `21`–`24`)**: **4**
- **Total imported employees (Rows 4–71 of client sheet)**: **68**
- **Junction rows created for the 64 bulk-inserted users**:
  - `user_companies`: **64**
  - `user_departments` (`department_role = 'USER'`): **64**

### Expected Count by Company (`organization_id = 6`)

| `company_id` | Company Name | Bulk Inserted | UI Managers | Total Expected |
| --- | --- | ---: | ---: | ---: |
| `9` | `ECSIPL-1` | 19 | 1 (`id = 21`) | **20** |
| `10` | `ECSIPL-2` | 23 | 1 (`id = 22`) | **24** |
| `11` | `ECSIPL-4` | 2 | 0 | **2** |
| `12` | `KSPPL` | 9 | 2 (`id = 23, 24`) | **11** |
| `13` | `BMDPL` | 6 | 0 | **6** |
| `14` | `BBPL` | 5 | 0 | **5** |
| **Total** | | **64** | **4** | **68** |

### Expected Count by Department (Bulk-Inserted 64 Users Only)

- **`ECSIPL-1` (`company_id = 9`)**: `15` Account (**6**), `16` Accounts & Finance (**1**), `17` Marketing (**9**), `18` Marketing & Sales (**1**), `19` Logistics (**1**), `20` Legal & Secretarial (**1**) *(+ `id = 21` in dept `15`)*
- **`ECSIPL-2` (`company_id = 10`)**: `21` H. R. D. (**1**), `22` Marketing (**1**), `23` Quality (**7**), `24` Planning (**1**), `25` Production (**6**), `26` Store (**2**), `27` Design (**1**), `28` Account (**1**), `29` Maintenance (**1**), `30` Purchase (**1**), `31` R & D (**1**) *(+ `id = 22` in dept `21`)*
- **`ECSIPL-4` (`company_id = 11`)**: `32` Marketing (**1**), `33` Marketing & Sales (**1**)
- **`KSPPL` (`company_id = 12`)**: `34` Account (**4**), `35` Marketing (**5**) *(+ `id = 23` in dept `35`, `id = 24` in dept `36`)*
- **`BMDPL` (`company_id = 13`)**: `37` Account (**5**), `38` Marketing (**1**)
- **`BBPL` (`company_id = 14`)**: `39` Account (**3**), `40` H. R. D. (**1**), `41` Banking (**1**)

---

## 2. SQL Cross-Check Queries (Run in phpMyAdmin)

### A. Total Bulk-Inserted Users (Expect `64`)
```sql
SELECT COUNT(*) AS bulk_inserted_users
FROM users
WHERE organization_id = 6
  AND id > 24
  AND company_id BETWEEN 9 AND 14;
```

### B. Breakdown by Company (Compare with Table Above)
```sql
SELECT c.id AS company_id, c.name AS company_name, COUNT(u.id) AS user_count
FROM companies c
LEFT JOIN users u ON u.company_id = c.id AND u.organization_id = 6
WHERE c.id BETWEEN 9 AND 14
GROUP BY c.id, c.name
ORDER BY c.id;
```

### C. Breakdown by Department (Bulk + Managers)
```sql
SELECT d.company_id, d.id AS department_id, d.department_name, COUNT(u.id) AS user_count
FROM departments d
LEFT JOIN users u ON u.department_id = d.id AND u.organization_id = 6
WHERE d.company_id BETWEEN 9 AND 14
GROUP BY d.company_id, d.id, d.department_name
ORDER BY d.company_id, d.id;
```

### D. Missing Junction Table Rows (Expect `0` Rows)
```sql
-- Users missing user_companies entry
SELECT u.id, u.username, u.company_id
FROM users u
LEFT JOIN user_companies uc ON uc.user_id = u.id AND uc.company_id = u.company_id
WHERE u.organization_id = 6 AND u.id > 24 AND uc.id IS NULL;

-- Users missing user_departments entry
SELECT u.id, u.username, u.department_id
FROM users u
LEFT JOIN user_departments ud ON ud.user_id = u.id AND ud.department_id = u.department_id
WHERE u.organization_id = 6 AND u.id > 24 AND ud.id IS NULL;
```

### E. Data Integrity Checks (Expect `0` Rows)
```sql
SELECT id, username, email, mob_no, user_type_id, manager_id, active
FROM users
WHERE organization_id = 6
  AND id > 24
  AND (
    manager_id IS NOT NULL
    OR user_type_id <> 2
    OR active <> 1
    OR role <> 'user'
    OR CHAR_LENGTH(mob_no) <> 10
    OR email IS NULL
    OR email = ''
  );
```

### F. Spot-Check Cleaned & Special Rows
```sql
SELECT id, name, username, email, mob_no, company_id, department_id, employee_code, date_of_join
FROM users
WHERE organization_id = 6
  AND username IN (
    'nileshkumar.patel',   -- Row 11: bbi.account1@epoxyhouse.com, mob 7600622029
    'mita.pal',            -- Row 27: mkt@epoxyhouse.com
    'chetan.sable',        -- Row 42: trimmed mob 9561293963
    'madhur.dalal',        -- Row 17 (red highlight): included
    'aman.makwana',        -- Row 56 (red highlight): included
    'sonukumar.shah',      -- Row 50 (N/A email): sonukumar.shah@epoxyhouse.com
    'dharmendra.valmiki'   -- Row 34: duplicate mob 7600622029
  )
ORDER BY id;
```

---

## 3. Application / UI Verification

- [ ] **Login Test**: Log in with one imported user (e.g., `daxesh.shah` / `welcome@123`) and confirm authentication succeeds.
- [ ] **Admin → Users List**: Confirm all 68 users appear under their respective companies (`ECSIPL-1`, `ECSIPL-2`, `ECSIPL-4`, `KSPPL`, `BMDPL`, `BBPL`) and departments.
- [ ] **Duplicate Email/Mobile Visibility**: Confirm users sharing emails (e.g., `ecsaccount1@epoxyhouse.com`) and mobile (`7600622029`) render without errors.
- [ ] *(Optional)* **Managers `user_type_id`**: Check whether UI-created managers `23` (`rahul.sahlot`) and `24` (`bhargav.bhatt`) should also be updated from `NULL` to `user_type_id = 2`.

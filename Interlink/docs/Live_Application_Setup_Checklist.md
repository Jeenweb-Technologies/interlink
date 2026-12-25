# Live Application Setup Checklist (Before SQL Import)

Create the following entries in the **live application UI** in order, then note their generated database IDs so we can generate the SQL `INSERT` script for the remaining **63 users**.

---

## Step 1: Create Companies (6 Entries)
Create these in **Company Master**:

| # | Company Name | Created `company_id` |
|---|---|---|
| 1 | `ECSIPL-1` | `9` |
| 2 | `ECSIPL-2` | `10` |
| 3 | `ECSIPL-4` | `11` |
| 4 | `KSPPL` | `12` |
| 5 | `BMDPL` | `13` |
| 6 | `BBPL` | `14` |

---

## Step 2: Create Departments (14 Standard Entries)
Create these in **Department Master** (variants/typos from the client sheet are noted so you don't create duplicates):

| # | Recommended Department Name | Sheet Variants / Notes | Created `department_id` |
|---|---|---|---|
| 1 | `Account` | Also appears as `ACCOUNT` (Row 63) | *(fill ID)* |
| 2 | `Accounts & Finance` | Row 45 (or merge into `Account`) | *(fill ID)* |
| 3 | `H. R. D.` | Also appears as `HR` (Row 64) | *(fill ID)* |
| 4 | `Marketing` | — | *(fill ID)* |
| 5 | `Marketing & Sales` | Rows 44, 47 (or merge into `Marketing`) | *(fill ID)* |
| 6 | `Logistics` | Also appears as `LOGISTICS` (Row 26) | *(fill ID)* |
| 7 | `Banking` | Row 21 | *(fill ID)* |
| 8 | `Quality` | Rows 50, 56, 60–62, 65–66 | *(fill ID)* |
| 9 | `Planning` | Row 51 | *(fill ID)* |
| 10 | `Production` | Rows 52, 54–55, 58–59, 71 | *(fill ID)* |
| 11 | `Store` | Rows 53, 67 | *(fill ID)* |
| 12 | `Design` | Row 57 | *(fill ID)* |
| 13 | `Maintenance` | Spelled `MAINTANACE` in Row 68 | *(fill ID)* |
| 14 | `Purchase` | Row 69 | *(fill ID)* |
| 15 | `R & D` | Row 70 | *(fill ID)* |
| 16 | `Legal & Secretarial` | Row 48 | *(fill ID)* |

*(Note: Remember to assign these departments to the corresponding companies if your Department Master is company-scoped.)*

---

## Step 3: Create User Type (Optional)
If you want the imported users to have module/action permissions immediately, create or pick a **User Type** in **User Types Master** (e.g., `Employee`) and note its `user_type_id`:
- `user_type_id`: *(fill ID or `NULL`)*

---

## Step 4: Create the 4 Reporting Managers in User Master (In This Order)
Create these 4 users via **User Master → Create User** (they will be **excluded** from the bulk SQL `INSERT`).
Use password **`welcome@123`** (or your chosen password) and role **`user`** (or `admin` if needed).

### 1. JAGAT GIRISHBHAI MAZMUDAR *(Create First — Row 4 reports to him)*
- **Full Name**: `JAGAT GIRISHBHAI MAZMUDAR`
- **Username**: `jagat.mazmudar`
- **Email**: `jagat.mazmudar@epoxyhouse.com`
- **Password**: `welcome@123`
- **Mobile Number**: `9099975532`
- **Employee Code**: `1496`
- **Designation**: `V.P. F&A`
- **Department**: `Account`
- **Company Access**: `ECSIPL-1`
- **Date of Join**: `2025-11-21`
- **Reporting Manager**: *(None)*
- **Created `users.id`**: *(fill ID)*

### 2. ANJALI ASHISH PARMAR *(Row 4)*
- **Full Name**: `ANJALI ASHISH PARMAR`
- **Username**: `anjali.parmar`
- **Email**: `ecs2.hrd1@epoxyhouse.com`
- **Password**: `welcome@123`
- **Mobile Number**: `7383090400` *(first number from `7383090400/7227052743`)*
- **Employee Code**: `1118`
- **Designation**: `Hr Executive`
- **Department**: `H. R. D.`
- **Company Access**: `ECSIPL-2`
- **Date of Join**: `2022-08-22`
- **Reporting Manager**: `JAGAT GIRISHBHAI MAZMUDAR`
- **Created `users.id`**: *(fill ID)*

### 3. RAHUL SURESHBHAI SAHLOT *(Row 10)*
- **Full Name**: `RAHUL SURESHBHAI SAHLOT`
- **Username**: `rahul.sahlot`
- **Email**: `mkt1@epoxyhouse.com`
- **Password**: `welcome@123`
- **Mobile Number**: `9925281548`
- **Employee Code**: `1155`
- **Designation**: `General Manager`
- **Department**: `Marketing`
- **Company Access**: `KSPPL`
- **Date of Join**: `2019-06-01`
- **Reporting Manager**: *(None)*
- **Created `users.id`**: *(fill ID)*

### 4. BHARGAV SURYAKANT BHATT *(Row 26)*
- **Full Name**: `BHARGAV SURYAKANT BHATT`
- **Username**: `bhargav.bhatt`
- **Email**: `logistics@epoxyhouse.com`
- **Password**: `welcome@123`
- **Mobile Number**: `7984915065`
- **Employee Code**: `1487`
- **Designation**: `DGM Exim & Logistics`
- **Department**: `Logistics`
- **Company Access**: `KSPPL`
- **Date of Join**: `2024-06-17`
- **Reporting Manager**: *(None)*
- **Created `users.id`**: *(fill ID)*

---

## Step 5: Send Back the IDs
Once created, reply with:
1. `organization_id`
2. The 6 `company_id`s
3. The `department_id`s
4. `user_type_id` (if used)
5. The 4 manager `users.id`s

I will then generate the ready-to-run SQL `INSERT` script for the remaining **63 users** (including `user_companies` and `user_departments` inserts).

# Tenant Subdomain, Org-Scoped Login & Database-per-Tenant Implementation Plan

**Goals**
1. Every organization gets an automatic URL `<slug>.myinterlink.in` (e.g. `acme.myinterlink.in`). All of its features (API, Socket.IO, uploads, chat, meetings, etc.) run on that host.
2. Each organization has its **own branded, tenant-scoped login page**.
3. **One common (master) database** holds tenant data (registry, DB credentials, domains, platform users, billing). It links to **one separate database per organization**, which holds all that org's business data.

Related doc: [MULTI_TENANT_ARCHITECTURE.md](../MULTI_TENANT_ARCHITECTURE.md) (the target architecture this plan implements, adapted to the current codebase and cPanel hosting).

---

## 1. Target Architecture

```mermaid
flowchart TD
    B["Browser: acme.myinterlink.in"] --> W["cPanel Apache/LiteSpeed (wildcard vhost, shared docroot)"]
    W -->|"static: index.html + assets"| FE["React build (one for all tenants)"]
    W -->|"/api, /socket.io, /uploads"| N["Node.js (Passenger) - ONE backend process"]
    N --> TM["tenantMiddleware: Host header -> slug"]
    TM --> M[("interlink_master (common DB)")]
    M -->|"slug -> db name + encrypted creds"| TM
    TM --> CTX["AsyncLocalStorage tenant context"]
    CTX --> P1[("acme_db")]
    CTX --> P2[("beta_db")]
    CTX --> P3[("...other tenant DBs")]
```

```text
myinterlink.in / www        -> Root portal: workspace finder + platform (developer) login   -> master DB
acme.myinterlink.in         -> Acme login + Acme app                                         -> acme_db
beta.myinterlink.in         -> Beta login + Beta app                                         -> beta_db
```

### 1.1 What lives where

| Master DB (`<cpuser>_ilmaster`) - common | Tenant DB (`<cpuser>_il_<slug>`) - per org |
| :--- | :--- |
| `tenants` (id, name, **slug**, status, plan, deployment_type, db_name, db_host, db_port, db_user, `db_pass_encrypted`, schema_version, logo_url, theme_config, created_at) | `users`, `user_types`, `user_type_permissions`, `departments`, `user_devices` |
| `tenant_domains` (tenant_id, domain, is_primary, verified) - future custom domains | `companies`, `user_companies` (companies stay inside the tenant) |
| `tenant_modules` (tenant_id, module_key, is_enabled) - replaces `organization_modules` | chat, meetings, notes, tasks, projects, attendance, timesheets, calendar, reminders, announcements, polls, KB, tickets, expenses, documents (+governance/lifecycle/DLP), workflows, performance, analytics, mail, dashboard (~190 tables created by the existing `init*Tables()` functions) |
| `platform_users` (developer / super_admin accounts) | `audit_logs` (tenant-level activity) |
| `platform_audit_logs` (org approval, provisioning, impersonation) | |
| `tenant_migrations` / `schema_versions` (which migration each tenant DB has run) | `_migrations` (local tracking) |
| `socket_cluster_events`, `socket_user_presence` (currently in `mysqlSocketAdapter.js`; cross-tenant, so they stay common) | |
| `slug_reservations`, `tenant_stats_cache` (user/project counts for the Developer Panel) | |

> [!IMPORTANT]
> **Key design decision - keep `organization_id` / `company_id` columns inside tenant DBs.** Each tenant DB will contain exactly one organization row, with the *same id* as the master `tenants.id`. All existing queries (`WHERE organization_id = ?`) keep working untouched. Physical isolation is added **underneath** the code instead of rewriting 190 tables' queries.

### 1.2 Why `config/db.js` is the biggest risk (and the trick to solve it)

[config/db.js](../backend/config/db.js) exports **one global MySQL pool**, and ~96 files `require("../config/db.js")` directly (30 models, 26 controllers, 36 services, plus `socket.js`, `index.js`, middleware, scripts). Rewriting every call to `req.tenantDb` (as `MULTI_TENANT_ARCHITECTURE.md` suggests) would touch all of them and is error-prone.

**Recommended approach: a tenant-aware `db` proxy using Node's `AsyncLocalStorage`.**
- `config/db.js` keeps exporting an object with the same API (`execute`, `query`, `getConnection`, `connectDB`).
- Internally, each call checks the async context: if a tenant context exists it uses that tenant's pool; otherwise it uses the master pool (or throws in "strict" mode).
- Middleware wraps each request in `tenantContext.run({ tenant, pool }, next)`. Every existing model/controller/service then transparently queries the right database - **zero changes to the ~96 callers**.
- Background jobs/daemons and scripts explicitly call `runWithTenant(tenant, fn)` (see Phase 6).
- For the few places that must hit the master DB (tenant registry, platform users, socket adapter), import a new `config/masterDb.js` explicitly.

---

## 2. Phases Overview

| # | Phase | Outcome |
| :-- | :--- | :--- |
| 0 | Decisions & hosting prerequisites | Confirm cPanel can create/administer many MySQL DBs |
| 1 | Master DB & tenant registry | Common DB with tenants, credentials, platform users |
| 2 | Tenant-aware DB layer | `masterDb`, pool manager, `AsyncLocalStorage` `db` proxy |
| 3 | Subdomain tenant resolution & CORS | `req.tenant` from Host header, wildcard CORS, public branding API |
| 4 | Automated provisioning | New org -> DB + user + schema + admin + slug, automatically |
| 5 | Authentication per tenant | Tenant-scoped login, platform login on root, cross-tenant token/socket guard |
| 6 | Sockets, daemons & cross-tenant features | Reminder/mail/ticket daemons, Developer Panel stats |
| 7 | Frontend (branded login, root portal) | Org-branded login page per subdomain |
| 8 | Migrating existing single-DB data | Split current `interlink` DB into per-org DBs |
| 9 | Testing, rollout & operations | Isolation tests, backups, monitoring, schema migrations |
| - | **cPanel & infrastructure changes** | See section 3 |

---

## Phase 0: Decisions & Hosting Prerequisites (do first)

1. **Can your cPanel plan support database-per-tenant?** Verify with the host:
   - Maximum number of MySQL databases and users per cPanel account (many shared plans cap at 25-100 or "unlimited").
   - `max_user_connections` per MySQL user (often 10-25 on shared hosting). With many tenants, pools must be **small and lazy** (see 2.3).
   - Whether the **cPanel UAPI/API token** is available (needed to create DBs programmatically, see Phase 4).
   - MySQL version (`mysql 8` vs MariaDB; username length limit is 16 chars on MySQL 5.7 / older MariaDB, 32 on MySQL 8).
2. **Pick naming conventions.** cPanel forces a prefix: DB and user names must start with `<cpanelusername>_`. Plan e.g.:
   - Master DB: `<cpuser>_ilmaster`
   - Tenant DB: `<cpuser>_t<tenantId>` (**use the numeric id, not the slug**, so slug renames never touch DB names and name length stays safe)
   - Tenant DB user: `<cpuser>_u<tenantId>` (stay under the 16/32 char limit)
3. **Decide the user identity model**:
   - *Recommended:* `username` unique **per tenant DB only** (each tenant DB is its own world, so two orgs can both have `admin`). Email uniqueness is also per tenant DB.
   - Root-domain "Find my workspace" uses an email lookup. If you want that, add an optional `tenant_user_directory(email_hash, tenant_id)` in master (updated on user create/update). Otherwise users just type their workspace name.
4. **Decide the developer/super_admin model**: Developers live in `master.platform_users` and log in **only on the root domain** (recommended). Not seeded into tenant DBs.
5. **Decide the slug policy**: lock after approval (or keep a `tenant_slug_history` table in master with 301 redirects). DB names don't depend on the slug, so renaming is cheap.
6. **Decide on-premise support** (future): the `tenants` row already has `deployment_type` + `db_host/db_port`, so an on-prem tenant is just a different host in the registry (see MULTI_TENANT_ARCHITECTURE.md section 5).
7. **Take a full backup** of the current production DB and uploads before any step below.

---

## Phase 1: Master (Common) Database & Tenant Registry

### 1.1 Create the master database
- In cPanel -> **MySQL Databases**, create `<cpuser>_ilmaster` and a dedicated user `<cpuser>_ilmaster_u` with ALL PRIVILEGES on it only.
- Add to `backend/.env` / `.env.example`:
  ```env
  MASTER_DB_HOST=localhost
  MASTER_DB_PORT=3306
  MASTER_DB_NAME=<cpuser>_ilmaster
  MASTER_DB_USER=<cpuser>_ilmaster_u
  MASTER_DB_PASSWORD=...
  TENANT_DB_ENCRYPTION_KEY=<32-byte hex random>   # AES-256-GCM key for tenant DB passwords
  ```

### 1.2 Master schema (new file `backend/models/masterModel.js`, run at boot like `initCompanyModel`)
```sql
CREATE TABLE IF NOT EXISTS tenants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(63) NOT NULL UNIQUE,
  status ENUM('pending','provisioning','approved','suspended','rejected','failed') DEFAULT 'pending',
  plan VARCHAR(50) DEFAULT 'standard',
  deployment_type ENUM('cloud','on_premise') DEFAULT 'cloud',
  db_host VARCHAR(255) NOT NULL DEFAULT 'localhost',
  db_port INT NOT NULL DEFAULT 3306,
  db_name VARCHAR(128) NULL,
  db_user VARCHAR(64) NULL,
  db_pass_encrypted TEXT NULL,
  schema_version VARCHAR(50) NULL,
  contact_email VARCHAR(150) NULL,
  logo_url VARCHAR(500) NULL,
  theme_config TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tenant_domains (...);          -- custom domains (future)
CREATE TABLE IF NOT EXISTS tenant_modules (tenant_id, module_key, is_enabled, PRIMARY KEY(tenant_id, module_key));
CREATE TABLE IF NOT EXISTS platform_users (...);           -- developers / super_admins
CREATE TABLE IF NOT EXISTS platform_audit_logs (...);
CREATE TABLE IF NOT EXISTS tenant_migrations (tenant_id, migration_name, applied_at, status, error);
CREATE TABLE IF NOT EXISTS tenant_slug_history (tenant_id, old_slug, changed_at);
-- + socket_cluster_events, socket_user_presence moved here from mysqlSocketAdapter.js
```
- Tenant DB password is **encrypted at rest** (AES-256-GCM via a new `backend/utils/encryption.js`; there's already [secretCryptoService.js](../backend/services/secretCryptoService.js) to reuse/extend). The key lives only in `.env`, never in the database.
- Slug rules (`backend/utils/tenantSlug.js`): lowercase, 3-63 chars, `^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$`; **reserved**: `www, api, app, admin, superadmin, developer, mail, smtp, imap, pop, ftp, cpanel, webmail, uploads, static, assets, cdn, status, support, help, docs, localhost, master, root`.

### 1.3 Seed master from the current DB
- Each existing row in `organizations` becomes a `tenants` row (keep the **same id**), with a generated slug.
- Existing `organization_modules` rows copy to `tenant_modules`.
- Existing `super_admin`/`developer` users copy to `platform_users`.
- Do this with a one-off script `backend/scripts/seedMasterFromLegacy.js` (idempotent, dry-run flag).

---

## Phase 2: Tenant-Aware Database Layer

### 2.1 New modules
| File | Purpose |
| :--- | :--- |
| `backend/config/masterDb.js` | Pool for master DB (`getMasterDb()`), used by registry, platform auth, socket adapter |
| `backend/config/tenantPoolManager.js` | `getTenantPool(tenant)` - lazy create, LRU cache (max N pools), idle eviction, close on suspend |
| `backend/config/tenantContext.js` | `AsyncLocalStorage` wrapper: `runWithTenant(tenant, fn)`, `getCurrentTenant()` |
| `backend/config/db.js` (**modified**) | Same exported API, now a **proxy** that routes to current tenant pool / master pool |

### 2.2 Proxy behaviour (`config/db.js`)
```js
// pseudo-code
const proxy = {
  execute: (...a) => currentPool().execute(...a),
  query: (...a) => currentPool().query(...a),
  getConnection: (...a) => currentPool().getConnection(...a),
};
function currentPool() {
  const ctx = tenantContext.getStore();
  if (ctx?.pool) return ctx.pool;                    // inside a tenant request/job
  if (process.env.DB_STRICT_TENANT === "true") throw new Error("DB access outside tenant context");
  return legacyPool;                                  // legacy single DB during migration / root-domain platform calls
}
```
- `DB_STRICT_TENANT=true` is enabled after migration so any forgotten code path that touches the DB without a tenant fails loudly instead of leaking data.
- Transactions (`conn = await db.getConnection()` in e.g. `superadminController.createOrganization`) keep working because the connection comes from the tenant pool captured at call time.

### 2.3 Connection budget on shared hosting
- Per-tenant pool: `connectionLimit: 2-3` (not 8-10), `queueLimit` bounded, `idleTimeout` ~60s, lazily created on first request.
- Keep an LRU of e.g. 20-50 pools; evict & `pool.end()` the least recently used. Make `MAX_ACTIVE_TENANT_POOLS` an env var.
- Because MySQL `max_user_connections` is **per user**, giving each tenant its own DB user also gives it its own connection budget (noisy-neighbour protection).
- Account-wide MySQL `max_connections` is the real ceiling - monitor it (Phase 9).

---

## Phase 3: Subdomain Tenant Resolution, CORS & Public Branding

### 3.1 Express setup (`backend/index.js`)
- `app.set("trust proxy", 1)`.
- New env: `ROOT_DOMAIN=myinterlink.in`, `APP_PROTOCOL=https`.
- **Wildcard CORS** - replace the static `allowedOrigins` check with: exact `FRONTEND_URL`, regex `^https?://([a-z0-9-]+\.)?myinterlink\.in$`, and dev regex `^https?://([a-z0-9-]+\.)?(localhost|127\.0\.0\.1)(:\d+)?$`. Also tighten the Socket.IO `cors.origin` in `socket.js` (currently allows everything) to the same rule.

### 3.2 `backend/middleware/tenantMiddleware.js` (mounted before all routes)
1. Host = `x-forwarded-host || host`, strip port, lowercase.
2. Root domain (`myinterlink.in`, `www`, bare `localhost`) -> `req.isRootDomain = true`; DB context = master only (platform routes).
3. `<slug>.myinterlink.in` -> look up slug in **master `tenants`** (in-memory cache with ~60s TTL, invalidated on tenant update) -> `req.tenant`.
4. Unknown slug -> `req.tenantMissing = true` (API returns `404 TENANT_NOT_FOUND`).
5. `status` not `approved` -> only the public branding/status endpoint works; all other routes return `403 ORG_PENDING_APPROVAL / ORG_SUSPENDED`.
6. If tenant is valid: `tenantContext.run({ tenant, pool: await getTenantPool(tenant) }, next)`.
7. Dev-only fallback: `x-tenant-slug` header when `NODE_ENV !== "production"`.

### 3.3 Public branding endpoint
`GET /api/auth/tenant-info` -> `{ isRootDomain, tenant: { id, name, slug, status, logo_url, theme_config } }` (only safe public fields, read from master). Used by the login page and theme bootstrap.

### 3.4 Host-aware URLs
- [uploadConfig.js](../backend/config/uploadConfig.js) `getFileUrl` defaults to `http://myinterlink.in/uploads`; return relative `/uploads/...` or build from tenant origin.
- **Per-tenant upload folders**: store files under `uploads/<tenantId>/...` (and `private_chat_uploads/<tenantId>/`, `private_vault/<tenantId>/`) so files are isolated like the DB and a tenant can be exported/deleted wholesale. Update `uploadMiddleware.js` / `docUploadMiddleware.js` / `vaultStorageService.js`, and make the `/uploads` static route tenant-checked for private paths.
- Audit meeting-invite, mail, share-link and password-reset URLs to use `https://${slug}.${ROOT_DOMAIN}`.

---

## Phase 4: Automated Provisioning (new org -> live in one click)

New `backend/services/provisioningService.js`, called from `superadminController.createOrganization` (Developer Panel) and on approval.

```mermaid
sequenceDiagram
    actor Dev as Developer Panel
    participant API as Node API
    participant M as Master DB
    participant CP as cPanel UAPI
    participant T as New Tenant DB
    Dev->>API: Create org (name, slug, admin user, modules)
    API->>M: validate slug + INSERT tenants(status=provisioning)
    API->>CP: Mysql::create_database / create_user / set_privileges_on_database
    API->>T: runWithTenant -> run init*Tables() (schema)
    API->>T: seed org row (same id), default company, user types, admin user
    API->>M: save encrypted creds, tenant_modules, status=approved, schema_version
    API-->>Dev: https://acme.myinterlink.in is live
```

### 4.1 Steps
1. Validate slug (format, reserved, unique in `tenants` + `tenant_slug_history`).
2. Insert `tenants` row with `status='provisioning'` (gives the numeric `id`).
3. **Create the MySQL database + user** (see cPanel section 3.5; on cPanel you normally cannot run `CREATE DATABASE` from SQL - use the cPanel **UAPI** over HTTPS with an API token). Generate a random 24+ char password.
4. **Create the schema**: reuse the existing `init*Tables()` model functions from `backend/index.js`. Refactor the boot-time block into `backend/services/tenantSchemaService.js` -> `initTenantSchema()` and run it inside `runWithTenant(newTenant, initTenantSchema)`. The same function is used for boot-time upgrade of every tenant (Phase 9).
5. **Seed** inside the tenant context: `organizations` row (id = tenant id), default `companies` row, default `user_types`/permissions, the admin user (hashed password), enabled modules.
6. Store encrypted DB credentials + `schema_version` in master; set `status='approved'` (or `pending` if approval is separate).
7. **On failure** at any step: mark `status='failed'`, drop the half-created DB/user (compensating action), log to `platform_audit_logs`, return a clear error. Provisioning must be **idempotent / resumable**.
8. Return `{ url: "https://<slug>.myinterlink.in", adminUsername, tempPassword }` to the Developer Panel.

### 4.2 Developer Panel changes ([DeveloperPanel.jsx](../frontend/src/pages/admin/DeveloperPanel.jsx), [superadminController.js](../backend/controllers/superadminController.js))
- "Create Organization" modal: add **Workspace subdomain** field (`[acme].myinterlink.in`, auto-suggested from org name, live availability check via `GET /api/superadmin/check-slug`).
- Show provisioning progress/status, tenant URL (clickable), DB status, `schema_version`.
- Actions: Suspend (blocks login + closes pool), Reactivate, Re-run provisioning (for `failed`), Backup/Export, Delete (soft-delete first, hard drop DB only after retention period + typed confirmation).
- `getAllOrganizations`, `getDeveloperStats`, `updateOrganizationStatus`, `updateOrganizationModules` now read/write the **master** tables (`tenants`, `tenant_modules`) instead of `organizations`/`organization_modules`. Per-tenant counts (users, companies, projects) come from a `tenant_stats_cache` refreshed by a background job (see Phase 6) - do **not** open N tenant DBs on every dashboard load.

### 4.3 `moduleService.js`
`isModuleEnabledForOrg(orgId, key)` currently queries `organization_modules`; change it to read `tenant_modules` from master via `masterDb`, with a short in-memory cache (it is called on every request via `requireModule`).

---

## Phase 5: Authentication Per Tenant

### 5.1 Tenant login ([authControllers.js](../backend/controllers/authControllers.js))
- On a tenant subdomain the DB context is already that tenant's DB, so `findUserByUsername` **only sees that org's users**. Remaining work:
  - Reject if `req.tenantMissing` (404) or tenant `status` is `pending/suspended/rejected` before checking credentials.
  - Remove the global `organizations` status lookup inside `login` (status now comes from `req.tenant`).
  - `requestDeviceRegistration` and device approval flow work unchanged (they use the tenant DB's `user_devices`).
- JWT payload: add `tenant_id` and `tenant_slug`. `verifyToken` must check `decoded.tenant_id === req.tenant.id`.

### 5.2 Platform (developer) login
- Root domain only: new `platformLogin` against `master.platform_users`; issues a JWT with `scope: "platform"`.
- Routes under `/api/superadmin/*` accept only `scope: "platform"` tokens and run against master DB.
- A platform token is **rejected** on tenant subdomains (unless an explicit, audited **impersonation** feature is built later: short-lived token, `platform_audit_logs` entry, banner in UI).

### 5.3 Cross-tenant guards
- [authMiddleware.js](../backend/middleware/authMiddleware.js) `verifyToken`: reject when token `tenant_id` != `req.tenant.id` (`403`). Because the DB context is the tenant DB, a token minted for `beta` also fails to find the user in `acme_db` (defence in depth).
- [socket.js](../backend/socket.js) handshake (`io.use`): resolve tenant from handshake Host, verify token tenant, then run the handler's DB calls inside `runWithTenant`. Prefix rooms with the tenant (`t<id>_user_<id>`, `t<id>_company_<id>`, `t<id>_conv_<id>`, `meeting_t<id>_<code>`) so IDs from different tenant DBs (which all start at 1) can never collide in a shared Socket.IO instance.
- Public endpoints that currently run without `verifyToken` (e.g. `/api/meetings` public join, `/api/mail` public routes, shared document viewer `x-share-token`) must still go through `tenantMiddleware`, so they resolve the correct DB from the subdomain.

---

## Phase 6: Sockets, Background Daemons & Cross-Tenant Features

Anything that runs **outside an HTTP request** has no tenant context and must loop over tenants.

| Component | Today | Change |
| :--- | :--- | :--- |
| [mysqlSocketAdapter.js](../backend/services/mysqlSocketAdapter.js) (`socket_cluster_events`, `socket_user_presence`) | global DB | Use `masterDb` explicitly; include `tenant_id` in presence rows |
| [reminderDaemon.js](../backend/services/reminderDaemon.js) (15s tick) | single DB | `for (tenant of activeTenants) await runWithTenant(tenant, processTick)` with concurrency limit; skip suspended tenants |
| `mailDaemon.js`, `ticketDaemon.js`, `kbStaleService.js`, `docGovernanceSweepService.js`, `scheduledReportService.js`, `workflowSlaService.js` | single DB | Same per-tenant loop wrapper (`forEachTenant(fn)` helper in `tenantContext.js`) |
| Developer Panel stats | one SQL over all orgs | Read `tenant_stats_cache` (updated by a periodic per-tenant job) |
| `scripts/*.js`, `migrate.js`, `addUser.js` | single DB | Accept `--tenant=<slug>` (or `--all`) and use `runWithTenant` |
| Global search / analytics | per org | Already per-tenant DB; no cross-tenant queries are allowed |

Tick cost grows linearly with tenants: use staggered scheduling and a per-tenant "has work" cheap check (e.g. cache a `next_due_at` in memory) so 100 idle tenants don't mean 100 queries every 15 seconds.

---

## Phase 7: Frontend - Branded Login & Root Portal

1. **Origin resolution**: `frontend/src/utils/socketConfig.js` and `frontend/src/api/authApi.js` already fall back to `window.location.origin`. Production build must use `VITE_API_URL=/api` (or unset) - **never** hardcode `https://myinterlink.in`, or `acme.myinterlink.in` would call the root host.
2. **`TenantContext.jsx`** (provider in `main.jsx`): calls `GET /api/auth/tenant-info`, exposes `{ loading, isRootDomain, tenant, notFound }`, applies `applyOrgThemeToRoot(tenant.theme_config)` and sets `document.title`.
3. **Unknown workspace** -> `WorkspaceNotFound` page with link to `myinterlink.in`. **Suspended / pending** -> status page.
4. **[Login.jsx](../frontend/src/pages/Login.jsx)**:
   - Tenant subdomain: org logo, "Sign in to *Acme Corp*", org accent colours/tagline; standard username/password + device flow.
   - Root domain: **"Find your workspace"** form (enter slug -> redirect to `https://<slug>.myinterlink.in`) plus a **Platform sign-in** option for developers.
5. **Routes/guards** ([routes.jsx](../frontend/src/routes.jsx), `ProtectedRoute.jsx`): `/developer` only on root domain; clear stale session if cached `user.tenant_id` != current tenant.
6. `localStorage` is per-origin, so `acme` and `beta` sessions are automatically isolated (and can be open in two tabs).
7. [OrganizationMaster.jsx](../frontend/src/pages/admin/OrganizationMaster.jsx) branding saves must now write logo/theme to **master `tenants`** (so the public login page can read them without opening the tenant DB) and also to the tenant DB copy.

---

## Phase 8: Migrating Existing Data (single DB -> per-tenant DBs)

The current production database `interlink` holds all organizations mixed together. Choose a strategy:

- **Option A (recommended if only 1-3 orgs, or little data):** *Promote the legacy DB for the primary org, split out the rest.*
  1. Backup. Put app in maintenance mode.
  2. Provision new tenant DBs for every org **except** the main one.
  3. For each other org, copy its rows: tables with `organization_id`/`company_id` are copied with `INSERT ... SELECT ... WHERE organization_id = ?`; child tables (no org column) are copied via their FK parent ids (script walks the FK graph from `information_schema`). Preserve ids so `organization_id` and cross-table references stay valid.
  4. Copy the uploads belonging to that org into `uploads/<tenantId>/`.
  5. Delete the migrated org's rows from the legacy DB (after verification), and register the legacy DB as the main org's tenant DB in `tenants`.
- **Option B (cleanest):** Provision a new DB for **every** org (including the main one) and copy filtered data into each; legacy DB is kept read-only as an archive for N days.

Write `backend/scripts/migrateOrgToTenantDb.js --org=<id> [--dry-run] [--verify]` that: provisions the DB, copies in FK order with `FOREIGN_KEY_CHECKS=0`, compares row counts per table, and writes a report. Run first on a **staging copy** of production.

Cut-over order: seed master -> migrate data -> deploy new code with `DB_STRICT_TENANT=false` (falls back to legacy pool) -> verify each tenant -> turn `DB_STRICT_TENANT=true`.

---

## Phase 9: Testing, Rollout & Operations

### 9.1 Local development (no hosts file needed)
- `http://localhost:5173` = root; `http://acme.localhost:5173`, `http://beta.localhost:5173` = tenants (Chrome/Edge/Firefox resolve `*.localhost`).
- `frontend/vite.config.js`: `server: { host: true, allowedHosts: true }`; if you proxy `/api` in dev, forward the `Host` header (`changeOrigin: false`).
- Local MySQL user with `CREATE DATABASE` privilege so provisioning can run against a local server (a `PROVISION_DRIVER=sql|cpanel` env switch: `sql` for local dev, `cpanel` for production).

### 9.2 Verification checklist
1. Slug validation (reserved, duplicate, invalid chars).
2. Provision org -> DB created, tables present, admin can log in at `https://<slug>.myinterlink.in` with no manual cPanel work.
3. **Data isolation:** create a task in `acme`; confirm it is physically absent from `beta_db` and invisible in `beta`.
4. **Auth isolation:** beta user cannot log in on acme; acme JWT rejected on beta (REST **and** Socket.IO); platform token rejected on tenant hosts.
5. Branding: each subdomain shows its own login logo/name/theme; unknown subdomain shows "Workspace not found".
6. Suspend tenant -> login and API blocked, pool closed; reactivate -> works again.
7. Uploads land in `uploads/<tenantId>/`; one tenant cannot fetch another's private files.
8. Daemons (reminders, mail, tickets) fire for each tenant and respect suspension.
9. Strict mode: a deliberate DB call outside any tenant context throws.
10. Provisioning failure injection -> rollback leaves no orphan DB/user/row.

### 9.3 Schema migrations across tenants
- Move from "ALTER TABLE if column missing at boot" (`ensureColumn`) to versioned migrations: `backend/migrations/<timestamp>_name.js`, tracked in each tenant DB `_migrations` and in master `tenant_migrations`.
- On deploy: a `migrateAllTenants` runner loops tenants (concurrency 2-3), applies pending migrations in `runWithTenant`, records `schema_version`; a failure marks only that tenant `migration_failed` and alerts, others continue. New tenants always get the latest schema.
- Lazy option: also check `schema_version` when a tenant pool is first opened and migrate before serving.

### 9.4 Backups, monitoring, security
- **Backups:** cPanel Backup only covers the whole account; add a nightly per-tenant `mysqldump` (cron) to `~/backups/<tenantId>/` with retention, plus off-server copy. Include `uploads/<tenantId>/`. Test a single-tenant restore.
- **Monitoring:** `SHOW STATUS LIKE 'Threads_connected'` vs `max_connections`; number of open tenant pools; provisioning failures; slow-query log per tenant.
- **Security:** least-privilege per-tenant DB user (only its own DB); encryption key outside DB and outside git; never log DB passwords; rate-limit login per (tenant, IP); enable `DB_STRICT_TENANT`; audit platform actions in `platform_audit_logs`.
- **Capacity plan:** shared cPanel will hit DB-count / connection limits first. Plan the upgrade path to VPS/dedicated MySQL (or move heavy tenants to their own DB host) - the registry's `db_host` column makes that a config change, not a code change.

---

# 3. Required cPanel & Infrastructure Changes

The app is deployed on cPanel (Apache/LiteSpeed + Phusion Passenger), per [cPanel_DEPLOYMENT.md](../cPanel_DEPLOYMENT.md). Do these once; afterwards every new tenant is fully automatic.

### 3.1 DNS - wildcard record
- Zone Editor (or Cloudflare): `A` record `*.myinterlink.in` -> server IPv4 (or `CNAME` to `myinterlink.in`). Keep `@` and `www` pointing to the same server. TTL 300 during rollout.

### 3.2 cPanel wildcard domain with **shared document root**
- cPanel -> **Domains** -> Create A New Domain -> `*.myinterlink.in`.
- Set the **Document Root to exactly the same folder** as `myinterlink.in` (e.g. `public_html`). Do not create a separate folder - one React build serves every tenant.
- Ensure `.htaccess` (the root one / [frontend/public/.htaccess](../frontend/public/.htaccess)) is present there (enable *Show Hidden Files*).

### 3.3 Wildcard SSL (`https://*.myinterlink.in`)
Standard AutoSSL does **not** issue wildcard certificates (needs DNS-01). Choose one:
- **Option A - Cloudflare in front (easiest):** move DNS to Cloudflare, proxied `A` records for `@`, `www`, `*`; generate a **Cloudflare Origin Certificate** for `myinterlink.in` + `*.myinterlink.in`; install it in cPanel -> *SSL/TLS -> Manage SSL sites*; set Cloudflare SSL mode to **Full (strict)**. (Cloudflare Universal SSL covers `*.myinterlink.in` at the edge for one-level subdomains.)
- **Option B - direct wildcard cert:** Let's Encrypt DNS-01 (`certbot`/`acme.sh` with DNS API) or a commercial wildcard cert, installed under cPanel -> *SSL/TLS -> Install an SSL Certificate*. Renewal must be automated (every 60-90 days).

### 3.4 Route `/api`, `/socket.io`, `/uploads` on wildcard hosts to the Node app
- After step 3.2, test `https://acme.myinterlink.in/api/health`.
- If it 404s (Passenger is bound only to the main domain): ask the host / WHM admin to make `*.myinterlink.in` a **ServerAlias** of the `myinterlink.in` VirtualHost (so Passenger applies), **or** add `mod_proxy` rules in `.htaccess` that proxy `/api/`, `/socket.io/` (incl. `ws://`) and `/uploads/` to `http://127.0.0.1:<NODE_PORT>/` with `ProxyPreserveHost On` (the backend needs the original `Host`/`X-Forwarded-Host` to resolve the tenant).
- Keep the existing SPA fallback rewrite to `index.html`, and keep `PassengerBufferResponse off`.

### 3.5 MySQL on cPanel - **new requirement for database-per-tenant**
1. **Create the master DB + user** manually (Phase 1.1) in *cPanel -> MySQL Databases*.
2. **Tenant DBs are created by the app via the cPanel API**, because shared cPanel accounts normally do not allow `CREATE DATABASE` / `CREATE USER` from SQL. Use the UAPI `Mysql` module over HTTPS (`https://<host>:2083/execute/Mysql/...`):
   - `create_database` (name `<cpuser>_t<id>`), `create_user` (`<cpuser>_u<id>`, strong password), `set_privileges_on_database` (ALL PRIVILEGES, that user -> that database only), and for rollback `delete_database` / `delete_user`.
   - In cPanel -> **Manage API Tokens**, create a token (e.g. `interlink-provisioner`); store as `CPANEL_HOST`, `CPANEL_USER`, `CPANEL_API_TOKEN` in the backend `.env` only (never in git or the frontend). Restrict by IP if the host supports it.
   - If your host disables API tokens or caps the number of databases, ask them to raise the limits or move to a VPS/reseller/WHM plan; alternatively provision with a MySQL admin user (`PROVISION_DRIVER=sql`) on a VPS.
3. Confirm limits with the host: max databases, max MySQL users, `max_user_connections`, `max_connections`, disk quota (190+ tables x N tenants).
4. Remote MySQL is not needed while DBs are on `localhost`. For on-prem tenants (future), see the Cloudflare Tunnel design in MULTI_TENANT_ARCHITECTURE.md.

### 3.6 Node.js app environment (cPanel -> Setup Node.js App, or `.env`)
```env
ROOT_DOMAIN=myinterlink.in
APP_PROTOCOL=https
PROVISION_DRIVER=cpanel
CPANEL_HOST=<server hostname>
CPANEL_USER=<cpanel username>
CPANEL_API_TOKEN=...
MASTER_DB_HOST=localhost
MASTER_DB_NAME=<cpuser>_ilmaster
MASTER_DB_USER=<cpuser>_ilmaster_u
MASTER_DB_PASSWORD=...
TENANT_DB_ENCRYPTION_KEY=<64 hex chars>
TENANT_DB_POOL_SIZE=3
MAX_ACTIVE_TENANT_POOLS=30
DB_STRICT_TENANT=false        # flip to true after data migration
JWT_SECRET=...                # unchanged (tokens now carry tenant_id)
UPLOAD_SERVE_METHOD=express
```
- Keep `DB_HOST/DB_NAME/...` pointing to the **legacy** DB until Phase 8 is finished.
- After uploading new backend code: **Run NPM Install** and **Restart** the app.

### 3.7 Frontend deployment
- Build with `VITE_API_URL=/api` (or unset); upload `frontend/dist/` to the shared document root (same as today). One build serves all tenants.

### 3.8 Operations on cPanel
- **Cron jobs:** nightly per-tenant `mysqldump` + uploads backup; optional `migrateAllTenants` health check; stats cache refresh (if not done in-process).
- **Disk:** per-tenant uploads under `uploads/<tenantId>/`; monitor quota.
- **Process limits:** cPanel Node apps often have memory/process caps - many tenant pools + daemons run in one process; keep pools small and use LRU eviction.
- **Backups:** confirm the host's account backups include all `<cpuser>_t*` databases and test restoring one.

---

## 4. Suggested Build Order & Effort

| Step | Work | Rough effort |
| :-- | :--- | :--- |
| 1 | Phase 0 decisions + confirm cPanel DB/API limits + DNS/wildcard/SSL (section 3.1-3.4) | 0.5-1 day (+ host/SSL turnaround) |
| 2 | Phase 1 master DB + Phase 2 db proxy + tenant pool manager | 2-3 days |
| 3 | Phase 3 tenant middleware, CORS, branding endpoint | 1-2 days |
| 4 | Phase 4 provisioning (cPanel UAPI) + Developer Panel | 3-4 days |
| 5 | Phase 5 auth + token/socket guards, platform login | 2-3 days |
| 6 | Phase 6 daemons/sockets/stats | 2-3 days |
| 7 | Phase 7 frontend (tenant context, login, root portal) | 2-3 days |
| 8 | Phase 8 data migration script + staging dry run | 3-5 days |
| 9 | Phase 9 testing, migrations runner, backups, cut-over | 3-4 days |

> [!WARNING]
> **Biggest risks:** (1) shared-hosting limits on DB count / MySQL connections, (2) any code path touching the DB outside a tenant context (mitigated by `DB_STRICT_TENANT`), (3) Socket.IO room/id collisions across tenant DBs (mitigated by tenant-prefixed rooms), (4) background jobs scaling with tenant count, (5) migrating live mixed data. Start with Phase 0 so hosting limits do not surprise you midway.

> [!TIP]
> Ship incrementally: subdomain + branded login (Phases 3, 5, 7) can go live **before** database-per-tenant, because they work on the existing shared DB (`organization_id` filtering). Then introduce the master DB and the `db` proxy with strict mode off, migrate tenants one by one, and only then enforce strict mode.

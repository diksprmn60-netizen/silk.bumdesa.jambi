# SILK BUMDesa — Full Technical Audit Report

**Audit date:** 2026-12-06  
**Repository:** `diksprmn60-netizen/silk.bumdesa.jambi`  
**Branch:** `feature/ui-redesign-v3`  
**Mode:** Static source audit + isolated V8 tests; read-only against tenant and Master spreadsheets  
**Release decision:** NOT READY FOR PRODUCTION until the open items below are resolved and the Apps Script runtime suite is executed.

## 1. Executive conclusion

The inspected source modules parse successfully and the isolated policy/schema tests pass after correcting one stale planning-schema assertion. One confirmed frontend/backend endpoint-name mismatch was corrected. A missing session-profile recovery endpoint was added. A runtime endpoint-contract smoke test was added to detect other missing server handlers.

This is **not a full production certification**. The repository file tree could not be enumerated through the available repository interface, so some frontend endpoint declarations remain unverified against every server-side file. No live Google Apps Script deployment, Master DB, or tenant spreadsheet was accessed. The full `runPreBetaSmokeTests()` was not executed because it requires Apps Script services and a disposable Spreadsheet environment.

## 2. Confirmed findings and changes

### F-01 — Planning schema smoke test had a stale table count

- `PlanningEngine.gs` defines 13 tables: 11 planning business tables plus `tb_schema_registry` and `tb_schema_migration_log`.
- `TestSuite.gs` expected 11, causing `testPlanningIsoDateValidation_()` to fail even though the schema definition was internally consistent.
- **Correction:** assertion updated to 13 and clarified to include the two migration metadata tables.
- **Verification:** the isolated test now passes.

### F-02 — Super Admin maintenance-trigger action called the wrong endpoint

- UI called `installMaintenanceTriggersAdmin`.
- Server exposes `installMaintenanceTriggers_Admin(token)`.
- **Impact:** the button could fail at runtime because `google.script.run[fnName]` dispatches by exact function name.
- **Correction:** UI call updated to `installMaintenanceTriggers_Admin`.
- **Verification:** exact frontend/backend name comparison and JavaScript parse passed.

### F-03 — Session profile recovery endpoint was missing from inspected authentication source

- `AppAuth.js.html` calls `getSessionProfile(token)` when the browser has a token but no cached profile.
- No matching endpoint was present in the inspected authentication/core modules.
- **Correction:** added `getSessionProfile(token)` in `Auth.gs`. It validates the server-side session and returns only the browser-safe profile fields; internal Drive file IDs are not returned. The effective role value is preserved consistently with `loginUser()`.
- **Verification:** source parse passed and the endpoint is present.

### F-04 — Dynamic endpoint dispatch lacked a contract smoke test

- `AppCore.js.html` dispatches with `runner[fnName].apply(...)`; typos or missing server functions are not caught by JavaScript parsing.
- **Correction:** added `00g_Frontend_Server_Endpoint_Contracts` to `runPreBetaSmokeTests()`. It checks nine critical UI endpoints, including user scope, billing workspace, batch, LKD, journal history, session recovery and maintenance trigger handlers.
- **Verification:** test source parses. The new contract test has **not** yet been run inside Apps Script.

## 3. Frontend/backend endpoint coverage still requiring runtime confirmation

The following names are called by the inspected UI modules but were not found in the server files inspected for this audit:

| Endpoint | UI area | Consequence if absent |
|---|---|---|
| `getBumdesUnitsForAdmin` | User administration | Unit choices cannot be loaded for user scope |
| `listUsersForScope` | Super Admin/user administration | User register cannot be populated/refreshed |
| `getDashboardAnalytics` | Dashboard | Financial charts show fallback warning |
| `getBillingWorkspaceData` | Billing/PAM | Billing workspace cannot load |
| `getBatchProduksiList` | Manufacturing | Production batch list cannot load |
| `getPinjamanLkdList` | LKD | Loan register cannot load |
| `getRecentJournals` | Journal history | Journal history cannot load |

These are **unmatched in the server modules inspected**, not conclusively declared absent from the entire Apps Script project. The project file inventory was not available in this audit session. The new endpoint-contract test will determine whether they are globally defined when run in the actual Apps Script project. Treat them as high-priority integration checks; do not assume these screens are operational until confirmed.

## 4. Database and table relationship review

### Schema inventory verified in source

| Schema family | Tables | Notes |
|---|---:|---|
| Tenant base `BUMDES_DB_SCHEMA` | 25 | Includes profile, policy, units, users' tenant data, COA, inventory, assets, billing, LKD, journals, audit and legal documents |
| Planning `PLANNING_DB_SCHEMA_` | 13 | Includes planning/KPI/budget/EWS/version/workflow plus schema registry and migration log |
| AOI `AOI_DB_SCHEMA_` | 5 | AOI, action, workflow log, policy assessment and assessment detail |
| Import backup | 1 lazy-created | `tb_import_backups`, initialized by ImportEngine when required |

The base, planning and AOI definitions therefore describe 43 tables before the lazy import-backup table is created.

### Cross-module references checked

- Planning schema includes `tb_plan_header` and `tb_plan_ews_alert`.
- AOI stores `id_plan` and `id_alert` references and reads those two planning tables for EWS-to-AOI linkage.
- AOI schema includes separate action, workflow, assessment-header and assessment-detail tables.
- Tenant base schema includes `tb_jurnal_header` and `tb_jurnal_detail`.
- Tenant base schema includes `tb_dokumen_legal`, used by ComplianceEngine.
- ImportEngine separately initializes its backup register.

No schema-name mismatch was identified in these inspected cross-module links.

### Important limitation

Google Sheets does not enforce relational foreign keys. These relationships are application-enforced. This audit did not open live tenant spreadsheets, so it does not certify that actual rows have no duplicate IDs, orphan detail rows, invalid unit references, missing COA references, or inconsistent tenant assignments. A live data-integrity scan is still required for each tenant.

## 5. Accounting integrity — release blocker

The previously identified journal/subledger lifecycle risk remains present in the inspected source:

1. `postJournalCore_()` defaults a missing `status_posting` to `POSTED`.
2. Operational endpoints can mutate subledger data around journal creation.
3. `decidePendingJournal_()` changes the journal header status and appends decision/audit logs; it does not provide a coordinated commit/reversal of already-applied subledger effects.
4. Reports include journals based on `POSTED` status.

Therefore, a blanket move from direct posting to pending approval is unsafe until journal and subledger changes are staged and committed/reversed through one recoverable, idempotent operation lifecycle. Google Sheets is not an ACID database. This issue remains a **production release blocker** for any workflow where approval status and subledger mutation can diverge.

Posting policy remains in SHADOW mode; its recommendation is not an enforcement control.

## 6. AOI and Planning integrity

- Planning schema migration tests: 16 cases passed.
- Planning role/action and budget policy tests: 35 permission cases, 5 segregation assertions, 33 budget validation cases and 2 budget total assertions passed.
- Planning date/schema test: passed after F-01 correction.
- AOI state machine: 7/7 assertions passed.
- UI permission role-set coverage: 15 pages and 46 actions passed.
- AOI uses append-only workflow/audit records, but multi-sheet operations are not ACID. Partial writes and concurrent updates remain possible; transaction locking/optimistic version checks and reconciliation should be added before high-volume use.

## 7. PWA and offline readiness

- The inspected `AppPwa.js.html` provides IndexedDB/localStorage queues and dynamically generated PWA icon data URLs.
- No Service Worker registration was found in that module.
- Offline transaction queuing does not guarantee that the application shell can cold-start with no network. It also does not itself provide Web Push delivery.
- Manifest installability and icon rendering still require validation on the deployed Apps Script URL and real Android/iOS browsers.

This is a readiness limitation, not a database-integrity finding.

## 8. Static and isolated test results

### Syntax checks

JavaScript parsing passed for 29 inspected source modules (server-side `.gs` files and client HTML script blocks), including the authentication, setup, accounting, billing, reporting, planning, AOI, import, compliance, assistant, PWA and test modules.

### Isolated V8 tests

| Test group | Result |
|---|---|
| Planning Stage 2 role/budget | PASS — 35 permission, 5 segregation, 33 line validation, 2 total assertions |
| Planning schema migration | PASS — 16 cases |
| Planning date/schema | PASS after F-01 |
| Tenant UI permission coverage | PASS — 15 pages, 46 actions |
| AOI state machine | PASS — 7/7 |
| Journal posting policy resolver | PASS — 10 assertions |
| Evidence unit-scope checks | PASS |

These are isolated V8 tests, not a substitute for running the complete Apps Script smoke suite.

### Not executed

- Full `runPreBetaSmokeTests()` in Apps Script.
- Live Google Sheets/Drive integration and failure-injection tests.
- Actual tenant data foreign-key/orphan/duplicate scan.
- Real browser end-to-end tests for every page and role.
- Physical Android/iOS and desktop responsive QA.
- PWA installability/Lighthouse audit.
- Approval rejection/return/approval with subledger reconciliation.

## 9. Required actions before release

1. Run `runPreBetaSmokeTests()` in the actual Apps Script project and resolve any endpoint-contract failures.
2. Confirm the seven unmatched endpoint names in Section 3 against the complete Apps Script file inventory; implement missing handlers or correct stale UI names.
3. Run live tenant data-integrity checks for duplicate keys, orphan journal details, invalid COA/unit references, cross-tenant IDs and status/subledger discrepancies.
4. Redesign journal approval around staged, idempotent subledger effects before enabling enforced approvals.
5. Add AOI multi-sheet concurrency/reconciliation safeguards.
6. Validate PWA installability and decide the Service Worker/static-hosting strategy.
7. Perform browser/device end-to-end tests using synthetic tenant data and all relevant roles.

## 10. Change control

All corrections in this audit remain on `feature/ui-redesign-v3`. No merge, deployment, production trigger installation, Master DB migration, or tenant spreadsheet mutation was performed.

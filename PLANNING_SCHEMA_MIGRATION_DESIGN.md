# Planning Tenant Schema Migration — Design & Runbook

Status: implemented in `feature/ui-redesign-v3`; not deployed.  
Current Planning schema version: `2`.

## 1. Objectives and non-negotiable controls

The Planning schema initializer is a tenant-local, additive migration mechanism. It must:

- Create only missing Planning tables.
- Initialize a genuinely empty sheet with its declared header.
- Append missing columns to the right of existing columns.
- Preserve all existing headers, column order, data rows, and additional legacy columns.
- Reject blank header gaps, duplicate headers (case-insensitive), and data-bearing sheets without a header.
- Never rename, reorder, delete, clear, or overwrite existing columns or data.
- Serialize migration work with `LockService.getScriptLock()`.
- Record applied schema version/checksum and a migration event.
- Fail closed if the tenant schema is newer than the running code, or if the schema definition changes without a version bump.

This mechanism is tenant-local. It does not modify Master Database, COA, user records, or operational transaction tables.

## 2. Helper tables

### `tb_schema_registry`

One current row per schema family. Planning uses `schema_key = PLANNING_TENANT`.

| Column | Purpose |
|---|---|
| schema_key | Stable schema family key |
| schema_version | Last successfully applied version |
| schema_checksum | FNV-1a checksum of the declared schema; drift detection only, not a security hash |
| status | APPLIED |
| applied_at | WIB timestamp |
| applied_by | Application actor ID, username, and effective role |

### `tb_schema_migration_log`

Append-only event history. Each run receives a unique `id_migration`.

| Column | Purpose |
|---|---|
| id_migration | Unique migration event ID |
| schema_key | Schema family |
| migration_key | Version upgrade or drift-repair identifier |
| from_version / to_version | Version transition |
| status | STARTED, SUCCEEDED, or FAILED |
| started_at / finished_at | WIB timestamps |
| actor_user_id / actor_username / actor_role | Authenticated application actor |
| detail_json | Planned operations and resulting checksum |
| error_message | Failure message, when available |

These tables are system metadata, not business transaction tables. Do not edit their rows manually during normal operations.

## 3. Versioning policy

- `PLANNING_SCHEMA_VERSION_` is currently `2`.
- Any intentional change to `PLANNING_DB_SCHEMA_` requires a version bump and a reviewed migration note.
- A malformed registry version, a registry status other than `APPLIED`, or a tenant registry version greater than the code version is rejected.
- A checksum mismatch at the same version is rejected. This catches an unversioned code/schema change instead of silently applying it.
- Missing columns with a matching registered checksum are treated as schema drift and repaired additively; the event is recorded as `PLANNING_SCHEMA_DRIFT_REPAIR`.
- The first versioned initialization of a tenant without a registry is recorded as an upgrade from version 0.

## 4. Execution algorithm

1. Acquire the script lock.
2. Read current sheet existence, header rows, and whether data rows exist.
3. Build and validate a complete migration plan before applying any table/column changes.
4. Reject header conflicts before mutation.
5. Initialize the two metadata tables first, when missing.
6. Read the current Planning registry and enforce version/checksum rules.
7. Append a STARTED migration event.
8. Create missing Planning tables, initialize genuinely empty tables, and append only missing columns.
9. Update the Planning registry only after schema operations complete.
10. Mark the migration event SUCCEEDED. On an application error after STARTED, attempt to mark it FAILED.
11. Release the script lock.

A normal request with an already compatible schema returns without creating a migration event.

## 5. Partial failure and recovery

Google Sheets does not provide a multi-sheet ACID transaction. Therefore this implementation does not claim atomic rollback.

The migration is designed to be retryable:
- Operations are additive and preserve existing data.
- If execution stops after some tables/columns have been added, the next run re-inspects the actual headers and adds only what remains missing.
- The registry is updated only after the planned schema operations complete.
- Do not delete newly created tables or columns as an automatic rollback. Investigate the FAILED log, take a tenant backup, correct the cause, and rerun the migration.
- If a migration log cannot be updated due to a Sheets failure, inspect the registry and actual headers; do not infer success solely from a partial log.

Before a sandbox migration, create a backup copy of the blank/restricted sandbox spreadsheet. Never use a production copy as the test tenant.

## 6. Deterministic test coverage

`runPlanningSchemaMigrationPolicyTests()` tests the pure migration planner, checksum, and registry guard logic (16 cases):
- Missing table planning.
- Empty sheet initialization.
- Append-only missing-column planning.
- Preservation of additional/legacy columns.
- No-op for a compatible schema.
- Case-insensitive duplicate rejection.
- Blank header rejection.
- Headerless data-bearing sheet rejection.
- Duplicate schema definition rejection.
- Stable checksum and checksum-change detection.
- Missing/older/newer registry handling, malformed registry rejection, non-APPLIED registry rejection, and same-version checksum mismatch rejection.

The policy tests are included in `runPreBetaSmokeTests()`.

These are deterministic helper tests only. They do not prove Apps Script runtime behavior, Google Sheets write behavior, concurrent requests, quota/failure recovery, or tenant isolation. Those require the restricted sandbox and direct Apps Script execution.

A separate local mock-spreadsheet harness also exercised the migration function: initial version-2 migration succeeded, a second run was a no-op with no extra log row, a legacy column and existing data row remained intact, and a duplicate-header preflight was rejected before any sheet mutation. This harness is not the Google Apps Script runtime and is not a substitute for sandbox execution.

## 7. Sandbox acceptance checklist

- [ ] Provision a blank restricted tenant spreadsheet; verify its ID differs from production Master DB and every production tenant.
- [ ] Run Planning initialization once; verify version 2 and a SUCCEEDED migration log.
- [ ] Run initialization again; verify no new migration event and no duplicate columns.
- [ ] Add a synthetic legacy column and a synthetic data row; run initialization; verify both are preserved.
- [ ] Remove a required synthetic header in a disposable sandbox copy; verify it is appended, not inserted/reordered, and logged as drift repair.
- [ ] Create a duplicate header in a disposable sandbox copy; verify migration fails before applying the planned changes.
- [ ] Create a headerless sheet with data; verify migration fails closed.
- [ ] Simulate a newer registry version; verify older code refuses to proceed.
- [ ] Simulate same-version checksum mismatch; verify migration refuses to proceed until a deliberate version bump.
- [ ] Inspect audit/migration logs for actor, timestamps, migration key, details, and outcome.
- [ ] Confirm no Master DB, COA, user, journal, or transaction data changed.

## 8. Scope and release status

Implemented on `feature/ui-redesign-v3` only. No merge, deployment, production migration, or live tenant execution has been performed. Sandbox tenant and five synthetic accounts remain prerequisites for runtime and browser acceptance.

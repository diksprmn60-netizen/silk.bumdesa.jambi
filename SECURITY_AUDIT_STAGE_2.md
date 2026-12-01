# Security Audit Stage 2 — Drive Isolation & User Administration

**Repository:** `diksprmn60-netizen/silk.bumdesa.jambi`  
**Branch:** `feature/ui-redesign-v3`  
**Status:** Implemented in feature branch; runtime validation pending.  
**Production:** No production Master DB, Drive files, or deployment were changed by this code work.

## Scope

1. Google Drive evidence upload/read access and tenant-folder isolation.
2. Import snapshot file access and rollback tenant isolation.
3. Account creation, role/scope updates, status changes, password resets, and administrative privilege boundaries.
4. Audit logging for security-sensitive changes.

## Findings and changes

### 1. Evidence file IDOR / cross-tenant read

**Finding:** `getPrivateEvidenceBase64()` previously skipped folder ancestry validation when the effective role was `SUPER_ADMIN`. A caller able to supply another tenant's Drive file ID could therefore bypass the tenant-folder check.

**Change:**
- Removed the `SUPER_ADMIN` bypass.
- Every evidence read now requires a session-bound `evidence_folder_id` and verifies the file is inside that folder tree.
- Trashed files and files with unsupported MIME types or sizes above the upload limit are rejected.
- Evidence reads are written to the tenant audit trail; if the audit sheet is unavailable or the write fails, the read is denied.
- Uploads require both tenant DB and evidence-folder context, bound the Base64 input size before decoding, enforce the tenant folder's PRIVATE sharing mode, and audit the upload. If upload audit fails, the new file is trashed.

### 2. Drive folder privacy

**Change:**
- Added `enforcePrivateDriveFolder_()`.
- Setup and BPKP_DEV root-folder maintenance enforce PRIVATE sharing mode on the root, database, evidence, and backup folders.
- New tenant evidence folders and tenant import-backup folders are also set to PRIVATE.
- Evidence files and snapshot files are created with PRIVATE sharing.

**Limitation:** `getSharingAccess()` validates the folder's general sharing mode. It is not a complete enumeration of every named-user or inherited Drive permission. The Drive owner must still inspect the root and subfolder ACLs in Google Drive, especially when reusing a pre-existing or shared folder.

### 3. Import snapshot rollback IDOR

**Finding:** `rollbackImportSnapshot()` previously read a Drive file ID stored in a tenant snapshot row without checking that the file belonged to the tenant.

**Change:**
- New import snapshots are stored under `FOLDER_BACKUP_ID/TENANT_<id_bumdes>`.
- Rollback verifies the file is not trashed, has the expected `<snapshot_id>.json` name, and is inside the tenant backup folder or the legacy backup root.
- Snapshot content must contain exactly one profile row whose `id_bumdes` matches the active session tenant.
- Legacy snapshots in the shared backup root remain eligible only when the embedded tenant identity matches.
- Inline snapshots are subject to the same embedded tenant identity check.

### 4. Account scope and unit assignment

**Finding:** Global account creation trusted `id_bumdes` and `kode_desa` from the browser payload without validating the pair against the active tenant registry. Petugas unit assignments were also not checked against the target tenant's active units.

**Change:**
- Added `assertTenantAssignmentMatches_()`: tenant must exist, be active, have DB/evidence metadata, and match both ID and village code.
- Added `assertUnitAccessExistsInTenant_()`: each assigned unit must exist and be active in the target tenant; `ALL` remains an explicit option.
- The checks run on account creation and on role/unit updates.
- `SUPER_ADMIN` cannot be assigned through the edit/scope endpoint; BPKP_DEV creates the global Super Admin account through the dedicated creation path.
- The global Super Admin account is not editable through the tenant scope form.
- The Super Admin user list hides protected BPKP_DEV and SUPER_ADMIN identities. The BPKP_DEV UI omits edit actions for those protected identities.

### 5. Authority boundary: BPKP_DEV vs Super Admin

The Super Admin portal is limited to user administration. It may read the tenant registry and active unit lists required to select a tenant and assign valid unit scopes.

The following operations now require the canonical BPKP_DEV identity on the server:
- Create/register a BUMDesa tenant database.
- Read or change system Drive storage configuration.
- Install/reset maintenance triggers.
- Change the initial fiscal year in the tenant registry/database.
- Run the existing BPKP_DEV-only authority-policy and Master DB migration operations.

Tenant report endpoints no longer list SUPER_ADMIN as an allowed tenant role. The BPKP_DEV identity can still simulate tenant roles through its controlled context switch.

### 6. Audit failure handling

- User creation, user role/scope updates, status changes, and administrative password resets attempt rollback if the central authorization audit write fails.
- Authority policy creation attempts to remove the new policy row if its audit write fails.
- Drive root configuration attempts to restore the previous ScriptProperties values if its audit write fails.
- Evidence reads/uploads fail closed when the tenant audit sheet is missing or audit writing fails.

These are best-effort compensating actions, not database transactions. A spreadsheet/Drive failure during rollback can still require manual recovery.

## Regression tests added

The Apps Script test suite now includes:
- `02f_Validasi_Tenant_dan_Unit_Akun` — rejects mismatched tenant ID/village pairs and unknown/inactive unit assignments.
- `02g_Isolasi_Pohon_Folder_Bukti` — accepts files in the correct folder tree and rejects another tenant's tree.
- `02h_Isolasi_Tenant_Snapshot_Import` — rejects snapshots whose profile tenant ID differs from the active tenant.

## Validation status

- Static JavaScript syntax parsing is performed for the changed `.gs` and client script files.
- Regression tests are added but have **not** been executed in the live Apps Script runtime.
- Drive permission inheritance and real account-role behavior still require validation in the deployed Google Workspace environment.
- No merge, deployment, or production database mutation is included in this stage.

## Residual risks / next checks

1. Inspect the effective ACLs on the Drive root, `02_BUKTI_DUKUNG`, tenant evidence folders, and backup folders. PRIVATE general-sharing mode alone does not prove that no named user has direct or inherited access.
2. Evidence isolation is tenant-level, not unit-level. If PETUGAS_UNIT must only see evidence for their assigned unit, evidence metadata/folder structure must carry a `kode_unit` and enforce it at read time.
3. The authorization audit sheet is append-only through application code, not cryptographically immutable against a Drive/Spreadsheet owner.
4. Apps Script Sheets/Drive mutations are not ACID transactions; compensating rollback is best effort.
5. Execute `runPreBetaSmokeTests()` in a sandbox Apps Script project, then test real accounts for BPKP_DEV, SUPER_ADMIN, DIREKTUR, and PETUGAS_UNIT before deployment.

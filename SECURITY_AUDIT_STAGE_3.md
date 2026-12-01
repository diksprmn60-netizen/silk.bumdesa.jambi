# Security Audit Stage 3 — Web App API Surface & Bootstrap Controls

**Repository:** `diksprmn60-netizen/silk.bumdesa.jambi`  
**Branch:** `feature/ui-redesign-v3`  
**Status:** Code changes and static validation completed; Apps Script runtime validation pending.  
**Production:** No deployment, production spreadsheet, or production Drive mutation was performed.

## Scope

Review top-level Apps Script functions that can be invoked through `google.script.run`, with particular attention to setup/bootstrap and scheduled maintenance operations.

## Critical finding: setup internals were callable as web-app server functions

Apps Script exposes global server functions to `google.script.run` unless the function name ends in an underscore. The previous implementation exposed internal functions that were intended for setup/maintenance use:

- `runInitialSetup(options)`
- `installMaintenanceTriggers()`
- `runWeeklyBackupAndQuotaCheck()`
- `runMonthlyAccrualAutomation()`
- `runMonthlyAccrualContinuation()`
- `setSetupPasscode(passcode)`

The first function could alter ScriptProperties, initialize schema, and seed the initial accounts; the maintenance functions could create/delete triggers, run backup rotation, or process tenant accrual queues. The passcode setter also should not have been a browser-callable endpoint.

### Changes

- Renamed internal functions to underscore-suffixed private server helpers:
  - `runInitialSetup_()`
  - `installMaintenanceTriggers_()`
  - `runWeeklyBackupAndQuotaCheck_()`
  - `runMonthlyAccrualAutomation_()`
  - `runMonthlyAccrualContinuation_()`
  - `setSetupPasscode_()`
- Updated internal call sites and scheduled trigger handler names to the private names.
- Trigger installation now removes both the new private handlers and legacy public handler names before recreating triggers. This prevents old scheduled triggers from remaining active after upgrade.
- The public setup wizard continues to use only `previewDriveFolderSetup()` and `submitSystemSetup()`, both of which validate the setup passcode.
- Removed the ambiguous fallback that treated matching Active User and Effective User email addresses as sufficient setup authorization. That behavior can vary by Apps Script deployment mode.
- `SETUP_PASSCODE` is now mandatory before the pre-login setup wizard can proceed. Configure it through Apps Script Project Settings → Script Properties. The public status endpoint reports readiness without disclosing the passcode.

## Public Setup API after the change

The remaining public functions in `Setup.gs` are:

- `getPublicSystemStatus()` — limited setup readiness metadata.
- `previewDriveFolderSetup(payload)` — requires setup passcode.
- `submitSystemSetup(payload)` — requires setup passcode and rejects an already initialized system.
- `getSystemStorageConfig(token)` — requires BPKP_DEV.
- `updateRootFolderConfig(token, payload)` — requires BPKP_DEV.
- `installMaintenanceTriggers_Admin(token)` — requires BPKP_DEV.
- `registerNewBumdes(token, payload)` — requires BPKP_DEV.

Internal setup, trigger, and cron handlers now end in underscores and are not callable through `google.script.run`.

## Validation performed

- JavaScript syntax parsing passed for:
  - `Setup.gs`, `Auth.gs`, `ImportEngine.gs`, `AuthorizationEngine.gs`, `MasterDbMigration.gs`, `TestSuite.gs`
  - `Code.gs`, `ReportEngine.gs`, `AccountingEngine.gs`, `BillingEngine.gs`, `ComplianceEngine.gs`, `UiReadHelpers.gs`
  - `AppAuth.js.html`, `AppSuperAdmin.js.html`
- Static inspection confirmed the old public function definitions no longer exist.
- Static inspection confirmed trigger targets use the new private handler names and legacy handler names are included in cleanup.

## Required runtime checks before deployment

1. In a sandbox Apps Script deployment, verify `google.script.run.runInitialSetup`, `google.script.run.setSetupPasscode`, and the old public cron names are unavailable.
2. Verify `previewDriveFolderSetup` and `submitSystemSetup` reject missing/wrong passcodes and accept the configured passcode exactly.
3. Verify BPKP_DEV can install maintenance triggers and that the three private trigger handlers execute successfully on schedule.
4. Verify the trigger installer removes any legacy public handler triggers before creating private handler triggers.
5. Run the complete `runPreBetaSmokeTests()` suite in the sandbox, then test actual BPKP_DEV, SUPER_ADMIN, DIREKTUR, BENDAHARA, SEKRETARIS, and PETUGAS_UNIT accounts.
6. Verify deployment execution mode and Google Drive ACL inheritance manually.

## Limitations

Static parsing does not prove Apps Script service behavior, trigger compatibility, or runtime authorization. The private-handler naming behavior, setup passcode flow, trigger execution, and all regression tests still require sandbox runtime validation. No merge or deployment is authorized by this audit.

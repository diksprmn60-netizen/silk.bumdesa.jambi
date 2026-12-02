# Stage 2 Sandbox Role-Based Test Plan

Status: hardening implemented on branch; sandbox execution required; no production execution authorized.

## Approved Stage 2 policy decisions

- `BENDAHARA=create_review`: may create plans, prepare budgets, submit plans, and review plans created by other users. The creator must never review their own plan.
- `ARUS_KAS=separate`: cash-flow forecast is a separate, non-additive view. It must not be added to income, expense, investment, or working-capital totals.
- `PENGESAHAN=external`: an authorized external forum/body makes the formal decision. SILK records the evidence (body/forum, decision reference/minutes, and date); an application status is not itself legal ratification.

Target branch: `feature/ui-redesign-v3`.
Test actors: DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT.
Environment: isolated tenant spreadsheet + synthetic users/data; never use production tenant data or Master DB.

## A. Preconditions and test fixture

Provisioning steps and the restricted environment register are defined in [PLANNING_STAGE2_SANDBOX_PROVISIONING.md](PLANNING_STAGE2_SANDBOX_PROVISIONING.md). Current status: no sandbox tenant, sandbox deployment, or five synthetic accounts have been provisioned yet. The runbook must be completed before endpoint/UI acceptance tests begin.

- Create a disposable tenant spreadsheet using the existing tenant schema initializer. Record spreadsheet ID in a restricted test log, not source control.
- Create five synthetic tenant users with unique user IDs and exactly one effective role each. Create two active units (UNIT_A and UNIT_B).
- Create synthetic plan PLAN_A (annual, consolidated) and PLAN_B (annual, UNIT_A) plus a separate creator user so segregation tests are meaningful.
- Seed synthetic COAs using exact canonical values from the uploaded workbook: e.g. `4 - Pendapatan Usaha`/`PENDAPATAN_USAHA`, `5 - Harga Pokok Produksi & Penjualan`/`HPP`, `6 - Beban-Beban Usaha`/`BEBAN_USAHA`, `7 - Pendapatan & Beban Lain-lain` with both `PENDAPATAN_LAIN` and `BEBAN_LAIN`, `1 - Aset` with `KAS_BANK`, `PERSEDIAAN_DAGANG`, `ASET_TETAP`, and `2 - Kewajiban` with `UTANG_JANGKA_PENDEK`/`UTANG_JANGKA_PANJANG`. Include LAK values `OP_*`, `INV_*`, `DAN_*`, `NON_KAS`, and `INTERNAL_KAS_BANK`. Never mutate the real COA master or Master Database.
- Enable a test-only audit sink / test tenant audit sheet. Verify audit failure injection is possible without changing production code paths.
- Capture build commit SHA, schema version, test timestamp (Asia/Jakarta), role-policy snapshot, and result evidence.

## B. Baseline role expectations (current source defaults; BPKP_DEV may alter policy)

| Capability | DIREKTUR | BENDAHARA | SEKRETARIS | PENGAWAS | PENASIHAT |
|---|---|---|---|---|---|
| Open/read planning workspace | Yes | Yes | Yes | Yes | Yes |
| Create plan | Yes | Yes | Yes | No | No |
| Save budget | Yes | Yes | No | No | No |
| Submit plan | Yes | Yes | Yes | No | No |
| Review submitted plan | Yes** | Yes** | No | Yes** | Yes** |
| Record external ratification | Yes*** | No | No | No | No |
| Record manual KPI actual | Yes | Yes | No | No | No |
| Evaluate/read EWS | Yes | Yes | Yes | Yes | Yes |

* BENDAHARA create permission is now an explicit approved Stage 2 decision (`create_review`).
** Reviewer cannot be plan creator. Reviewer must enter a note. Current code permits these four roles.
*** Current endpoint permits DIREKTUR only and prevents the creator/reviewer from recording ratification. External forum/legal ratification must have actually occurred; the application only records evidence.
Current endpoint guards are also constrained by BPKP_DEV-managed role policy. Sandbox must test the effective configured policy, not merely the static defaults.

## C. Positive and negative authorization tests

For each of five accounts, test page visibility AND direct server endpoint invocation (UI hiding is not security):
- Workspace read: all five can read tenant-scoped planning data.
- Create: only roles configured for `planning.plan.write`; direct calls from other roles denied.
- Budget save: only `planning.budget.write`; inactive, header/group, non-detail COA and invalid amount/period rejected.
- Submit: only `planning.submit`; incomplete plan rejected.
- Review: only `planning.review`; non-SUBMITTED plan, blank note, invalid decision and creator self-review rejected.
- Ratify: only `planning.ratify`; wrong state, missing body/reference/date, creator self-ratification and reviewer self-ratification rejected.
- KPI actual: only `planning.actual.write`; SILK-source KPI cannot be manually entered; out-of-period, duplicate period and unauthorized unit rejected.
- EWS: configured reader roles can evaluate/read; verify no write access to baseline or budget.
- Super Admin is not part of this Stage 2 user set and must remain denied tenant planning endpoints unless explicitly authorized by the tenant security model. BPKP_DEV must enter tenant simulation; unscoped developer session denied.

## D. Workflow end-to-end scenarios

1. **Happy path**: creator creates plan + objectives/KPIs; budget owner saves monthly COA lines; submitter submits; a different reviewer marks READY_FOR_RATIFICATION; a different authorized director records verified external ratification; plan and budget become APPROVED; baseline/version/workflow/audit evidence all exist.
2. **Return loop**: reviewer returns with reason; plan and budget become RETURNED; budget owner creates a new budget version; previous budget version remains SUPERSEDED/retained; resubmit and review again.
3. **Segregation**: creator cannot review or ratify own plan; reviewer cannot ratify same plan; no same user may bypass by changing UI role; test effective identity on server.
4. **Immutability**: after approval, save budget and submit again denied; baseline JSON and approved budget lines remain unchanged.
5. **Unit scope**: UNIT_A plan cannot contain UNIT_B budget line; user with UNIT_A assignment cannot read/write UNIT_B; consolidated plans are visible to five governance roles, but petugas must not gain access to consolidated totals by implication.
6. **Versioning**: create multiple draft budget versions; verify version increments and old rows preserved; no duplicate active current budget version after successful save.
7. **Audit failure**: inject failure at create, save, submit, review, ratify and KPI actual audit steps; verify compensating rollback is complete, or mark scenario failed if orphan/partial records remain. Google Sheets compensation is best-effort, not ACID.
8. **Concurrent writes**: two budget writes / submissions to same plan concurrently; ensure locks/version checks prevent race and duplicate current version. If no lock exists, record as release blocker.
9. **Read-only governance**: PENGAWAS and PENASIHAT can inspect plans, budget, alerts and workflow evidence but cannot mutate plan/budget/KPI actual.
10. **Audit provenance**: each event records user ID, username, effective role, action, plan/budget reference, timestamp and before/after status.

## E. Budget coverage and control checks

- Categories: PENDAPATAN, BEBAN, INVESTASI, MODAL_KERJA, ARUS_KAS.
- Monthly coverage: all months within plan period; no month outside annual plan period.
- COA: active, detail/postable only. The production predicate normalizes the actual numbered Master/tenant groups (`1 - Aset` through `7 - Pendapatan & Beban Lain-lain`) and uses `sub_tipe`, `kode_akun`, and `kategori_lak_default`. Revenue includes group 4 plus group 7 `PENDAPATAN_LAIN` (including group 4 `KONTRA_PENDAPATAN`); expense includes group 5 HPP, group 6 expenses, and group 7 `BEBAN_LAIN`/`BEBAN_PAJAK`; investment requires group 1 plus fixed/intangible asset subtype or `INV_` LAK; working capital is restricted to current asset branches (`1.1.*` where subtype is `UMUM`, plus approved current-asset subtypes) and current-liability subtypes; cash flow accepts actual `OP_`, `INV_`, `DAN_` LAK prefixes and legacy `OPERASI_`, `INVESTASI_`, `PENDANAAN_`, `KAS_IN_OUT`, while excluding `NON_KAS` and `INTERNAL_KAS_BANK`.
- Unit: consolidated line may be consolidated or allocated to an active unit; unit plan only its own unit.
- Totals: category totals equal sum of line amounts; `total_arus_kas` is separate and non-additive. `total_anggaran` remains intentionally blank/deprecated because a single aggregate would combine unlike dimensions.
- Cash flow: `ARUS_KAS` is a separate non-additive forecast view. It is excluded from every combined budget total; only COAs with a cash-flow mapping (`kategori_lak_default`) can be used. PENDAPATAN/BEBAN remain accrual budget dimensions and are not added again to cash-flow totals.
- Monthly phasing: budget line sums by month, COA and unit; annual total ties to approved budget header.
- Versioning: prior draft superseded, approved baseline frozen, revision after approval creates new plan/budget version and requires approval.
- No auto financial actuals until Stage 3 mapping controls and integration tests pass.

## F. Known implementation issues to resolve before Stage 2 acceptance

1. Current `planningSession_(token, roles)` must be inspected to confirm its passed `roles` argument is enforced against effective role and BPKP_DEV policy on every endpoint.
2. Static endpoint role arrays and BPKP_DEV dynamic permission keys must not diverge; test each action after policy changes.
3. Resolved: BENDAHARA has `create_review` permission, with creator/reviewer segregation enforced by user identity.
4. Current budget code accepts a `jenis_anggaran` independent of COA account nature; reject semantic mismatch using a maintained COA-category map.
5. Resolved: `total_anggaran` remains blank/deprecated; do not collapse unlike budget dimensions into one aggregate.
6. Resolved: ARUS_KAS is a separate non-additive cash forecast; never sum it with PENDAPATAN/BEBAN/INVESTASI/MODAL_KERJA.
7. Plan creation, budget writes/version supersession, submit/review/external-evidence transitions, and manual KPI actual writes now use ScriptLock. Workflow transitions re-read state after acquiring the lock. Google Sheets still does not provide multi-sheet ACID transactions; failure-injection/recovery remains a sandbox release gate.
8. Workflow transition writes are multi-sheet best-effort, not ACID. Inject failure and verify recovery.
9. GUI supports one objective/KPI only; test and document limitation or complete repeatable editor before acceptance.
10. Post-approval revision, KPI actual correction/versioning, and formal multi-stage approval matrix remain outside current Stage 2.
11. External ratification is recorded as evidence only. The app must not infer legal authority from role DIREKTUR alone; the forum/body and decision reference/date must identify the external decision.
12. Audit trail is mandatory; do not treat UI toast success as evidence of durable audit record.

## G. Exit criteria

Stage 2 is accepted only when:
- all five role tests pass for UI + server endpoints under the approved sandbox policy;
- workflow happy path, return loop, segregation and immutable baseline pass;
- all budget validation and reconciliation tests pass, including COA nature/category consistency and separate cash-flow totals;
- Planning schema migration policy tests pass: additive-only headers, no-op/idempotency planner, duplicate/blank header rejection, headerless-data rejection, version checksum drift detection; direct Apps Script sandbox verification is still required.
- no unresolved critical/high severity security, authorization, concurrency, audit or data-integrity defects;
- evidence package is saved and reviewed;
- owner explicitly approves the test report.

No merge, production deployment, production migration, or live user onboarding is included in this work. A sandbox-only deployment may be created only after the isolated tenant and synthetic accounts are provisioned under the runbook.


## Hardening implemented on branch (not yet sandbox-accepted)

- Plan creation, budget writes, workflow transitions, and manual KPI actual writes are serialized with `LockService.getScriptLock()`. Current draft/returned budget versions are superseded only inside the locked write path, and prior status is restored on caught failure.
- Budget lines reject COA/category mismatches using COA nature and cash-flow classification. This is a conservative first-pass mapping; tenant-specific COA extensions must be checked against sandbox fixtures before acceptance.
- `total_anggaran` remains blank/deprecated; do not infer a grand total by adding unlike categories. `total_arus_kas` is displayed separately and is non-additive.
- Submit, review, and external-ratification-evidence recording are serialized with ScriptLock and re-check workflow state while locked; plan creation and manual KPI actual insertion are also serialized to close duplicate/write races.
- Deterministic tests cover 35 role/action combinations, 5 segregation assertions, 33 budget-line validation cases (including 21 actual Master/tenant COA taxonomy cases), 2 non-additive budget-total assertions, and 10 schema migration policy cases. They are not a substitute for direct Apps Script endpoint tests or five-account browser E2E.

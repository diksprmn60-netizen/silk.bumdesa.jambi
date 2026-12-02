# PLANNING STAGE 2 — Acceptance & Runtime Test Checklist

Status: source implementation committed to `feature/ui-redesign-v3`; Apps Script/browser runtime validation remains pending.

## Automated/static checks completed
- JavaScript parse: `PlanningEngine.gs`, `AuthorizationEngine.gs`, `TestSuite.gs`, `AppAuth.js.html`, `AppPlanning.js.html`.
- Local execution of `testTenantUiPermissionRoleSetCoverage_`: PASS (15 pages, 40 actions).
- Local execution of `testPlanningIsoDateValidation_`: PASS (leap year, invalid day/month, schema count and immutable snapshot columns).
- Local harness verified server-side planning permission denial when the effective role is absent from configured role set.
- UI wiring checked: page markup, script include, sidebar navigation, page context and navigation loader present.

## Sandbox Apps Script test cases — must run before deployment

1. **Tenant schema**
   - First call creates 11 planning sheets with expected headers.
   - Second call is idempotent.
   - Existing data/header order is preserved; missing columns append right.
   - Existing Master DB is not touched.

2. **Plan creation**
   - Annual plan with valid dates is accepted.
   - Strategic plan of 3–5 calendar years is accepted.
   - Invalid calendar dates, annual multi-year span, strategic span outside 3–5 years are rejected.
   - Consolidated plan accepts no unit; unit plan requires an active unit.
   - Petugas Unit and Super Admin cannot create plans unless BPKP_DEV changes the corresponding role policy (Super Admin remains excluded by tenant-session policy).

3. **Budget**
   - Only active detail/postable COA is accepted.
   - Inactive, header/group, invalid COA and invalid month/year are rejected.
   - Negative/non-numeric amount and unknown budget category are rejected.
   - Consolidated plan lines may be allocated to an active unit or left consolidated.
   - Unit plan lines cannot be assigned to another unit.
   - Saving a new draft budget creates a higher version and marks the previous draft SUPERSEDED; previous rows remain.

4. **Submission and review**
   - Submission fails if no objective, KPI, budget header or budget line exists.
   - Submission changes status to SUBMITTED and writes workflow + audit.
   - Creator cannot review own plan.
   - Review note is mandatory; decision limited to RETURNED or READY_FOR_RATIFICATION.
   - Returned plan can be re-submitted after budget/rencana correction.

5. **Ratification and baseline**
   - Ratification requires READY_FOR_RATIFICATION, formal body/forum, document reference and valid date.
   - Creator and reviewer cannot record final ratification.
   - On success, plan becomes APPROVED, budget becomes APPROVED, version increments, baseline_json and tb_plan_version snapshot are frozen.
   - Subsequent save budget or submission is rejected for APPROVED plan.
   - On audit failure, compensation attempts restore plan/budget and remove newly created workflow/version rows.

6. **Dynamic authorization**
   - Change each planning role set through BPKP_DEV policy console in sandbox.
   - Verify both GUI visibility and server endpoint authorization change.
   - SUPER_ADMIN cannot access tenant planning endpoints.
   - BPKP_DEV must enter tenant simulation; unscoped BPKP_DEV is denied.
   - Petugas Unit is restricted to assigned unit on unit-level planning data.

7. **Browser E2E**
   - Login as DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT and BPKP_DEV simulation.
   - Create draft → add budget lines → submit → review → record ratification.
   - Verify mobile navigation, form validation, long table overflow, keyboard focus, error messages and no hidden write controls.
   - Verify audit trail records actor, role, action and reference.

## Known limitations (not production-ready)
- GUI currently captures one primary objective and KPI per plan; backend accepts arrays.
- Draft plan editing, plan revision after approval, KPI actual correction/versioning and a full multi-stage approval matrix are not yet implemented.
- Ratification screen records an external formal decision; it does not create legal authority or decide who is legally entitled to approve. The recorded forum/reference/date must be verified against AD/ART, Perdes/Perkades, Musdes decision and other governing documents.
- Financial and operational actuals are not automatically aggregated yet.
- Strategic multi-year KPIs are excluded from V1 early-warning calculation until annual targets are modelled separately.
- Google Sheets is not ACID transactional. Compensation on failures is best-effort; test backup/recovery scenarios.

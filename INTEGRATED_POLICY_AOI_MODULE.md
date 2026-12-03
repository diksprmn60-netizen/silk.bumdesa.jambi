# Integrated Policy & Area of Improvement (AOI) Module

**Branch:** \`feature/ui-redesign-v3\`  
**Status:** implementation foundation; not production-enabled  
**Schema:** tenant-local AOI schema v1 (additive, lazy initialization)

## 1. Design decision

AOI is not a separate standalone governance module. It is the remediation register embedded in the policy assessment and planning lifecycle:

1. Assess the BUM Desa's current policy and supporting evidence.
2. Compare the condition with the recommended SILK baseline and applicable legal/organizational requirements.
3. Record a policy gap as an AOI when the condition is missing, undecided, undocumented, conflicting, not implemented, or requires legal/accounting review.
4. Assign an accountable role, action, target date and required evidence.
5. Record implementation evidence.
6. Require independent validation before closure, or record a formally supported risk acceptance.

AOI can also reference a planning plan (\`id_plan\`) or early-warning alert (\`id_alert\`), allowing planning/performance deviations and governance gaps to share one remediation register.

## 2. Tenant data model

Three new tenant-local tables are created lazily by \`ensureAOISchema_\`. Existing rows and headers are preserved; missing columns are appended. No Master Database table is changed.

### \`tb_aoi\` — master register

- Identity and origin: \`aoi_id\`, \`source_type\`, \`source_ref\`, \`policy_key\`, \`id_plan\`, \`id_alert\`, \`kode_unit\`.
- Assessment: \`title\`, \`gap_description\`, \`risk_rating\`, \`root_cause\`.
- Remediation: \`recommended_action\`, \`responsible_user_id\`, \`responsible_role\`, \`target_date\`, \`evidence_required\`.
- Governance: \`status\`, \`priority\`, \`linked_decision_id\`, \`linked_decision_date\`, \`accepted_risk_reason\`.
- Closure: \`closure_evidence_ref\`, \`verified_by\`, \`verified_role\`, \`verified_at\`, \`closed_at\`.
- Traceability: creator/updater, timestamps and record version.

### \`tb_aoi_action\` — action plan and evidence

One AOI can have multiple action records, each with its own owner, target date, evidence reference, completion and verification metadata.

### \`tb_aoi_workflow_log\` — append-only transition history

Records action, before/after status, actor ID, username, effective role, note, evidence reference, timestamp and version.

The existing tenant \`tb_audit_trail\` is also written for AOI creation, action planning, action start, evidence submission, validation and risk acceptance.

## 3. Lifecycle

\`\`\`text
OPEN
  └─ ACTION_PLANNED
       └─ IN_PROGRESS
            └─ PENDING_VALIDATION
                 ├─ CLOSED
                 └─ IN_PROGRESS (returned for additional work)

OPEN / ACTION_PLANNED / IN_PROGRESS / PENDING_VALIDATION
  └─ ACCEPTED_RISK (separate from CLOSED; requires decision reference and reason)
\`\`\`

- \`CLOSED\` is only permitted from \`PENDING_VALIDATION\`.
- A validation return sends the AOI back to \`IN_PROGRESS\`.
- An AOI with multiple action records reaches \`PENDING_VALIDATION\` only after all its action records have evidence marked complete.
- \`ACCEPTED_RISK\` is not a closure and must not be counted as a successfully remediated control.
- A Musdes/Musdesus decision alone is not proof that the control is operating. The evidence of implementation and independent validation are still required for \`CLOSED\`.

## 4. Role and segregation-of-duties baseline

| Role | AOI capability |
|---|---|
| DIREKTUR | Create AOI, assign/maintain action plans, start and submit remediation evidence; accept risk with a decision reference and reason |
| SEKRETARIS | Create AOI and maintain action plans / evidence |
| BENDAHARA | Create AOI and maintain action plans / evidence |
| PETUGAS_UNIT | Create and work on AOI within assigned unit scope; assigned-user restriction is enforced when an owner user ID is set |
| PENGAWAS | Create oversight findings, read AOI and independently validate closure; cannot validate an AOI they created |
| PENASIHAT | Create oversight findings, read AOI and independently validate closure; cannot validate an AOI they created |
| SUPER_ADMIN | No tenant AOI access through these endpoints |
| BPKP_DEV | Platform policy/configuration authority, not a tenant AOI operator or financial approver |

Server-side role guards and unit-scope checks are authoritative; hiding a UI control is not security. The effective role is resolved through the existing BPKP_DEV-managed authorization policy.

## 5. Policy catalogue linkage

\`syncPolicyAssessmentAOIs(token, payload)\` accepts normalized policy assessment items. It creates AOIs for:

- \`NOT_AVAILABLE\`
- \`NOT_DECIDED\`
- \`NO_DOCUMENT\`
- \`CONFLICTING_RULE\`
- \`NOT_IMPLEMENTED\`
- \`NEEDS_LEGAL_REVIEW\`

The operation uses \`assessment_id + policy_key\` to avoid creating a second active AOI for the same policy gap on repeated submissions. Existing AOIs are not overwritten. The caller must provide the actual assessment status, gap description, risk, and accountable role; the helper does not infer that a policy is missing merely because the recommended catalogue contains it.

The onboarding questionnaire is embedded in the Planning & Performance Control page. Its final step requires a status for every catalogue item and submits a complete immutable assessment snapshot. The server creates AOIs for unresolved policy gaps. A failed AOI linkage is returned as a reconciliation warning rather than silently discarding the assessment.

## 6. Relationship to planning and EWS

- Policy AOI: \`source_type=POLICY_ASSESSMENT\`, \`policy_key\`, \`source_ref=assessment_id\`.
- Planning AOI: \`source_type=PLANNING\`, \`id_plan\`, optional \`kode_unit\`.
- EWS AOI: \`source_type=EWS\`, \`id_alert\`, \`id_plan\`, optional \`kode_unit\`.
- Audit/compliance/manual AOI: \`source_type=AUDIT|COMPLIANCE|MANUAL\`.

A single AOI master register supports cross-domain monitoring; records remain tenant-local. The Planning page renders current EWS alerts and exposes a guarded action to create or open an AOI linked by `id_alert` and `id_plan`. Repeated clicks return the existing active AOI rather than creating a duplicate.

## 7. Implemented server endpoints

- \`getAOIWorkspace(token, filters)\`
- \`getAOIDetail(token, aoiId)\`
- \`createAOI(token, payload)\`
- \`syncPolicyAssessmentAOIs(token, payload)\`
- \`updateAOIActionPlan(token, payload)\`
- \`startAOIAction(token, payload)\`
- \`submitAOIActionEvidence(token, payload)\`
- \`validateAOIClosure(token, payload)\`
- \`acceptAOIRisk(token, payload)\`

UI fragment: \`InitialPolicyAOIModule.html\`. It provides the register, filters, create form and basic action/evidence/validation controls. The parent application must include the fragment in the planning/policy page and call \`initPolicyAOIModule(containerId, sessionToken)\` after the authenticated tenant session is ready. That parent-page inclusion and authenticated token hand-off have not yet been wired.

## 8. Control and implementation caveats

1. Schema initialization is additive and tenant-local, but it is a separate AOI schema initializer rather than an extension of the Planning schema registry.
2. AOI writes span Google Sheets rows and are not ACID transactions. If a data write succeeds but the subsequent audit/workflow append fails, the endpoint reports an audit reconciliation error and logs the AOI ID; do not retry by creating a duplicate.
3. The current implementation does not yet provide a full optimistic-lock/version conflict check for concurrent edits. Before broad production use, add a mutation lock and compare-and-set version checks around every state-changing operation.
4. Evidence references are metadata/URLs/IDs; file upload, access control and immutable evidence storage are not implemented here.
5. Risk acceptance currently requires a Director role, reason, decision reference and decision date. The applicable AD/ART and legal authority still need to be validated for each tenant; this technical role default is not a substitute for the BUM Desa's legal approval matrix.
6. The current UI uses simple prompts for some action workflows. Replace them with the application's standard modal/form components before production.
7. No tenant workbook has been migrated. No Master DB, user grant, trigger, production property, journal or accounting subledger has been modified.

## 9. Test status

- Deterministic AOI state-machine assertions are defined in \`runAOIStateMachineUnitTests_\` and wired into \`runPreBetaSmokeTests\`.
- The tests have **not** been executed in the Google Apps Script runtime in this task.
- No production migration, deployment, merge or live tenant write has been performed.

## 10. Remaining hardening and test steps

1. Add mutation locks and optimistic version conflict detection for concurrent AOI edits.
2. Complete file upload, evidence storage, access controls and immutable evidence retention.
3. Add recovery/reconciliation UI for \`WRITE_FAILED\` assessments and failed AOI/audit linkage.
4. Replace prompt-based AOI action dialogs with the application's standard modal/form components.
5. Add direct navigation from each Planning action-plan row to its linked AOI.
6. Run Apps Script sandbox tests, permission-matrix tests and failure-injection tests before considering production activation.

## 11. Current integration state

- The onboarding questionnaire and AOI register are embedded in the existing Planning & Performance Control page.
- The authenticated \`STATE.token\` is passed through the shared \`callServer\` transport.
- Policy catalogue, assessment history, EWS alerts and AOI workspace load when the Planning page is opened.
- EWS alert rows have a guarded create/open AOI action.
- UI permission keys for policy assessment and AOI actions are documented in \`UI_PERMISSION_MANIFEST.md\` and enforced again by server endpoints.
- No tenant workbook has been migrated; no live tenant data has been written.
- No merge or deploy has been performed.

# Stage 2 Sandbox Provisioning Runbook

Status: preparation only. No sandbox tenant or test users have been created by this commit.
Target branch: `feature/ui-redesign-v3`.
Owner: BPKP_Dev / designated environment administrator.
Timezone: Asia/Jakarta.

## Planning schema migration

- Planning tenant schema version target is `2`.
- The first initialization must create `tb_schema_registry` and `tb_schema_migration_log` and record a successful migration from version 0.
- Run initialization twice and verify the second run is a no-op.
- Preserve all existing sheet data and legacy columns; never use production Master DB as the sandbox tenant.
- Follow `PLANNING_SCHEMA_MIGRATION_DESIGN.md` for the migration checklist, failure recovery, and acceptance evidence.

## 1. Safety boundary

This runbook provisions a disposable tenant for Stage 2 acceptance testing. It MUST NOT point to, copy, or write to the production tenant spreadsheet, Master Database spreadsheet, or production identity directory.

Hard stops:
- Do not use a production user account as a test identity.
- Do not put passwords, access tokens, spreadsheet IDs, personal email addresses, or recovery codes in this repository.
- Do not clone production tenant data. All records below are synthetic.
- Do not grant Super Admin or BPKP_Dev identities any of the five business roles. BPKP_Dev remains the policy/configuration authority; Super Admin is not a planning approver.
- Do not run a provisioning script against an unspecified spreadsheet ID.

## 2. Provisioning sequence

1. Create a new, blank Google Spreadsheet in a restricted test Drive location. Name it `SILK_STAGE2_SANDBOX_<YYYYMMDD>_<RUN>`.
2. Record its spreadsheet ID in a restricted environment register outside source control. Record the production Master Database ID separately and verify the two IDs differ.
3. Initialize the tenant's ordinary base schema using the same supported tenant-provisioning path used by SILK. Do not manually invent authentication, user, unit, COA, or audit headers.
4. Deploy the current `feature/ui-redesign-v3` Apps Script build only to the sandbox project/deployment. Do not repoint the production deployment.
5. Verify the sandbox script resolves only the sandbox tenant spreadsheet for each synthetic test identity. Confirm a negative test that attempts to resolve the production tenant is denied.
6. Create five synthetic users through the existing tenant user-provisioning workflow. Assign one effective role per account:
   - `STG2-DIR-01` — DIREKTUR
   - `STG2-BEN-01` — BENDAHARA
   - `STG2-SEK-01` — SEKRETARIS
   - `STG2-PGW-01` — PENGAWAS
   - `STG2-PNS-01` — PENASIHAT
   Create an additional synthetic plan creator only if needed to exercise creator/reviewer segregation independently of the five role accounts.
7. BPKP_Dev configures effective permissions using the approved Stage 2 policy. Export/screenshot the effective policy snapshot into the restricted evidence pack. Do not assume static endpoint role arrays are the only permission boundary.
8. Create two active synthetic units, `UNIT_A` and `UNIT_B`, using the supported unit administration workflow.
9. Seed only synthetic COA rows using the tenant's actual COA schema and fields consumed by the budget engine. Include active detail accounts for revenue, expense/HPP, fixed assets/investment, current assets/current liabilities, and cash-flow mappings; include inactive and header accounts for negative tests.
10. Confirm `tb_audit_trail` exists and the synthetic identities can generate durable audit events.
11. Run deterministic tests, then endpoint tests, then UI/browser E2E. Preserve evidence and reset the disposable tenant between destructive scenarios as needed.

## 3. Test identity policy

| Alias | Effective role | Primary test purpose |
|---|---|---|
| STG2-DIR-01 | DIREKTUR | Create/submit, review others' plans, record external decision evidence |
| STG2-BEN-01 | BENDAHARA | Create, budget, submit, review others' plans |
| STG2-SEK-01 | SEKRETARIS | Create and submit; verify budget/review denial |
| STG2-PGW-01 | PENGAWAS | Read and review; verify create/budget/submit/ratify denial |
| STG2-PNS-01 | PENASIHAT | Read and review; verify create/budget/submit/ratify denial |

Identity rules:
- Use synthetic login identities from the organization's approved test identity domain.
- Do not commit email addresses or passwords here.
- Require separate authentication sessions and capture the effective user ID + effective role in evidence.
- The same human operator may control test accounts only under a documented test protocol; never reuse one authenticated session to represent multiple users.
- Creator/reviewer/ratifier must be distinct user IDs for the positive workflow; also deliberately attempt forbidden self-actions.

## 4. Synthetic data minimum set

- Units: `UNIT_A`, `UNIT_B`, both active.
- Plans: `PLAN_A` annual consolidated; `PLAN_B` annual for `UNIT_A`; one plan may be returned and resubmitted.
- COA fixture groups:
  - Revenue: active detail COA, golongan PENDAPATAN.
  - Expense: active detail COA, golongan BEBAN.
  - HPP: active detail COA, golongan HPP.
  - Investment: active detail COA, golongan ASET and subtype ASET_TETAP or valid investment LAK mapping.
  - Working capital: active detail current asset/current liability COAs with recognized subtypes.
  - Cash flow: active detail COA with `kategori_lak_default` beginning `OPERASI_`, `INVESTASI_`, `PENDANAAN_`, or `KAS_IN_OUT`.
  - Negative fixtures: inactive COA, header/group COA, detail COA with incompatible nature, and COA without cash-flow mapping.
- Budget lines: at least one monthly line for each category; include one invalid month, one negative amount, one cross-unit line, and one incompatible COA mapping.
- Workflow: one happy path, one return/resubmit path, one self-review attempt, one self-ratification attempt, one reviewer-as-ratifier attempt, and one external decision evidence record with synthetic forum/reference/date.
- KPI: one MANUAL KPI and one SILK-source KPI; attempt direct manual insertion for the SILK-source KPI and expect denial.

Use synthetic IDs and values only. Never fabricate a real external ratification decision: sandbox evidence must be explicitly marked TEST DATA.

## 5. Environment register (restricted; not source controlled)

Record:
- sandbox spreadsheet ID and Drive location;
- sandbox Apps Script project/deployment ID;
- production Master Database ID comparison result (IDs must differ);
- build commit SHA and deployment timestamp;
- five synthetic user IDs and effective role snapshot;
- BPKP_Dev policy snapshot;
- fixture seed version;
- test operator and test window;
- evidence folder URL and cleanup owner.

## 6. Test execution order

1. Static/deterministic helper tests via `runPreBetaSmokeTests()`.
2. Tenant isolation and auth resolution test.
3. Five-role UI read access and direct endpoint authorization matrix.
4. Workflow happy path, return/resubmit, segregation and immutability.
5. Budget category/COA/month/unit/total reconciliation.
6. Concurrency and audit-failure injection.
7. UI/browser E2E using separate sessions.
8. Evidence review and explicit owner acceptance.

## 7. Acceptance and cleanup

Stage 2 is NOT accepted until all exit criteria in `PLANNING_STAGE2_SANDBOX_TEST_PLAN.md` pass with evidence. Any critical/high security, authorization, tenant-isolation, audit, concurrency, or data-integrity issue blocks release.

After acceptance or abandonment:
- revoke/disable all five synthetic users;
- revoke sandbox-only deployments and test credentials;
- archive evidence in the restricted location;
- delete or retain the disposable spreadsheet according to the organization's retention policy;
- verify production tenant and Master Database were never modified.

## 8. Current status

Not yet provisioned:
- isolated tenant spreadsheet;
- sandbox Apps Script deployment;
- five synthetic users;
- synthetic units and COA fixtures;
- sandbox execution evidence.

This file is a runbook, not proof of provisioning or test execution. No merge, production deployment, or production data migration is authorized.

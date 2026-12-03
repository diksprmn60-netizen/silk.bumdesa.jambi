# UI Permission Manifest — SILK BUMDesa

Status: implemented and extended on `feature/ui-redesign-v3`  
Version: 1  
Source of truth: active server-side guard policy in Master DB (`tb_authority_policy`), with endpoint default role sets as fallback.

## 1. Purpose

The manifest currently maps 15 pages and 39 actions and is returned as `ui_permissions` in `getInitialDashboardData()`. It exposes effective page visibility and selected action permissions to the authenticated tenant frontend.

The manifest is a presentation contract only. It does not authorize an operation. Every server endpoint must continue to call `requireAuth_()` and enforce tenant/unit scope independently.

When BPKP_DEV changes an active policy version, the user's next bootstrap/reload receives the updated manifest. Existing browser state can remain stale until it is refreshed; the endpoint guard still enforces the current policy immediately.

## 2. Manifest payload

- `version`: manifest schema version.
- `source`: `SERVER_GUARD_POLICY`.
- `generated_at`: WIB timestamp.
- `effective_role`: role used by the active tenant context; BPKP_DEV simulation resolves to its simulated role.
- `unit_scope`: assigned unit codes or `ALL`.
- `pages`: boolean map keyed by tenant page ID.
- `actions`: boolean map keyed by action ID.

The backend reads active policy rows once per manifest generation, then resolves each role set using the same `getConfiguredRolesForGuard_()` policy resolver used by `requireAuth_()`.

## 3. Page visibility defaults

| Page ID | Default allowed roles |
|---|---|
| dashboard | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT |
| planning | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT |
| transaksi | DIREKTUR, BENDAHARA, PETUGAS_UNIT |
| saldo-awal | DIREKTUR, BENDAHARA |
| dagang | DIREKTUR, BENDAHARA, PETUGAS_UNIT |
| billing | DIREKTUR, PENGAWAS, PENASIHAT, BENDAHARA, PETUGAS_UNIT |
| manufaktur | DIREKTUR, PENGAWAS, BENDAHARA, PETUGAS_UNIT |
| lkd | DIREKTUR, PENGAWAS, PENASIHAT, BENDAHARA, PETUGAS_UNIT |
| aset | DIREKTUR, BENDAHARA, PENGAWAS, PETUGAS_UNIT |
| riwayat | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT |
| akrual | DIREKTUR, BENDAHARA |
| laporan | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT |
| import | DIREKTUR, BENDAHARA, PETUGAS_UNIT, BPKP_DEV (tenant context) |
| kepatuhan | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT |
| profil | DIREKTUR, SEKRETARIS, BENDAHARA |

Page visibility means the role has a relevant read/workspace guard. It does not mean every action on that page is available.

## 4. Action permission defaults

| Action key | Default allowed roles | Primary endpoint / use |
|---|---|---|
| \`policy.assessment.write\` | DIREKTUR, SEKRETARIS, BENDAHARA | Submit initial policy assessment and create policy-gap AOIs |
| \`aoi.read\` | DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT | Read integrated AOI register within tenant/unit scope |
| \`aoi.create\` | DIREKTUR, SEKRETARIS, BENDAHARA, PETUGAS_UNIT | Create manual or EWS-linked AOIs |
| \`aoi.action.write\` | DIREKTUR, SEKRETARIS, BENDAHARA, PETUGAS_UNIT | Set action plans, start remediation and submit evidence |
| \`aoi.validate\` | PENGAWAS, PENASIHAT | Independently validate closure or return for further action |
| \`aoi.accept_risk\` | DIREKTUR | Accept risk with reason and formal decision reference |
| `transaction.cash.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT | Cash receipts, expenses, cash/bank transfers and agency transactions |
| `transaction.payable.write` | DIREKTUR, BENDAHARA | Supplier invoices and payable settlement (`submitTagihanUtang`, `submitPelunasanUtang`) |
| `transaction.internal_transfer.write` | DIREKTUR, BENDAHARA | Internal Pusat–Unit RK transfer (`submitTransferInternalRK`); cash/bank transfer remains a separate cash permission |
| `transaction.journal.write` | DIREKTUR, BENDAHARA | General journal and journal correction |
| `transaction.approve` | DIREKTUR (default; configurable by BPKP_DEV) | Approve, reject, return pending journal; manifest and endpoint share `journalDecisionBaseRoles_()` |
| `saldo_awal.write` | DIREKTUR, BENDAHARA | Initial balance wizard |
| `billing.tariff.write` | DIREKTUR, BENDAHARA | `saveGolonganTarif` |
| `billing.tariff.version.create` | DIREKTUR | Create a new tariff version (`createVersiTarifBaru`); separate high-risk action from ordinary tariff maintenance, sharing `tariffVersionBaseRoles_()` with the endpoint |
| `billing.customer.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT | `savePelanggan` |
| `billing.payment.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT | Billing generation, meter input, customer payment |
| `billing.collector.manage` | DIREKTUR, BENDAHARA | `submitSetoranKolektor` |
| `dagang.retur.write` | DIREKTUR, BENDAHARA | `submitReturPenjualan` |
| `manufaktur.batch.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT | Create batch, add production cost, finish batch |
| `lkd.disburse` | DIREKTUR, BENDAHARA | `submitPencairanPinjamanLkd` |
| `lkd.installment.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT | `submitAngsuranPinjamanLkd` |
| `aset.manage` | DIREKTUR, BENDAHARA | Asset acquisition and KDP capitalization |
| `akrual.run` | DIREKTUR, BENDAHARA | Monthly adjustment, receivable allowance, ATK adjustment |
| `year.close` | DIREKTUR | `runTutupBukuTahunan` |
| `audit.trail.read` | BPKP_DEV, DIREKTUR, PENGAWAS, PENASIHAT | Read/filter/export tenant audit trail (`getBukuPembantu('AUDIT_TRAIL')`); shares `auditTrailBaseRoles_()` with endpoint |
| `import.snapshot.create` | DIREKTUR, BENDAHARA, PETUGAS_UNIT, BPKP_DEV | Create import snapshot |
| `import.snapshot.read` | DIREKTUR, BENDAHARA, BPKP_DEV | List snapshots |
| `import.data.write` | DIREKTUR, BENDAHARA, PETUGAS_UNIT, BPKP_DEV | Import data template |
| `import.snapshot.rollback` | DIREKTUR, BENDAHARA, BPKP_DEV | Rollback snapshot |
| `compliance.document.write` | DIREKTUR, SEKRETARIS, BENDAHARA, BPKP_DEV | Save/revise compliance documents |
| `compliance.document.revoke` | DIREKTUR, SEKRETARIS, BPKP_DEV | Revoke compliance document |
| `profile.identity.write` | DIREKTUR, SEKRETARIS, BENDAHARA | Update basic profile |
| `profile.sdm.write` | DIREKTUR, SEKRETARIS | Update management/HR |
| `profile.policy.write` | DIREKTUR, BENDAHARA | Update accounting policy |
| `profile.unit.write` | DIREKTUR, SEKRETARIS, BENDAHARA | Update business units |
| `profile.partnership.write` | DIREKTUR, SEKRETARIS | Partnership record (endpoint exists; UI surface requires further audit) |
| `profile.mitra.write` | DIREKTUR, BENDAHARA | Tenant-wide counterparty/partner master; PETUGAS_UNIT may select minimal active partner identifiers in transaction forms but cannot manage the master |
| `profile.publication.write` | DIREKTUR, SEKRETARIS | Publication profile |
| `profile.users.manage` | DIREKTUR | Tenant user administration |

BPKP_DEV is not a normal tenant account. These rules apply to BPKP_DEV only while operating in an explicit tenant context and are evaluated against its effective simulated role.

## 5. Frontend integration

- `getTenantUiAccess_()` reads page booleans from the manifest.
- `canAccessUiPermission_()` reads action booleans.
- `canAccessTenantPage_()` controls sidebar, navigation, dock and mobile navigation.
- `canAccessTenantSubTab_()` controls selected sensitive sub-tabs.
- Elements with `data-ui-permission="<action-key>"` are hidden when the manifest says false.
- Dynamic table actions (journal decisions/corrections, meter billing, payment, production batch, LKD installment, asset capitalization, compliance revise/revoke, import snapshot) use the same permission keys and handler-level UX checks.
- Audit Trail read/filter and CSV export buttons plus handlers use `audit.trail.read`; server endpoint uses the same `auditTrailBaseRoles_()` source.
- The frontend falls back to the prior baseline page list only when loading an old cached bootstrap without a manifest. Action controls fail closed when a manifest is absent.
- Sensitive sub-tabs and panels are driven by action permissions, not a second hardcoded PETUGAS_UNIT restriction; panel visibility is reversible when BPKP_DEV changes simulated role or policy.

## 6. PETUGAS_UNIT data scope

- Bootstrap `units` includes only active assigned units (unless scope is `ALL`).
- Bootstrap `items` is filtered by `kode_unit` using the same scope.
- Bootstrap does not send the tenant management/HR list to PETUGAS_UNIT.
- `getFullBumdesProfile()` explicitly denies PETUGAS_UNIT.
- `getPrivateEvidenceBase64()` requires PETUGAS_UNIT evidence to be referenced by `tb_jurnal_header` and all matching journal rows to be within assigned unit scope. Tenant-wide legal/compliance attachments without unit mapping fail closed for Petugas.
- Read endpoints for billing, production, LKD, journals, subledgers and assets must continue to enforce unit scope server-side.

## 7. Known gaps and review items

1. This is not yet a complete CRUD matrix for every endpoint. Journal decision, journal correction, compliance revocation, import rollback, annual close, and Audit Trail read/export were traced in this stage. Export/download, delete, cancel, and remaining secondary actions still need endpoint-by-endpoint mapping.
2. `profile.partnership.write` is represented in the manifest, but a dedicated visible form was not found in the current `Index.html` scan.
3. PETUGAS_UNIT still receives tenant-wide active partner identifiers (ID, name, role) for transaction selectors because the current counterparty schema has no `kode_unit`. Contact, address and credit-limit fields are excluded. If partner visibility must be unit-specific, add an explicit unit relationship and migration.
4. A role policy change requires a new bootstrap/reload for the GUI to redraw. Server endpoints enforce the active policy immediately regardless of cached UI.
5. Unit-scoped widgets and selectors still require live tests for `ALL`, one unit, multiple units, inactive units, and empty/invalid scope.
6. Browser/runtime tests and Apps Script execution have not yet been performed in the sandbox.

## 8. Acceptance tests

- [ ] Run `testTenantUiPermissionRoleSetCoverage_()` and confirm all page/action role sets appear in the BPKP_DEV policy catalog.
- [ ] In sandbox, compare manifest results for DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT and PETUGAS_UNIT.
- [ ] Change a policy version as BPKP_DEV, reload the tenant, and verify page and action visibility changes.
- [ ] Verify journal approval/rejection/return endpoint guards use the same base role set as `transaction.approve`.
- [ ] Verify tariff version creation is separately controlled by `billing.tariff.version.create`.
- [ ] Verify backend denial remains in force when a hidden button/route is invoked directly.
- [ ] Verify PETUGAS_UNIT sees only assigned units and unit-bound records.
- [ ] Verify a Petugas cannot read evidence belonging to another unit in the same tenant; verify unlinked/legal attachments fail closed.
- [ ] Verify Petugas bootstrap does not expose counterparty records outside its authorized workflow.
- [ ] Verify read-only roles see billing, production, LKD and asset records without write actions.

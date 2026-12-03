# POSTING POLICY — ENDPOINT & SIDE-EFFECT INVENTORY

**Branch:** `feature/ui-redesign-v3`  
**Review date:** 2026-12-03  
**Scope:** Static source review of journal creation call sites and transaction lifecycle.  
**Change type:** Documentation only. No application code, tenant spreadsheet, Master Database, migration, merge, or deployment changed.

## 1. Executive conclusion

The current implementation has **31 observed call sites** of `postJournalCore_()` in the reviewed application engines: 24 in `AccountingEngine.gs`, 6 in `BillingEngine.gs`, and 1 in `ReportEngine.gs`. The central engine currently resolves an omitted posting status to `POSTED`:

```js
const statusPosting = String(input.status_posting || 'POSTED').toUpperCase();
```

Consequently, role-based maker-checker is not consistently enforced by the posting path. Several Petugas Unit and Bendahara endpoints can create a posted journal because they omit `status_posting`. The same is true for a number of Director operations; the default is transaction-driven, not role-driven.

**Do not change the core default or bulk-convert these endpoints to pending yet.** Multiple endpoints mutate subledgers before or after journal creation. Some background/monthly routines intentionally create pending journals but still update their supporting records. A status-only approval does not coordinate those records.

## 2. Core journal and approval mechanics

| Component | Current behavior | Evidence |
|---|---|---|
| Journal creation | Validates period, unit access, COA, balance, and duplicate `client_uuid`; writes `tb_jurnal_header`, then `tb_jurnal_detail`, then audit trail | `AccountingEngine.gs:25-277` |
| Default status | Missing `input.status_posting` becomes `POSTED` | `AccountingEngine.gs:35` |
| Duplicate protection | Checks duplicate `client_uuid` in journal headers; only protects callers that pass a UUID | `AccountingEngine.gs:69-76` |
| Approval authority | `journalDecisionBaseRoles_()` returns `['DIREKTUR']`; runtime guard can be affected by active authorization policy | `AuthorizationEngine.gs:53-55`, `AccountingEngine.gs:476-526` |
| Approval transition | Changes only header status, approver and posted timestamp; appends approval log and audit trail | `AccountingEngine.gs:476-516` |
| Maker-checker | No explicit comparison of `dibuat_oleh` against approving identity in `decidePendingJournal_()` | `AccountingEngine.gs:476-516` |
| GL report inclusion | Trial balance and full financial report build their journal-header map from `POSTED` journals only | `ReportEngine.gs:16-35`, `ReportEngine.gs:488-502` |
| Period close | Blocks unresolved statuses other than `POSTED`, `REJECTED`, or `RETURNED` | `ReportEngine.gs:815-830` |

Important: `tb_jurnal_detail` is written when the journal header is created, including for a pending journal. The GL reports exclude it by filtering through posted journal headers; this does not prevent other business functions from reading and mutating subledger tables independently.

## 3. Endpoint inventory — accounting and operations

The role lists below are the literal `requireAuth_` role arguments found in source. Unit-scope checks are called out where present. Effective configured authorization policy may alter the permitted roles for a role-set guard; UI visibility is not the server-side control.

| Source / endpoint | Allowed roles; unit scope | Journal status behavior | Supporting-table effects / observations | Risk class |
|---|---|---|---|---|
| `submitWizardSaldoAwal` (321) | Director, Bendahara; `postJournalCore_` checks unit | Explicit: Director `POSTED`, otherwise `PENDING_APPROVAL` | Writes opening journal only; no coordinated subledger initialization observed in this endpoint | Journal-only, conditional |
| `submitJurnalUmum` (372) | Director, Bendahara; unit enforced in core | Omits status → `POSTED` | Journal only; passes client UUID | **Direct-post bypass of proposed maker-checker** |
| `createJurnalKoreksi` (393) | Director, Bendahara | Explicit: Director `POSTED`, otherwise `PENDING_APPROVAL` | Creates reversal/correction journal; original posted journal remains in reports until correction is posted | Journal-only, conditional |
| `submitPenerimaanKas` (538) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | After journal, may create `tb_jadwal_deferral` for advance revenue | Coupled: journal + deferral |
| `submitPengeluaranBeban` (593) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | After journal, may create `tb_jadwal_deferral` for prepaid expense/intangible | Coupled: journal + deferral |
| `submitTagihanUtang` (644) | Director, Bendahara; unit enforced in core | Omits status → `POSTED` | Accrual journal; no separate payable subledger write observed in endpoint | Journal-only in current code |
| `submitPelunasanUtang` (665) | Director, Bendahara; unit enforced in core | Omits status → `POSTED` | Settlement journal; no supplier payable-balance table update observed in endpoint | Journal-only in current code |
| `submitPindahKasBank` (687) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | Internal cash/bank transfer journal; passes client UUID | Journal-only, UUID-protected |
| `submitTransferInternalRK` (713) | Director, Bendahara | Both legs omit status → `POSTED` | Creates two sequential journals (Pusat and Unit); no atomic transaction or client UUID visible | **Multi-journal partial-completion risk** |
| `submitTransaksiKeagenan` (783) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | Agency cash/deposit/fee journal only | Journal-only |
| `saveItemPersediaan` (816) | Director, Bendahara, Petugas Unit; explicit unit check | No journal | Creates/updates item master `tb_item_persediaan` | Master-data operation |
| `submitPembelianStok` (844) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | After journal, updates stock and average cost; appends `tb_mutasi_persediaan` | **Coupled: journal + inventory** |
| `submitPenjualanDagang` (910) | Director, Bendahara, Petugas Unit; explicit unit check | Omits status → `POSTED` | After journal, reduces stock and appends inventory movement | **Coupled: journal + inventory** |
| `submitReturPenjualan` (994) | Director, Bendahara; unit enforced via item/core | Omits status → `POSTED` | After journal, may increase stock and append inventory movement | **Coupled: journal + inventory** |
| `createBatchProduksi` (1056) | Director, Bendahara, Petugas Unit; explicit unit check | No journal | Creates production batch | Operational record |
| `addBiayaBatchProduksi` (1081) | Director, Bendahara, Petugas Unit; unit check from batch | Omits status → `POSTED` | For raw materials, decreases stock **before** journal; after journal appends movement and updates batch cost totals | **Critical ordering risk: pre-journal mutation** |
| `finishBatchProduksi` (1157) | Director, Bendahara, Petugas Unit; unit check from batch | Omits status → `POSTED` | After journal, updates finished-goods stock, movement history and batch completion state | **Coupled: journal + inventory + batch** |
| `submitPerolehanAsetTetap` (1230) | Director, Bendahara | Omits status → `POSTED` for owned assets | Extracomptabel asset can be written without journal; owned asset record is written after journal | **Coupled: journal + asset register** |
| `kapitalisasiKdpKeGedung` (1352) | Director, Bendahara | Omits status → `POSTED` | After journal, changes asset account and construction status | **Coupled: journal + asset register** |
| `runPenyusutanBulanan` (1389) | Director, Bendahara | Explicit `POSTED` | Internal routine creates journals by unit; after journal loop appends depreciation logs and updates accumulated depreciation/book value | **Coupled: journal + asset register/log** |
| `runAmortisasiDeferralBulanan` (1509) | Director, Bendahara | Explicit `POSTED` | Internal routine creates journals then updates deferral schedule balances/month counters | **Coupled: journal + deferral schedule** |
| `runPenyisihanPiutang` (1722) | Director, Bendahara | Explicit `POSTED` | Calculates target using posted GL and creates adjustment journal; no separate subledger write in this function | Journal-only adjustment |
| `runBatchPenyesuaianBulan` (1901) | Director, Bendahara | Director → `POSTED`; Bendahara → `PENDING_APPROVAL` | Calls monthly accrual orchestrator; routines can update asset depreciation logs/values and deferral schedule even when the journal status is pending | **Pending journal + already-mutated supporting records** |
| `submitStokOpnameAtk` (1911) | Director, Bendahara | Omits status → `POSTED` | Adjustment journal only in this endpoint | Journal-only |

## 4. Endpoint inventory — billing and LKD

| Source / endpoint | Allowed roles; unit scope | Journal status behavior | Supporting-table effects / observations | Risk class |
|---|---|---|---|---|
| `savePelanggan` (98) | Director, Bendahara, Petugas Unit; explicit unit check | New-customer fee/deposit journal omits status → `POSTED` | Writes customer record **before** journal; updates customer record on edit | **Partial-write risk** |
| `runBillingBulananBatch` (294) | Director, Bendahara, Petugas Unit; explicit unit check; script lock | Accrual journal omits status → `POSTED` | After journal, appends `tb_tagihan_rutin`, updates customer meter readings and locks tariff versions | **Coupled batch: journal + invoices + meter + tariff** |
| `submitPembayaranPelanggan` (482) | Director, Bendahara, Petugas Unit; unit derived from invoice; script lock and client UUID check | Omits status → `POSTED` | After journal, appends `tb_pembayaran_pelanggan`, updates invoice paid/remaining/status and creates receipt data | **Coupled: journal + payment + receivable** |
| `submitSetoranKolektor` (586) | Director, Bendahara | Omits status → `POSTED` | After journal, changes selected payment records from `DI_KOLEKTOR` to `SUDAH_DISETOR` | **Coupled: journal + collector settlement** |
| `submitPencairanPinjamanLkd` (824) | Director, Bendahara | Omits status → `POSTED` | After journal, creates active loan card in `tb_pinjaman_lkd` | **Coupled: journal + loan register** |
| `submitAngsuranPinjamanLkd` (864) | Director, Bendahara, Petugas Unit | Omits status → `POSTED` | After journal, updates paid principal, outstanding principal and loan status | **Coupled: journal + loan register** |

## 5. Reporting and period close

- `getTrialBalanceAndLedger()` includes journal details only when the corresponding header has `status_posting === 'POSTED'` (`ReportEngine.gs:16-35`).
- `buildLaporanKeuanganLengkapFromSs_()` applies the same posted-header filter (`ReportEngine.gs:488-502`).
- This creates an important control boundary: pending journal details are physically present in the journal detail sheet, but excluded from GL statements through the header filter.
- The inventory above shows why this is insufficient as an end-to-end approval control: inventory, loan, customer, invoice, deferral, asset, and collector records can be changed independently of the GL status.
- Annual close is Director-only. It refuses unresolved journal statuses, validates balance sheet and RK elimination, posts a closing journal, then locks the fiscal-year policy and optionally opens the next year (`ReportEngine.gs:815-907`). This is a multi-step close without a database transaction; failure recovery needs a dedicated close-operation state.

## 6. Material control findings

### F1 — Default-to-posted is unsafe for a maker-checker model
The central default is `POSTED`, while multiple Petugas Unit and Bendahara endpoints omit the status. A UI permission manifest cannot correct this; the server-side endpoint and core posting policy must enforce it.

### F2 — Approval handler changes journal header only
Approval/rejection/return does not commit, reverse, or defer any subledger effect. It only changes the header status and writes logs. It also has no explicit maker-vs-checker identity comparison.

### F3 — Pending journals can coexist with already-applied subledger mutations
The monthly accrual path can create pending journals for Bendahara while depreciation logs/asset book values and deferral schedules are updated. This is a concrete example of the inconsistency risk, not merely a theoretical concern.

### F4 — Side effects occur both before and after journal creation
`addBiayaBatchProduksi` reduces raw-material stock before calling the journal core. Other operations generally write the journal first and then update supporting records. Neither ordering is atomic in Google Sheets.

### F5 — Idempotency is inconsistent
The core deduplicates only when a caller passes `client_uuid`. Several coupled operations do not pass one (including RK transfer, LKD disbursement/repayment, asset acquisition, depreciation/amortization and collector settlement). Some callers have their own duplicate guards, but there is no uniform operation-level idempotency key spanning the journal and all subledger effects.

### F6 — Multi-leg and batch operations need operation-level lifecycle
RK transfer creates two journal legs sequentially. Billing batch and monthly accrual create multiple records/journals and update several tables. A retry after partial failure can produce incomplete or duplicated business state unless the operation itself has a durable state and idempotent step markers.

### F7 — Approval authority is currently narrower than the intended Stage 2 role policy
The current journal decision base role is Director-only. The approved Stage 2 planning policy (Bendahara may review plans created by others, not own plans) does not automatically authorize Bendahara to approve journals. Journal approval must be specified separately, with explicit segregation and thresholds.

## 7. Recommended classification for staged rollout

| Candidate family | Suitable for first pilot? | Reason |
|---|---|---|
| Journal-only manual entry / selected simple cash receipt or expense without deferral | Potentially, after refactoring | Fewer subledger dependencies; still needs evidence, UUID, operation record and maker-checker |
| Supplier payable and settlement | Not yet | Current endpoint is journal-only, but supplier open-item/aging linkage and partial settlement semantics need validation |
| Inventory purchase/sale/return and production | No | Stock quantity, average cost, WIP and movement records are tightly coupled |
| Billing and collector operations | No | Invoice, payment, meter and collector states must transition with journal |
| LKD | No | Loan card/principal balance must transition with journal |
| Asset/depreciation/deferral | No | Register, schedule and accumulated values must transition with journal |
| Internal RK transfer | No | Two journal legs must succeed or fail as one business operation |
| Annual close | No | Multi-step period lock and opening-year operation require resumable close workflow |

**Pilot recommendation:** start with a deliberately narrow, journal-only transaction type after adding an operation envelope and idempotency. Do not simply select an existing endpoint because it currently has fewer table writes: validate its downstream consumers, reporting dependencies, and evidence requirements first.

## 8. Phase A completion checklist and limitations

- [x] Enumerated journal call sites in `AccountingEngine.gs`, `BillingEngine.gs`, and `ReportEngine.gs`.
- [x] Recorded literal endpoint role guards and unit-scope checks for the main transaction entry points.
- [x] Identified supporting-table writes before/after journal creation for the high-risk transaction families.
- [x] Verified the approval handler and posted-only GL report filter.
- [ ] Trace every caller in UI/HTML and confirm whether each endpoint is actually exposed to a user or automation.
- [ ] Trace scheduled triggers and all callers of `runMonthlyAccrualForTenantInternal_`; verify runtime service identity and effective role.
- [ ] Trace subledger read paths, reconciliation logic and reversal behavior for every transaction family.
- [ ] Run Apps Script runtime tests and failure-injection tests; this document is a static source review, not runtime proof.

This inventory covers the observed journal call sites in the reviewed engines. It does not certify the correctness of every business rule, prove that all UI callers were enumerated, or establish runtime behavior of Apps Script triggers.


## 9. UI callers and scheduled automation — second-pass trace

### UI-to-server invocation pattern

- Browser modules call server functions through the generic `callServer(fnName, ...args)` wrapper in `AppCore.js.html:243-266`. The wrapper dispatches dynamically to `google.script.run[fnName]`; therefore searching only for literal `google.script.run.someEndpoint()` misses the actual UI call graph.
- Offline-capable transaction forms may use `submitWithOfflineQueue_()` and generate a `client_uuid`. This is not universal across transaction endpoints. Example: `AppTxDagang.js.html` calls `submitWithOfflineQueue_('submitPembelianStok', ...)`; the backend endpoint then updates stock and movement records after the journal.
- `AppBillingOps.js.html` calls `runBatchPenyesuaianBulan` directly from the accrual UI. The UI confirms the user action and shows completion/error feedback; server-side role guard remains authoritative.
- The dynamic dispatcher means endpoint reachability should be validated by enumerating every `callServer('...')` and `submitWithOfflineQueue_('...')` string across all included HTML modules, then matching each to a server function and guard. A complete UI call-graph enumeration is not yet certified in this pass.

### Scheduled monthly accrual

Source: `Setup.gs:891-1005`, `AccountingEngine.gs:1856-1900`.

| Control | Current implementation |
|---|---|
| Trigger installation | BPKP_DEV-only wrapper `installMaintenanceTriggers_Admin`; installs monthly trigger on day 1 at 01:00 and weekly backup on Sunday at 02:00 |
| Target population | Active tenant rows in Master DB registry with non-empty tenant spreadsheet ID |
| Period | Previous month, using Asia/Jakarta date formatting |
| Queue/resume | Script Properties key `ACCRUAL_QUEUE_STATE`; processes tenant queue within configured time budget; creates one-time continuation trigger after 60 seconds if needed |
| Default journal status | `AUTO_POST_CRON_ACCRUAL=TRUE` in Script Properties forces `POSTED`; otherwise `APP_CONFIG.CRON_ACCRUAL_STATUS_POSTING`, default `PENDING_APPROVAL` |
| Internal session | Orchestrator constructs synthetic `SYSTEM-CRON` session with username `system_cron`, role `DIREKTUR`, unit access `ALL` |
| Business effects | Monthly depreciation, amortization and automatic receivable allowance routines are run for each tenant |

**Critical consequence:** cron default is pending, but the accrual routines still append depreciation logs/update asset book values and update deferral schedules after creating pending journals. The GL excludes those pending journals. Thus the system can hold operational balances reflecting the accrual while financial reports omit the corresponding journal. Setting `AUTO_POST_CRON_ACCRUAL=TRUE` changes this to immediate posting, but it is a broad bypass switch and should not be treated as an approval control.

The synthetic cron identity is marked as `DIREKTUR` for internal processing, not an authenticated human approver. Audit/reporting should distinguish the system actor and automation source from a human Director approval. The current `source_tag: 'SYSTEM_CRON'` is passed into the monthly orchestrator options, but the reviewed journal header schema does not persist a dedicated source/operation field through `postJournalCore_`.

### Additional verification still required

- Enumerate every dynamic `callServer('endpointName')` and `submitWithOfflineQueue_('endpointName')` across all app modules, including modules loaded by `Index.html`.
- Trace actual Apps Script trigger installation state in the deployed project; source code alone does not prove that a trigger is installed or which Google account owns it.
- Confirm Script Properties values `AUTO_POST_CRON_ACCRUAL` and `ACCRUAL_QUEUE_STATE` in a controlled environment. Do not expose or change production properties during this review.
- Confirm whether UI forms expose direct posting actions to Bendahara/Petugas Unit and whether any hidden or legacy form still invokes the same endpoints.


## 10. UI exposure and offline-retry cross-check

The included browser modules use a generic dynamic dispatcher, so the endpoint strings were enumerated from `callServer('...')` and `submitWithOfflineQueue_('...')` across the app modules. Transaction-related UI exposure observed:

| UI module | Exposed transaction calls |
|---|---|
| `AppTxDagang.js.html` | `submitWizardSaldoAwal`, `submitJurnalUmum`, `submitPenerimaanKas`, `submitPengeluaranBeban`, `submitTagihanUtang`, `submitPelunasanUtang`, `submitPindahKasBank`, `submitTransferInternalRK`, `submitTransaksiKeagenan`, `submitPembelianStok`, `submitPenjualanDagang`, `submitReturPenjualan`, `saveItemPersediaan` |
| `AppBillingOps.js.html` | `savePelanggan`, `runBillingBulananBatch`, `submitPembayaranPelanggan`, `submitSetoranKolektor`, `createBatchProduksi`, `addBiayaBatchProduksi`, `finishBatchProduksi`, `submitPencairanPinjamanLkd`, `submitAngsuranPinjamanLkd`, `submitPerolehanAsetTetap`, `kapitalisasiKdpKeGedung`, `approvePendingJournal`, `createJurnalKoreksi`, `runPenyusutanBulanan`, `runAmortisasiDeferralBulanan`, `runPenyisihanPiutang`, `submitStokOpnameAtk`, `runBatchPenyesuaianBulan`, `runTutupBukuTahunan` |
| `AppReportsProf.js.html` | Read/report and profile-maintenance calls; no additional journal-posting endpoint identified |
| `AppSuperAdmin.js.html` | Master migration, authorization policy, tenant/user administration and trigger installation; not a tenant journal-entry form |

This is a source-string cross-check, not proof that all runtime routes or legacy deployments use only these modules.

### Offline UUID mismatch — confirmed issue

The LKD installment UI sends `client_uuid: genClientUuid()` through `submitWithOfflineQueue_()` (`AppBillingOps.js.html`, around line 706), but `submitAngsuranPinjamanLkd()` does not pass `payload.client_uuid` into `postJournalCore_()` (`BillingEngine.gs:864-903`). Therefore the core journal duplicate guard does not protect this operation. A retry/replay can create a second journal and increment the loan's paid-principal fields again unless another control blocks it; no operation-level duplicate lookup is present in the endpoint.

A similar mismatch exists for internal RK transfer: the UI offline queue can carry a client UUID, but `submitTransferInternalRK()` does not forward it to either journal leg. It also creates the two legs sequentially. This must be corrected within an operation-level idempotency design, not by independently adding the same UUID to both journal legs without defining how a partial first/second leg is recovered.

Other offline-enabled endpoints should be checked individually for UUID forwarding and for whether duplicate-ignored journal results suppress *all* subsequent subledger writes. Presence of a UUID in a browser payload alone is not sufficient.

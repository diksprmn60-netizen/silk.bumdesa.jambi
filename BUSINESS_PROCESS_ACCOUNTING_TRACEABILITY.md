# SILK BUMDesa — End-to-End Business Process & Accounting Traceability

Status: code-based review / working paper  
Branch: `feature/ui-redesign-v3`  
Scope: tenant roles, transaction entry, subledgers, journal generation/posting, financial statements, and control exceptions.  
Boundary: documentation only; no application code, production spreadsheet, or deployment changed by this review.

## 1. Executive conclusion

The current application uses a central double-entry journal engine. Operational endpoints generally call `postJournalCore_()`, which validates date/period, unit scope, COA detail accounts, debit/credit exclusivity, journal balance, selected control-account rules, and duplicate `client_uuid`. It writes journal header/detail records. The reporting engine reads journal details only when the matching journal header is `POSTED`.

This is a strong central design pattern, but it does **not** mean every operational transaction passes through maker-checker approval. `postJournalCore_()` defaults `status_posting` to `POSTED`; only endpoints that explicitly pass `PENDING_APPROVAL` create pending journals. Several Petugas Unit and Bendahara endpoints omit the status and can therefore post immediately. The default approval role for pending journals is Direktur, subject to the active BPKP_Dev-managed policy.

The UI Permission Manifest is not an authorization boundary. It controls visibility and communicates permissions; server endpoint `requireAuth_()`, unit-scope checks, and active authority policy are the actual enforcement points.

## 2. Role and responsibility matrix

The following distinguishes system governance roles from tenant operational roles. Actual effective permissions may differ because BPKP_Dev can change active role policies in the Master DB. Every endpoint must still be tested against the active policy.

| Role | Main data/actions | Accounting consequence | Control boundary |
|---|---|---|---|
| BPKP_Dev | Configure versioned authority policy; inspect permitted tenant controls; simulate a tenant role where supported | No routine tenant transaction should be created merely by virtue of platform governance | Sole top-level policy authority; policy changes must be versioned/audited; tenant actions use effective simulated role |
| Super Admin | Create/manage user identities as defined by platform administration | No inherent journal creation/posting authority | User administration is not financial approval |
| Direktur | General journal, journal decisions, corrections, opening balances, supplier payables, RK transfer, billing/tariffs, assets, monthly adjustments, annual close, profile/policy/unit administration | Can create journals; default role for approve/reject/return; annual closing | Separate maker and approver where possible; approval must not be self-approval |
| Bendahara | Cash receipt/expense, journals, payables, inventory purchase/sales, billing payments, collector settlement, LKD, assets, accruals | Creates many operational journals; selected flows pending only when endpoint explicitly requests it | Do not infer approval from page access; monitor journals created and posted by same actor |
| Sekretaris | HR/management, profile, partnership, publication and compliance documents; read reports | Normally no routine journal generation in the reviewed accounting/billing endpoints | Read/write scope is administrative; no implied finance posting |
| Pengawas | Read financial reports, audit trail, close checklist and operational monitoring | No routine write/post in reviewed transaction endpoints | Independent read-only oversight; must not edit source transactions |
| Penasihat | Read reports, audit trail and selected governance/compliance information | No routine write/post in reviewed transaction endpoints | Advisory/oversight, not transaction processing |
| Petugas Unit | Unit-scoped customer, cash, sales, inventory, production, billing/payment and LKD installment activities | Several endpoints call journal core with default POSTED; not universally routed to checker | Enforce unit scope server-side; posting policy needs redesign for maker-checker |

### Role caveats
- `UI_PERMISSION_MANIFEST.md` lists 14 pages and 33 action keys. It explicitly states that the manifest is a presentation contract, not authorization.
- BPKP_Dev is not a normal tenant role. Its tenant-context actions are evaluated using the effective/simulated role.
- The manifest notes that PETUGAS_UNIT bootstrap and evidence access are unit-scoped, but the live sandbox acceptance tests have not yet been run.
- Super Admin is a platform identity-administration role; do not confuse it with the tenant role DIREKTUR.

## 3. Transaction-to-journal matrix

All journal rows ultimately land in `tb_jurnal_header` and `tb_jurnal_detail`. Supporting tables are subledgers/master records. Account names below are semantic account descriptions; exact COA codes are resolved from `COA_KEYS` and tenant COA.

| Process / endpoint | Input and supporting tables | Journal pattern | Supporting ledger / report impact |
|---|---|---|---|
| Opening balance — `submitWizardSaldoAwal` | Opening date, unit, account lines, amounts | Debit/credit per opening balances; retained earnings balancing line where applicable; Direktur = POSTED, Bendahara = PENDING_APPROVAL | Journal GL; opening balances feed Balance Sheet and opening cash bridge |
| General journal — `submitJurnalUmum` | Date, unit, account lines, counterparty, memo, evidence | User-defined balanced debit/credit; control accounts restricted unless allowed | GL, TB, financial statements |
| Journal correction — `createJurnalKoreksi` | Posted source journal, correction reason/date | Reversal/correction journal referencing original; not hard delete | GL and statements include both original and correction, netting correctly |
| Cash receipt — `submitPenerimaanKas` | Date, unit, amount, cash/bank account, source account, counterparty, memo, evidence; optional prepaid-benefit period | Dr Cash/Bank; Cr income/source account, or Cr deferred income for multi-month prepaid receipt | `tb_jadwal_deferral` for deferred income; GL, P&L, BS, CF |
| Cash expense — `submitPengeluaranBeban` | Date, unit, amount, cash/bank, expense or prepaid account, procurement method, memo, evidence | Dr Expense, or Dr prepaid asset; Cr Cash/Bank | `tb_jadwal_deferral` for multi-month prepaid; GL, P&L/BS, CF |
| Supplier accrual — `submitTagihanUtang` | Date, unit, amount, expense/asset account, payable account, counterparty, evidence | Dr Expense/Asset; Cr Trade Payable | GL, payable subledger (mitra dimension), BS and P&L as relevant |
| Supplier settlement — `submitPelunasanUtang` | Original journal reference, amount, payable, cash/bank, counterparty, evidence | Dr Trade Payable; Cr Cash/Bank | GL and payable reconciliation; CF |
| Cash/bank transfer — `submitPindahKasBank` | Date, unit, source/destination cash-bank accounts, amount, memo, evidence | Dr destination cash/bank; Cr source cash/bank | GL and cash/bank reconciliation; not revenue/expense |
| Internal centre-unit transfer — `submitTransferInternalRK` | Unit, direction, amount, cash accounts, transfer context | Paired entries across unit and centre using RK accounts and cash/bank | Centre/unit GL; consolidation RK elimination. Two writes are not an ACID transaction |
| Agency transaction — `submitTransaksiKeagenan` | Date, unit, gross received, principal/deposit payable, commission fee, cash | Dr Cash; Cr deposit/agency payable and commission income | GL, agency payable, P&L, BS and CF |
| Item master — `saveItemPersediaan` | Item, unit, type, unit of measure, opening/average cost and stock attributes | Master update only; not necessarily a journal | `tb_item_persediaan`; stock control master |
| Inventory purchase — `submitPembelianStok` | Supplier, item, quantity, price, freight/discount and settlement account | Dr Inventory; Cr Cash/Bank or Payable | Update `tb_item_persediaan`; append `tb_mutasi_persediaan`; GL, BS, payable/cash |
| Merchandise sale — `submitPenjualanDagang` | Item, quantity, selling price, discount, cash received, receivable/customer, date | Revenue leg: Dr Cash/Receivable and sales discount; Cr Sales. Cost leg: Dr COGS; Cr Inventory | Update stock and append stock mutation; P&L revenue/COGS; BS cash/receivable/inventory; CF classified cash lines |
| Sales return — `submitReturPenjualan` | Item, quantity, return value, refund/receivable choice, resale condition, reason | Dr Sales Return; Cr Cash/Receivable. If resalable: Dr Inventory; Cr COGS | Stock mutation and inventory update; contra-revenue, COGS and BS |
| Production batch — `createBatchProduksi` | Batch, finished item, planned quantity, schedule | Batch record only; no journal at creation | `tb_batch_produksi` |
| Production cost — `addBiayaBatchProduksi` | Batch, raw material/expense, quantity/value and item | Dr WIP; Cr raw material inventory or relevant cost account | Stock mutation and batch cost; WIP subledger and BS |
| Finish production — `finishBatchProduksi` | Batch, finished quantity and cost allocation | Dr Finished Goods Inventory; Cr WIP | Finished goods stock and mutation; BS; subsequent sale posts COGS |
| Asset acquisition — `submitPerolehanAsetTetap` | Asset details, acquisition date/cost, ownership, unit, useful life, counterparty, evidence | Dr fixed asset/KDP/intangible as applicable; Cr cash/bank/payable | `tb_aset_tetap`; BS; cash flow investing classification |
| KDP capitalization — `kapitalisasiKdpKeGedung` | KDP asset, ready-for-use date, BAST reference | Dr Building; Cr Construction in Progress | Asset master update; BS; depreciation eligibility |
| Depreciation — `runPenyusutanBulanan` | Period and active asset register | Dr Depreciation Expense; Cr Accumulated Depreciation | `tb_log_penyusutan`; P&L and contra-asset BS; non-cash CF adjustment |
| Deferral amortization — `runAmortisasiDeferralBulanan` | Active deferred schedules and month | Prepaid expense: Dr Expense; Cr Prepaid Asset. Deferred income: Dr Deferred Income Liability; Cr Income | `tb_jadwal_deferral`; P&L and BS |
| Customer/tariff master — `savePelanggan`, `saveGolonganTarif` | Customer identity, service/unit, tariff, installation fee/deposit | Customer creation can also create a journal for cash, installation income and refundable deposit | `tb_pelanggan`, `tb_golongan_tarif`; journal if initial cash is received |
| Monthly billing — `runBillingBulananBatch` | Meter readings/period, tariff version, customer and service | Dr Customer Receivable; Cr Service Revenue | `tb_tagihan_rutin`; customer AR subledger, GL, P&L, BS |
| Customer payment — `submitPembayaranPelanggan` | Invoice, principal, penalty, payment method, bank/cash, receipt evidence | Dr cash/collector/bank; Cr customer receivable for principal; Cr penalty income | `tb_pembayaran_pelanggan`; update invoice paid/balance status; GL, BS, CF |
| Collector settlement — `submitSetoranKolektor` | Selected unremitted receipts, settlement date and destination cash/bank | Dr destination cash/bank; Cr Collector Cash | Update payment settlement status and settlement journal reference; internal cash transfer, not second revenue |
| LKD disbursement — `submitPencairanPinjamanLkd` | Borrower/group, loan type, principal, tenor, rate, cash account | Dr Loan Receivable; Cr Cash/Bank | `tb_pinjaman_lkd`; BS and CF |
| LKD installment — `submitAngsuranPinjamanLkd` | Loan, principal, service/interest, penalty, payment date | Dr Cash; Cr Loan Receivable (principal), Service Income, Penalty Income | Update loan card and aging; BS, P&L, CF |
| Receivable allowance — `runPenyisihanPiutang` / monthly batch | Aging buckets, policy rates, unit, allowance account | Increase: Dr Impairment Expense; Cr Allowance. Decrease: reverse entry | GL, P&L and net receivable in BS |
| ATK stock opname — `submitStokOpnameAtk` | Date, unit, physical remaining value | Dr Supplies/Inventory; Cr ATK Expense (per current endpoint implementation) | GL and BS/P&L; inspect whether this direction is correct for the operational event |
| Annual close — `runTutupBukuTahunan` | Year, pending-journal check, closing date and policy | Closing journal transfers nominal account balances to retained earnings | Close journal; locks prior year and creates next-year policy row; financial statements by year |

### Posting status rule
- `postJournalCore_()` default: `POSTED`.
- A journal is included in GL/TB/financial statements only if its header is `POSTED`.
- Opening balance: explicit role-based status (Direktur POSTED, Bendahara PENDING_APPROVAL).
- Monthly batch adjustment: Bendahara requests PENDING_APPROVAL; Direktur requests POSTED.
- Depreciation and deferral public endpoints currently request POSTED for both Direktur and Bendahara.
- Do not assume all endpoints are pending just because the manifest includes a separate `transaction.approve` action.

## 4. Journal-to-financial-statement matrix

Reporting source: `ReportEngine.gs`. The full statement builder filters headers to `POSTED`, then aggregates matching journal detail rows by period and unit.

| Report | Current calculation basis | Principal account families / dimensions |
|---|---|---|
| General Ledger | Posted detail rows by account, unit and date; running debit/credit balance | All posted COA detail lines |
| Trial Balance | Aggregated debit/credit and normal balance from posted journals | All posted COA detail lines |
| Income Statement | Period movement in nominal accounts; excludes closing journals | Revenue service/trade/finished goods; COGS; admin/operating/marketing expenses; other income/expense; tax; profit sharing |
| Statement of Changes in Equity | Opening capital, capital movements, retained earnings movements, current period earnings and profit sharing | Village capital, community capital, retained earnings, donations |
| Balance Sheet | Closing balances in assets, liabilities and equity; RK presentation differs for unit vs consolidation | Cash/equivalents, receivables/allowance, inventory, prepaid, investments, fixed/intangible assets, payables/debt, equity and RK |
| Cash Flow Statement | Direct method from `kode_arus_kas` plus indirect bridge from profit and working-capital movements | Operating, investing and financing tags; depreciation/allowance and working-capital changes |
| Consolidation RK summary | Centre and unit reciprocal RK balances and elimination difference | RK Pusat and RK Unit account prefixes |
| CaLK draft | Profile, accounting policy, KDP and extra-comptable asset information | `tb_profil_bumdes`, `tb_kebijakan_bumdes`, `tb_aset_tetap` |

### Report logic observations
1. The report engine builds its header map from `status_posting === POSTED`; pending, returned and rejected journals are excluded.
2. `aggregateReportBalances_()` treats opening balance / pre-period transactions separately for opening balances, and excludes closing journals from nominal account period movements.
3. Cash flow direct method depends on valid `kode_arus_kas` line tags. Cash/bank account selection alone is not sufficient to classify the cash flow line.
4. Internal cash transfers and centre-unit RK must be excluded/eliminated to avoid inflating cash flow or consolidated balances.
5. Unit report and consolidated report are not interchangeable: the code suppresses reciprocal RK presentation in consolidated balance sheet and reports an elimination difference separately.
6. The code returns a draft CaLK, not evidence that disclosures have been reviewed/approved.

## 5. User-to-process / action map

| Process group | Direktur | Bendahara | Petugas Unit | Sekretaris | Pengawas / Penasihat |
|---|---|---|---|---|---|
| Cash receipt/expense and cash transfer | Create | Create | Create within unit scope | No reviewed write endpoint | Read/report only |
| Supplier payable/accrual/settlement | Create | Create | No default endpoint permission | No | Read/report |
| General journal / correction | Create | Create | No default endpoint permission | No | Read/report |
| Journal approve/reject/return | Default decision role | Not default | No | No | No |
| Opening balances | Create; direct post | Create; pending approval | No | No | Read |
| Inventory item/purchase/sales | Create | Create | Create within unit scope | No | Read |
| Sales return | Create | Create | No | No | Read |
| Production batch/cost/finish | Create | Create | Create within unit scope | No | Read |
| Billing customer/tariff | Create | Create | Customer and billing/payment functions within scope; tariff maintenance is restricted | No | Read |
| Collector settlement | Create | Create | No | No | Read |
| LKD disbursement | Create | Create | No | No | Read |
| LKD installment | Create | Create | Create within unit scope | No | Read |
| Asset acquisition/KDP/adjustments | Create | Create | No default endpoint permission | No | Read |
| Monthly accrual/allowance | Create | Create | No | No | Read/checklist |
| Annual close | Create (endpoint restricted to Direktur) | No | No | No | Read/checklist |
| HR/profile/compliance/publication | Selected profile/governance writes | Selected identity/policy/unit writes | Restricted; no management/HR bootstrap list | HR/compliance/publication writes | Read/oversight |
| Audit trail | Read | Not in base audit-trail role list | No | No | Read |

This is a default endpoint-based summary. The active BPKP_Dev policy can alter role sets; confirm with sandbox role tests. Page visibility is not proof of permission for every action.

## 6. Control findings and risk register

| ID | Finding / evidence | Risk | Priority | Recommended control |
|---|---|---|---|---|
| F-01 | Core journal status defaults to POSTED; multiple operational endpoints omit explicit status | Petugas/Bendahara transaction may enter GL and reports without independent review | Critical | Change to explicit posting policy by transaction type and role; safe default should be PENDING_APPROVAL for maker roles |
| F-02 | Public depreciation and deferral endpoints allow both Direktur and Bendahara and explicitly post | Same actor may prepare and post adjustment; bypasses maker-checker | High | Separate prepare/approve/post endpoints or force pending for Bendahara; batch policy consistency |
| F-03 | Annual close endpoint is Direktur-only and rejects pending journals, but close execution itself posts closing journal | No independent reviewer for material year-end close | High | Require documented close checklist and second-person review/approval evidence before close |
| F-04 | Multi-table writes occur around journal creation (stock, customer payments, loan cards, asset/depreciation logs) | Partial write can leave GL and subledger out of sync | Critical | Introduce operation ID/state machine, idempotent recovery, reconciliation queue and compensating workflow |
| F-05 | Centre-unit transfer creates paired journals through separate calls | First journal may succeed while second fails; RK mismatch | High | Persist transfer header with PENDING/COMPLETE/FAILED, idempotent paired journal creation and repair tool |
| F-06 | Cash flow direct method depends on `kode_arus_kas`; tags may be absent or incorrect | Cash-flow statement may not reconcile to cash/bank movement | High | Require cash-flow tags for eligible lines; exception report for untagged cash movements; automated reconciliation |
| F-07 | Billing batch creates receivable/revenue and then updates customer/invoice records | Journal and billing subledger can diverge on write failure | High | Atomic-like staged posting/recovery and monthly AR-to-GL reconciliation |
| F-08 | Collector receipt and settlement are separate events; settlement updates payment rows after journal | Unremitted collections or duplicate settlement may be misstated | High | Enforce unique settlement membership and reconcile collector cash subledger to GL |
| F-09 | Inventory/production processes update stock and journal in multiple writes | Stock quantity/value can diverge from inventory GL/WIP | Critical | Daily quantity/value-to-GL reconciliation; idempotent movement IDs; prevent duplicate batch cost |
| F-10 | ATK stock opname endpoint journals Dr Supplies/Inventory, Cr ATK Expense | Direction may be appropriate for a restoration of unused supplies but not necessarily for every stocktake variance | Medium | Confirm intended business event; distinguish positive count, shortage, damage and consumption |
| F-11 | The manifest notes PETUGAS_UNIT gets tenant-wide active partner identifiers because partner schema lacks unit key | Unnecessary cross-unit counterparty visibility | Medium | Add unit relationship or minimize selector fields and apply purpose limitation |
| F-12 | Existing tenant audit trail is summary-level in uploaded snapshot; this is not enough to prove complete state transition evidence | Weak non-repudiation and investigation capability | High | Log actor ID, effective role, action, object/version, before/after, timestamp, correlation ID, source endpoint and reason |
| F-13 | Reports use POSTED journal records, not independent subledger balances | A subledger update failure can be invisible in financial statements | High | Make GL-subledger reconciliation mandatory before close |
| F-14 | Corrections use reversal rather than hard delete; still require evidence, reason, source reference and approval | Misuse of correction flow could obscure original error | Medium | Require reason, attachment, original journal reference, independent approval and audit trail |

## 7. Required reconciliation controls

At minimum, implement and test these control totals:

| Reconciliation | Compare | Expected result |
|---|---|---|
| Cash/bank | Cash and bank GL vs bank statements and physical cash count | Explained differences only |
| Trade receivables | GL receivable control accounts vs customer/mitra subledger | Exact agreement by unit and period |
| Billing receivables | PAM/WiFi control account vs open invoice balance and customer payment register | Exact agreement, including unapplied/collector amounts |
| LKD | Loan receivable GL vs loan card principal outstanding | Exact agreement by borrower, type and unit |
| Inventory | Inventory GL vs quantity × cost subledger, by item/unit | Exact agreement or approved variance |
| WIP/finished goods | WIP and finished goods GL vs open/finished production batches | Exact agreement |
| Fixed assets | Asset cost/accumulated depreciation GL vs asset register and depreciation log | Exact agreement |
| Payables | Trade payable GL vs supplier/mitra subledger and unpaid invoice register | Exact agreement |
| Collector cash | Collector cash GL vs receipts marked DI_KOLEKTOR not yet remitted | Exact agreement |
| Centre/unit RK | Reciprocal RK balances at centre and units | Elimination difference zero or documented |
| Cash flow | Opening cash + net cash flows vs closing cash and equivalents | Reconciles exactly; exceptions investigated |
| Trial balance | Total debit vs total credit | Equal |

## 8. Implementation recommendations

### Phase 1 — Control design (before code change)
1. Approve posting matrix by transaction type, role and monetary/materiality threshold.
2. Define maker-checker restrictions, including prohibition on self-approval.
3. Define which transaction classes may use controlled auto-posting and compensating review.
4. Define evidence requirements and mandatory references for all financially material transactions.

### Phase 2 — Server enforcement
1. Remove implicit reliance on `postJournalCore_()` default status. Require callers to pass an explicit status or a posting policy object.
2. Make the default fail closed (pending or reject) for maker roles.
3. Make approval decision validate maker != approver and preserve decision reason/evidence.
4. Apply unit-scope checks to every subledger read/write and every journal line.
5. Add idempotent operation IDs for multi-table business operations.
6. Add paired-transfer state machine for centre-unit transfers.

### Phase 3 — Reconciliation and reporting
1. Add exception dashboard for unposted journals, stale pending approvals, rejected/returned items, missing evidence, and late postings.
2. Add subledger-to-GL reconciliation reports listed in Section 7.
3. Add cash-flow tag completeness and cash reconciliation checks.
4. Add period-close hard stops for unresolved reconciliation exceptions.

### Phase 4 — Sandbox acceptance
- Test every tenant role, including direct endpoint invocation with hidden UI controls.
- Test one-unit, multi-unit and ALL scope, including inactive and unauthorized units.
- Test duplicate request/retry and partial-write failure injection.
- Test maker cannot approve own journal; approver cannot edit the source transaction after submission without versioning.
- Test journal state transitions and verify only POSTED journals enter GL/statements.
- Test all 12 reconciliations in Section 7.
- Test year close and opening next year with retained earnings and opening balances.
- No production execution until sandbox acceptance evidence is reviewed.

## 9. Known limitations of this review

- This is a static code trace of the listed branch and selected transaction/report engines, not a complete endpoint-by-endpoint security audit of the entire repository.
- UI_PERMISSION_MANIFEST itself states remaining CRUD/export/delete/cancel actions still need endpoint mapping.
- No live Apps Script runtime or provisioned sandbox was available for this review; browser/runtime behavior and active Master DB policies are unverified.
- The uploaded Master/tenant workbooks are snapshots, not proof of current live tenant state.
- COA mapping by account code and actual tenant COA semantics must be validated in sandbox before changing posting rules.
- The report engine implementation should be tested with synthetic fixtures for every COA family, cash-flow tag, correction, pre-period balance, closing journal, unit consolidation and elimination.
- No code changes, migration, merge or deployment were made as part of this document.

## 10. Source files reviewed

- `UI_PERMISSION_MANIFEST.md` — role/page/action defaults and known gaps.
- `AuthorizationEngine.gs` — BPKP_Dev-controlled policy and role-set definitions.
- `AccountingEngine.gs` — central journal engine, transaction endpoints, production, assets, accruals, allowance and ATK adjustment.
- `BillingEngine.gs` — tariffs, customers, billing, payment, collector settlement and LKD.
- `ReportEngine.gs` — GL/TB, five statements, RK consolidation, CaLK, close checklist, annual close and reconciliation summary.
- `SCHEMA_FORENSIC_REVIEW_2026-12-02.md` — uploaded workbook snapshot review.


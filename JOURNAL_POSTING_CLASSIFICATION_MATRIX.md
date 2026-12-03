# JOURNAL POSTING CLASSIFICATION MATRIX

**Project:** SILK BUMDesa  
**Branch:** `feature/ui-redesign-v3`  
**Status:** Policy decision baseline for technical implementation  
**Change boundary:** Documentation only. No application code, workbook, tenant data, migration, merge, or deployment changed.

## 1. Purpose and terminology

This matrix classifies transaction families by their target journal outcome. It is a policy baseline for the central posting-policy engine and the staged operation lifecycle.

- **DIRECT** — the transaction may become `POSTED` immediately after server-side validation. It is not exempt from audit logging, authorization, idempotency, reconciliation, or limits.
- **APPROVAL** — the transaction must remain non-posted until an independent authorized approver accepts it. A maker must not approve their own operation.
- **RULE_BASED** — the result is decided by versioned policy rules (amount, budget, source match, exception flags, role, unit, period, and evidence). A failed or missing rule must fail closed to `PENDING_APPROVAL`, not default to `POSTED`.
- **NOT A JOURNAL** — a master-data or operational preparation action that does not itself create a financial posting.

A direct-post classification does not mean that every user or every instance is allowed to post directly. Role, unit scope, period, budget, source-document matching, amount limits, and transaction status remain mandatory controls.

## 2. Target classification matrix

| Transaction / endpoint family | Target class | Default outcome | Direct-post conditions / approval triggers |
|---|---|---|---|
| Routine cash receipt (`submitPenerimaanKas`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only for identified source, valid receipt evidence, correct unit/cash account, no advance-revenue/deferral treatment, no duplicate, and within configured limits. Unidentified receipt, advance, correction, unusual amount, or mismatch → approval. |
| Routine operating expense (`submitPengeluaranBeban`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only if budget line exists, expense category is permitted, evidence is complete, amount is within role/transaction limit, and no prepaid/intangible/deferral treatment. Out-of-budget, split transaction, related party, missing evidence, or deferral → approval. |
| Customer payment matched to an issued invoice (`submitPembayaranPelanggan`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only for an active invoice, exact or permitted partial amount, valid payment channel/reference, no duplicate receipt, and matching customer/unit. Unapplied cash, overpayment, waiver, write-off, refund, or mismatch → approval. |
| LKD routine installment (`submitAngsuranPinjamanLkd`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only against an active approved loan and valid installment schedule; principal/interest split must reconcile; payment reference must be unique. Rescheduling, penalty waiver, restructuring, early settlement outside policy, or discrepancy → approval. |
| Inventory sale (`submitPenjualanDagang`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only if stock is sufficient, price/discount is within approved range, cost calculation is valid, and the item/unit is active. Negative stock, below-floor price, manual cost override, stock discrepancy, or unusual margin → approval. |
| Inventory purchase (`submitPembelianStok`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only against approved budget/procurement authority, verified receipt of goods, valid supplier/document, quantity and price checks, and configured limits. No budget, no goods receipt, related-party supplier, price variance, or split purchase → approval. |
| Cash-to-bank / bank-to-cash transfer (`submitPindahKasBank`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only between verified accounts owned by the same BUM Desa, with equal debit/credit amount, valid transfer reference, and no third-party beneficiary. New account, mismatch, cash withdrawal exception, or unusual amount → approval. |
| Standard agency transaction (`submitTransaksiKeagenan`) | RULE_BASED | DIRECT when clean; otherwise PENDING_APPROVAL | Direct only using configured tariff/commission, supported cash/deposit evidence, and valid settlement calculation. Rate override, shortage, disputed deposit, or unusual fee → approval. |
| Automated recurring billing batch (`runBillingBulananBatch`) | RULE_BASED | DIRECT only under system allowlist | Must use approved tariff version, locked billing period, deterministic batch ID, idempotent customer/invoice generation, exception report, and reconciliation. Manual rerun with changed source data, tariff override, or material exception → approval. |
| Depreciation batch (`runPenyusutanBulanan`) | RULE_BASED | DIRECT only under system allowlist | Direct only for approved asset register, valid useful life/method, open period, deterministic batch ID, no manual override, and reconciliation. New asset, disposal, impairment, useful-life change, or calculation exception → approval. |
| Deferral amortization batch (`runAmortisasiDeferralBulanan`) | RULE_BASED | DIRECT only under system allowlist | Direct only from approved deferral schedule, valid period, deterministic batch ID, and reconciled remaining balance. Schedule change, early write-off, or exception → approval. |
| Manual general journal (`submitJurnalUmum`) | APPROVAL | PENDING_APPROVAL | Always independent approval; no self-approval. Exception only for explicitly enumerated, narrowly scoped system-generated templates—not unrestricted manual journals. |
| Correction / reversal journal (`createJurnalKoreksi`) | APPROVAL | PENDING_APPROVAL | Must reference original journal, explain reason, attach evidence, preserve original record, and use linked reversal/correction. No silent edit or deletion of posted history. |
| Opening balance / opening journal (`submitWizardSaldoAwal`) | APPROVAL | PENDING_APPROVAL | Requires opening-balance evidence, subledger reconciliation, period-boundary validation, and independent approval. |
| Supplier payable recognition (`submitTagihanUtang`) | APPROVAL | PENDING_APPROVAL | Requires invoice/contract/receipt evidence and procurement/budget match. Duplicate invoice and supplier identity checks mandatory. |
| Supplier payable settlement (`submitPelunasanUtang`) | RULE_BASED | PENDING_APPROVAL until matching controls exist | May become DIRECT only for an approved payable, verified beneficiary account, exact outstanding balance or permitted installment, dual source-document match, and within payment authority. New beneficiary, changed bank account, partial/early settlement, or mismatch → approval. |
| Internal centre-unit RK transfer (`submitTransferInternalRK`) | APPROVAL | PENDING_APPROVAL | Two journal legs must be one recoverable operation. Require independent approval, both-leg completion, equal amounts, reciprocal references, and elimination/reconciliation checks. |
| Sales return (`submitReturPenjualan`) | APPROVAL | PENDING_APPROVAL | Must reference original sale, confirm goods condition/return receipt, recompute stock and cost, and validate refund/credit. No unreferenced return. |
| Production input / WIP cost (`addBiayaBatchProduksi`) | RULE_BASED | PENDING_APPROVAL until staged lifecycle exists | After operation lifecycle is implemented, standard approved BOM/recipe consumption within variance limits may be direct. Manual material issue, variance, abnormal waste, or cost override → approval. |
| Production completion (`finishBatchProduksi`) | RULE_BASED | PENDING_APPROVAL until staged lifecycle exists | May become direct for a validated batch with reconciled input/output/yield and approved costing. Yield variance, missing input, rework, or manual output adjustment → approval. |
| Fixed-asset acquisition (`submitPerolehanAsetTetap`) | APPROVAL | PENDING_APPROVAL | Requires procurement approval, receipt/ownership evidence, capitalization threshold, asset classification, useful life, and register creation. |
| KDP capitalization to building (`kapitalisasiKdpKeGedung`) | APPROVAL | PENDING_APPROVAL | Requires project completion/ready-for-use evidence, reconciled KDP balance, capitalization review, and updated asset register. |
| Inventory / ATK stock-opname adjustment (`submitStokOpnameAtk`) | APPROVAL | PENDING_APPROVAL | Requires signed count sheet, independent count/recount for variance, reason code, valuation check, and approval. |
| Collector settlement (`submitSetoranKolektor`) | RULE_BASED | PENDING_APPROVAL until deposit matching is implemented | May become DIRECT only when each collection is matched to bank/cash receipt, collector custody total reconciles, shortage/overage is zero or within approved tolerance, and settlement is idempotent. Any shortage/overage or disputed item → approval. |
| LKD loan disbursement (`submitPencairanPinjamanLkd`) | APPROVAL | PENDING_APPROVAL | Requires approved loan decision, agreement, borrower verification, disbursement destination, and available funding. Journal posting must be coordinated with the loan register. |
| Receivable allowance / impairment (`runPenyisihanPiutang`) | APPROVAL | PENDING_APPROVAL | Requires aging basis, calculation methodology, management review, evidence, and independent approval. |
| Annual close / closing journal (`runTutupBukuTahunan`) | APPROVAL | PREPARED then PENDING_APPROVAL | Director may prepare/submit under close authority; final posting and period lock require independent checklist review, balanced statements, subledger reconciliation, RK elimination, and no unresolved operations. |
| Item master maintenance (`saveItemPersediaan`) | NOT A JOURNAL | No journal | Govern through master-data permissions, approval for sensitive fields (valuation method, stock account, active status), and audit trail. |
| Production batch creation (`createBatchProduksi`) | NOT A JOURNAL | No journal | Operational preparation only; enforce unit scope, approved recipe/BOM, and audit trail. |
| Customer master maintenance (`savePelanggan`) | NOT A JOURNAL except any fee/deposit posting | No journal for ordinary create/update | Changes to identity, tariff group, deposit, or billing parameters need controlled authorization. Any fee/deposit journal follows its own posting classification. |

## 3. Mandatory exception rules

Regardless of the transaction's base class, route to `PENDING_APPROVAL` when any of these conditions apply:

1. Amount exceeds the applicable role, transaction, or tenant limit.
2. Transaction is outside an approved budget or has no valid budget reference where required.
3. Evidence is missing, inconsistent, expired, or cannot be linked to the source transaction.
4. Transaction is a correction, reversal, write-off, waiver, refund, impairment, or manual override.
5. Beneficiary, supplier, bank account, customer, or related-party information has changed or is flagged.
6. Duplicate detection, idempotency validation, source matching, or subledger reconciliation fails.
7. Transaction crosses unit/period boundaries or is outside the maker's assigned scope.
8. Policy configuration is missing, stale, invalid, or not applicable to the effective role.
9. The operation is part of a multi-leg or batch transaction whose complete set cannot be validated.
10. The system detects unusual pattern/velocity, split transactions, negative stock, abnormal yield, or other configured exception.

Missing policy must never silently fall back to direct posting.

## 4. Role and segregation baseline

| Role | Create / submit | Direct post | Approve pending |
|---|---|---|---|
| Petugas Unit | Yes, within assigned unit and transaction grants | Only for explicitly permitted DIRECT/RULE_BASED classes and limits | No |
| Bendahara | Yes; may review operational completeness | Only for explicitly permitted classes and limits | Not by default. Any future delegated approval must be separately configured, scoped, and maker-checker enforced. |
| Direktur | Yes, subject to transaction authority | Only for explicitly permitted classes and limits | Yes, for operations not created by the same user and within configured authority |
| Pengawas / Penasihat | Read and oversight | No | No routine transaction approval |
| Super Admin | User administration only | No | No |
| BPKP_Dev | Platform policy/configuration administration | No tenant financial posting authority by virtue of platform role | No tenant transaction approval by virtue of platform role |

A user with multiple grants still cannot approve an operation they created. Approval authority is checked server-side using stable user identity, not display name or username alone. The system must preserve effective tenant role even when BPKP_Dev uses support/simulation access.

## 5. Policy configuration and thresholds

Do not hardcode rupiah thresholds in UI or endpoint code. Store a versioned tenant policy with at least:

- `policy_id`, `policy_version`, `effective_from`, `effective_to`, `status`
- `transaction_type`, `base_class`, `allowed_roles`
- `direct_post_enabled`, `max_direct_amount`, `budget_required`
- `evidence_required`, `source_match_required`, `unit_scope_required`
- `exception_rules`, `approver_roles`, `maker_checker_required`
- `automation_job_id`, `source_allowlist`, `period_allowlist` for system jobs
- `created_by`, `approved_by`, timestamps, reason, and immutable change history

BPKP_Dev may configure platform/tenant policy as authorized by the project governance model. Policy publication must itself be versioned, audited, and protected against retroactive changes. A policy change must not silently reclassify already-submitted operations; each operation retains the policy version under which it was submitted, subject to an explicit stale-policy revalidation rule.

No numeric threshold is approved in this document. Threshold values require a separate business decision based on BUM Desa scale, cash-control design, procurement rules, and applicable regulations.

## 6. Critical implementation gate: operation lifecycle

The classification must not be rolled out by changing only `status_posting`.

Before an operation can be pending:
- Journal and every dependent subledger effect must be staged or represented as append-only pending events.
- Pending/rejected/returned operations must not change posted stock, invoice balances, loan balances, asset carrying values, deferral balances, or posted GL.
- Approval must apply journal and all required subledger effects through an idempotent, recoverable operation commit.
- Rejection must cancel staged effects; return must preserve them as non-posted drafts.
- Partial failures must remain visibly incomplete and block financial close/report publication until reconciled.
- Google Sheets is not an ACID database; the design must use operation IDs, deterministic step markers, idempotent retries, reconciliation, and compensating events.

Until this gate is met, existing coupled endpoints must retain a compatibility path in sandbox only; they must not be advertised as safely approval-capable.

## 7. Recommended implementation order

1. **Policy engine in shadow mode:** classify operations and log the resolved outcome without changing posting behavior.
2. **Journal-only pilot:** manual journals, opening balances, and corrections. Add explicit maker identity, approver identity, policy version, decision reason, and self-approval rejection.
3. **Simple cash pilot:** cash receipts/expenses that do not create deferral schedules; stage the operation and test failure recovery.
4. **Payables and payment matching:** supplier payable/settlement and matched customer payments.
5. **Inventory and production:** staged stock events, average-cost calculation, movement ledger, and batch state.
6. **Billing, collector, and LKD:** invoice/payment/loan lifecycle and idempotent settlement.
7. **Assets, deferrals, accruals, and close:** scheduled jobs, allowlists, reconciliation, and period-close barriers.
8. **Enforcement:** remove implicit `POSTED` default only after all callers supply explicit policy context and the sandbox test suite passes.

## 8. Minimum acceptance tests

- Every transaction type resolves to exactly one known policy class.
- Unknown transaction type, missing policy, invalid policy version, or unknown actor fails closed.
- DIRECT outcome is blocked when role, unit, period, budget, evidence, source match, or amount limit fails.
- Every listed exception escalates to pending.
- Maker cannot approve own operation even with multiple roles.
- Super Admin and BPKP_Dev platform role cannot become tenant transaction approver implicitly.
- Pending/rejected/returned operation changes no posted GL or posted subledger balance.
- Approval posts journal and subledger effects exactly once.
- Duplicate retries and concurrent approvals do not duplicate journals, stock movements, invoices, receipts, loans, or asset logs.
- Failure injection after every persistence step can resume without double posting.
- Scheduled job auto-post is possible only for explicit job/source/period allowlist and is reconciled.
- Historical posted reports remain unchanged.
- Period close blocks pending, failed, partially committed, or unreconciled operations.

## 9. Source documents and evidence

This policy matrix is based on the static source inventory and lifecycle design already recorded in this branch:

- `JOURNAL_POSTING_POLICY_DESIGN.md` — central policy, operation envelope, staged subledger effects, approval handler, reporting, rollout phases.
- `POSTING_POLICY_ENDPOINT_INVENTORY.md` — 31 observed journal call sites, endpoint roles/status behavior, supporting-table side effects, report filters, and known idempotency gaps.

The matrix is a proposed control design, not proof that any endpoint currently satisfies these controls. It has not been validated in Apps Script runtime or against a live tenant workbook.

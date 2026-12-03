# Journal Posting Policy — Central Enforcement Design

Status: implementation design / pre-change gate  
Branch: `feature/ui-redesign-v3`  
Scope: server-side journal status, maker-checker, subledger lifecycle, and report eligibility.  
Change boundary: this document only. No journal engine, tenant workbook, migration, merge, or deployment changed.

## 1. Decision

Adopt a centrally enforced posting policy, but do **not** immediately change every maker transaction from POSTED to PENDING_APPROVAL.

The static code review found a blocking lifecycle dependency: several transaction endpoints write the journal first and then immediately mutate operational subledgers. The approval endpoint `decidePendingJournal_()` currently changes only `tb_jurnal_header.status_posting`, stamps approver/time, and writes approval/audit logs. It does not commit, reverse, or defer subledger effects. If those journals were changed to pending or rejected under the current implementation, subledgers could reflect an unposted/rejected transaction, or a later approval could post a journal without a coordinated subledger transition.

Therefore, blanket pending enforcement now would create a new accounting integrity defect. The correct sequence is to build a journal operation lifecycle and migrate transaction families in controlled groups.

## 2. Evidence for the gate

### 2.1 Core default is unsafe
- `postJournalCore_()` currently resolves `input.status_posting || 'POSTED'`.
- Any endpoint that omits status silently posts immediately.
- Financial reports aggregate only journal headers with `status_posting === 'POSTED'`.

### 2.2 Approval currently updates journal state only
`decidePendingJournal_()`:
1. Requires the configured journal decision role set.
2. Finds a journal with `PENDING_APPROVAL`.
3. Changes only the header status to POSTED / REJECTED / RETURNED.
4. Writes approval and audit logs.

There is no callback or domain-specific subledger commit/rollback in this function.

### 2.3 Transaction families with coupled side effects
Examples confirmed in code:
- Inventory purchase/sale/return: journal plus `tb_item_persediaan` and `tb_mutasi_persediaan`.
- Production input/finish: stock/WIP/batch state plus journal.
- Billing payment: journal plus `tb_pembayaran_pelanggan` and invoice paid/balance state.
- Collector settlement: journal plus payment settlement state.
- LKD payment/disbursement: journal plus loan/payment schedule state.
- Asset acquisition/depreciation: journal plus asset register and depreciation logs.
- Deferral/amortization: journal plus deferral schedule state.
- Internal centre-unit transfer: two separately written journals.

These require staged effects or compensating transitions before a pending/reject workflow is safe.

## 3. Target policy

### 3.1 Role principle
- Petugas Unit: maker only; may submit within assigned unit; cannot approve.
- Bendahara: maker and first-level verifier where configured; cannot approve own journal.
- Direktur: approver for pending journals; may create direct-post journals only for specifically permitted transaction classes and authority limits.
- Pengawas/Penasihat: read-only oversight; no posting decision.
- Super Admin: user administration only; no implied financial approval.
- BPKP_Dev: platform policy authority, not an operational maker or approver in tenant accounting. Any tenant-context simulation must retain the effective tenant role and full audit attribution.

### 3.2 Transaction policy
| Transaction class | Target maker outcome | Approval/posting |
|---|---|---|
| Petugas Unit operational transactions | SUBMITTED / PENDING_APPROVAL | Bendahara review; Direktur approval only where policy/threshold requires |
| Bendahara operational transactions | SUBMITTED / PENDING_APPROVAL | Independent Direktur approval or explicitly delegated independent approver |
| Manual general journal and correction | PENDING_APPROVAL | Independent approval; self-approval prohibited |
| Opening balances | PENDING_APPROVAL | Independent approval; evidence and opening-balance checklist |
| High-risk adjustments, allowance, close, write-off, asset disposal | PENDING_APPROVAL | Independent approval and required evidence |
| Low-risk automated recurring journals | PENDING_APPROVAL by default | Auto-post only for explicitly allowlisted job + source + period + idempotency + reconciliation controls |
| Year-end close | PREPARED / PENDING_APPROVAL | Independent review of checklist and reconciliation before final posting/lock |

A transaction's materiality/threshold must come from versioned BPKP_Dev policy. Do not hardcode monetary thresholds in UI or endpoints.

### 3.3 State machine
Target operation/journal lifecycle:
`DRAFT -> SUBMITTED -> PENDING_APPROVAL -> POSTED`
Alternative outcomes:
`PENDING_APPROVAL -> RETURNED -> SUBMITTED`
`PENDING_APPROVAL -> REJECTED`
`POSTED -> REVERSED` (through linked reversal journal; never hard delete)

A rejected/returned item must not affect posted GL or published financial statements. Its staged subledger effect must be cancelled or remain explicitly in a non-posted staging area.

## 4. Required architecture before rollout

### 4.1 Operation envelope
Create a durable operation header (proposed `tb_financial_operations`) with:
- `operation_id`, `operation_type`, `source_endpoint`, `source_client_uuid`
- `kode_unit`, `source_record_id`, `journal_id`
- `status` (DRAFT/SUBMITTED/PENDING_APPROVAL/POSTED/RETURNED/REJECTED/FAILED)
- `maker_user_id`, `maker_username`, `maker_effective_role`
- `approver_user_id`, `approver_username`, `approver_effective_role`
- `created_at`, `submitted_at`, `decided_at`, `posted_at`
- `policy_version`, `idempotency_key`, `payload_checksum`, `failure_stage`, `failure_detail`

### 4.2 Staged subledger effects
Operational endpoints must not update posted subledger balances before approval. They should either:
1. Persist a staged operation and proposed journal lines; on approval, apply journal and subledger changes through an idempotent commit handler; or
2. Use append-only subledger events with status PENDING/POSTED/REJECTED, and derive posted balances only from POSTED events.

Do not update `stok_akhir`, invoice paid balance, loan outstanding, asset carrying value, deferral progress, or collector settlement state as final before the operation is posted.

### 4.3 Approval handler
Approval must:
- Lock and reload the operation and journal.
- Confirm current status is pending.
- Confirm maker user ID differs from approver user ID.
- Confirm approver role and policy version remain valid.
- Confirm evidence, unit scope, period and source version have not changed.
- Apply subledger event(s) idempotently.
- Mark journal and operation POSTED only after all required effects succeed.
- Record decision reason and complete audit trail.
- On partial failure, retain a recoverable state and block report eligibility until repair succeeds.

Google Sheets does not provide multi-sheet ACID transactions. Use a recoverable state machine, deterministic operation IDs, idempotent writes, reconciliation and compensating events; do not claim atomicity.

### 4.4 Reporting rule
Reports continue to read only POSTED journals. In addition:
- Provide pending-operation register and age analysis.
- Exclude pending subledger events from posted balances.
- Period close must block on failed/incomplete operations and unresolved reconciliation differences.
- Provide a reconciliation between posted journal totals and posted subledger events.

## 5. Recommended implementation sequence

### Phase A — Inventory and compatibility
- Map every public endpoint to transaction class, subledger writes, journal call, and idempotency key.
- Identify which endpoint is journal-only and which has coupled side effects.
- Identify every automated job and its execution identity.
- Preserve current behavior while adding explicit status and operation metadata to the test fixtures.

### Phase B — Central policy engine (no rollout yet)
- Add a pure helper `resolveJournalPostingPolicy_(context, policy)`.
- Reject unknown transaction types, unknown actors, and missing policy configuration (fail closed).
- Require each caller to provide explicit operation type and policy context.
- Version and audit policy configuration.
- Unit-test role, transaction class, thresholds, self-approval, system-job allowlist, and fallback behavior.
- Keep legacy callers behind a compatibility gate until migrated; no implicit POSTED fallback.

### Phase C — Operation lifecycle and first pilot
- Implement operation envelope and staged event pattern for one low-complexity transaction family first (recommended: cash receipt/expense without deferral, followed by supplier payable).
- Update approval/reject/return to transition operation and subledger together.
- Test failure injection at every write boundary and replay/idempotency.
- Validate report eligibility and cash-flow tagging.

### Phase D — Migrate coupled transaction families
Recommended order:
1. Journal-only manual journal and opening balance.
2. Cash receipts/expenses and supplier payable/settlement.
3. Inventory purchase/sale/return.
4. Billing payment and collector settlement.
5. LKD.
6. Asset acquisition, depreciation, deferral and allowances.
7. Production/WIP and paired centre-unit RK transfer.
8. Year-end close.

### Phase E — Enforce and remove legacy fallback
- Make core journal creation reject missing status/policy.
- Remove direct POSTED defaults.
- Enable policy per tenant only after sandbox acceptance.
- Maintain a rollback/disable switch at policy level; do not mutate historic posted journals.

## 6. Mandatory tests

1. Petugas Unit submit cannot be POSTED unless explicit allowlist says so.
2. Bendahara submit cannot be POSTED unless explicit allowlist says so.
3. Maker cannot approve own operation even if the user has both create and approve role grants.
4. BPKP_Dev simulation cannot elevate effective tenant role for journal decisions.
5. Super Admin cannot create/approve journals through direct endpoint calls.
6. Hidden UI controls do not bypass server authorization.
7. Pending/rejected/returned operation has no posted GL or posted subledger effect.
8. Approval applies journal and subledger exactly once.
9. Duplicate client retry returns the same operation/journal and never repeats stock/payment/loan effects.
10. Failure injection after each write can be resumed without double posting.
11. Approval after source data/policy version changed is blocked or requires resubmission.
12. All existing posted reports remain unchanged by introducing pending operations.
13. Period close blocks on pending/failed operations and unreconciled subledger totals.
14. Concurrent approvals/retries cannot create duplicate journal or duplicate subledger movement.

## 7. Explicit non-goals for this stage
- Do not change historical journals.
- Do not change tenant data or Master DB.
- Do not blanket-convert current operational endpoints to pending until their subledger lifecycle is staged.
- Do not enable automatic posting for cron jobs without an explicit job allowlist and reconciliation controls.
- Do not merge or deploy.

## 8. Code evidence reviewed
- `AccountingEngine.gs`: `postJournalCore_()`, `decidePendingJournal_()`, opening balance, general journal, cash receipt/expense, inventory purchase/sale/return, production, asset acquisition, depreciation, deferral, provision and monthly accrual.
- `BillingEngine.gs`: customer registration, billing, payment, collector settlement and LKD.
- `ReportEngine.gs`: posted-journal eligibility, GL/TB and statement aggregation.
- `AuthorizationEngine.gs` and `UI_PERMISSION_MANIFEST.md`: active role policy and presentation-vs-server authorization boundaries.


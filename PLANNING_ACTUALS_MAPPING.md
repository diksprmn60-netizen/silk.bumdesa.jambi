# Planning Actuals — Source Mapping & Control Specification

Status: implementation specification / pre-runtime validation. Branch: `feature/ui-redesign-v3`.
Scope: tenant database only. No Master DB, merge, or deploy.

## 1. Governing rules

1. Financial actuals have exactly one canonical ledger source: `tb_jurnal_header` joined to `tb_jurnal_detail`, filtered to `status_posting=POSTED`.
2. Operational quantities use their authoritative module table. They are not added to financial actuals.
3. A source transaction that has generated a journal is linked by its journal ID / source reference. Never add its amount again from the originating module to a financial KPI.
4. Pending, returned, rejected, or draft journals are excluded.
5. Posted journals are immutable facts. Cancellation/correction is represented by a new posted reversal/correction journal linked through `ref_id_jurnal_asal`; do not delete or rewrite the original.
6. A reversal is not suppressed: its opposite debit/credit naturally offsets the original in account aggregation. A correction journal is a new fact and remains traceable to the original.
7. Idempotency key for ledger ingestion is `id_detail` (with `id_jurnal` as parent); reject duplicate detail IDs. If an upstream source is ingested before a journal is posted, its operational KPI uses its own immutable source ID and must not be counted as a financial amount.
8. Every aggregate must be scoped by tenant, fiscal period, `kode_unit`, account, and plan/budget version. Consolidation sums eligible unit rows once; it must not add a consolidated row and its component unit rows together.

## 2. Verified tenant schema anchors

- `tb_jurnal_header`: `id_jurnal, client_uuid, no_bukti, tgl_transaksi, kode_unit, jenis_jurnal, ref_id_jurnal_asal, total_debit, total_kredit, status_posting, dibuat_oleh, disetujui_oleh, created_at, posted_at`.
- `tb_jurnal_detail`: `id_detail, id_jurnal, tgl_transaksi, kode_unit, kode_akun, debit, kredit, kode_arus_kas, id_mitra, id_item, id_aset, qty_mutasi, catatan_baris`.
- `tb_mutasi_persediaan`: `id_mutasi, id_jurnal, tgl_mutasi, kode_unit, id_item, tipe_mutasi, qty_masuk, qty_keluar, harga_satuan_pokok, total_nilai, saldo_qty_setelah, saldo_nilai_setelah`.
- `tb_item_persediaan`: item master and current balance; do not use current stock as a monthly movement KPI.
- `tb_pembayaran_pelanggan`: `id_bayar, client_uuid, tgl_bayar, kode_unit, id_tagihan, id_pelanggan, nominal_bayar, nominal_denda, petugas_penagih, status_setor, id_jurnal_terima, id_jurnal_setor`.
- `tb_plan_kpi_actual` currently stores manual/operational values and has no source event ID, source version, or correction chain. It is not yet sufficient for safe automated financial ingestion.

## 3. Source-to-measure mapping

| Measure / source | Canonical input | KPI or budget treatment | Exclusion / control |
|---|---|---|---|
| Revenue / sales | Posted journal detail by mapped revenue COA; optionally source sales record for quantity | Revenue KPI and income budget actual | Sales module amount is not a second financial source. Filter revenue accounts and normal balance; do not use all lines in a sales journal. |
| Units sold / transaction count | Sales source record ID and item/quantity, where source schema is confirmed | Operational KPI | Count each source ID once; exclude void/cancelled source status; do not infer quantity from journal amount. |
| Purchases / procurement | Posted journal detail by mapped expense, inventory, or asset COA | Expense/investment/working-capital actual according to account mapping | Purchase header/line amount is not added again. Inventory purchase is not automatically expense. |
| Cash receipts/payments | Posted journal details mapped to cash/bank COA and cash-flow code | Cash-flow KPI and cash budget actual | Do not add receipts/payment module values to journal cash movements. Internal transfers must be eliminated from consolidated external inflow/outflow. |
| Inventory movement | `tb_mutasi_persediaan` linked by `id_jurnal` | Quantity in/out and stock KPI | Use movement rows once; validate parent journal POSTED. Do not sum opening/current stock as movement. Financial valuation comes from ledger, not a second inventory valuation feed. |
| Receivables settlement | `tb_pembayaran_pelanggan` linked by `id_jurnal_terima` / `id_jurnal_setor` | Collection KPI by payment source ID; cash budget from posted ledger | Receipt journal is cash, not new revenue. Transfer-to-bank journal is not another collection. |
| Journal correction/reversal | New POSTED journal with `ref_id_jurnal_asal` | Account actual includes original and correction/reversal | Keep original visible; correction offsets or adjusts in its own effective period. Never overwrite prior monthly snapshots silently. |

### COA mapping

Do not hard-code account codes in the KPI engine. Use a governed mapping table/configuration that maps each KPI or budget line to:
- one or more active DETAIL/postable COAs;
- account nature / normal balance (revenue credit-normal; expense debit-normal; asset/cash debit-normal; liability/equity credit-normal);
- measure type (P&L, balance movement, cash flow, investment, quantity);
- optional cash-flow code;
- effective-from/effective-to dates and mapping version.

For an account with debit-normal balance, signed movement = debit - credit. For credit-normal balance, signed movement = credit - debit. Revenue and expense budget actuals must use their respective mapped COA sets, not journal type. Balance-sheet budget/forecast requires opening balance plus period movement, not period movement alone.

## 4. Double-counting barriers

- Ledger financial actuals: only POSTED journal detail rows; unique `id_detail`.
- Operational KPI actuals: only source module's unique transaction/movement ID; do not use the journal amount as a second operational record.
- Source linkage: preserve `id_jurnal`, source table, source record ID, and source event type in the integration fact.
- Transfers: identify paired internal transfer journals and eliminate both sides from consolidated external cash-in/cash-out KPI; retain unit-level transfer reporting.
- Inventory: a purchase can affect cash/payables and inventory; those are different measures. Never sum asset acquisition/purchase amount into operating expense without COA classification.
- Multi-unit consolidation: aggregate by distinct detail/source ID, not by joining unaggregated headers, details, inventory movements and payment records into one many-to-many query.

## 5. Cancellation, reversal and correction semantics

- A source document voided before posting is excluded from actuals.
- A POSTED journal cannot be deleted or marked as if it never existed. The existing Accounting Engine's reversal flow requires a POSTED source and creates a new `KOREKSI` journal linked to `ref_id_jurnal_asal`.
- The original journal remains in its original accounting period. A later-period reversal affects the later period; never silently restate the earlier period.
- A same-period correction can be shown as original + reversal + replacement. Preserve all three records and their references.
- KPI snapshots must be versioned by calculation run and mapping version. Recalculation creates a new snapshot and variance/reason; it does not overwrite the previously published snapshot.
- If the underlying operational source itself supports cancellation, preserve its status transition/audit event and exclude it from current operational count while retaining historical event evidence.

## 6. Petugas / accountability dimension

Do not use user identity as a COA or amount source. Store separate actor roles:
- `created_by_user_id` / `created_by_username`: authenticated creator/inputter;
- `performed_by_user_id`: person who actually performed the service/collection/sale, if explicitly captured by the source workflow;
- `approved_by_user_id`: approver from the journal/workflow;
- `responsible_user_id`: accountable unit/PIC for the KPI or budget line.

Existing verified anchors are limited: journal header `dibuat_oleh` and `disetujui_oleh`; customer payment `petugas_penagih`. These are not interchangeable. `dibuat_oleh` is username text, so resolve it to a stable user ID at ingestion time where possible and retain original text. Do not infer performed-by from creator. Add a tenant-local assignment history (user ID, unit, role/position, valid-from, valid-to, source/appointment reference) before historical staff KPI reporting. Current user-to-unit assignment must not rewrite prior-period attribution.

Petugas Unit permissions: may record only explicitly permitted operational KPI/source events within assigned unit; cannot edit journal ledger, approve own transactions, change COA mapping, or alter historical actual snapshots. Apply server-side unit scope and segregation-of-duties checks.

## 7. Required integration fact / snapshot fields

Recommended new tenant-local tables (additive):
- `tb_plan_actual_fact`: `id_fact, measure_key, source_table, source_record_id, source_event_type, id_jurnal, id_detail, kode_unit, kode_akun, periode, qty, amount, actor_user_id, actor_username_snapshot, actor_role_snapshot, mapping_version, source_status, reversal_of_fact_id, ingested_at`.
- `tb_plan_actual_run`: `id_run, periode_awal, periode_akhir, scope_type, kode_unit, mapping_version, run_status, row_count, total_amount, started_at, completed_at, initiated_by, validation_json`.
- `tb_plan_actual_snapshot`: `id_snapshot, id_run, id_plan, id_budget, id_kpi, periode, actual_value, source_count, source_hash, calculation_version, created_at`.
- `tb_user_assignment_history`: `id_assignment, user_id, username_snapshot, kode_unit, jabatan, valid_from, valid_to, appointment_reference, created_at, created_by`.

All tables must be tenant-local and additive. This specification does not execute schema migration or change existing Master DB.

## 8. Acceptance test matrix

| Test | Fixture | Expected result |
|---|---|---|
| Non-POSTED journal | PENDING_APPROVAL / RETURNED / REJECTED | Excluded from financial actual |
| Posted journal | One header, two detail lines | Count each detail once |
| Duplicate ingestion | Same `id_detail` processed twice | Second ingestion rejected/idempotently ignored |
| Sale + receipt | Revenue journal then settlement journal | Revenue once; cash receipt once; no duplicate revenue |
| Purchase inventory | Purchase posts inventory debit | Investment/working-capital classification, not expense unless expense COA |
| Transfer pair | Unit and PST transfer journals | Unit reports movement; consolidated external cash KPI nets to zero |
| Reversal next month | Original POSTED month 1; reversal POSTED month 2 | Month 1 immutable; month 2 offset; history shows both |
| Same-period correction | Original + reversal + replacement | Net reflects corrected amount; all references retained |
| Inventory movement | One movement linked to posted journal | Quantity once; pending-linked movement excluded |
| Petugas attribution | Creator differs from collector/approver | Each actor dimension preserved separately |
| Unit boundary | Petugas assigned Unit A requests Unit B | Denied server-side |
| Mapping revision | Mapping v1 then v2 | New run/snapshot; old snapshot remains queryable |

## 9. Readiness gaps

1. Current Planning Engine has no automatic financial/operational aggregation (documented Stage 3 gap).
2. `tb_plan_kpi_actual` has no source event ID, idempotency key, correction version, or reversal relation.
3. A complete sales source schema and all source-to-journal links must be verified module-by-module before enabling those operational KPIs. Do not assume every sale has a dedicated source table.
4. Journal creator is currently username text; reliable historical performed-by attribution requires source workflow capture and assignment history.
5. Google Sheets is not ACID. Ingestion needs LockService, idempotency keys, write-ahead/run status, reconciliation, backup, and recovery tests.

No automated financial aggregation should be activated until all readiness gaps and sandbox Apps Script tests pass.

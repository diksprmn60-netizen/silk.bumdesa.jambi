/**
 * Planning actuals mapping — deterministic policy tests.
 * These helpers are deliberately pure and do not read/write tenant sheets.
 */
function planningActualSignedMovement_(line, normalBalance) {
  var debit = Number(line.debit || 0), credit = Number(line.kredit || 0);
  if (!isFinite(debit) || !isFinite(credit) || debit < 0 || credit < 0) throw new Error('INVALID_LEDGER_AMOUNT');
  return String(normalBalance).toUpperCase() === 'CREDIT' ? credit - debit : debit - credit;
}
function planningFilterPostedUniqueDetails_(headers, details) {
  var posted = {};
  (headers || []).forEach(function (h) {
    if (String(h.status_posting || '').toUpperCase() === 'POSTED') posted[String(h.id_jurnal)] = h;
  });
  var seen = {}, out = [];
  (details || []).forEach(function (d) {
    var id = String(d.id_detail || ''), parent = String(d.id_jurnal || '');
    if (!id || !posted[parent] || seen[id]) return;
    seen[id] = true;
    out.push({ detail: d, header: posted[parent] });
  });
  return out;
}
function planningAssertMappingTest_(condition, message) {
  if (!condition) throw new Error('PLANNING_MAPPING_TEST_FAILED: ' + message);
}
function runPlanningActualsMappingUnitTests() {
  var headers = [
    { id_jurnal:'J1', status_posting:'POSTED', kode_unit:'DAG', tgl_transaksi:'2026-01-05' },
    { id_jurnal:'J2', status_posting:'PENDING_APPROVAL', kode_unit:'DAG', tgl_transaksi:'2026-01-06' },
    { id_jurnal:'J3', status_posting:'POSTED', kode_unit:'DAG', tgl_transaksi:'2026-02-02', ref_id_jurnal_asal:'J1' }
  ];
  var details = [
    { id_detail:'D1', id_jurnal:'J1', debit:0, kredit:1000, kode_akun:'4.1.01' },
    { id_detail:'D2', id_jurnal:'J2', debit:0, kredit:500, kode_akun:'4.1.01' },
    { id_detail:'D3', id_jurnal:'J3', debit:1000, kredit:0, kode_akun:'4.1.01' },
    { id_detail:'D1', id_jurnal:'J1', debit:0, kredit:1000, kode_akun:'4.1.01' }
  ];
  var rows = planningFilterPostedUniqueDetails_(headers, details);
  planningAssertMappingTest_(rows.length === 2, 'Only posted, unique journal details may be ingested.');
  planningAssertMappingTest_(planningActualSignedMovement_(rows[0].detail, 'CREDIT') === 1000, 'Credit-normal revenue increases on credit.');
  planningAssertMappingTest_(planningActualSignedMovement_(rows[1].detail, 'CREDIT') === -1000, 'Posted reversal/correction decreases credit-normal revenue.');
  planningAssertMappingTest_(rows[0].header.id_jurnal === 'J1' && rows[1].header.ref_id_jurnal_asal === 'J1', 'Original and reversal linkage must remain visible.');
  planningAssertMappingTest_(planningActualSignedMovement_({ debit:250, kredit:0 }, 'DEBIT') === 250, 'Debit-normal asset/expense increases on debit.');
  planningAssertMappingTest_(planningActualSignedMovement_({ debit:0, kredit:75 }, 'DEBIT') === -75, 'Debit-normal asset/expense decreases on credit.');
  return { ok:true, tests:6, posted_unique_details:rows.length, reversal_history_preserved:true };
}

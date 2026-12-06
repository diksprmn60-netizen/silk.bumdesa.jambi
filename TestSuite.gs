/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : TestSuite.gs (Automated Smoke & Regression Tests Pra-Beta - R5)
 * Cara    : Buka Apps Script Editor -> Pilih fungsi "runPreBetaSmokeTests" -> Run
 *           Aman dijalankan sebelum/sesudah Setup (memakai Spreadsheet sandbox
 *           sementara lalu otomatis memindahkannya ke Trash saat selesai).
 * ============================================================================
 */

function assertSmoke_(cond, msg) {
  if (!cond) {
    throw new Error('TEST GAGAL: ' + msg);
  }
}

function assertEqualSmoke_(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error('TEST GAGAL: ' + msg + ' (diharapkan: ' + JSON.stringify(expected) + ', aktual: ' + JSON.stringify(actual) + ')');
  }
}

/**
 * Menjalankan seluruh rangkaian smoke & regression test inti SILK BUMDesa V.1.3.1.
 * Mengembalikan ringkasan JSON hasil eksekusi seluruh test case.
 */
function testEvidenceUnitScope_() {
  assertSmoke_(isEvidenceRecordWithinUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'PAM' }, { kode_unit: 'PAM' }),
    'Petugas harus dapat membaca bukti jurnal pada unit yang ditugaskan.');
  assertSmoke_(!isEvidenceRecordWithinUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'PAM' }, { kode_unit: 'WIFI' }),
    'Petugas tidak boleh membaca bukti jurnal unit lain.');
  assertSmoke_(!isEvidenceRecordWithinUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'PAM' }, { kode_unit: '' }),
    'Bukti tanpa relasi unit harus ditolak untuk Petugas.');
  assertSmoke_(isEvidenceRecordWithinUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'ALL' }, { kode_unit: 'WIFI' }),
    'Petugas dengan assignment ALL dapat membaca bukti unit yang memiliki kode unit.');
  assertSmoke_(!isEvidenceRecordWithinUnitScope_({ role: 'BPKP_DEV', effective_role: 'PETUGAS_UNIT', kode_unit_akses: 'PAM' }, { kode_unit: 'WIFI' }),
    'BPKP_DEV yang mensimulasikan Petugas tetap mengikuti batas unit.');
  return { ok: true };
}

function testTenantUiPermissionRoleSetCoverage_() {
  const sets = tenantUiPermissionRoleSets_().map(function (roles) {
    return authorizationPolicyKey_(roles);
  });
  const definitions = tenantUiPermissionDefinitions_();
  const missing = [];
  Object.keys(definitions.pages).forEach(function (key) {
    const roleKey = authorizationPolicyKey_(definitions.pages[key]);
    if (sets.indexOf(roleKey) === -1) missing.push('page:' + key + ':' + roleKey);
  });
  Object.keys(definitions.actions).forEach(function (key) {
    const roleKey = authorizationPolicyKey_(definitions.actions[key]);
    if (sets.indexOf(roleKey) === -1) missing.push('action:' + key + ':' + roleKey);
  });
  assertSmoke_(missing.length === 0, 'Semua permission GUI harus memiliki role set pada katalog BPKP_DEV: ' + missing.join(', '));
  assertSmoke_(definitions.pages.planning.indexOf('SUPER_ADMIN') === -1, 'SUPER_ADMIN tidak boleh mengakses perencanaan tenant.');
  assertSmoke_(definitions.actions['planning.plan.write'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh mengubah rencana tenant.');
  assertSmoke_(definitions.actions['planning.actual.write'].indexOf('PETUGAS_UNIT') >= 0, 'Petugas Unit dapat mengisi realisasi operasional dalam unit yang ditugaskan.');
  assertSmoke_(definitions.actions['planning.submit'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh mengajukan rencana konsolidasi.');
  assertSmoke_(definitions.actions['planning.ratify'].length === 1 && definitions.actions['planning.ratify'][0] === 'DIREKTUR', 'Pencatatan pengesahan mengikuti role default Direktur dan dapat dikonfigurasi BPKP_DEV.');
  assertSmoke_(definitions.pages.profil.indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh memperoleh halaman Profil.');
  assertSmoke_(definitions.actions['aset.manage'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh mengelola aset tetap.');
  assertSmoke_(definitions.actions['transaction.journal.write'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh mengakses Jurnal Umum.');
  assertSmoke_(definitions.actions['transaction.payable.write'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh membuat/melunasi utang usaha.');
  assertSmoke_(definitions.actions['transaction.internal_transfer.write'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh melakukan transfer RK internal.');
  assertSmoke_(definitions.actions['profile.mitra.write'].indexOf('PETUGAS_UNIT') === -1, 'Petugas Unit tidak boleh mengelola master mitra tenant-wide.');
  assertSmoke_(JSON.stringify(definitions.actions['transaction.approve']) === JSON.stringify(journalDecisionBaseRoles_()), 'Manifest approval jurnal harus memakai role set yang sama dengan guard endpoint.');
  assertSmoke_(JSON.stringify(definitions.actions['billing.tariff.version.create']) === JSON.stringify(tariffVersionBaseRoles_()), 'Manifest dan endpoint pembuatan versi tarif harus memakai role set yang sama.');
  assertSmoke_(JSON.stringify(definitions.actions['audit.trail.read']) === JSON.stringify(auditTrailBaseRoles_()), 'Manifest dan endpoint Audit Trail harus memakai role set yang sama.');
  assertSmoke_(definitions.actions['audit.trail.read'].indexOf('BENDAHARA') === -1 && definitions.actions['audit.trail.read'].indexOf('SEKRETARIS') === -1 && definitions.actions['audit.trail.read'].indexOf('PETUGAS_UNIT') === -1, 'Audit Trail tidak boleh diberikan ke role yang tidak termasuk default guard.');
  return { ok: true, page_count: Object.keys(definitions.pages).length, action_count: Object.keys(definitions.actions).length };
}

function testPlanningIsoDateValidation_() {
  assertSmoke_(planningIsIsoDate_('2028-02-29'), 'Tanggal kabisat valid harus diterima.');
  assertSmoke_(!planningIsIsoDate_('2027-02-29'), 'Tanggal kalender tidak valid harus ditolak.');
  assertSmoke_(!planningIsIsoDate_('2027-13-01'), 'Bulan tidak valid harus ditolak.');
  assertSmoke_(!planningIsIsoDate_('2027-04-31'), 'Tanggal di luar jumlah hari bulan harus ditolak.');
  assertSmoke_(Object.keys(PLANNING_DB_SCHEMA_).length === 13, 'Modul perencanaan harus memiliki 13 tabel tenant termasuk registry dan log migrasi.');
  assertSmoke_(PLANNING_DB_SCHEMA_.tb_plan_header.indexOf('baseline_json') >= 0, 'Header rencana harus menyimpan baseline snapshot.');
  assertSmoke_(PLANNING_DB_SCHEMA_.tb_plan_version.indexOf('snapshot_json') >= 0, 'Versi rencana harus menyimpan snapshot immutable.');
  return { ok:true };
}

function testAOIStateMachine_() {
  const result=runAOIStateMachineUnitTests_();
  assertSmoke_(result.ok,'State machine AOI harus lulus seluruh assertion.');
  assertEqualSmoke_(result.passed,7,'Jumlah assertion state machine AOI.');
  assertSmoke_(Object.keys(AOI_DB_SCHEMA_).length===5,'AOI dan asesmen kebijakan harus memakai lima tabel tenant terpisah.');
  assertSmoke_(AOI_DB_SCHEMA_.tb_policy_assessment.indexOf('questionnaire_json')>=0,'Snapshot jawaban onboarding harus tersimpan.');
  assertSmoke_(AOI_DB_SCHEMA_.tb_policy_assessment_detail.indexOf('assessment_status')>=0,'Setiap butir kebijakan harus memiliki status asesmen.');
  assertSmoke_(typeof saveInitialPolicyAssessment==='function'&&typeof createAOIFromPlanningAlert==='function'&&typeof getPolicyAssessmentHistory==='function','Endpoint asesmen kebijakan, histori dan integrasi EWS harus tersedia.');
  const catalog=getInitialRecommendedPolicyCatalog_();
  const policyCount=catalog.sections.reduce(function(sum,section){return sum+(section.items||[]).length;},0);
  assertEqualSmoke_(policyCount,27,'Kuesioner harus mencakup seluruh 27 kebijakan pada katalog versi saat ini.');
  const permissions=tenantUiPermissionDefinitions_().actions;
  assertSmoke_(permissions['aoi.validate'].length===2&&permissions['aoi.validate'].indexOf('PENGAWAS')>=0&&permissions['aoi.validate'].indexOf('PENASIHAT')>=0,'Validasi penutupan AOI hanya untuk Pengawas/Penasihat secara default.');
  assertSmoke_(permissions['aoi.create'].indexOf('PETUGAS_UNIT')>=0&&permissions['aoi.create'].indexOf('PENGAWAS')>=0&&permissions['aoi.create'].indexOf('PENASIHAT')>=0&&permissions['aoi.create'].indexOf('SUPER_ADMIN')<0,'Pengawas/Penasihat/Petugas dapat mencatat temuan AOI; Super Admin tidak.');
  assertSmoke_(permissions['aoi.action.write'].indexOf('PENGAWAS')<0&&permissions['aoi.action.write'].indexOf('PENASIHAT')<0,'Pengawas/Penasihat tidak boleh menjadi pelaksana tindakan perbaikan.');
  assertSmoke_(AOI_DB_SCHEMA_.tb_aoi.indexOf('policy_key')>=0,'AOI harus dapat ditautkan ke katalog kebijakan.');
  assertSmoke_(AOI_DB_SCHEMA_.tb_aoi.indexOf('id_plan')>=0&&AOI_DB_SCHEMA_.tb_aoi.indexOf('id_alert')>=0,'AOI harus dapat ditautkan ke perencanaan dan EWS.');
  assertSmoke_(AOI_DB_SCHEMA_.tb_aoi_workflow_log.indexOf('actor_role')>=0,'Setiap perubahan status AOI harus mencatat peran aktor.');
  return result;
}

function runPreBetaSmokeTests() {
  const results = [];
  let tmpSs = null;
  const startedMs = Date.now();

  function runCase_(name, fn) {
    const t0 = Date.now();
    fn();
    results.push({ name: name, status: 'PASS', duration_ms: Date.now() - t0 });
  }

  try {
    runCase_('00d_AOI_State_Machine_and_Schema', function () { testAOIStateMachine_(); });
    runCase_('00g_Frontend_Server_Endpoint_Contracts', function () {
      const requiredEndpoints = [
        ['getSessionProfile', typeof getSessionProfile === 'function'],
        ['getBumdesUnitsForAdmin', typeof getBumdesUnitsForAdmin === 'function'],
        ['getDashboardAnalytics', typeof getDashboardAnalytics === 'function'],
        ['listUsersForScope', typeof listUsersForScope === 'function'],
        ['getBillingWorkspaceData', typeof getBillingWorkspaceData === 'function'],
        ['getBatchProduksiList', typeof getBatchProduksiList === 'function'],
        ['getPinjamanLkdList', typeof getPinjamanLkdList === 'function'],
        ['getRecentJournals', typeof getRecentJournals === 'function'],
        ['installMaintenanceTriggers_Admin', typeof installMaintenanceTriggers_Admin === 'function']
      ];
      const missing = requiredEndpoints.filter(function (x) { return !x[1]; }).map(function (x) { return x[0]; });
      assertSmoke_(missing.length === 0, 'Endpoint server yang dipanggil UI tidak tersedia: ' + missing.join(', '));
    });
    runCase_('00_Tenant_UI_Permission_Manifest_Coverage', function () {
      testTenantUiPermissionRoleSetCoverage_();
    });
    runCase_('00c_Planning_Date_and_Schema', function () { testPlanningIsoDateValidation_(); });
    runCase_('00d_Planning_Stage2_Role_and_Budget_Policy', function () { runPlanningStage2PolicyTests(); });
    runCase_('00e_Planning_Schema_Migration_Policy', function () { runPlanningSchemaMigrationPolicyTests(); });
    runCase_('00f_Journal_Posting_Policy_Shadow', function () { runJournalPostingPolicyUnitTests_(); });

    runCase_('00b_Isolasi_Unit_Bukti_Dukung', function () {
      testEvidenceUnitScope_();
    });

    // 1. Uji COA_KEYS, Parser ID Drive, & Unik ID Generator
    runCase_('01_COA_KEYS_dan_Helper_Setup', function () {
      assertSmoke_(typeof COA_KEYS === 'object' && COA_KEYS.KAS_TUNAI === '1.1.01.01', 'COA_KEYS.KAS_TUNAI harus terdefinisi.');
      assertSmoke_(COA_KEYS.PREFIX && COA_KEYS.PREFIX.PIUTANG === '1.1.03.', 'COA_KEYS.PREFIX.PIUTANG harus 1.1.03.');

      const parsedUrl = parseDriveFolderId_('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing');
      assertEqualSmoke_(parsedUrl, '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'parseDriveFolderId_ URL folder Drive');
      const parsedRaw = parseDriveFolderId_('1AbCdEfGhIjKlMnOpQrStUvWxYz');
      assertEqualSmoke_(parsedRaw, '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'parseDriveFolderId_ ID mentah');
      assertEqualSmoke_(parseDriveFolderId_('bukan id'), '', 'parseDriveFolderId_ input tidak valid harus kosong');

      const id1 = generateId_('AUD');
      const id2 = generateId_('AUD');
      assertSmoke_(id1 !== id2 && id1.indexOf('AUD-') === 0, 'generateId_ harus unik tiap pemanggilan beruntun.');
    });

    // 2. Uji Kriptografi Kompatibel Mundur (v1 2500x -> v2 5000x) & Hash NIK (R7/N1)
    runCase_('02_Kriptografi_Password_v1_v2_dan_Hash_NIK', function () {
      const testPepper = 'SILK_SMOKE_TEST_PEPPER_2026';
      const salt = '00112233445566778899aabbccddeeff';
      const plain = 'SandikuRahasia#99';

      const v1Hash = computeIteratedHmacHex_(plain, salt, SECURITY_CONFIG.LEGACY_HASH_ITERATIONS, testPepper);
      assertSmoke_(v1Hash.indexOf('v2$') !== 0 && v1Hash.length === 64, 'Hash v1 harus hex 64 karakter tanpa prefix v2$.');
      assertSmoke_(verifyPassword_(plain, salt, v1Hash, testPepper), 'verifyPassword_ harus mendukung hash v1 (2500x).');
      assertSmoke_(!verifyPassword_('Salah123', salt, v1Hash, testPepper), 'verifyPassword_ v1 harus menolak password salah.');

      const v2Hash = hashPassword_(plain, salt, SECURITY_CONFIG.HASH_ITERATIONS, testPepper);
      assertSmoke_(v2Hash.indexOf('v2$5000$') === 0, 'hashPassword_ default harus memakai prefix v2$5000$.');
      assertSmoke_(verifyPassword_(plain, salt, v2Hash, testPepper), 'verifyPassword_ harus memverifikasi hash v2 (5000x).');
      assertSmoke_(!verifyPassword_('Salah123', salt, v2Hash, testPepper), 'verifyPassword_ v2 harus menolak password salah.');

      const nikPlain = '1501012203990001';
      const nikHash1 = hashSensitiveIdentifier_(nikPlain, testPepper);
      const nikHash2 = hashSensitiveIdentifier_(nikHash1, testPepper);
      assertSmoke_(nikHash1.indexOf('H-SHA256:') === 0 && nikHash1 !== nikPlain, 'NIK harus di-hash satu arah dengan prefix H-SHA256:.');
      assertEqualSmoke_(nikHash2, nikHash1, 'hashSensitiveIdentifier_ harus idempoten terhadap nilai yang sudah ter-hash.');
    });

    runCase_('02i_Asisten_AI_Validasi_COA_dan_Kalkulasi_Aman', function () {
      assertEqualSmoke_(assistantEvaluateExpression_('10+5*2'), 20, 'Parser harus mematuhi prioritas operasi.');
      assertEqualSmoke_(assistantEvaluateExpression_('(10+5)*2'), 30, 'Parser harus mendukung tanda kurung.');
      let rejectedDivisionByZero = false;
      try { assistantEvaluateExpression_('10/(2-2)'); } catch (e) { rejectedDivisionByZero = true; }
      assertSmoke_(rejectedDivisionByZero, 'Pembagian dengan nol wajib ditolak.');
      let rejectedCode = false;
      try { assistantEvaluateExpression_('10+alert(1)'); } catch (e) { rejectedCode = true; }
      assertSmoke_(rejectedCode, 'Ekspresi yang mengandung kode/karakter asing wajib ditolak.');

      const coa = [
        { kode_akun: '6.1.01.01', nama_akun: 'Beban ATK' },
        { kode_akun: '1.1.01.01', nama_akun: 'Kas Tunai' }
      ];
      const validated = assistantValidateResult_({
        reply: 'Draft contoh.',
        recommendations: [
          { kode_akun: '6.1.01.01', nama_akun: 'nama palsu', reason: 'Cocok' },
          { kode_akun: '9.9.99.99', nama_akun: 'Akun palsu', reason: 'Tidak boleh lolos' }
        ],
        journal_draft: { keterangan: 'Pembelian ATK', lines: [
          { kode_akun: '6.1.01.01', debit: 750000, kredit: 0 },
          { kode_akun: '1.1.01.01', debit: 0, kredit: 750000 },
          { kode_akun: '9.9.99.99', debit: 0, kredit: 1 }
        ] },
        calculations: [{ label: 'Total', expression: '250000*3', result: 999 }]
      }, coa);
      assertEqualSmoke_(validated.recommendations.length, 1, 'Rekomendasi akun yang tidak ada di COA harus dibuang.');
      assertEqualSmoke_(validated.recommendations[0].nama_akun, 'Beban ATK', 'Nama akun harus diambil dari COA, bukan teks AI.');
      assertEqualSmoke_(validated.journal_draft.lines.length, 2, 'Baris draft dengan kode akun di luar COA harus dibuang.');
      assertSmoke_(!validated.journal_draft.balanced && validated.journal_draft.invalid_lines === 1, 'Draft yang memuat baris akun tidak sah wajib ditandai tidak valid meskipun baris tersisa balance.');
      assertEqualSmoke_(validated.calculations[0].result, 750000, 'Hasil hitung harus dihitung ulang server, bukan dipercaya dari AI.');
      const cleanDraft = assistantValidateResult_({
        reply: 'Valid.',
        journal_draft: { keterangan: 'Pembelian ATK', lines: [
          { kode_akun: '6.1.01.01', debit: 750000, kredit: 0 },
          { kode_akun: '1.1.01.01', debit: 0, kredit: 750000 }
        ] }
      }, coa);
      assertSmoke_(cleanDraft.journal_draft.balanced, 'Draft dengan seluruh akun sah dan total seimbang harus lolos validasi aritmetika.');
    });

    // Siapkan sandbox Spreadsheet terisolasi untuk uji akuntansi, akrual, LKD, & laporan
    const nowDt = new Date();
    const curYm = Utilities.formatDate(nowDt, 'Asia/Jakarta', 'yyyy-MM');
    const firstOfCur = new Date(curYm + '-01T12:00:00+07:00');
    const lastOfPrev = new Date(firstOfCur.getTime() - 86400000);
    const prevYm = Utilities.formatDate(lastOfPrev, 'Asia/Jakarta', 'yyyy-MM'); // M-1
    const twoMonthsDt = new Date(lastOfPrev.getTime() - 35 * 86400000);
    const prev2Ym = Utilities.formatDate(twoMonthsDt, 'Asia/Jakarta', 'yyyy-MM'); // M-2
    const retroDt = new Date(nowDt.getTime() - 45 * 86400000); // > 30 hari lalu
    const retroIso = Utilities.formatDate(retroDt, 'Asia/Jakarta', 'yyyy-MM-dd');
    const startYear = Math.min(parseInt(prev2Ym.substring(0, 4), 10), parseInt(retroIso.substring(0, 4), 10));
    const endYear = parseInt(curYm.substring(0, 4), 10);

    tmpSs = SpreadsheetApp.create('__SILK_SMOKE_TEST_TMP__');
    initSheetsBySchema_(tmpSs, BUMDES_DB_SCHEMA);

    runCase_('02e_Migrasi_Master_Schema_Additive_dan_Idempotent', function () {
      const testSheet = tmpSs.insertSheet('tb_migration_schema_test');
      testSheet.getRange(1, 1, 2, 2).setValues([['record_id', 'legacy_value'], ['ROW-1', 'DATA-LAMA']]);
      initSheetsBySchema_(tmpSs, { tb_migration_schema_test: ['record_id', 'legacy_value', 'new_column'] });
      const headers1 = testSheet.getRange(1, 1, 1, testSheet.getLastColumn()).getValues()[0];
      assertEqualSmoke_(headers1[0], 'record_id', 'Urutan header lama harus dipertahankan.');
      assertEqualSmoke_(headers1[1], 'legacy_value', 'Header lama tidak boleh ditimpa.');
      assertEqualSmoke_(headers1[2], 'new_column', 'Kolom baru harus ditambahkan di bagian akhir.');
      assertEqualSmoke_(testSheet.getRange(2, 2).getValue(), 'DATA-LAMA', 'Data lama harus tetap utuh setelah penambahan kolom.');
      initSheetsBySchema_(tmpSs, { tb_migration_schema_test: ['record_id', 'legacy_value', 'new_column'] });
      assertEqualSmoke_(testSheet.getLastColumn(), 3, 'Migrasi berulang tidak boleh menggandakan kolom.');
      assertEqualSmoke_(testSheet.getRange(2, 2).getValue(), 'DATA-LAMA', 'Migrasi berulang harus mempertahankan data lama.');
      assertSmoke_(masterDbMigrationSchema_().tb_master_data_change_review.indexOf('id_request') === 0,
        'Skema antrean review COA harus memiliki id_request sebagai kolom pertama.');
      const userSheet = tmpSs.insertSheet('Sheet1');
      userSheet.getRange('A1').setValue('DATA PENGGUNA');
      initSheetsBySchema_(tmpSs, { tb_migration_schema_test: ['record_id', 'legacy_value', 'new_column'] });
      assertEqualSmoke_(tmpSs.getSheetByName('Sheet1').getRange('A1').getValue(), 'DATA PENGGUNA',
        'Sheet1 yang berisi data pengguna tidak boleh dihapus oleh inisialisasi schema.');
      assertEqualSmoke_(
        masterDbComparable_({ kode_desa: '001', nama_desa: 'Desa A' }, ['kode_desa', 'nama_desa']),
        masterDbComparable_({ kode_desa: '001', nama_desa: 'Desa A' }, ['kode_desa', 'nama_desa']),
        'Perbandingan record master harus stabil.'
      );
    });

    runCase_('02b_Role_Efektif_BPKP_DEV', function () {
      assertEqualSmoke_(getEffectiveRoleForSession_({ role: 'DIREKTUR' }), 'DIREKTUR', 'Role akun Direktur harus tetap Direktur.');
      assertEqualSmoke_(getEffectiveRoleForSession_({ role: 'BPKP_DEV', effective_role: 'DIREKTUR' }), 'DIREKTUR', 'BPKP_DEV simulasi Direktur harus dikenali sebagai Direktur.');
      assertEqualSmoke_(getEffectiveRoleForSession_({ role: 'BPKP_DEV', effective_role: 'ALL' }), 'DIREKTUR', 'Mode ALL pada tenant harus konsisten dengan mode Direktur.');
      assertEqualSmoke_(getEffectiveRoleForSession_({ role: 'BPKP_DEV', effective_role: 'PETUGAS_UNIT' }), 'PETUGAS_UNIT', 'BPKP_DEV simulasi Petugas harus mempertahankan role Petugas.');
      assertEqualSmoke_(getEffectiveRoleForSession_({ role: 'BPKP_DEV', effective_role: 'PENGAWAS' }), 'PENGAWAS', 'BPKP_DEV simulasi Pengawas harus mempertahankan role Pengawas.');
    });

    runCase_('02c_Kunci_Kebijakan_Otorisasi_dan_Cakupan_Unit', function () {
      assertEqualSmoke_(
        authorizationPolicyKey_(['BPKP_DEV', 'DIREKTUR', 'SUPER_ADMIN']),
        'ROLESET:DIREKTUR|SUPER_ADMIN',
        'Policy key harus stabil dan tidak menjadikan BPKP_DEV role tenant.'
      );
      assertEqualSmoke_(
        resolveReportUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'DAG' }, 'ALL', tmpSs),
        'DAG',
        'Petugas dengan satu unit hanya boleh melihat laporan unit tersebut.'
      );
      let deniedConsolidation = false;
      try {
        resolveReportUnitScope_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'DAG,LKD' }, 'ALL', tmpSs);
      } catch (e) {
        deniedConsolidation = String(e.message).indexOf('konsolidasi') >= 0;
      }
      assertSmoke_(deniedConsolidation, 'Petugas multi-unit tidak boleh meminta laporan konsolidasi tanpa memilih unit.');

      let allowedOwnUnit = true;
      try {
        assertUnitAccess_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'DAG' }, 'DAG');
      } catch (e) {
        allowedOwnUnit = false;
      }
      assertSmoke_(allowedOwnUnit, 'Petugas harus dapat mengakses unit yang memang ditugaskan.');

      let deniedOtherUnit = false;
      try {
        assertUnitAccess_({ role: 'PETUGAS_UNIT', kode_unit_akses: 'DAG' }, 'LKD');
      } catch (e) {
        deniedOtherUnit = String(e.message).indexOf('FORBIDDEN') >= 0;
      }
      assertSmoke_(deniedOtherUnit, 'Petugas tidak boleh mengakses unit di luar penugasannya.');
    });

    runCase_('02d_Skema_Log_Keputusan_Jurnal', function () {
      const logSheet = ensureJournalApprovalLogSheet_(tmpSs);
      const logHeaders = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0];
      assertEqualSmoke_(logHeaders.length, 10, 'Log keputusan harus memiliki 10 kolom audit.');
      assertEqualSmoke_(String(logHeaders[1]), 'id_jurnal', 'Kolom kedua log harus id_jurnal.');
      assertEqualSmoke_(String(logHeaders[5]), 'alasan', 'Log harus menyimpan alasan keputusan.');
      assertEqualSmoke_(String(logHeaders[9]), 'waktu_wib', 'Log harus menyimpan waktu keputusan.');
    });

    appendObjectRow_(tmpSs, 'tb_profil_bumdes', {
      id_bumdes: 'TEST-BMD',
      kode_desa: '1501010001',
      nama_desa: 'Desa Uji Coba',
      nama_kecamatan: 'Kec. Uji',
      nama_kab_kota: 'Kab. Uji',
      jenis_entitas: 'BUMDES',
      nama_bumdes: 'BUM Desa Uji Mandiri',
      alamat_kedudukan: 'Jl. Poros Desa No. 1',
      status_operasional: 'AKTIF'
    });
    runCase_('02h_Isolasi_Tenant_Snapshot_Import', function () {
      const ownSnapshot = {
        tb_profil_bumdes: { headers: ['id_bumdes'], rows: [['TEST-BMD']] }
      };
      assertSmoke_(assertImportSnapshotTenant_(ownSnapshot, 'TEST-BMD'),
        'Snapshot tenant sendiri harus diterima.');
      let rejectedForeignSnapshot = false;
      try {
        assertImportSnapshotTenant_(ownSnapshot, 'OTHER-BMD');
      } catch (e) {
        rejectedForeignSnapshot = String(e.message).indexOf('FORBIDDEN') >= 0;
      }
      assertSmoke_(rejectedForeignSnapshot, 'Snapshot tenant lain harus ditolak.');
    });
    appendObjectRow_(tmpSs, 'tb_kebijakan_bumdes', {
      tahun_buku: endYear,
      tgl_mulai_buku: startYear + '-01-01',
      tgl_akhir_buku: endYear + '-12-31',
      status_kunci_periode: 'FALSE',
      soft_close_sd_bulan: '',
      batas_kapitalisasi_aset: 500000,
      tarif_penyisihan_lancar: 0.5,
      tarif_penyisihan_kurang_lancar: 10,
      tarif_penyisihan_diragukan: 50,
      tarif_penyisihan_macet: 100,
      penyisihan_mode_template: 'STANDAR',
      penyisihan_satuan_periode: 'BULAN',
      penyisihan_lancar_sd_bln: 2,
      penyisihan_kl_sd_bln: 4,
      penyisihan_diragukan_sd_bln: 12
    });
    appendObjectsBatch_(tmpSs, 'tb_unit_usaha', [
      { kode_unit: 'PST', nama_unit: 'Kantor Pusat BUMDesa', sektor_akuntansi: 'PUSAT', status_aktif: 'AKTIF' },
      { kode_unit: 'DAG', nama_unit: 'Unit Toko Desa', sektor_akuntansi: 'DAGANG', status_aktif: 'AKTIF' },
      { kode_unit: 'LKD', nama_unit: 'Unit Pengelola LKD', sektor_akuntansi: 'LKD_SPP_UEP', status_aktif: 'AKTIF' }
    ]);

    runCase_('02f_Validasi_Tenant_dan_Unit_Akun', function () {
      const registryFixture = {
        id_bumdes: 'BMD-TEST', kode_desa: '1501010001',
        status_aktif: 'AKTIF', db_file_id: 'DB-TEST', evidence_folder_id: 'FOLDER-TEST'
      };
      assertEqualSmoke_(
        assertTenantAssignmentMatches_(registryFixture, 'BMD-TEST', '1501010001').id_bumdes,
        'BMD-TEST',
        'Assignment tenant yang cocok dengan registry harus diterima.'
      );
      let rejectedMismatchedTenant = false;
      try {
        assertTenantAssignmentMatches_(registryFixture, 'BMD-TEST', '1501019999');
      } catch (e) {
        rejectedMismatchedTenant = String(e.message).indexOf('tidak cocok') >= 0;
      }
      assertSmoke_(rejectedMismatchedTenant, 'Pasangan id_bumdes/kode_desa yang dimanipulasi harus ditolak.');

      assertEqualSmoke_(
        assertUnitAccessExistsInTenant_(tmpSs, 'DAG,LKD'),
        'DAG,LKD',
        'Daftar unit aktif tenant harus diterima.'
      );
      let rejectedUnknownUnit = false;
      try {
        assertUnitAccessExistsInTenant_(tmpSs, 'DAG,UNIT-BOGUS');
      } catch (e) {
        rejectedUnknownUnit = String(e.message).indexOf('UNIT-BOGUS') >= 0;
      }
      assertSmoke_(rejectedUnknownUnit, 'Kode unit yang tidak ada pada tenant harus ditolak.');
      assertEqualSmoke_(
        assertUnitAccessExistsInTenant_(tmpSs, 'ALL'),
        'ALL',
        'ALL harus diterima sebagai cakupan unit yang eksplisit.'
      );
    });

    runCase_('02g_Isolasi_Pohon_Folder_Bukti', function () {
      function iterator_(items) {
        let i = 0;
        return { hasNext: function () { return i < items.length; }, next: function () { return items[i++]; } };
      }
      const root = { getId: function () { return 'TENANT-ROOT'; }, getParents: function () { return iterator_([]); } };
      const child = { getId: function () { return 'YEAR-FOLDER'; }, getParents: function () { return iterator_([root]); } };
      const file = { getParents: function () { return iterator_([child]); } };
      assertSmoke_(isFileInsideFolderTree_(file, 'TENANT-ROOT', 3),
        'File di bawah folder tenant harus diterima.');
      assertSmoke_(!isFileInsideFolderTree_(file, 'OTHER-TENANT-ROOT', 3),
        'File tenant lain harus ditolak.');
    });

    const coaFixtures = [
      [COA_KEYS.KAS_TUNAI, 'Kas Tunai', 4, 'DETAIL', 'DEBIT', 'ASET', 'KAS_BANK', 'KAS_IN_OUT', 'TIDAK', 'AKTIF'],
      [COA_KEYS.KAS_BANK, 'Kas di Bank', 4, 'DETAIL', 'DEBIT', 'ASET', 'KAS_BANK', 'KAS_IN_OUT', 'TIDAK', 'AKTIF'],
      [COA_KEYS.PIUTANG_USAHA, 'Piutang Usaha', 4, 'DETAIL', 'DEBIT', 'ASET', 'PIUTANG', 'OPERASI_TERIMA', 'TIDAK', 'AKTIF'],
      [COA_KEYS.PIUTANG_SPP_LKD, 'Piutang SPP LKD', 4, 'DETAIL', 'DEBIT', 'ASET', 'PIUTANG', 'OPERASI_TERIMA', 'TIDAK', 'AKTIF'],
      [COA_KEYS.PENYISIHAN_SPP_LKD, 'Penyisihan Piutang SPP LKD', 4, 'DETAIL', 'KREDIT', 'ASET', 'PENYISIHAN', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.PERSEDIAAN_DAGANG, 'Persediaan Barang Dagang', 4, 'DETAIL', 'DEBIT', 'ASET', 'PERSEDIAAN', 'OPERASI_KELUAR', 'TIDAK', 'AKTIF'],
      [COA_KEYS.SEWA_DIBAYAR_DIMUKA, 'Sewa Dibayar Dimuka', 4, 'DETAIL', 'DEBIT', 'ASET', 'DIMUKA', 'OPERASI_KELUAR', 'TIDAK', 'AKTIF'],
      [COA_KEYS.RK_UNIT_DEFAULT, 'Rekening Koran Unit', 4, 'DETAIL', 'DEBIT', 'ASET', 'RK_UNIT', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.ASET_TANAH, 'Tanah', 4, 'DETAIL', 'DEBIT', 'ASET', 'ASET_TETAP', 'INVESTASI_KELUAR', 'TIDAK', 'AKTIF'],
      [COA_KEYS.ASET_PERALATAN, 'Peralatan dan Mesin', 4, 'DETAIL', 'DEBIT', 'ASET', 'ASET_TETAP', 'INVESTASI_KELUAR', 'TIDAK', 'AKTIF'],
      [COA_KEYS.AKUM_PERALATAN, 'Akumulasi Penyusutan Peralatan', 4, 'DETAIL', 'KREDIT', 'ASET', 'AKUM_SUSUT', '', 'TIDAK', 'AKTIF'],
      ['3.1.01.01', 'Penyertaan Modal Pemerintah Desa', 4, 'DETAIL', 'KREDIT', 'EKUITAS', 'MODAL', 'PENDANAAN_TERIMA', 'TIDAK', 'AKTIF'],
      ['3.1.02.01', 'Penyertaan Modal Masyarakat Desa', 4, 'DETAIL', 'KREDIT', 'EKUITAS', 'MODAL', 'PENDANAAN_TERIMA', 'TIDAK', 'AKTIF'],
      [COA_KEYS.SALDO_LABA_TIDAK_DICADANGKAN, 'Saldo Laba Tidak Dicadangkan', 4, 'DETAIL', 'KREDIT', 'EKUITAS', 'SALDO_LABA', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.RK_KANTOR_PUSAT, 'Rekening Koran Kantor Pusat', 4, 'DETAIL', 'KREDIT', 'EKUITAS', 'RK_PUSAT', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.PEND_DAGANG, 'Pendapatan Penjualan Dagang', 4, 'DETAIL', 'KREDIT', 'PENDAPATAN', 'DAGANG', 'OPERASI_TERIMA', 'TIDAK', 'AKTIF'],
      [COA_KEYS.HPP_DAGANG, 'Harga Pokok Penjualan Dagang', 4, 'DETAIL', 'DEBIT', 'HPP', 'DAGANG', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.BEBAN_LISTRIK, 'Beban Listrik & Air', 4, 'DETAIL', 'DEBIT', 'BEBAN', 'OPS', 'OPERASI_KELUAR', 'TIDAK', 'AKTIF'],
      [COA_KEYS.BEBAN_PENYISIHAN_PIUTANG, 'Beban Penyisihan Piutang', 4, 'DETAIL', 'DEBIT', 'BEBAN', 'NON_KAS', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.BEBAN_SUSUT_PERALATAN, 'Beban Penyusutan Peralatan', 4, 'DETAIL', 'DEBIT', 'BEBAN', 'SUSUT', '', 'TIDAK', 'AKTIF'],
      [COA_KEYS.BEBAN_OP_LAIN, 'Beban Operasional Lainnya', 4, 'DETAIL', 'DEBIT', 'BEBAN', 'OPS', 'OPERASI_KELUAR', 'TIDAK', 'AKTIF']
    ];
    appendObjectsBatch_(tmpSs, 'tb_coa_aktif', coaFixtures.map(function (c) {
      return {
        kode_akun: c[0], nama_akun: c[1], level: c[2], tipe_baris: c[3], saldo_normal: c[4],
        golongan: c[5], sub_tipe: c[6], kategori_lak_default: c[7], is_ekstensi_aplikasi: c[8], status_aktif: c[9]
      };
    }));

    const smokeSession = {
      user_id: 'USR-TEST',
      username: 'direktur_uji',
      role: 'DIREKTUR',
      kode_unit_akses: 'ALL',
      selected_tahun_buku: endYear
    };
    const todayIso = Utilities.formatDate(nowDt, 'Asia/Jakarta', 'yyyy-MM-dd');

    // 3. Uji Double-Entry, PP 11/2021 Ps. 41, Modal Awal, & Peringatan Retroaktif >30 Hari
    runCase_('03_Jurnal_Inti_Validasi_Hukum_dan_Retroaktif', function () {
      let rejectedUnbalanced = false;
      try {
        postJournalCore_(tmpSs, smokeSession, {
          tgl_transaksi: todayIso,
          kode_unit: 'PST',
          jenis_jurnal: 'UMUM',
          keterangan_umum: 'Harus ditolak tidak balance',
          lines: [
            { kode_akun: COA_KEYS.KAS_TUNAI, debit: 100000, kredit: 0 },
            { kode_akun: COA_KEYS.PEND_DAGANG, debit: 0, kredit: 90000 }
          ]
        });
      } catch (e) {
        rejectedUnbalanced = String(e.message).toUpperCase().indexOf('TIDAK BALANCE') >= 0 ||
          String(e.message).toLowerCase().indexOf('seimbang') >= 0;
      }
      assertSmoke_(rejectedUnbalanced, 'Jurnal tidak seimbang wajib ditolak.');

      let rejectedInbreng = false;
      try {
        postJournalCore_(tmpSs, smokeSession, {
          tgl_transaksi: todayIso,
          kode_unit: 'PST',
          jenis_jurnal: 'UMUM',
          keterangan_umum: 'Inbreng tanah ilegal ke modal desa',
          lines: [
            { kode_akun: COA_KEYS.ASET_TANAH, debit: 10000000, kredit: 0 },
            { kode_akun: '3.1.01.01', debit: 0, kredit: 10000000 }
          ]
        });
      } catch (e) {
        rejectedInbreng = String(e.message).indexOf('Pasal 41') >= 0;
      }
      assertSmoke_(rejectedInbreng, 'Inbreng Tanah ke Modal Desa wajib ditolak sesuai PP 11/2021 Pasal 41.');

      const resModal = postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: todayIso,
        kode_unit: 'PST',
        jenis_jurnal: 'PENDANAAN',
        keterangan_umum: 'Setoran Modal Tunai Pemerintah Desa',
        lines: [
          { kode_akun: COA_KEYS.KAS_BANK, debit: 50000000, kredit: 0 },
          { kode_akun: '3.1.01.01', debit: 0, kredit: 50000000 }
        ]
      });
      assertSmoke_(resModal.ok && resModal.total_debit === 50000000, 'Posting modal awal tunai harus berhasil.');

      const resRetro = postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: retroIso,
        kode_unit: 'DAG',
        jenis_jurnal: 'BIAYA',
        keterangan_umum: 'Beban listrik mundur 45 hari',
        lines: [
          { kode_akun: COA_KEYS.BEBAN_LISTRIK, debit: 250000, kredit: 0 },
          { kode_akun: COA_KEYS.KAS_TUNAI, debit: 0, kredit: 250000 }
        ]
      });
      assertSmoke_(resRetro.ok && Array.isArray(resRetro.warnings) && resRetro.warnings.length > 0, 'Transaksi mundur >30 hari wajib memunculkan warnings R3.');
      const auditRows = readTableAsObjects_(tmpSs, 'tb_audit_trail');
      const hasRetroTag = auditRows.some(function (r) {
        return String(r.id_referensi) === resRetro.id_jurnal && String(r.ringkasan_perubahan).indexOf('[RETROAKTIF') >= 0;
      });
      assertSmoke_(hasRetroTag, 'Audit trail transaksi mundur >30 hari wajib memiliki tag [RETROAKTIF].');
    });

    // 4. Uji Transfer RK Pusat <-> Unit & Laporan Keuangan 5 Komponen Balance
    runCase_('04_Transfer_RK_dan_Neraca_Balance', function () {
      postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: todayIso,
        kode_unit: 'PST',
        jenis_jurnal: 'TRANSFER_RK',
        keterangan_umum: 'Kirim Modal Kerja ke Toko Desa',
        lines: [
          { kode_akun: COA_KEYS.RK_UNIT_DEFAULT, debit: 5000000, kredit: 0 },
          { kode_akun: COA_KEYS.KAS_BANK, debit: 0, kredit: 5000000 }
        ]
      });
      postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: todayIso,
        kode_unit: 'DAG',
        jenis_jurnal: 'TRANSFER_RK',
        keterangan_umum: 'Terima Modal Kerja dari Kantor Pusat',
        lines: [
          { kode_akun: COA_KEYS.KAS_BANK, debit: 5000000, kredit: 0 },
          { kode_akun: COA_KEYS.RK_KANTOR_PUSAT, debit: 0, kredit: 5000000 }
        ]
      });
      postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: todayIso,
        kode_unit: 'DAG',
        jenis_jurnal: 'PENJUALAN',
        keterangan_umum: 'Penjualan dagang tunai Rp1.500.000',
        lines: [
          { kode_akun: COA_KEYS.KAS_TUNAI, debit: 1500000, kredit: 0 },
          { kode_akun: COA_KEYS.PEND_DAGANG, debit: 0, kredit: 1500000 }
        ]
      });

      const lap = buildLaporanKeuanganLengkapFromSs_(tmpSs, smokeSession, {});
      assertSmoke_(lap.ok && lap.neraca && lap.neraca.is_balanced === true, 'Neraca konsolidasian wajib balance (Aset = Kewajiban + Ekuitas).');
      assertSmoke_(lap.konsolidasi_rk && lap.konsolidasi_rk.is_eliminated_zero === true, 'Eliminasi RK Pusat <-> Unit wajib Rp0.');
      assertSmoke_(lap.laba_rugi.total_pendapatan === 1500000, 'Total pendapatan usaha harus Rp1.500.000.');
    });

    // 5. Uji Akrual Otomatis (Penyusutan Idempoten, Amortisasi Deferral, Aging LKD) & Rekonsiliasi
    runCase_('05_Akrual_Penyusutan_Deferral_dan_Aging_LKD', function () {
      const idAset = 'AST-TEST-01';
      const idDef = 'DEF-TEST-01';
      const tglSiap = prev2Ym + '-10';

      postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: tglSiap,
        kode_unit: 'DAG',
        jenis_jurnal: 'ASET_TETAP',
        _skip_retroactive_warning: true,
        keterangan_umum: 'Beli Mesin Kasir Toko',
        lines: [
          { kode_akun: COA_KEYS.ASET_PERALATAN, debit: 12000000, kredit: 0, id_aset: idAset },
          { kode_akun: COA_KEYS.KAS_BANK, debit: 0, kredit: 12000000 }
        ]
      });
      appendObjectRow_(tmpSs, 'tb_aset_tetap', {
        id_aset: idAset,
        kode_unit: 'DAG',
        kode_akun_aset: COA_KEYS.ASET_PERALATAN,
        nama_aset: 'Mesin Kasir Uji',
        kategori_aset: 'PERALATAN_MESIN',
        status_kepemilikan: 'MILIK_BUMDES',
        status_konstruksi: 'SIAP_PAKAI_AKTIF',
        tgl_perolehan: tglSiap,
        tgl_siap_pakai: tglSiap,
        jumlah_unit: 1,
        harga_perolehan: 12000000,
        masa_manfaat_bulan: 12,
        akum_penyusutan: 0,
        nilai_buku_akhir: 12000000,
        status_aset: 'AKTIF'
      });

      const dep1 = runPenyusutanBulananInternal_(tmpSs, smokeSession, prevYm, { status_posting: 'POSTED', _skip_retroactive_warning: true });
      assertEqualSmoke_(dep1.aset_disusutkan, 1, 'Penyusutan bulan M-1 pertama kali harus menyusutkan 1 aset.');
      const depDup = runPenyusutanBulananInternal_(tmpSs, smokeSession, prevYm, { status_posting: 'POSTED', _skip_retroactive_warning: true });
      assertEqualSmoke_(depDup.aset_disusutkan, 0, 'Penyusutan ulang pada bulan yang sama harus idempoten (0 aset).');

      appendObjectRow_(tmpSs, 'tb_jadwal_deferral', {
        id_deferral: idDef,
        jenis_deferral: 'SEWA_DIMUKA',
        id_jurnal_awal: 'JRN-DEF-0',
        kode_unit: 'DAG',
        uraian: 'Sewa Kios 6 Bulan',
        kode_akun_neraca: COA_KEYS.SEWA_DIBAYAR_DIMUKA,
        kode_akun_lr: COA_KEYS.BEBAN_OP_LAIN,
        tgl_mulai_manfaat: tglSiap,
        jumlah_bulan: 6,
        nilai_total: 6000000,
        nilai_per_bulan: 1000000,
        bulan_sudah_diakui: 0,
        sisa_belum_diakui: 6000000,
        periode_terakhir_diakui: '',
        status_deferral: 'AKTIF'
      });
      const def1 = runAmortisasiDeferralBulananInternal_(tmpSs, smokeSession, prevYm, { status_posting: 'POSTED', _skip_retroactive_warning: true });
      assertEqualSmoke_(def1.jadwal_diproses, 1, 'Amortisasi deferral bulan M-1 harus memproses 1 jadwal.');

      const tglCairLama = (startYear - 2) + '-01-10';
      appendObjectsBatch_(tmpSs, 'tb_pinjaman_lkd', [
        {
          id_pinjaman: 'LKD-01', kode_unit: 'LKD', jenis_pinjaman: 'SPP', id_mitra_kelompok: 'KLP-A',
          tgl_cair: prevYm + '-05', pokok_pinjaman: 10000000, tenor_bulan: 10, persen_jasa_per_bulan: 1.5,
          total_pokok_terbayar: 1000000, sisa_pokok: 9000000, hari_tunggakan: 0, status_pinjaman: 'AKTIF'
        },
        {
          id_pinjaman: 'LKD-02', kode_unit: 'LKD', jenis_pinjaman: 'SPP', id_mitra_kelompok: 'KLP-B',
          tgl_cair: tglCairLama, pokok_pinjaman: 5000000, tenor_bulan: 12, persen_jasa_per_bulan: 1.5,
          total_pokok_terbayar: 0, sisa_pokok: 5000000, hari_tunggakan: 400, status_pinjaman: 'AKTIF'
        }
      ]);
      const pol = getActivePolicy_(tmpSs, smokeSession);
      const aging = computeLkdAgingByPolicy_(tmpSs, pol, 'LKD', 'SPP', todayIso);
      assertEqualSmoke_(aging.total_subledger, 14000000, 'Total aging LKD harus sesuai jumlah sisa pokok.');
      assertSmoke_(aging.lancar === 9000000 && aging.macet === 5000000, 'Bucket aging Lancar & Macet LKD harus akurat.');

      // Tambahkan saldo GL Piutang SPP LKD agar batch akrual menguji pembentukan penyisihan otomatis
      postJournalCore_(tmpSs, smokeSession, {
        tgl_transaksi: todayIso,
        kode_unit: 'LKD',
        jenis_jurnal: 'UMUM',
        keterangan_umum: 'Pengakuan saldo piutang SPP LKD uji',
        lines: [
          { kode_akun: COA_KEYS.PIUTANG_SPP_LKD, debit: 14000000, kredit: 0 },
          { kode_akun: COA_KEYS.KAS_BANK, debit: 0, kredit: 14000000 }
        ]
      });

      const batchCron = runMonthlyAccrualForTenantInternal_(tmpSs, null, curYm, { status_posting: 'PENDING_APPROVAL', _skip_retroactive_warning: true });
      assertSmoke_(batchCron.ok && !batchCron.skipped && batchCron.penyisihan_count >= 1, 'Batch akrual otomatis harus mendeteksi & menjurnal penyisihan piutang PENDING_APPROVAL.');

      const recon = getSubledgerGlReconciliationInternal_(tmpSs);
      assertSmoke_(recon.ok && recon.aset_tetap_bruto.is_reconciled === true, 'Rekonsiliasi aset tetap bruto vs Buku Besar wajib cocok 100%.');

      const checklist = buildPreCloseChecklistInternal_(tmpSs, smokeSession);
      assertSmoke_(checklist.ok && checklist.items.length >= 6, 'Pre-close checklist harus menghasilkan seluruh butir pemeriksaan.');
      assertSmoke_(checklist.can_close_hard === false, 'Karena terdapat jurnal PENDING_APPROVAL dari cron, can_close_hard wajib false sampai disetujui Direktur.');
    });

    return {
      ok: true,
      passed: results.length,
      failed: 0,
      duration_ms: Date.now() - startedMs,
      results: results
    };
  } finally {
    if (tmpSs) {
      try {
        DriveApp.getFileById(tmpSs.getId()).setTrashed(true);
      } catch (cleanupErr) {
        Logger.log('Peringatan cleanup tmpSs: ' + cleanupErr.message);
      }
    }
  }
}

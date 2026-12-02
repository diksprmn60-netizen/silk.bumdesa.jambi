/**
 * Deterministic Stage 2 permission/workflow policy tests.
 * Pure tests: no tenant sheets, users, tokens, or production services are touched.
 */
function planningStage2Assert_(ok, message) {
  if (!ok) throw new Error('PLANNING_STAGE2_TEST_FAILED: ' + message);
}
function planningStage2RoleAllowed_(role, action) {
  var matrix = {
    READ: ['DIREKTUR','BENDAHARA','SEKRETARIS','PENGAWAS','PENASIHAT'],
    CREATE: ['DIREKTUR','SEKRETARIS','BENDAHARA'],
    BUDGET: ['DIREKTUR','BENDAHARA'],
    SUBMIT: ['DIREKTUR','SEKRETARIS','BENDAHARA'],
    REVIEW: ['DIREKTUR','BENDAHARA','PENGAWAS','PENASIHAT'],
    RATIFY: ['DIREKTUR'],
    ACTUAL: ['DIREKTUR','BENDAHARA']
  };
  return (matrix[action] || []).indexOf(String(role || '').toUpperCase()) >= 0;
}
function planningStage2CanReview_(creatorUserId, reviewerUserId) {
  return !!reviewerUserId && String(creatorUserId) !== String(reviewerUserId);
}
function planningStage2CanRatify_(creatorUserId, reviewerUserId, ratifierUserId) {
  return !!ratifierUserId && String(creatorUserId) !== String(ratifierUserId) &&
    String(reviewerUserId) !== String(ratifierUserId);
}
function planningStage2CoaCompatible_(kind, coa) {
  // Exercise the exact production predicate; do not maintain a second,
  // potentially divergent implementation in the test harness.
  return planningBudgetCoaCompatible_(kind, coa);
}
function planningStage2ValidateBudgetLine_(line, plan, coa) {
  var amount = Number(line.nominal), month = String(line.periode_bulan || '');
  var kinds = ['PENDAPATAN','BEBAN','INVESTASI','MODAL_KERJA','ARUS_KAS'];
  if (!coa || String(coa.status_aktif).toUpperCase() !== 'AKTIF') return false;
  if (coa.tipe_baris && /HEADER|GROUP|INDUK/i.test(String(coa.tipe_baris))) return false;
  if (coa.level !== '' && coa.level !== null && coa.level !== undefined && Number(coa.level) < 4) return false;
  if (!Number.isFinite(amount) || amount < 0) return false;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
  if (month < String(plan.periode_mulai).substring(0,7) || month > String(plan.periode_selesai).substring(0,7)) return false;
  if (kinds.indexOf(String(line.jenis_anggaran).toUpperCase()) < 0) return false;
  if (!planningStage2CoaCompatible_(line.jenis_anggaran, coa)) return false;
  if (String(plan.scope_type).toUpperCase() === 'UNIT' && String(line.kode_unit) !== String(plan.kode_unit)) return false;
  return true;
}
function planningStage2BudgetTotals_(lines) {
  var totals={PENDAPATAN:0,BEBAN:0,INVESTASI:0,MODAL_KERJA:0,ARUS_KAS:0};
  (lines||[]).forEach(function(line){var kind=String(line.jenis_anggaran||'').toUpperCase();if(Object.prototype.hasOwnProperty.call(totals,kind))totals[kind]+=Number(line.nominal||0);});
  return totals;
}

function runPlanningStage2PolicyTests() {
  var roles = ['DIREKTUR','BENDAHARA','SEKRETARIS','PENGAWAS','PENASIHAT'];
  var actions = ['READ','CREATE','BUDGET','SUBMIT','REVIEW','RATIFY','ACTUAL'];
  var count = 0;
  roles.forEach(function(role) {
    actions.forEach(function(action) {
      var expected = {
        READ:true,
        CREATE:['DIREKTUR','SEKRETARIS','BENDAHARA'].indexOf(role)>=0,
        BUDGET:['DIREKTUR','BENDAHARA'].indexOf(role)>=0,
        SUBMIT:['DIREKTUR','SEKRETARIS','BENDAHARA'].indexOf(role)>=0,
        REVIEW:['DIREKTUR','BENDAHARA','PENGAWAS','PENASIHAT'].indexOf(role)>=0,
        RATIFY:role==='DIREKTUR',
        ACTUAL:['DIREKTUR','BENDAHARA'].indexOf(role)>=0
      }[action];
      planningStage2Assert_(planningStage2RoleAllowed_(role,action)===expected, role+' / '+action+' permission mismatch');
      count++;
    });
  });
  planningStage2Assert_(!planningStage2CanReview_('U1','U1'), 'Creator cannot review own plan.');
  planningStage2Assert_(planningStage2CanReview_('U1','U2'), 'Independent reviewer can review.');
  planningStage2Assert_(!planningStage2CanRatify_('U1','U2','U1'), 'Creator cannot ratify.');
  planningStage2Assert_(!planningStage2CanRatify_('U1','U2','U2'), 'Reviewer cannot ratify.');
  planningStage2Assert_(planningStage2CanRatify_('U1','U2','U3'), 'Independent ratifier can record ratification.');
  var plan={scope_type:'UNIT',kode_unit:'UNIT_A',periode_mulai:'2026-01-01',periode_selesai:'2026-12-31'};
  var coa={status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'BEBAN',sub_tipe:'OPS',kategori_lak_default:'OPERASI_KELUAR'};
  planningStage2Assert_(planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,coa), 'Valid budget line rejected.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-13',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,coa), 'Invalid month accepted.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_B'},plan,coa), 'Cross-unit budget line accepted.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:-1,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,coa), 'Negative amount accepted.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,{status_aktif:'NONAKTIF',level:4}), 'Inactive COA accepted.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'HEADER',level:2,golongan:'BEBAN'}), 'Header COA accepted.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'BEBAN',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'ASET',sub_tipe:'ASET_TETAP'}), 'Expense budget accepted against fixed-asset COA.');
  planningStage2Assert_(planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'PENDAPATAN',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'PENDAPATAN'}), 'Revenue budget rejected against revenue COA.');
  planningStage2Assert_(planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'INVESTASI',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'ASET',sub_tipe:'ASET_TETAP'}), 'Investment budget rejected against fixed-asset COA.');
  planningStage2Assert_(planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'MODAL_KERJA',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'ASET',sub_tipe:'PERSEDIAAN'}), 'Working-capital budget rejected against inventory COA.');
  planningStage2Assert_(planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'ARUS_KAS',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'ASET',sub_tipe:'KAS_BANK',kategori_lak_default:'OPERASI_TERIMA'}), 'Cash-flow forecast line rejected.');
  planningStage2Assert_(!planningStage2ValidateBudgetLine_({nominal:100,periode_bulan:'2026-01',jenis_anggaran:'ARUS_KAS',kode_unit:'UNIT_A'},plan,{status_aktif:'AKTIF',tipe_baris:'DETAIL',level:4,golongan:'BEBAN',sub_tipe:'OPS',kategori_lak_default:''}), 'Cash-flow line without cash-flow mapping accepted.');
  // Fixtures copied from the actual Master/tenant COA taxonomy (not generic aliases).
  var actualRevenue={golongan:'4 - Pendapatan Usaha',sub_tipe:'PENDAPATAN_USAHA',kategori_lak_default:'OP_MASUK_PELANGGAN',kode_akun:'4.1.01.01'};
  var actualContraRevenue={golongan:'4 - Pendapatan Usaha',sub_tipe:'KONTRA_PENDAPATAN',kategori_lak_default:'OP_MASUK_PELANGGAN',kode_akun:'4.2.01.98'};
  var actualOtherRevenue={golongan:'7 - Pendapatan & Beban Lain-lain',sub_tipe:'PENDAPATAN_LAIN',kategori_lak_default:'OP_MASUK_BUNGA_DIVIDEN',kode_akun:'7.1.01.01'};
  var actualHpp={golongan:'5 - Harga Pokok Produksi & Penjualan',sub_tipe:'HPP',kategori_lak_default:'NON_KAS',kode_akun:'5.1.01.01'};
  var actualExpense={golongan:'6 - Beban-Beban Usaha',sub_tipe:'BEBAN_USAHA',kategori_lak_default:'OP_KELUAR_BEBAN_LAIN',kode_akun:'6.1.02.01'};
  var actualOtherExpense={golongan:'7 - Pendapatan & Beban Lain-lain',sub_tipe:'BEBAN_PAJAK',kategori_lak_default:'OP_KELUAR_PAJAK',kode_akun:'7.3.01.01'};
  var actualFixedAsset={golongan:'1 - Aset',sub_tipe:'ASET_TETAP',kategori_lak_default:'INV_ASET_TETAP',kode_akun:'1.3.02.01'};
  var actualLongDeposit={golongan:'1 - Aset',sub_tipe:'UMUM',kategori_lak_default:'INV_INVESTASI',kode_akun:'1.2.01.01'};
  var actualCash={golongan:'1 - Aset',sub_tipe:'KAS_BANK',kategori_lak_default:'INTERNAL_KAS_BANK',kode_akun:'1.1.01.01'};
  var actualInventory={golongan:'1 - Aset',sub_tipe:'PERSEDIAAN_DAGANG',kategori_lak_default:'OP_KELUAR_PEMASOK',kode_akun:'1.1.05.01'};
  var actualPrepaid={golongan:'1 - Aset',sub_tipe:'UMUM',kategori_lak_default:'OP_KELUAR_BEBAN_LAIN',kode_akun:'1.1.07.01'};
  var actualProvision={golongan:'1 - Aset',sub_tipe:'PENYISIHAN_PIUTANG',kategori_lak_default:'NON_KAS',kode_akun:'1.1.04.01'};
  var actualCurrentDebt={golongan:'2 - Kewajiban',sub_tipe:'UTANG_JANGKA_PENDEK',kategori_lak_default:'OP_KELUAR_PAJAK',kode_akun:'2.1.02.01'};
  var actualLongDebt={golongan:'2 - Kewajiban',sub_tipe:'UTANG_JANGKA_PANJANG',kategori_lak_default:'DAN_UTANG_JK_PANJANG',kode_akun:'2.2.01.01'};
  var actualEquity={golongan:'3 - Ekuitas',sub_tipe:'MODAL_DESA',kategori_lak_default:'DAN_MASUK_MODAL_DESA',kode_akun:'3.1.01.01'};
  [
    ['PENDAPATAN',actualRevenue,true,'4-series revenue'],
    ['PENDAPATAN',actualContraRevenue,true,'contra revenue account'],
    ['PENDAPATAN',actualOtherRevenue,true,'other income in group 7'],
    ['BEBAN',actualHpp,true,'HPP group 5'],
    ['BEBAN',actualExpense,true,'expense group 6'],
    ['BEBAN',actualOtherExpense,true,'other expense in group 7'],
    ['INVESTASI',actualFixedAsset,true,'fixed asset investment'],
    ['INVESTASI',actualLongDeposit,true,'long-term deposit investment'],
    ['MODAL_KERJA',actualCash,true,'cash current asset'],
    ['MODAL_KERJA',actualInventory,true,'inventory current asset'],
    ['MODAL_KERJA',actualPrepaid,true,'prepaid current asset'],
    ['MODAL_KERJA',actualCurrentDebt,true,'current liability'],
    ['ARUS_KAS',actualRevenue,true,'operating cash flow OP_'],
    ['ARUS_KAS',actualFixedAsset,true,'investing cash flow INV_'],
    ['ARUS_KAS',actualEquity,true,'financing cash flow DAN_'],
    ['MODAL_KERJA',actualFixedAsset,false,'fixed asset is not working capital'],
    ['MODAL_KERJA',actualProvision,false,'allowance/provision is not working capital'],
    ['MODAL_KERJA',actualLongDebt,false,'long-term liability is not working capital'],
    ['MODAL_KERJA',actualEquity,false,'equity is not working capital'],
    ['ARUS_KAS',actualCash,false,'internal cash transfer is not classified cash flow'],
    ['ARUS_KAS',actualHpp,false,'NON_KAS is not classified cash flow']
  ].forEach(function(testCase) {
    planningStage2Assert_(planningBudgetCoaCompatible_(testCase[0],testCase[1])===testCase[2],
      'Actual COA compatibility mismatch: '+testCase[3]);
  });
  var totals=planningStage2BudgetTotals_([{jenis_anggaran:'PENDAPATAN',nominal:1000},{jenis_anggaran:'BEBAN',nominal:400},{jenis_anggaran:'ARUS_KAS',nominal:700}]);
  planningStage2Assert_(totals.PENDAPATAN===1000 && totals.BEBAN===400 && totals.ARUS_KAS===700, 'Budget category totals mismatch.');
  planningStage2Assert_(Object.keys(totals).length===5 && !Object.prototype.hasOwnProperty.call(totals,'total_anggaran'), 'A non-additive grand total must not be generated.');
  return {ok:true,permission_cases:count,segregation_cases:5,budget_validation_cases:33,budget_total_cases:2};
}


function runPlanningSchemaMigrationPolicyTests() {
  var schema = { tb_alpha:['id','name'], tb_beta:['code','value'] };
  var fresh = planningSchemaBuildPlan_(schema, {});
  planningStage2Assert_(fresh.createSheets.length===2 && fresh.changed, 'New tenant schema must plan table creation.');

  var empty = planningSchemaBuildPlan_(schema, {
    tb_alpha:{exists:true,headers:[],hasData:false},
    tb_beta:{exists:true,headers:['code','value'],hasData:false}
  });
  planningStage2Assert_(empty.initializeSheets.indexOf('tb_alpha')>=0 && empty.changed, 'Empty sheet must be initialized safely.');

  var additive = planningSchemaBuildPlan_({tb_alpha:['id','name','created_at']}, {
    tb_alpha:{exists:true,headers:['id','legacy_note'],hasData:true}
  });
  planningStage2Assert_(additive.appendColumns.tb_alpha.join(',')==='name,created_at', 'Missing columns must be appended in schema order.');
  planningStage2Assert_(additive.details[0].action==='APPEND_COLUMNS', 'Additive migration action must be explicit.');

  var stable = planningSchemaBuildPlan_({tb_alpha:['id','name']}, {
    tb_alpha:{exists:true,headers:['id','name','legacy_extra'],hasData:true}
  });
  planningStage2Assert_(!stable.changed && Object.keys(stable.appendColumns).length===0, 'Already compatible schema with extra columns must remain unchanged.');

  var duplicateRejected = false;
  try {
    planningSchemaBuildPlan_({tb_alpha:['id','name']}, {
      tb_alpha:{exists:true,headers:['id','ID'],hasData:true}
    });
  } catch (e) { duplicateRejected = /duplikat/i.test(String(e.message)); }
  planningStage2Assert_(duplicateRejected, 'Case-insensitive duplicate headers must be rejected.');

  var blankRejected = false;
  try {
    planningSchemaBuildPlan_({tb_alpha:['id','name']}, {
      tb_alpha:{exists:true,headers:['id','', 'name'],hasData:true}
    });
  } catch (e) { blankRejected = /kosong/i.test(String(e.message)); }
  planningStage2Assert_(blankRejected, 'Blank header gaps must be rejected.');

  var headerlessDataRejected = false;
  try {
    planningSchemaBuildPlan_({tb_alpha:['id','name']}, {
      tb_alpha:{exists:true,headers:[],hasData:true}
    });
  } catch (e) { headerlessDataRejected = /Header kosong/i.test(String(e.message)); }
  planningStage2Assert_(headerlessDataRejected, 'Headerless sheet containing data must be rejected.');

  var duplicateDefinitionRejected = false;
  try {
    planningSchemaBuildPlan_({tb_alpha:['id','ID']}, {});
  } catch (e) { duplicateDefinitionRejected = /definisi header/i.test(String(e.message)); }
  planningStage2Assert_(duplicateDefinitionRejected, 'Duplicate schema definitions must be rejected.');

  var checksumA = planningSchemaChecksum_({tb_alpha:['id','name'],tb_beta:['code']});
  var checksumB = planningSchemaChecksum_({tb_beta:['code'],tb_alpha:['id','name']});
  var checksumC = planningSchemaChecksum_({tb_alpha:['id','name','created_at'],tb_beta:['code']});
  planningStage2Assert_(checksumA===checksumB, 'Schema checksum must be independent of object key insertion order.');
  planningStage2Assert_(checksumA!==checksumC, 'Schema checksum must change when schema definition changes.');
  planningStage2Assert_(planningSchemaValidateRegistry_(null,2,checksumA)===0, 'Missing registry must be treated as an unversioned tenant.');
  planningStage2Assert_(planningSchemaValidateRegistry_({schema_version:1,status:'APPLIED'},2,checksumA)===1, 'Older valid registry must be eligible for version upgrade.');
  var newerRejected=false;
  try { planningSchemaValidateRegistry_({schema_version:3,status:'APPLIED'},2,checksumA); } catch(e) { newerRejected=/NEWER_VERSION/.test(String(e.message)); }
  planningStage2Assert_(newerRejected, 'Newer tenant schema must be rejected by older code.');
  var checksumRejected=false;
  try { planningSchemaValidateRegistry_({schema_version:2,status:'APPLIED',schema_checksum:'different'},2,checksumA); } catch(e) { checksumRejected=/CHECKSUM_MISMATCH/.test(String(e.message)); }
  planningStage2Assert_(checksumRejected, 'Same-version checksum mismatch must be rejected.');
  var invalidRegistryRejected=false;
  try { planningSchemaValidateRegistry_({schema_version:'not-a-number',status:'APPLIED'},2,checksumA); } catch(e) { invalidRegistryRejected=/REGISTRY_INVALID/.test(String(e.message)); }
  planningStage2Assert_(invalidRegistryRejected, 'Malformed registry version must be rejected.');
  var nonAppliedRegistryRejected=false;
  try { planningSchemaValidateRegistry_({schema_version:1,status:'FAILED'},2,checksumA); } catch(e) { nonAppliedRegistryRejected=/REGISTRY_INVALID/.test(String(e.message)); }
  planningStage2Assert_(nonAppliedRegistryRejected, 'Registry with non-APPLIED status must be rejected.');

  return {ok:true, cases:16};
}

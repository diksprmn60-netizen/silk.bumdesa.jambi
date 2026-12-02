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
  var group=String(coa && coa.golongan || '').toUpperCase();
  var subtype=String(coa && coa.sub_tipe || '').toUpperCase();
  var lak=String(coa && coa.kategori_lak_default || '').toUpperCase();
  kind=String(kind || '').toUpperCase();
  if(kind==='PENDAPATAN') return group==='PENDAPATAN';
  if(kind==='BEBAN') return group==='BEBAN' || group==='HPP';
  if(kind==='INVESTASI') return group==='ASET' && (/ASET_TETAP|INVESTASI/.test(subtype) || /INVESTASI_/.test(lak));
  if(kind==='MODAL_KERJA') return ['ASET','KEWAJIBAN'].indexOf(group)>=0 && /KAS_BANK|PIUTANG|PERSEDIAAN|DIMUKA|UTANG|HUTANG|KEWAJIBAN|MODAL_KERJA|^RK_/.test(subtype) && !/ASET_TETAP|AKUM|PENYISIHAN/.test(subtype);
  if(kind==='ARUS_KAS') return /^(OPERASI_|INVESTASI_|PENDANAAN_|KAS_IN_OUT)/.test(lak);
  return false;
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
  var totals=planningStage2BudgetTotals_([{jenis_anggaran:'PENDAPATAN',nominal:1000},{jenis_anggaran:'BEBAN',nominal:400},{jenis_anggaran:'ARUS_KAS',nominal:700}]);
  planningStage2Assert_(totals.PENDAPATAN===1000 && totals.BEBAN===400 && totals.ARUS_KAS===700, 'Budget category totals mismatch.');
  planningStage2Assert_(Object.keys(totals).length===5 && !Object.prototype.hasOwnProperty.call(totals,'total_anggaran'), 'A non-additive grand total must not be generated.');
  return {ok:true,permission_cases:count,segregation_cases:5,budget_validation_cases:12,budget_total_cases:2};
}

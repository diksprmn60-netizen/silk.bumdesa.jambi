/**
 * SILK BUMDesa — Planning, Budgeting & Performance Control (foundation)
 * Tenant-local schema is additive and lazily initialized. No Master DB mutation.
 */
const PLANNING_DB_SCHEMA_ = {
  tb_plan_header: ['id_plan','nama_rencana','jenis_rencana','periode_mulai','periode_selesai','tahun_anggaran','scope_type','kode_unit','status','versi','baseline_json','dasar_penetapan','created_by','created_at','submitted_by','submitted_at','approved_by','approved_at'],
  tb_plan_objective: ['id_objective','id_plan','kode_unit','sasaran','uraian','perspektif','prioritas','status_aktif'],
  tb_plan_kpi: ['id_kpi','id_plan','id_objective','kode_unit','nama_indikator','definisi','satuan','arah_kinerja','baseline_value','target_value','frekuensi','sumber_data','status_aktif'],
  tb_plan_budget: ['id_budget','id_plan','kode_unit','tahun_anggaran','nama_anggaran','status','versi','total_anggaran','created_by','created_at','submitted_at','approved_at'],
  tb_plan_budget_line: ['id_line','id_budget','kode_unit','periode_bulan','kode_akun','jenis_anggaran','uraian','nominal','created_at'],
  tb_plan_kpi_actual: ['id_actual','id_plan','id_kpi','kode_unit','periode','nilai_realisasi','catatan','sumber_realisasi','evidence_ref','created_by','created_at'],
  tb_plan_ews_rule: ['id_rule','kode_indikator','kode_unit','operator','threshold_value','severity','aktif','created_by','created_at'],
  tb_plan_ews_alert: ['id_alert','id_plan','id_kpi','kode_unit','periode_evaluasi','target_kumulatif','realisasi_kumulatif','capaian_persen','severity','rule_code','status','created_at','closed_by','closed_at','resolution_note'],
  tb_plan_action: ['id_action','id_alert','id_plan','kode_unit','uraian_tindakan','penanggung_jawab','target_selesai','status','evidence_ref','created_by','created_at','verified_by','verified_at'],
  tb_plan_version: ['id_version','id_plan','versi','snapshot_json','alasan_perubahan','created_by','created_at'],
  tb_plan_workflow_log: ['id_log','id_plan','aksi','status_sebelum','status_sesudah','aktor_user_id','aktor_username','aktor_role','catatan','waktu_wib']
};

function ensurePlanningSchema_(ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    Object.keys(PLANNING_DB_SCHEMA_).forEach(function (name) {
      const expected = PLANNING_DB_SCHEMA_[name];
      let sh = ss.getSheetByName(name);
      if (!sh) sh = ss.insertSheet(name);
      if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
        sh.getRange(1, 1, 1, expected.length).setValues([expected]);
        return;
      }
      const actual = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
      const seen = {};
      actual.forEach(function (h) { if (!h || seen[h]) throw new Error('PLANNING_SCHEMA_INVALID: Header kosong/duplikat pada ' + name); seen[h] = true; });
      const missing = expected.filter(function (h) { return actual.indexOf(h) === -1; });
      if (missing.length) sh.getRange(1, sh.getLastColumn() + 1, 1, missing.length).setValues([missing]);
    });
  } finally { lock.releaseLock(); }
}

function planningSession_(token, roles) {
  const session = requireAuth_(token, roles);
  const ss = getTenantDb_(session);
  ensurePlanningSchema_(ss);
  return { session: session, ss: ss, role: getEffectiveRoleForSession_(session) };
}

function planningCheckUnit_(session, role, kodeUnit, allowConsolidated) {
  const unit = String(kodeUnit || '').trim().toUpperCase();
  if (role === 'PETUGAS_UNIT') {
    if (!unit) throw new Error('SCOPE_REQUIRED: Petugas Unit wajib memilih unit usaha yang ditugaskan.');
    assertUnitAccess_(session, unit);
  } else if (unit) {
    const units = readTableAsObjects_(getTenantDb_(session), 'tb_unit_usaha');
    if (!units.some(function (u) { return String(u.kode_unit).toUpperCase() === unit && String(u.status_aktif).toUpperCase() !== 'NONAKTIF'; })) {
      throw new Error('UNIT_INVALID: Unit usaha tidak ditemukan atau tidak aktif.');
    }
  } else if (!allowConsolidated) {
    throw new Error('UNIT_REQUIRED: Unit usaha wajib dipilih.');
  }
  return unit;
}

function planningAudit_(ss, session, action, refId, summary) {
  const audit = ss.getSheetByName('tb_audit_trail');
  if (!audit) throw new Error('AUDIT_REQUIRED: Tabel audit tenant tidak tersedia.');
  appendObjectRow_(ss, 'tb_audit_trail', {
    id_audit: generateId_('AUD'), timestamp_wib: nowWibIso_(),
    user_id: session.user_id, username: session.username, role: getEffectiveRoleForSession_(session),
    aksi: action, id_referensi: refId, ringkasan_perubahan: summary
  });
}

function getPlanningWorkspace(token, fiscalYear) {
  const ctx = planningSession_(token, SECURITY_CONFIG.VALID_ROLES.filter(function (r) { return r !== 'SUPER_ADMIN'; }));
  const year = parseInt(fiscalYear, 10) || new Date().getFullYear();
  const role = ctx.role;
  const read = function (name) { return readTableAsObjects_(ctx.ss, name); };
  let plans = read('tb_plan_header').filter(function (p) { return Number(p.tahun_anggaran) === year || (p.jenis_rencana === 'STRATEGIS' && String(p.periode_mulai).substring(0,4) <= String(year) && String(p.periode_selesai).substring(0,4) >= String(year)); });
  if (role === 'PETUGAS_UNIT') {
    const allowed = String(ctx.session.kode_unit_akses || '').toUpperCase().split(',').map(function (x) { return x.trim(); });
    plans = plans.filter(function (p) { return p.kode_unit && (allowed.indexOf('ALL') >= 0 || allowed.indexOf(String(p.kode_unit).toUpperCase()) >= 0); });
  }
  const ids = {};
  plans.forEach(function (p) { ids[p.id_plan] = true; });
  const allowedPlanRows = function (x) {
    if (!ids[x.id_plan]) return false;
    if (role === 'PETUGAS_UNIT') return plans.some(function (p) { return p.id_plan === x.id_plan && p.kode_unit === x.kode_unit; });
    return true;
  };
  const pick = function (name) { return read(name).filter(allowedPlanRows); };
  const budgets = pick('tb_plan_budget');
  const budgetIds = {};
  budgets.forEach(function (b) { budgetIds[b.id_budget] = true; });
  const budgetLines = read('tb_plan_budget_line').filter(function (line) {
    if (!budgetIds[line.id_budget]) return false;
    return role !== 'PETUGAS_UNIT' || budgets.some(function (b) { return b.id_budget === line.id_budget && b.kode_unit === line.kode_unit; });
  });
  return {
    ok: true, fiscal_year: year, plans: plans,
    objectives: pick('tb_plan_objective'), kpis: pick('tb_plan_kpi'),
    budgets: budgets, budget_lines: budgetLines,
    actuals: pick('tb_plan_kpi_actual'), alerts: pick('tb_plan_ews_alert'),
    actions: pick('tb_plan_action')
  };
}

function createPlanningPlan(token, payload) {
  const ctx = planningSession_(token, ['DIREKTUR','SEKRETARIS','BENDAHARA']);
  const p = payload || {};
  const type = String(p.jenis_rencana || 'TAHUNAN').toUpperCase();
  if (['STRATEGIS','TAHUNAN'].indexOf(type) < 0) throw new Error('Jenis rencana tidak valid.');
  const start = String(p.periode_mulai || ''), end = String(p.periode_selesai || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) throw new Error('Periode rencana tidak valid.');
  const years = Number(end.substring(0,4)) - Number(start.substring(0,4)) + 1;
  if ((type === 'STRATEGIS' && (years < 3 || years > 5)) || (type === 'TAHUNAN' && years !== 1)) throw new Error('Rencana strategis harus 3–5 tahun; rencana tahunan tepat satu tahun.');
  const scope = String(p.scope_type || 'KONSOLIDASI').toUpperCase();
  if (['KONSOLIDASI','UNIT'].indexOf(scope) < 0) throw new Error('Scope rencana tidak valid.');
  const unit = planningCheckUnit_(ctx.session, ctx.role, scope === 'UNIT' ? p.kode_unit : '', scope === 'KONSOLIDASI');
  const name = String(p.nama_rencana || '').trim();
  if (!name) throw new Error('Nama rencana wajib diisi.');
  const planId = generateId_('PLN'), now = nowWibIso_();
  const row = {
    id_plan: planId, nama_rencana: name, jenis_rencana: type, periode_mulai: start, periode_selesai: end,
    tahun_anggaran: Number(start.substring(0,4)), scope_type: scope, kode_unit: unit,
    status: 'DRAFT', versi: 1, baseline_json: '', dasar_penetapan: String(p.dasar_penetapan || '').trim(),
    created_by: ctx.session.user_id, created_at: now
  };
  appendObjectRow_(ctx.ss, 'tb_plan_header', row);
  try {
    const objectives = Array.isArray(p.objectives) ? p.objectives : [];
    const kpis = Array.isArray(p.kpis) ? p.kpis : [];
    if (objectives.length > 100 || kpis.length > 300) throw new Error('Jumlah sasaran/indikator melebihi batas.');
    const objIds = {};
    const objRows = objectives.map(function (o) {
      const id = generateId_('OBJ'); objIds[String(o.client_key || o.sasaran)] = id;
      return { id_objective:id, id_plan:planId, kode_unit:unit, sasaran:String(o.sasaran || '').trim(), uraian:String(o.uraian || '').trim(), perspektif:String(o.perspektif || 'KEUANGAN').toUpperCase(), prioritas:Number(o.prioritas || 3), status_aktif:'AKTIF' };
    });
    if (objRows.some(function (o) { return !o.sasaran; })) throw new Error('Nama sasaran tidak boleh kosong.');
    if (objRows.length) appendObjectsBatch_(ctx.ss, 'tb_plan_objective', objRows);
    const kpiRows = kpis.map(function (k) {
      const target = Number(k.target_value);
      if (!String(k.nama_indikator || '').trim() || !isFinite(target)) throw new Error('Nama indikator dan target numerik wajib diisi.');
      return { id_kpi:generateId_('KPI'), id_plan:planId, id_objective:objIds[String(k.objective_key || '')] || '', kode_unit:unit,
        nama_indikator:String(k.nama_indikator).trim(), definisi:String(k.definisi || '').trim(), satuan:String(k.satuan || '').trim(),
        arah_kinerja:String(k.arah_kinerja || 'HIGHER').toUpperCase() === 'LOWER' ? 'LOWER' : 'HIGHER',
        baseline_value:Number(k.baseline_value || 0), target_value:target, frekuensi:String(k.frekuensi || 'BULANAN').toUpperCase(),
        sumber_data:String(k.sumber_data || 'MANUAL').toUpperCase(), status_aktif:'AKTIF' };
    });
    if (kpiRows.length) appendObjectsBatch_(ctx.ss, 'tb_plan_kpi', kpiRows);
    const snapshot = { header: row, objectives: objRows, kpis: kpiRows };
    appendObjectRow_(ctx.ss, 'tb_plan_version', { id_version:generateId_('PLV'), id_plan:planId, versi:1, snapshot_json:JSON.stringify(snapshot), alasan_perubahan:'Pembuatan rencana awal', created_by:ctx.session.user_id, created_at:now });
    appendObjectRow_(ctx.ss, 'tb_plan_workflow_log', { id_log:generateId_('PWL'), id_plan:planId, aksi:'CREATE_DRAFT', status_sebelum:'', status_sesudah:'DRAFT', aktor_user_id:ctx.session.user_id, aktor_username:ctx.session.username, aktor_role:ctx.role, catatan:'Rencana dibuat', waktu_wib:now });
    planningAudit_(ctx.ss, ctx.session, 'CREATE_PLANNING_PLAN', planId, 'Membuat rencana ' + type + ': ' + name);
  } catch (e) {
    // Best-effort compensating cleanup; no claim of ACID transaction.
    ['tb_plan_kpi','tb_plan_objective','tb_plan_version','tb_plan_workflow_log'].forEach(function (sheetName) {
      const sh = ctx.ss.getSheetByName(sheetName);
      if (!sh || sh.getLastRow() < 2) return;
      const values = sh.getDataRange().getValues(), headers = values[0].map(String), idx = headers.indexOf('id_plan');
      for (let i = values.length - 1; i >= 1; i--) if (idx >= 0 && String(values[i][idx]) === planId) sh.deleteRow(i + 1);
    });
    const shPlan = ctx.ss.getSheetByName('tb_plan_header');
    if (shPlan && shPlan.getLastRow() > 1) {
      const vals = shPlan.getDataRange().getValues(), h = vals[0].map(String), ix = h.indexOf('id_plan');
      for (let i = vals.length - 1; i >= 1; i--) if (String(vals[i][ix]) === planId) shPlan.deleteRow(i + 1);
    }
    throw e;
  }
  return { ok:true, id_plan:planId, status:'DRAFT' };
}

function recordPlanningKpiActual(token, payload) {
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA','PETUGAS_UNIT']);
  const p = payload || {};
  const kpis = readTableAsObjects_(ctx.ss, 'tb_plan_kpi');
  const kpi = kpis.find(function (x) { return String(x.id_kpi) === String(p.id_kpi); });
  if (!kpi) throw new Error('Indikator tidak ditemukan.');
  const unit = planningCheckUnit_(ctx.session, ctx.role, kpi.kode_unit, false);
  const plans = readTableAsObjects_(ctx.ss, 'tb_plan_header');
  const plan = plans.find(function (x) { return x.id_plan === kpi.id_plan; });
  if (!plan || String(plan.status).toUpperCase() !== 'APPROVED') throw new Error('Realisasi hanya dapat dicatat pada rencana yang telah disahkan.');
  const period = String(p.periode || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period < plan.periode_mulai.substring(0,7) || period > plan.periode_selesai.substring(0,7)) throw new Error('Periode realisasi di luar periode rencana.');
  const value = Number(p.nilai_realisasi);
  if (!isFinite(value) || value < 0) throw new Error('Nilai realisasi harus angka non-negatif.');
  const rows = readTableAsObjects_(ctx.ss, 'tb_plan_kpi_actual');
  const existing = rows.find(function (x) { return x.id_kpi === kpi.id_kpi && x.periode === period; });
  if (existing) throw new Error('Realisasi periode ini sudah ada. Gunakan proses koreksi berversi, bukan menimpa.');
  const id = generateId_('PAC');
  appendObjectRow_(ctx.ss, 'tb_plan_kpi_actual', { id_actual:id, id_plan:plan.id_plan, id_kpi:kpi.id_kpi, kode_unit:unit, periode:period,
    nilai_realisasi:value, catatan:String(p.catatan || '').trim(), sumber_realisasi:String(kpi.sumber_data || 'MANUAL'),
    evidence_ref:String(p.evidence_ref || '').trim(), created_by:ctx.session.user_id, created_at:nowWibIso_() });
  try {
    planningAudit_(ctx.ss, ctx.session, 'RECORD_PLANNING_KPI_ACTUAL', id, 'Input realisasi KPI ' + kpi.nama_indikator + ' periode ' + period);
  } catch (auditError) {
    const sh = ctx.ss.getSheetByName('tb_plan_kpi_actual');
    if (sh && sh.getLastRow() > 1) {
      const values = sh.getDataRange().getValues(), headers = values[0].map(String), idx = headers.indexOf('id_actual');
      for (let i = values.length - 1; i >= 1; i--) if (String(values[i][idx]) === id) { sh.deleteRow(i + 1); break; }
    }
    throw new Error('AUDIT_REQUIRED: Realisasi dibatalkan karena audit gagal dicatat: ' + auditError.message);
  }
  return { ok:true, id_actual:id };
}

function evaluatePlanningEarlyWarnings(token, fiscalYear) {
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA','PENGAWAS','PENASIHAT','SEKRETARIS']);
  const year = parseInt(fiscalYear,10) || new Date().getFullYear();
  const plans = readTableAsObjects_(ctx.ss, 'tb_plan_header').filter(function (p) { return String(p.status).toUpperCase() === 'APPROVED' && Number(p.tahun_anggaran) <= year && String(p.periode_mulai).substring(0,4) <= String(year) && String(p.periode_selesai).substring(0,4) >= String(year); });
  const kpis = readTableAsObjects_(ctx.ss, 'tb_plan_kpi');
  const actuals = readTableAsObjects_(ctx.ss, 'tb_plan_kpi_actual');
  const existing = readTableAsObjects_(ctx.ss, 'tb_plan_ews_alert');
  const monthNow = new Date().getFullYear() === year ? new Date().getMonth()+1 : (new Date().getFullYear() > year ? 12 : 0);
  const alerts = [];
  plans.forEach(function (plan) {
    kpis.filter(function (k) { return k.id_plan === plan.id_plan && String(k.status_aktif).toUpperCase() === 'AKTIF'; }).forEach(function (kpi) {
      if (ctx.role === 'PETUGAS_UNIT' && String(ctx.session.kode_unit_akses).toUpperCase().split(',').indexOf(String(kpi.kode_unit).toUpperCase()) < 0 && String(ctx.session.kode_unit_akses).toUpperCase() !== 'ALL') return;
      const elapsed = Math.max(0, Math.min(12, monthNow));
      if (!elapsed) return;
      const sum = actuals.filter(function (a) { return a.id_kpi === kpi.id_kpi && a.periode <= year + '-' + String(elapsed).padStart(2,'0'); }).reduce(function (n,a) { return n + Number(a.nilai_realisasi || 0); },0);
      const target = Number(kpi.target_value || 0) * elapsed / 12;
      if (target <= 0) return;
      const pct = sum / target * 100;
      let severity = '';
      if (kpi.arah_kinerja === 'LOWER') {
        if (pct > 120) severity = 'DANGER'; else if (pct > 100) severity = 'WARNING';
      } else {
        if (pct < 60) severity = 'DANGER'; else if (pct < 80) severity = 'WARNING';
      }
      if (!severity) return;
      const ruleCode = 'KPI_CUMULATIVE_V1';
      const keyExists = existing.some(function (a) { return a.id_plan === plan.id_plan && a.id_kpi === kpi.id_kpi && a.periode_evaluasi === year + '-' + String(elapsed).padStart(2,'0') && a.rule_code === ruleCode; });
      if (keyExists) return;
      const alertId = generateId_('EWS');
      appendObjectRow_(ctx.ss, 'tb_plan_ews_alert', { id_alert:alertId, id_plan:plan.id_plan, id_kpi:kpi.id_kpi, kode_unit:kpi.kode_unit,
        periode_evaluasi:year + '-' + String(elapsed).padStart(2,'0'), target_kumulatif:target, realisasi_kumulatif:sum,
        capaian_persen:Number(pct.toFixed(2)), severity:severity, rule_code:ruleCode, status:'OPEN', created_at:nowWibIso_() });
      alerts.push({ id_alert:alertId, nama_indikator:kpi.nama_indikator, kode_unit:kpi.kode_unit, target_kumulatif:target, realisasi_kumulatif:sum, capaian_persen:Number(pct.toFixed(2)), severity:severity });
    });
  });
  return { ok:true, evaluated_year:year, created_count:alerts.length, alerts:alerts, note:'Peringatan KPI berbasis aturan kumulatif V1; bukan penilaian otomatis atas fraud atau penyimpangan.' };
}

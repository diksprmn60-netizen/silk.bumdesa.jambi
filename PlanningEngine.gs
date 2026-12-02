/**
 * SILK BUMDesa — Planning, Budgeting & Performance Control (foundation)
 * Tenant-local schema is additive and lazily initialized. No Master DB mutation.
 */
const PLANNING_DB_SCHEMA_ = {
  tb_plan_header: ['id_plan','nama_rencana','jenis_rencana','periode_mulai','periode_selesai','tahun_anggaran','scope_type','kode_unit','status','versi','baseline_json','dasar_penetapan','created_by','created_at','submitted_by','submitted_at','approved_by','approved_at','reviewed_by','reviewed_at','review_note','ratification_body','ratification_reference','ratification_date'],
  tb_plan_objective: ['id_objective','id_plan','kode_unit','sasaran','uraian','perspektif','prioritas','status_aktif'],
  tb_plan_kpi: ['id_kpi','id_plan','id_objective','kode_unit','nama_indikator','definisi','satuan','arah_kinerja','baseline_value','target_value','frekuensi','sumber_data','status_aktif'],
  tb_plan_budget: ['id_budget','id_plan','kode_unit','tahun_anggaran','nama_anggaran','status','versi','total_anggaran','total_pendapatan','total_beban','total_investasi','total_modal_kerja','total_arus_kas','created_by','created_at','submitted_at','approved_at'],
  tb_plan_budget_line: ['id_line','id_budget','kode_unit','periode_bulan','kode_akun','jenis_anggaran','uraian','nominal','created_at'],
  tb_plan_kpi_actual: ['id_actual','id_plan','id_kpi','kode_unit','periode','nilai_realisasi','catatan','sumber_realisasi','evidence_ref','created_by','created_at'],
  tb_plan_ews_rule: ['id_rule','kode_indikator','kode_unit','operator','threshold_value','severity','aktif','created_by','created_at'],
  tb_plan_ews_alert: ['id_alert','id_plan','id_kpi','kode_unit','periode_evaluasi','target_kumulatif','realisasi_kumulatif','capaian_persen','severity','rule_code','status','created_at','closed_by','closed_at','resolution_note'],
  tb_plan_action: ['id_action','id_alert','id_plan','kode_unit','uraian_tindakan','penanggung_jawab','target_selesai','status','evidence_ref','created_by','created_at','verified_by','verified_at'],
  tb_plan_version: ['id_version','id_plan','versi','snapshot_json','alasan_perubahan','created_by','created_at'],
  tb_plan_workflow_log: ['id_log','id_plan','aksi','status_sebelum','status_sesudah','aktor_user_id','aktor_username','aktor_role','catatan','waktu_wib'],
  tb_schema_registry: ['schema_key','schema_version','schema_checksum','status','applied_at','applied_by'],
  tb_schema_migration_log: ['id_migration','schema_key','migration_key','from_version','to_version','status','started_at','finished_at','actor_user_id','actor_username','actor_role','detail_json','error_message']
};

// Bump this value whenever PLANNING_DB_SCHEMA_ changes intentionally.
const PLANNING_SCHEMA_VERSION_ = 2;

function planningSchemaBuildPlan_(schema, snapshots) {
  const plan = { createSheets: [], initializeSheets: [], appendColumns: {}, changed: false, details: [] };
  Object.keys(schema).forEach(function (name) {
    const expected = schema[name];
    const expectedSeen = Object.create(null);
    expected.forEach(function (header) {
      const key = String(header || '').trim().toLowerCase();
      if (!key || expectedSeen[key]) throw new Error('PLANNING_SCHEMA_INVALID: Definisi header kosong/duplikat pada ' + name);
      expectedSeen[key] = true;
    });
    const snap = snapshots[name];
    if (!snap || !snap.exists) {
      plan.createSheets.push(name);
      plan.details.push({ sheet: name, action: 'CREATE_TABLE', columns: expected.slice() });
      plan.changed = true;
      return;
    }
    const actual = (snap.headers || []).map(function (value) { return String(value === null || value === undefined ? '' : value).trim(); });
    if (!actual.length) {
      if (snap.hasData) throw new Error('PLANNING_SCHEMA_INVALID: Header kosong tetapi sheet berisi data pada ' + name);
      plan.initializeSheets.push(name);
      plan.details.push({ sheet: name, action: 'INITIALIZE_HEADER', columns: expected.slice() });
      plan.changed = true;
      return;
    }
    const seen = Object.create(null);
    actual.forEach(function (header) {
      const key = header.toLowerCase();
      if (!key) throw new Error('PLANNING_SCHEMA_INVALID: Header kosong di tengah/awal baris header pada ' + name);
      if (seen[key]) throw new Error('PLANNING_SCHEMA_INVALID: Header duplikat (tidak peka huruf besar/kecil) pada ' + name + ': ' + header);
      seen[key] = true;
    });
    const missing = expected.filter(function (header) { return !seen[String(header).toLowerCase()]; });
    if (missing.length) {
      plan.appendColumns[name] = missing;
      plan.details.push({ sheet: name, action: 'APPEND_COLUMNS', columns: missing.slice() });
      plan.changed = true;
    }
  });
  return plan;
}

function planningSchemaChecksum_(schema) {
  const canonical = Object.keys(schema).sort().map(function (name) {
    return name + ':' + schema[name].join('|');
  }).join('\\n');
  // Stable FNV-1a checksum; used for drift detection, not cryptographic security.
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ('00000000' + (hash >>> 0).toString(16)).slice(-8);
}

function planningSchemaSnapshots_(ss, schema) {
  const snapshots = {};
  Object.keys(schema).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      snapshots[name] = { exists: false, headers: [], hasData: false };
      return;
    }
    const lastCol = sh.getLastColumn();
    const lastRow = sh.getLastRow();
    snapshots[name] = {
      exists: true,
      headers: lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [],
      hasData: lastRow > 1
    };
  });
  return snapshots;
}

function planningSchemaGetRegistry_(ss) {
  const rows = readTableAsObjects_(ss, 'tb_schema_registry');
  const matches = rows.filter(function (row) { return String(row.schema_key || '') === 'PLANNING_TENANT'; });
  if (matches.length > 1) throw new Error('PLANNING_SCHEMA_REGISTRY_DUPLICATE: Lebih dari satu registry PLANNING_TENANT.');
  return matches.length ? matches[0] : null;
}

function planningSchemaValidateRegistry_(registry, targetVersion, checksum) {
  if (!registry) return 0;
  const version = Number(registry.schema_version);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('PLANNING_SCHEMA_REGISTRY_INVALID: Versi schema registry tidak valid.');
  }
  if (String(registry.status || '') !== 'APPLIED') {
    throw new Error('PLANNING_SCHEMA_REGISTRY_INVALID: Status registry bukan APPLIED.');
  }
  if (version > targetVersion) {
    throw new Error('PLANNING_SCHEMA_NEWER_VERSION: Tenant schema version ' + version + ' lebih baru daripada kode ' + targetVersion + '.');
  }
  if (version === targetVersion && String(registry.schema_checksum || '') !== checksum) {
    throw new Error('PLANNING_SCHEMA_CHECKSUM_MISMATCH: Definisi schema berubah tanpa menaikkan PLANNING_SCHEMA_VERSION_. Bump versi dan siapkan migrasi eksplisit.');
  }
  return version;
}

function planningSchemaUpdateLog_(ss, migrationId, patch) {
  if (!updateRowByKey_(ss, 'tb_schema_migration_log', 'id_migration', migrationId, patch)) {
    throw new Error('PLANNING_SCHEMA_LOG_UPDATE_FAILED: Catatan migrasi tidak ditemukan: ' + migrationId);
  }
}

function ensurePlanningSchema_(ss, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let migrationId = '';
  let logStarted = false;
  try {
    const snapshots = planningSchemaSnapshots_(ss, PLANNING_DB_SCHEMA_);
    const plan = planningSchemaBuildPlan_(PLANNING_DB_SCHEMA_, snapshots);
    const checksum = planningSchemaChecksum_(PLANNING_DB_SCHEMA_);
    const actorInfo = actor || {};
    const actorId = String(actorInfo.user_id || 'SYSTEM');
    const actorName = String(actorInfo.username || 'SYSTEM');
    const actorRole = String(actorInfo.role || 'SYSTEM');

    // Metadata tables are initialized first so every subsequent schema change is traceable.
    ['tb_schema_registry','tb_schema_migration_log'].forEach(function (name) {
      if (plan.createSheets.indexOf(name) >= 0) {
        const sh = ss.insertSheet(name);
        sh.getRange(1, 1, 1, PLANNING_DB_SCHEMA_[name].length).setValues([PLANNING_DB_SCHEMA_[name]]);
      } else if (plan.initializeSheets.indexOf(name) >= 0) {
        const sh = ss.getSheetByName(name);
        sh.getRange(1, 1, 1, PLANNING_DB_SCHEMA_[name].length).setValues([PLANNING_DB_SCHEMA_[name]]);
      }
    });

    // Re-read registry only after its table has a valid header.
    const registry = planningSchemaGetRegistry_(ss);
    const currentVersion = planningSchemaValidateRegistry_(registry, PLANNING_SCHEMA_VERSION_, checksum);

    const needsMigration = plan.changed || !registry || currentVersion < PLANNING_SCHEMA_VERSION_;
    if (!needsMigration) return { ok: true, changed: false, schema_version: currentVersion };

    migrationId = generateId_('MIG');
    const migrationKey = currentVersion < PLANNING_SCHEMA_VERSION_ ? 'PLANNING_SCHEMA_V' + PLANNING_SCHEMA_VERSION_ : 'PLANNING_SCHEMA_DRIFT_REPAIR';
    appendObjectRow_(ss, 'tb_schema_migration_log', {
      id_migration: migrationId, schema_key: 'PLANNING_TENANT', migration_key: migrationKey,
      from_version: currentVersion, to_version: PLANNING_SCHEMA_VERSION_, status: 'STARTED',
      started_at: nowWibIso_(), finished_at: '', actor_user_id: actorId,
      actor_username: actorName, actor_role: actorRole,
      detail_json: JSON.stringify(plan.details), error_message: ''
    });
    logStarted = true;

    // Apply only additive operations. Existing headers and all data rows are preserved.
    plan.createSheets.filter(function (name) { return name !== 'tb_schema_registry' && name !== 'tb_schema_migration_log'; })
      .forEach(function (name) {
        const sh = ss.insertSheet(name);
        sh.getRange(1, 1, 1, PLANNING_DB_SCHEMA_[name].length).setValues([PLANNING_DB_SCHEMA_[name]]);
      });
    plan.initializeSheets.filter(function (name) { return name !== 'tb_schema_registry' && name !== 'tb_schema_migration_log'; })
      .forEach(function (name) {
        const sh = ss.getSheetByName(name);
        sh.getRange(1, 1, 1, PLANNING_DB_SCHEMA_[name].length).setValues([PLANNING_DB_SCHEMA_[name]]);
      });
    Object.keys(plan.appendColumns).forEach(function (name) {
      const missing = plan.appendColumns[name];
      const sh = ss.getSheetByName(name);
      sh.getRange(1, sh.getLastColumn() + 1, 1, missing.length).setValues([missing]);
    });

    const registryPatch = {
      schema_key: 'PLANNING_TENANT', schema_version: PLANNING_SCHEMA_VERSION_,
      schema_checksum: checksum, status: 'APPLIED',
      applied_at: nowWibIso_(), applied_by: actorId + ':' + actorName + ':' + actorRole
    };
    if (!updateRowByKey_(ss, 'tb_schema_registry', 'schema_key', 'PLANNING_TENANT', registryPatch)) {
      appendObjectRow_(ss, 'tb_schema_registry', registryPatch);
    }
    planningSchemaUpdateLog_(ss, migrationId, {
      status: 'SUCCEEDED', finished_at: nowWibIso_(),
      detail_json: JSON.stringify({ operations: plan.details, schema_checksum: checksum }),
      error_message: ''
    });
    return { ok: true, changed: true, schema_version: PLANNING_SCHEMA_VERSION_, migration_id: migrationId };
  } catch (error) {
    if (logStarted && migrationId) {
      try {
        planningSchemaUpdateLog_(ss, migrationId, {
          status: 'FAILED', finished_at: nowWibIso_(),
          error_message: String(error && error.message || error)
        });
      } catch (logError) {
        Logger.log('PLANNING_SCHEMA_LOG_FAILURE: ' + String(logError && logError.message || logError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function planningSession_(token, roles) {
  // Resolve the effective tenant role first, then enforce the BPKP_DEV-managed
  // authorization policy on the server. UI visibility is never the security boundary.
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES.filter(function (r) { return r !== 'SUPER_ADMIN'; }));
  const role = getEffectiveRoleForSession_(session);
  const allowed = getConfiguredRolesForGuard_(roles);
  if (allowed.indexOf(role) < 0) throw new Error('FORBIDDEN: Role ' + role + ' tidak memiliki kewenangan untuk tindakan perencanaan ini.');
  const ss = getTenantDb_(session);
  ensurePlanningSchema_(ss, { user_id: session.user_id, username: session.username, role: role });
  return { session: session, ss: ss, role: role };
}

function planningCheckUnit_(session, role, kodeUnit, allowConsolidated) {
  const unit = String(kodeUnit || '').trim().toUpperCase();
  if (role === 'PETUGAS_UNIT' && !unit) throw new Error('SCOPE_REQUIRED: Petugas Unit wajib menggunakan rencana/unit yang ditugaskan.');
  if (unit) {
    const units = readTableAsObjects_(getTenantDb_(session), 'tb_unit_usaha');
    if (!units.some(function (u) { return String(u.kode_unit).toUpperCase() === unit && String(u.status_aktif).toUpperCase() === 'AKTIF'; })) {
      throw new Error('UNIT_INVALID: Unit usaha tidak ditemukan atau tidak aktif.');
    }
  } else if (!allowConsolidated) {
    throw new Error('UNIT_REQUIRED: Unit usaha wajib dipilih.');
  }
  if (role === 'PETUGAS_UNIT') assertUnitAccess_(session, unit);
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
  const ctx = planningSession_(token, SECURITY_CONFIG.VALID_ROLES.filter(function (r) { return r !== 'SUPER_ADMIN' && r !== 'BPKP_DEV'; }));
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
  const workflowLock = LockService.getScriptLock();
  workflowLock.waitLock(30000);
  try {
  const p = payload || {};
  const type = String(p.jenis_rencana || 'TAHUNAN').toUpperCase();
  if (['STRATEGIS','TAHUNAN'].indexOf(type) < 0) throw new Error('Jenis rencana tidak valid.');
  const start = String(p.periode_mulai || ''), end = String(p.periode_selesai || '');
  if (!planningIsIsoDate_(start) || !planningIsIsoDate_(end) || end < start) throw new Error('Periode rencana tidak valid.');
  const years = Number(end.substring(0,4)) - Number(start.substring(0,4)) + 1;
  if ((type === 'STRATEGIS' && (years < 3 || years > 5)) || (type === 'TAHUNAN' && years !== 1)) throw new Error('Rencana strategis harus 3–5 tahun; rencana tahunan tepat satu tahun.');
  const scope = String(p.scope_type || 'KONSOLIDASI').toUpperCase();
  if (['KONSOLIDASI','UNIT'].indexOf(scope) < 0) throw new Error('Scope rencana tidak valid.');
  const unit = planningCheckUnit_(ctx.session, ctx.role, scope === 'UNIT' ? p.kode_unit : '', scope === 'KONSOLIDASI');
  const name = String(p.nama_rencana || '').trim();
  if (!name || name.length > 160) throw new Error('Nama rencana wajib diisi dan maksimal 160 karakter.');
  const basis = String(p.dasar_penetapan || '').trim();
  if (basis.length > 250) throw new Error('Referensi dasar penetapan maksimal 250 karakter.');
  const planId = generateId_('PLN'), now = nowWibIso_();
  const row = {
    id_plan: planId, nama_rencana: name, jenis_rencana: type, periode_mulai: start, periode_selesai: end,
    tahun_anggaran: Number(start.substring(0,4)), scope_type: scope, kode_unit: unit,
    status: 'DRAFT', versi: 1, baseline_json: '', dasar_penetapan: basis,
    created_by: ctx.session.user_id, created_at: now
  };
  appendObjectRow_(ctx.ss, 'tb_plan_header', row);
  try {
    const objectives = Array.isArray(p.objectives) ? p.objectives : [];
    const kpis = Array.isArray(p.kpis) ? p.kpis : [];
    if (objectives.length > 100 || kpis.length > 300) throw new Error('Jumlah sasaran/indikator melebihi batas.');
    const objIds = {};
    const objRows = objectives.map(function (o) {
      const sasaran=String(o.sasaran||'').trim(), perspektif=String(o.perspektif||'KEUANGAN').toUpperCase();
      if(!sasaran||sasaran.length>160||String(o.uraian||'').length>500)throw new Error('Sasaran wajib diisi (maks. 160 karakter); uraian maksimal 500 karakter.');
      if(['KEUANGAN','PELANGGAN','PROSES_INTERNAL','PEMBELAJARAN'].indexOf(perspektif)<0)throw new Error('Perspektif sasaran tidak valid.');
      const id = generateId_('OBJ'); objIds[String(o.client_key || sasaran)] = id;
      return { id_objective:id, id_plan:planId, kode_unit:unit, sasaran:sasaran, uraian:String(o.uraian || '').trim(), perspektif:perspektif, prioritas:Number(o.prioritas || 3), status_aktif:'AKTIF' };
    });
    if (objRows.some(function (o) { return !o.sasaran; })) throw new Error('Nama sasaran tidak boleh kosong.');
    if (objRows.length) appendObjectsBatch_(ctx.ss, 'tb_plan_objective', objRows);
    const kpiRows = kpis.map(function (k) {
      const target = Number(k.target_value), baseline=Number(k.baseline_value||0), kpiName=String(k.nama_indikator||'').trim(), unitName=String(k.satuan||'').trim();
      const objectiveId=objIds[String(k.objective_key || '')] || '';
      if (!kpiName || kpiName.length>160 || !unitName || unitName.length>30 || !isFinite(target) || target<0 || !isFinite(baseline) || baseline<0) throw new Error('Nama indikator, satuan, baseline dan target harus valid (angka non-negatif).');
      if(!objectiveId)throw new Error('Setiap KPI wajib terhubung ke sasaran.');
      const direction=String(k.arah_kinerja||'HIGHER').toUpperCase(),frequency=String(k.frekuensi||'BULANAN').toUpperCase(),source=String(k.sumber_data||'MANUAL').toUpperCase();
      if(['HIGHER','LOWER'].indexOf(direction)<0||['BULANAN','TRIWULAN','SEMESTER','TAHUNAN'].indexOf(frequency)<0||['MANUAL','SILK'].indexOf(source)<0)throw new Error('Arah, frekuensi, atau sumber KPI tidak valid.');
      if(String(k.definisi||'').length>500)throw new Error('Definisi KPI maksimal 500 karakter.');
      return { id_kpi:generateId_('KPI'), id_plan:planId, id_objective:objectiveId, kode_unit:unit,
        nama_indikator:kpiName, definisi:String(k.definisi || '').trim(), satuan:unitName,
        arah_kinerja:direction, baseline_value:baseline, target_value:target, frekuensi:frequency,
        sumber_data:source, status_aktif:'AKTIF' };
    });
    if (kpiRows.length) appendObjectsBatch_(ctx.ss, 'tb_plan_kpi', kpiRows);
    const snapshot = { header: row, objectives: objRows, kpis: kpiRows };
    if (JSON.stringify(snapshot).length > 45000) throw new Error('Snapshot rencana terlalu besar untuk disimpan aman di satu sel. Kurangi jumlah/panjang sasaran dan KPI.');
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
  } finally {
    workflowLock.releaseLock();
  }
}

function recordPlanningKpiActual(token, payload) {
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA','PETUGAS_UNIT']);
  const workflowLock = LockService.getScriptLock();
  workflowLock.waitLock(30000);
  try {
  const p = payload || {};
  const kpis = readTableAsObjects_(ctx.ss, 'tb_plan_kpi');
  const kpi = kpis.find(function (x) { return String(x.id_kpi) === String(p.id_kpi); });
  if (!kpi) throw new Error('Indikator tidak ditemukan.');
  if (String(kpi.sumber_data).toUpperCase() === 'SILK') throw new Error('KPI bersumber SILK belum menerima input manual; integrasi data otomatis belum diaktifkan.');
  const plans = readTableAsObjects_(ctx.ss, 'tb_plan_header');
  const plan = plans.find(function (x) { return x.id_plan === kpi.id_plan; });
  if (!plan || String(plan.status).toUpperCase() !== 'APPROVED') throw new Error('Realisasi hanya dapat dicatat pada rencana yang telah disahkan.');
  const allowConsolidated = String(plan.scope_type).toUpperCase() === 'KONSOLIDASI' && !String(kpi.kode_unit || '').trim();
  const unit = planningCheckUnit_(ctx.session, ctx.role, kpi.kode_unit, allowConsolidated);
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
  } finally {
    workflowLock.releaseLock();
  }
}

function evaluatePlanningEarlyWarnings(token, fiscalYear) {
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA','PENGAWAS','PENASIHAT','SEKRETARIS']);
  const year = parseInt(fiscalYear,10) || new Date().getFullYear();
  const plans = readTableAsObjects_(ctx.ss, 'tb_plan_header').filter(function (p) { return String(p.status).toUpperCase() === 'APPROVED' && String(p.jenis_rencana).toUpperCase() === 'TAHUNAN' && Number(p.tahun_anggaran) === year; });
  const kpis = readTableAsObjects_(ctx.ss, 'tb_plan_kpi');
  const actuals = readTableAsObjects_(ctx.ss, 'tb_plan_kpi_actual');
  const existing = readTableAsObjects_(ctx.ss, 'tb_plan_ews_alert');
  const monthNow = new Date().getFullYear() === year ? new Date().getMonth()+1 : (new Date().getFullYear() > year ? 12 : 0);
  const alerts = [];
  plans.forEach(function (plan) {
    kpis.filter(function (k) { return k.id_plan === plan.id_plan && String(k.status_aktif).toUpperCase() === 'AKTIF' && String(k.frekuensi).toUpperCase() === 'BULANAN'; }).forEach(function (kpi) {
      if (ctx.role === 'PETUGAS_UNIT' && String(ctx.session.kode_unit_akses).toUpperCase().split(',').indexOf(String(kpi.kode_unit).toUpperCase()) < 0 && String(ctx.session.kode_unit_akses).toUpperCase() !== 'ALL') return;
      const elapsed = Math.max(0, Math.min(12, monthNow));
      if (!elapsed) return;
      const actualRows = actuals.filter(function (a) { return a.id_kpi === kpi.id_kpi && a.periode <= year + '-' + String(elapsed).padStart(2,'0'); });
      const sum = actualRows.reduce(function (n,a) { return n + Number(a.nilai_realisasi || 0); },0);
      const target = Number(kpi.target_value || 0) * elapsed / 12;
      if (target <= 0) return;
      const pct = sum / target * 100;
      let severity = actualRows.length === 0 ? 'NO_DATA' : '';
      if (severity) {
        // Missing monthly actual is distinct from measured under-performance.
      } else if (kpi.arah_kinerja === 'LOWER') {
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
      try {
        planningAudit_(ctx.ss, ctx.session, 'CREATE_PLANNING_EWS_ALERT', alertId, 'Alert '+severity+' KPI '+kpi.nama_indikator+' periode '+year+'-'+String(elapsed).padStart(2,'0'));
      } catch (auditError) {
        planningDeleteRowsByField_(ctx.ss, 'tb_plan_ews_alert', 'id_alert', alertId);
        throw new Error('Alert dibatalkan karena audit gagal dicatat: '+auditError.message);
      }
      alerts.push({ id_alert:alertId, nama_indikator:kpi.nama_indikator, kode_unit:kpi.kode_unit, target_kumulatif:target, realisasi_kumulatif:sum, capaian_persen:Number(pct.toFixed(2)), severity:severity });
    });
  });
  return { ok:true, evaluated_year:year, created_count:alerts.length, alerts:alerts, note:'Peringatan KPI berbasis aturan kumulatif V1; bukan penilaian otomatis atas fraud atau penyimpangan.' };
}


/**
 * Strict COA nature validation for budget categories.
 * ARUS_KAS is a separate cash forecast view and is never folded into P&L/budget totals.
 */
function planningCoaGroupCode_(rawGroup) {
  const value = String(rawGroup || '').trim().toUpperCase();
  // Canonical Master/tenant values are prefixed with account class numbers.
  const match = value.match(/^([1-7])\s*-/);
  if (match) {
    return {
      '1':'ASET', '2':'KEWAJIBAN', '3':'EKUITAS', '4':'PENDAPATAN',
      '5':'HPP', '6':'BEBAN', '7':'LAIN_LAIN'
    }[match[1]];
  }
  // Keep compatibility with legacy/custom tenant COA labels.
  if (value === 'ASET' || value === 'KEWAJIBAN' || value === 'EKUITAS' ||
      value === 'PENDAPATAN' || value === 'HPP' || value === 'BEBAN') return value;
  return '';
}

function planningBudgetCoaCompatible_(kind, coa) {
  const k = String(kind || '').trim().toUpperCase();
  const group = planningCoaGroupCode_(coa && coa.golongan);
  const subtype = String(coa && coa.sub_tipe || '').trim().toUpperCase();
  const lak = String(coa && coa.kategori_lak_default || '').trim().toUpperCase();
  const code = String(coa && coa.kode_akun || '').trim();

  // Group 7 is intentionally disambiguated by subtype; its label contains
  // both income and expense accounts.
  if (k === 'PENDAPATAN') {
    return group === 'PENDAPATAN' ||
      (group === 'LAIN_LAIN' && subtype === 'PENDAPATAN_LAIN');
  }
  if (k === 'BEBAN') {
    return group === 'BEBAN' || group === 'HPP' ||
      (group === 'LAIN_LAIN' && ['BEBAN_LAIN','BEBAN_PAJAK'].indexOf(subtype) >= 0);
  }
  if (k === 'INVESTASI') {
    return group === 'ASET' &&
      (['ASET_TANAH','ASET_TETAP','ASET_TAKBERWUJUD'].indexOf(subtype) >= 0 ||
       /^INV_/.test(lak));
  }
  if (k === 'MODAL_KERJA') {
    if (group === 'ASET') {
      const currentAssetSubtype = [
        'KAS_BANK','SETARA_KAS','PIUTANG','PERSEDIAAN','PERSEDIAAN_DAGANG','BAHAN_BAKU',
        'PERSEDIAAN_PRODUKSI','DEPOSIT_AGEN','RK_UNIT'
      ];
      // UMUM is used by several current-asset detail accounts (ATK,
      // prepayments, tax credits and other current assets). Restrict it to
      // the 1.1 current-asset account branch, not long-term/other assets.
      return currentAssetSubtype.indexOf(subtype) >= 0 ||
        (subtype === 'UMUM' && /^1\.1\./.test(code));
    }
    if (group === 'KEWAJIBAN') {
      return [
        'UTANG_USAHA','UTANG_JANGKA_PENDEK','DEPOSIT_PELANGGAN',
        'PENDAPATAN_DIMUKA','UTANG_BAGI_HASIL','TITIPAN_AGEN'
      ].indexOf(subtype) >= 0;
    }
    return false;
  }
  if (k === 'ARUS_KAS') {
    // Actual Master/tenant LAK codes use OP_, INV_, and DAN_. Explicitly
    // exclude NON_KAS and INTERNAL_KAS_BANK: neither is a cash-flow class.
    return /^(OP_|INV_|DAN_|OPERASI_|INVESTASI_|PENDANAAN_|KAS_IN_OUT)/.test(lak);
  }
  return false;
}


function planningBudgetTotals_(lines) {
  const totals = { PENDAPATAN:0, BEBAN:0, INVESTASI:0, MODAL_KERJA:0, ARUS_KAS:0 };
  (lines || []).forEach(function (line) {
    const kind = String(line.jenis_anggaran || '').toUpperCase();
    if (Object.prototype.hasOwnProperty.call(totals, kind)) totals[kind] += Number(line.nominal || 0);
  });
  return totals;
}

function savePlanningBudget(token, payload) {
  // Resolve auth/schema before taking the mutation lock (schema initialization also uses ScriptLock).
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const p = payload || {};
    const plans = readTableAsObjects_(ctx.ss, 'tb_plan_header');
    const plan = plans.find(function (x) { return String(x.id_plan) === String(p.id_plan); });
    if (!plan || ['DRAFT','RETURNED'].indexOf(String(plan.status).toUpperCase()) < 0) throw new Error('Anggaran hanya dapat dibuat untuk rencana DRAFT/RETURNED.');
    const year = Number(p.tahun_anggaran || plan.tahun_anggaran);
    if (!Number.isInteger(year) || year < Number(plan.periode_mulai.substring(0,4)) || year > Number(plan.periode_selesai.substring(0,4))) throw new Error('Tahun anggaran di luar periode rencana.');
    const budgetName = String(p.nama_anggaran || ('Anggaran ' + year)).trim();
    if (!budgetName || budgetName.length > 160) throw new Error('Nama anggaran wajib diisi dan maksimal 160 karakter.');
    const unit = planningCheckUnit_(ctx.session, ctx.role, plan.kode_unit, String(plan.scope_type).toUpperCase() === 'KONSOLIDASI');
    const lines = Array.isArray(p.lines) ? p.lines : [];
    if (!lines.length || lines.length > 300) throw new Error('Anggaran harus memiliki 1–300 baris.');
    const coaMap = getCoaMap_(ctx.ss);
    const clean = lines.map(function (line) {
      const code = String(line.kode_akun || '').trim();
      const coa = coaMap[code];
      if (!coa || String(coa.status_aktif).toUpperCase() !== 'AKTIF') throw new Error('COA tidak aktif/tidak ditemukan: ' + code);
      if (coa.tipe_baris && /HEADER|GROUP|INDUK/i.test(String(coa.tipe_baris))) throw new Error('COA induk tidak dapat dipakai pada anggaran: ' + code);
      if (coa.level !== '' && coa.level !== null && coa.level !== undefined && Number(coa.level) < 4) throw new Error('Pilih akun COA detail: ' + code);
      const month = String(line.periode_bulan || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.substring(0,4)) !== year || month < String(plan.periode_mulai).substring(0,7) || month > String(plan.periode_selesai).substring(0,7)) throw new Error('Periode anggaran harus bulan dalam rentang rencana.');
      const amount = Number(line.nominal);
      if (!isFinite(amount) || amount < 0 || amount > 1000000000000000) throw new Error('Nominal anggaran harus angka non-negatif dan tidak melebihi batas sistem.');
      if (String(line.uraian || '').length > 200) throw new Error('Uraian anggaran maksimal 200 karakter.');
      const kind = String(line.jenis_anggaran || '').toUpperCase();
      if (['PENDAPATAN','BEBAN','INVESTASI','MODAL_KERJA','ARUS_KAS'].indexOf(kind) < 0) throw new Error('Jenis anggaran tidak valid.');
      if (!planningBudgetCoaCompatible_(kind, coa)) throw new Error('Jenis anggaran ' + kind + ' tidak sesuai dengan sifat COA ' + code + ' (' + String(coa.golongan || '-') + '/' + String(coa.sub_tipe || '-') + ').');
      const lineUnit = String(line.kode_unit || unit || '').trim().toUpperCase();
      if (String(plan.scope_type).toUpperCase() === 'UNIT' && lineUnit !== unit) throw new Error('Unit pada rincian harus sama dengan unit rencana.');
      if (lineUnit) planningCheckUnit_(ctx.session, ctx.role, lineUnit, false);
      return { id_line:generateId_('PBL'), kode_unit:lineUnit, periode_bulan:month, kode_akun:code, jenis_anggaran:kind,
        uraian:String(line.uraian || '').trim(), nominal:amount, created_at:nowWibIso_() };
    });
    const allPlanBudgets = readTableAsObjects_(ctx.ss, 'tb_plan_budget').filter(function (b) { return b.id_plan === plan.id_plan; });
    const existing = allPlanBudgets.filter(function (b) { return ['DRAFT','RETURNED'].indexOf(String(b.status).toUpperCase()) >= 0; });
    const version = allPlanBudgets.reduce(function (n,b) { return Math.max(n, Number(b.versi || 0)); }, 0) + 1;
    const budgetId = generateId_('BDG'), now = nowWibIso_();
    const totals = planningBudgetTotals_(clean);
    const header = { id_budget:budgetId, id_plan:plan.id_plan, kode_unit:unit, tahun_anggaran:year,
      nama_anggaran:budgetName, status:'DRAFT', versi:version,
      // Deprecated/undefined composite total: never sum unlike budget dimensions.
      total_anggaran:'',
      total_pendapatan:totals.PENDAPATAN, total_beban:totals.BEBAN,
      total_investasi:totals.INVESTASI, total_modal_kerja:totals.MODAL_KERJA,
      // Separate non-additive cash-flow forecast total.
      total_arus_kas:totals.ARUS_KAS,
      created_by:ctx.session.user_id, created_at:now };
    appendObjectRow_(ctx.ss, 'tb_plan_budget', header);
    try {
      existing.forEach(function (b) {
        planningUpdateRowField_(ctx.ss, 'tb_plan_budget', 'id_budget', b.id_budget, 'status', 'SUPERSEDED');
      });
      appendObjectsBatch_(ctx.ss, 'tb_plan_budget_line', clean.map(function (line) { line.id_budget=budgetId; return line; }));
      planningAudit_(ctx.ss, ctx.session, 'SAVE_PLANNING_BUDGET', budgetId, 'Membuat versi anggaran ' + version + ' untuk ' + plan.nama_rencana);
    } catch (e) {
      planningDeleteRowsByField_(ctx.ss, 'tb_plan_budget_line', 'id_budget', budgetId);
      planningDeleteRowsByField_(ctx.ss, 'tb_plan_budget', 'id_budget', budgetId);
      existing.forEach(function (b) { planningUpdateRowField_(ctx.ss, 'tb_plan_budget', 'id_budget', b.id_budget, 'status', b.status); });
      throw new Error('Anggaran dibatalkan karena proses audit/penyimpanan gagal. Pemulihan otomatis bersifat best-effort: ' + e.message);
    }
    return { ok:true, id_budget:budgetId, versi:version, totals:totals, line_count:clean.length };
  } finally {
    lock.releaseLock();
  }
}
function submitPlanningPlan(token, planId) {
  const ctx = planningSession_(token, ['DIREKTUR','SEKRETARIS','BENDAHARA']);
  const workflowLock = LockService.getScriptLock();
  workflowLock.waitLock(30000);
  try {
  const plan = readTableAsObjects_(ctx.ss, 'tb_plan_header').find(function (p) { return String(p.id_plan) === String(planId); });
  if (!plan || ['DRAFT','RETURNED'].indexOf(String(plan.status).toUpperCase()) < 0) throw new Error('Rencana tidak berada pada status yang dapat diajukan.');
  const objectives = readTableAsObjects_(ctx.ss, 'tb_plan_objective').filter(function (x) { return x.id_plan === plan.id_plan; });
  const kpis = readTableAsObjects_(ctx.ss, 'tb_plan_kpi').filter(function (x) { return x.id_plan === plan.id_plan; });
  const budgets = readTableAsObjects_(ctx.ss, 'tb_plan_budget').filter(function (b) { return b.id_plan === plan.id_plan && ['DRAFT','RETURNED'].indexOf(String(b.status).toUpperCase()) >= 0; });
  if (!objectives.length || !kpis.length || !budgets.length) throw new Error('Sebelum diajukan, rencana wajib memiliki sasaran, KPI, dan anggaran.');
  const budgetIds = {}; budgets.forEach(function (b) { budgetIds[b.id_budget] = true; });
  const lines = readTableAsObjects_(ctx.ss, 'tb_plan_budget_line').filter(function (l) { return budgetIds[l.id_budget]; });
  if (!lines.length) throw new Error('Anggaran belum memiliki rincian.');
  const now=nowWibIso_(), before=plan.status;
  const prior=budgets.map(function(b){return {id_budget:b.id_budget,status:b.status,submitted_at:b.submitted_at||''};});
  planningUpdatePlanFields_(ctx.ss, plan.id_plan, {status:'SUBMITTED',submitted_by:ctx.session.user_id,submitted_at:now});
  try {
    budgets.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status','SUBMITTED');planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'submitted_at',now);});
    planningWorkflow_(ctx.ss, ctx.session, plan.id_plan, 'SUBMIT', before, 'SUBMITTED', 'Diajukan untuk review');
    planningAudit_(ctx.ss, ctx.session, 'SUBMIT_PLANNING_PLAN', plan.id_plan, 'Mengajukan rencana ' + plan.nama_rencana);
  } catch (e) {
    planningUpdatePlanFields_(ctx.ss, plan.id_plan, {status:before,submitted_by:'',submitted_at:''});
    prior.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status',b.status);planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'submitted_at',b.submitted_at);});
    planningDeleteWorkflow_(ctx.ss, plan.id_plan, 'SUBMIT');
    throw new Error('Pengajuan dibatalkan karena audit gagal dicatat: ' + e.message);
  }
  return {ok:true,status:'SUBMITTED'};
  } finally {
    workflowLock.releaseLock();
  }
}
function reviewPlanningPlan(token, payload) {
  const ctx = planningSession_(token, ['DIREKTUR','BENDAHARA','PENGAWAS','PENASIHAT']);
  const workflowLock = LockService.getScriptLock();
  workflowLock.waitLock(30000);
  try {
  const p=payload||{}, plan=readTableAsObjects_(ctx.ss,'tb_plan_header').find(function(x){return x.id_plan===String(p.id_plan);});
  if(!plan || String(plan.status).toUpperCase()!=='SUBMITTED') throw new Error('Rencana tidak sedang menunggu review.');
  if(String(plan.created_by)===String(ctx.session.user_id)) throw new Error('Pemisahan tugas: penyusun tidak dapat mereview rencananya sendiri.');
  const note=String(p.catatan||'').trim(), decision=String(p.keputusan||'').toUpperCase();
  if(!note || note.length>1000) throw new Error('Catatan review wajib diisi (maksimal 1.000 karakter).');
  if(['RETURNED','READY_FOR_RATIFICATION'].indexOf(decision)<0) throw new Error('Keputusan review tidak valid.');
  const before=plan.status, now=nowWibIso_();
  const submittedBudgets=readTableAsObjects_(ctx.ss,'tb_plan_budget').filter(function(b){return b.id_plan===plan.id_plan&&String(b.status).toUpperCase()==='SUBMITTED';});
  planningUpdatePlanFields_(ctx.ss,plan.id_plan,{status:decision,reviewed_by:ctx.session.user_id,reviewed_at:now,review_note:note});
  try {
    if(decision==='RETURNED')submittedBudgets.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status','RETURNED');});
    planningWorkflow_(ctx.ss,ctx.session,plan.id_plan,'REVIEW',before,decision,note);
    planningAudit_(ctx.ss,ctx.session,'REVIEW_PLANNING_PLAN',plan.id_plan,'Review '+decision+': '+note);
  } catch (e) {
    planningUpdatePlanFields_(ctx.ss,plan.id_plan,{status:before,reviewed_by:'',reviewed_at:'',review_note:''});
    submittedBudgets.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status','SUBMITTED');});
    planningDeleteWorkflow_(ctx.ss,plan.id_plan,'REVIEW');
    throw new Error('Review dibatalkan karena audit gagal dicatat: '+e.message);
  }
  return {ok:true,status:decision};
  } finally {
    workflowLock.releaseLock();
  }
}
function recordPlanningRatification(token, payload) {
  const ctx = planningSession_(token, ['DIREKTUR']);
  const workflowLock = LockService.getScriptLock();
  workflowLock.waitLock(30000);
  try {
  const p=payload||{}, plan=readTableAsObjects_(ctx.ss,'tb_plan_header').find(function(x){return x.id_plan===String(p.id_plan);});
  if(!plan || String(plan.status).toUpperCase()!=='READY_FOR_RATIFICATION') throw new Error('Rencana belum siap dicatat pengesahannya.');
  if(String(plan.created_by)===String(ctx.session.user_id)) throw new Error('Penyusun rencana tidak dapat mencatat pengesahan sendiri.');
  if(String(plan.reviewed_by||'')===String(ctx.session.user_id)) throw new Error('Pemisahan tugas: reviewer tidak boleh menjadi pencatat pengesahan akhir.');
  const body=String(p.ratification_body||'').trim(), ref=String(p.ratification_reference||'').trim(), date=String(p.ratification_date||'');
  if(!body || body.length>160 || !ref || ref.length>120 || !planningIsIsoDate_(date)) throw new Error('Badan/forum, nomor keputusan/notulen, dan tanggal pengesahan wajib valid.');
  const before=plan.status, now=nowWibIso_(), approvedVersion=Number(plan.versi||1)+1, versionId=generateId_('PLV');
  const budgets=readTableAsObjects_(ctx.ss,'tb_plan_budget').filter(function(b){return b.id_plan===plan.id_plan && String(b.status).toUpperCase()==='SUBMITTED';});
  if(!budgets.length)throw new Error('Tidak ditemukan versi anggaran yang sedang diajukan.');
  try {
    planningUpdatePlanFields_(ctx.ss,plan.id_plan,{status:'APPROVED',approved_by:ctx.session.user_id,approved_at:now,ratification_body:body,ratification_reference:ref,ratification_date:date,versi:approvedVersion});
    budgets.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status','APPROVED');planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'approved_at',now);});
    const approvedHeader=Object.assign({},plan,{status:'APPROVED',approved_by:ctx.session.user_id,approved_at:now,ratification_body:body,ratification_reference:ref,ratification_date:date,versi:approvedVersion});
    const snapshot={header:approvedHeader,budgets:budgets.map(function(b){return Object.assign({},b,{status:'APPROVED',approved_at:now});}),budget_lines:readTableAsObjects_(ctx.ss,'tb_plan_budget_line').filter(function(l){return budgets.some(function(b){return b.id_budget===l.id_budget;});}),objectives:readTableAsObjects_(ctx.ss,'tb_plan_objective').filter(function(x){return x.id_plan===plan.id_plan;}),kpis:readTableAsObjects_(ctx.ss,'tb_plan_kpi').filter(function(x){return x.id_plan===plan.id_plan;})};
    const snapshotJson=JSON.stringify(snapshot);
    if(snapshotJson.length>45000)throw new Error('Snapshot baseline melebihi batas penyimpanan aman 45.000 karakter.');
    planningUpdatePlanFields_(ctx.ss,plan.id_plan,{baseline_json:snapshotJson});
    appendObjectRow_(ctx.ss,'tb_plan_version',{id_version:versionId,id_plan:plan.id_plan,versi:approvedVersion,snapshot_json:snapshotJson,alasan_perubahan:'Baseline disahkan: '+ref,created_by:ctx.session.user_id,created_at:now});
    planningWorkflow_(ctx.ss,ctx.session,plan.id_plan,'RATIFY',before,'APPROVED','Pengesahan '+body+' nomor '+ref+' tanggal '+date);
    planningAudit_(ctx.ss,ctx.session,'RATIFY_PLANNING_PLAN',plan.id_plan,'Mencatat pengesahan '+body+' nomor '+ref);
  } catch (e) {
    planningUpdatePlanFields_(ctx.ss,plan.id_plan,{status:before,approved_by:'',approved_at:'',ratification_body:'',ratification_reference:'',ratification_date:'',versi:plan.versi||1,baseline_json:''});
    budgets.forEach(function(b){planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'status','SUBMITTED');planningUpdateRowField_(ctx.ss,'tb_plan_budget','id_budget',b.id_budget,'approved_at','');});
    planningDeleteRowsByField_(ctx.ss,'tb_plan_version','id_version',versionId);
    planningDeleteWorkflow_(ctx.ss,plan.id_plan,'RATIFY');
    throw new Error('Pengesahan tidak dicatat karena proses penyimpanan/audit gagal. Pemulihan otomatis bersifat best-effort: '+e.message);
  }
  return {ok:true,status:'APPROVED'};
  } finally {
    workflowLock.releaseLock();
  }
}
function planningUpdatePlanFields_(ss, planId, fields) {
  const sh=ss.getSheetByName('tb_plan_header'), values=sh.getDataRange().getValues(), headers=values[0].map(String), idCol=headers.indexOf('id_plan');
  Object.keys(fields).forEach(function(key){const col=headers.indexOf(key);if(col<0)throw new Error('Kolom rencana tidak tersedia: '+key);});
  for(let i=1;i<values.length;i++) if(String(values[i][idCol])===String(planId)){
    Object.keys(fields).forEach(function(key){sh.getRange(i+1,headers.indexOf(key)+1).setValue(fields[key]);});return;
  }
  throw new Error('Rencana tidak ditemukan saat perubahan status.');
}

function planningWorkflow_(ss,session,planId,action,before,after,note) {
  appendObjectRow_(ss,'tb_plan_workflow_log',{id_log:generateId_('PWL'),id_plan:planId,aksi:action,status_sebelum:before,status_sesudah:after,aktor_user_id:session.user_id,aktor_username:session.username,aktor_role:getEffectiveRoleForSession_(session),catatan:note,waktu_wib:nowWibIso_()});
}

function planningDeleteRowsByField_(ss, sheetName, fieldName, value) {
  const sh=ss.getSheetByName(sheetName); if(!sh||sh.getLastRow()<2)return;
  const values=sh.getDataRange().getValues(), headers=values[0].map(String), ix=headers.indexOf(fieldName);
  if(ix<0)return;
  for(let i=values.length-1;i>=1;i--)if(String(values[i][ix])===String(value))sh.deleteRow(i+1);
}
function planningUpdateRowField_(ss,sheetName,keyField,keyValue,fieldName,value) {
  const sh=ss.getSheetByName(sheetName);if(!sh||sh.getLastRow()<2)return;
  const values=sh.getDataRange().getValues(),headers=values[0].map(String),ki=headers.indexOf(keyField),fi=headers.indexOf(fieldName);
  if(ki<0||fi<0)return;
  for(let i=1;i<values.length;i++)if(String(values[i][ki])===String(keyValue)){sh.getRange(i+1,fi+1).setValue(value);return;}
}
function planningDeleteWorkflow_(ss,planId,action) {
  const sh=ss.getSheetByName('tb_plan_workflow_log');if(!sh||sh.getLastRow()<2)return;
  const values=sh.getDataRange().getValues(),headers=values[0].map(String),pi=headers.indexOf('id_plan'),ai=headers.indexOf('aksi');
  for(let i=values.length-1;i>=1;i--)if(String(values[i][pi])===String(planId)&&String(values[i][ai])===String(action))sh.deleteRow(i+1);
}

function planningIsIsoDate_(value) {
  const text=String(value||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;
  const parts=text.split('-').map(Number),date=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
  return date.getUTCFullYear()===parts[0]&&date.getUTCMonth()===parts[1]-1&&date.getUTCDate()===parts[2];
}

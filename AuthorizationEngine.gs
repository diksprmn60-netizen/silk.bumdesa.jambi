/**
 * ============================================================================
 * AuthorizationEngine.gs
 * Konfigurasi kewenangan yang dikendalikan BPKP_DEV, versioned dan teraudit.
 * ============================================================================
 */

function requireBpkpDeveloper_(token) {
  const session = requireAuth_(token, ['BPKP_DEV']);
  if (String(session.role || '').toUpperCase() !== 'BPKP_DEV') {
    throw new Error('FORBIDDEN: Hanya identitas BPKP_DEV tunggal yang dapat mengubah konfigurasi kewenangan.');
  }
  assertUniqueBpkpDeveloper_(session);
  return session;
}

function authorizationPolicyKey_(roles) {
  const normalized = (Array.isArray(roles) ? roles : [])
    .map(function (r) { return String(r || '').toUpperCase().trim(); })
    .filter(Boolean)
    .filter(function (r) { return r !== 'BPKP_DEV'; });
  return 'ROLESET:' + Array.from(new Set(normalized)).sort().join('|');
}

/**
 * Matriks guard yang dipakai GUI. Setiap role set harus identik dengan
 * daftar allowedRoles endpoint terkait. Manifest hanya untuk visibilitas;
 * requireAuth_ tetap menjadi kontrol otorisasi final pada setiap endpoint.
 */
function tenantUiPermissionRoleSets_() {
  return [
    ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'BENDAHARA'],
    ['DIREKTUR', 'BENDAHARA', 'PENGAWAS', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'PENGAWAS', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'SEKRETARIS'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT'],
    ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
    ['DIREKTUR', 'SEKRETARIS'],
    ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'BPKP_DEV'],
    ['DIREKTUR', 'SEKRETARIS', 'BPKP_DEV'],
    ['DIREKTUR'],
    ['DIREKTUR', 'BENDAHARA', 'BPKP_DEV'],
    ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'SEKRETARIS', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'BENDAHARA', 'SEKRETARIS', 'PENGAWAS', 'PENASIHAT', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['PENGAWAS', 'PENASIHAT']
  ];
}

function journalDecisionBaseRoles_() {
  return ['DIREKTUR'];
}

function tariffVersionBaseRoles_() {
  return ['DIREKTUR'];
}

function auditTrailBaseRoles_() {
  return ['BPKP_DEV', 'DIREKTUR', 'PENGAWAS', 'PENASIHAT'];
}

function tenantUiPermissionDefinitions_() {
  const tenantReaders = ['DIREKTUR', 'BENDAHARA', 'SEKRETARIS', 'PENGAWAS', 'PENASIHAT', 'PETUGAS_UNIT'];
  return {
    pages: {
      dashboard: tenantReaders,
      planning: tenantReaders,
      transaksi: ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'saldo-awal': ['DIREKTUR', 'BENDAHARA'],
      dagang: ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      billing: ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT'],
      manufaktur: ['DIREKTUR', 'PENGAWAS', 'BENDAHARA', 'PETUGAS_UNIT'],
      lkd: ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT'],
      aset: ['DIREKTUR', 'BENDAHARA', 'PENGAWAS', 'PETUGAS_UNIT'],
      riwayat: tenantReaders,
      akrual: ['DIREKTUR', 'BENDAHARA'],
      laporan: tenantReaders,
      import: ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV'],
      kepatuhan: tenantReaders,
      profil: ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA']
    },
    actions: {
      'planning.plan.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
      'planning.budget.write': ['DIREKTUR', 'BENDAHARA'],
      'planning.actual.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'planning.review': ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA'],
      'planning.submit': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
      'planning.ratify': ['DIREKTUR'],
      'planning.action.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'policy.assessment.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
      'aoi.read': tenantReaders,
      'aoi.create': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'PETUGAS_UNIT'],
      'aoi.action.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'PETUGAS_UNIT'],
      'aoi.validate': ['PENGAWAS', 'PENASIHAT'],
      'aoi.accept_risk': ['DIREKTUR'],
      'transaction.cash.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'transaction.payable.write': ['DIREKTUR', 'BENDAHARA'],
      'transaction.internal_transfer.write': ['DIREKTUR', 'BENDAHARA'],
      'transaction.journal.write': ['DIREKTUR', 'BENDAHARA'],
      'transaction.approve': journalDecisionBaseRoles_(),
      'saldo_awal.write': ['DIREKTUR', 'BENDAHARA'],
      'billing.tariff.write': ['DIREKTUR', 'BENDAHARA'],
      'billing.tariff.version.create': tariffVersionBaseRoles_(),
      'billing.customer.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'billing.payment.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'billing.collector.manage': ['DIREKTUR', 'BENDAHARA'],
      'dagang.retur.write': ['DIREKTUR', 'BENDAHARA'],
      'manufaktur.batch.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'lkd.disburse': ['DIREKTUR', 'BENDAHARA'],
      'lkd.installment.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT'],
      'aset.manage': ['DIREKTUR', 'BENDAHARA'],
      'akrual.run': ['DIREKTUR', 'BENDAHARA'],
      'year.close': ['DIREKTUR'],
      'audit.trail.read': auditTrailBaseRoles_(),
      'import.snapshot.create': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV'],
      'import.snapshot.read': ['DIREKTUR', 'BENDAHARA', 'BPKP_DEV'],
      'import.data.write': ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV'],
      'import.snapshot.rollback': ['DIREKTUR', 'BENDAHARA', 'BPKP_DEV'],
      'compliance.document.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'BPKP_DEV'],
      'compliance.document.revoke': ['DIREKTUR', 'SEKRETARIS', 'BPKP_DEV'],
      'profile.identity.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
      'profile.sdm.write': ['DIREKTUR', 'SEKRETARIS'],
      'profile.policy.write': ['DIREKTUR', 'BENDAHARA'],
      'profile.unit.write': ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA'],
      'profile.partnership.write': ['DIREKTUR', 'SEKRETARIS'],
      'profile.mitra.write': ['DIREKTUR', 'BENDAHARA'],
      'profile.publication.write': ['DIREKTUR', 'SEKRETARIS'],
      'profile.users.manage': ['DIREKTUR']
    }
  };
}

function buildTenantUiPermissionManifest_(session) {
  const role = getEffectiveRoleForSession_(session);
  const definitions = tenantUiPermissionDefinitions_();
  let policyRows;
  try {
    const master = getMasterDb_();
    const policySheet = master.getSheetByName('tb_authority_policy');
    policyRows = policySheet && policySheet.getLastRow() > 1
      ? readTableAsObjects_(master, 'tb_authority_policy')
      : [];
  } catch (e) {
    throw new Error('AUTH_POLICY_UNAVAILABLE: Manifest izin tidak dapat dibentuk karena kebijakan gagal dibaca.');
  }
  const resolved = {};
  const can = function (baseRoles) {
    const key = authorizationPolicyKey_(baseRoles);
    if (!Object.prototype.hasOwnProperty.call(resolved, key)) {
      resolved[key] = getConfiguredRolesForGuard_(baseRoles, policyRows).indexOf(role) !== -1;
    }
    return resolved[key];
  };
  const pages = {};
  Object.keys(definitions.pages).forEach(function (pageId) {
    pages[pageId] = can(definitions.pages[pageId]);
  });
  const actions = {};
  Object.keys(definitions.actions).forEach(function (actionId) {
    actions[actionId] = can(definitions.actions[actionId]);
  });
  return {
    version: 1,
    source: 'SERVER_GUARD_POLICY',
    generated_at: nowWibIso_(),
    effective_role: role,
    unit_scope: String(session.kode_unit_akses || '').toUpperCase() === 'ALL'
      ? ['ALL']
      : String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean),
    pages: pages,
    actions: actions
  };
}

/**
 * Dipanggil requireAuth_ untuk menerapkan konfigurasi role yang aktif.
 * Bila belum ada kebijakan, daftar role bawaan pada endpoint tetap berlaku.
 */
function getConfiguredRolesForGuard_(defaultRoles, policyRowsOpt) {
  const fallback = (defaultRoles || []).map(function (r) { return String(r).toUpperCase(); });
  if (!fallback.length || (fallback.length === 1 && fallback[0] === 'BPKP_DEV')) return fallback;
  try {
    let sourceRows = policyRowsOpt;
    if (sourceRows === undefined) {
      const master = getMasterDb_();
      const sh = master.getSheetByName('tb_authority_policy');
      if (!sh || sh.getLastRow() < 2) return fallback;
      sourceRows = readTableAsObjects_(master, 'tb_authority_policy');
    }
    if (!Array.isArray(sourceRows) || sourceRows.length === 0) return fallback;
    const key = authorizationPolicyKey_(fallback);
    const now = nowWibIso_();
    const rows = sourceRows.filter(function (p) {
        return String(p.policy_key) === key &&
          (!p.effective_from || String(p.effective_from) <= now.substring(0, 10)) &&
          (!p.effective_to || String(p.effective_to) >= now.substring(0, 10));
      });
    if (!rows.length) return fallback;
    rows.sort(function (x, y) { return Number(y.version || 0) - Number(x.version || 0); });
    if (String(rows[0].status).toUpperCase() !== 'ACTIVE') return fallback;
    const parsed = JSON.parse(String(rows[0].allowed_roles_json || '[]'));
    if (!Array.isArray(parsed) || !parsed.length) {
      throw new Error('AUTH_POLICY_INVALID: Daftar role kebijakan aktif kosong atau tidak valid.');
    }
    return parsed.map(function (r) { return String(r).toUpperCase(); });
  } catch (e) {
    // Jika konfigurasi telah tersedia tetapi gagal dibaca, tolak akses (fail closed).
    throw new Error('AUTH_POLICY_UNAVAILABLE: Konfigurasi kewenangan gagal dibaca; akses ditolak sementara.');
  }
}

function getAuthorizationPolicyCatalog(token) {
  requireBpkpDeveloper_(token);
  const groups = [
    SECURITY_CONFIG.VALID_ROLES.filter(function (r) { return r !== 'BPKP_DEV'; }),
    ['BPKP_DEV', 'SUPER_ADMIN', 'DIREKTUR'],
    ['SUPER_ADMIN', 'DIREKTUR'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'PENGAWAS', 'BENDAHARA', 'PETUGAS_UNIT'],
    ['DIREKTUR', 'PENGAWAS', 'BENDAHARA'],
    ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA'],
    ['DIREKTUR', 'BENDAHARA', 'PENGAWAS', 'BPKP_DEV'],
    ['BPKP_DEV', 'SUPER_ADMIN', 'PENASIHAT', 'PENGAWAS', 'DIREKTUR', 'BENDAHARA', 'SEKRETARIS'],
    ['BPKP_DEV', 'SUPER_ADMIN', 'DIREKTUR', 'PENGAWAS', 'PENASIHAT']
  ].concat(tenantUiPermissionRoleSets_());
  const seenGroupKeys = {};
  const uniqueGroups = groups.filter(function (roles) {
    const key = authorizationPolicyKey_(roles);
    if (!key || seenGroupKeys[key]) return false;
    seenGroupKeys[key] = true;
    return true;
  });
  return { ok: true, items: uniqueGroups.map(function (roles) {
    return { base_roles: roles, policy_key: authorizationPolicyKey_(roles) };
  }) };
}

function getAuthorizationAuditTrail(token, limitOpt) {
  requireBpkpDeveloper_(token);
  const master = getMasterDb_();
  const sh = master.getSheetByName('tb_authorization_audit');
  const limit = Math.min(1000, Math.max(1, parseInt(limitOpt, 10) || 300));
  const items = sh && sh.getLastRow() > 1
    ? readTableAsObjects_(master, 'tb_authorization_audit').reverse().slice(0, limit)
    : [];
  return { ok: true, items: items };
}

function getAuthorizationPolicies(token) {
  requireBpkpDeveloper_(token);
  const master = getMasterDb_();
  const sh = master.getSheetByName('tb_authority_policy');
  return { ok: true, items: sh && sh.getLastRow() > 1 ? readTableAsObjects_(master, 'tb_authority_policy') : [] };
}

/**
 * Menambahkan versi kebijakan baru; baris versi lama tidak ditimpa.
 * source_reference wajib untuk menjaga hubungan konfigurasi dengan dokumen dasar.
 */
function saveAuthorizationPolicy(token, payload) {
  const session = requireBpkpDeveloper_(token);
  const p = payload || {};
  const roles = Array.isArray(p.allowed_roles)
    ? Array.from(new Set(p.allowed_roles.map(function (r) { return String(r || '').toUpperCase().trim(); })))
    : [];
  if (!roles.length) throw new Error('Pilih minimal satu role yang diizinkan.');
  if (roles.some(function (r) { return !SECURITY_CONFIG.VALID_ROLES.includes(r) || r === 'BPKP_DEV'; })) {
    throw new Error('Role tidak valid. BPKP_DEV merupakan identitas pengembang dan tidak dapat dimasukkan ke konfigurasi role tenant.');
  }
  const source = String(p.source_reference || '').trim();
  if (!source) throw new Error('Referensi dasar kewenangan (AD/ART, Perdes, keputusan Musdes, SOP, atau dokumen relevan) wajib dicatat.');
  const name = String(p.policy_name || '').trim();
  if (!name) throw new Error('Nama kebijakan wajib diisi.');
  const from = String(p.effective_from || '').trim();
  const to = String(p.effective_to || '').trim();
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error('Tanggal mulai harus YYYY-MM-DD.');
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Tanggal akhir harus YYYY-MM-DD.');
  if (from && to && to < from) throw new Error('Tanggal akhir tidak boleh lebih awal dari tanggal mulai.');

  const master = getMasterDb_();
  let sh = master.getSheetByName('tb_authority_policy');
  if (!sh) {
    sh = master.insertSheet('tb_authority_policy');
    sh.appendRow(['id_policy','policy_key','policy_name','allowed_roles_json','source_reference','source_article',
      'effective_from','effective_to','version','status','changed_by','changed_at','reason']);
  }
  const key = authorizationPolicyKey_(p.base_roles);
  if (key === 'ROLESET:') throw new Error('base_roles wajib diisi dengan role set endpoint yang akan dikonfigurasi.');
  const existing = sh.getLastRow() > 1 ? readTableAsObjects_(master, 'tb_authority_policy').filter(function (x) {
    return String(x.policy_key) === key;
  }) : [];
  const version = existing.reduce(function (m, x) { return Math.max(m, Number(x.version || 0)); }, 0) + 1;
  const row = {
    id_policy: generateId_('POL'),
    policy_key: key,
    policy_name: name,
    allowed_roles_json: JSON.stringify(roles),
    source_reference: source,
    source_article: String(p.source_article || '').trim(),
    effective_from: from,
    effective_to: to,
    version: version,
    status: String(p.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    changed_by: session.user_id,
    changed_at: nowWibIso_(),
    reason: String(p.reason || '').trim()
  };
  const policyRowNumber = sh.getLastRow() + 1;
  appendObjectRow_(master, 'tb_authority_policy', row);
  try {
    appendAuthorizationAudit_(session, 'CHANGE_AUTHORITY_POLICY', row.id_policy,
      existing.length ? { latest_version: version - 1 } : null, row,
      row.reason || 'Perubahan konfigurasi kewenangan');
  } catch (auditError) {
    try { sh.deleteRow(policyRowNumber); } catch (rollbackError) {}
    throw new Error('AUDIT_REQUIRED: Kebijakan kewenangan dibatalkan karena audit gagal dicatat: ' + auditError.message);
  }
  return { ok: true, id_policy: row.id_policy, policy_key: key, version: version };
}

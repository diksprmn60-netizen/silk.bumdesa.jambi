/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : Auth.gs (Keamanan Kriptografi, RBAC 7 Peran, Anti-IDOR,
 *           Anti-Formula Injection, Private Evidence Proxy, Audit Trail)
 * ============================================================================
 */

const SECURITY_CONFIG = {
  HASH_ITERATIONS: 5000,           // Iterated HMAC-SHA256 v2 (kompatibel mundur dengan v1 2500x)
  LEGACY_HASH_ITERATIONS: 2500,    // Iterasi bawaan v1 untuk migrasi mulus akun eksisting
  SESSION_TTL_SECONDS: 7200,       // 2 jam idle timeout (sliding refresh)
  SESSION_FALLBACK_REFRESH_MS: 300000, // Refresh Properties fallback maks per 5 menit (hemat kuota)
  SESSION_FALLBACK_MAX_KEYS: 80,   // Ambang pembersihan otomatis sesi fallback kedaluwarsa
  EVIDENCE_FOLDER_MAX_DEPTH: 8,    // Kedalaman maksimal verifikasi pohon folder Drive
  MAX_LOGIN_ATTEMPTS: 5,           // Kunci akun sementara setelah 5x gagal
  LOCKOUT_SECONDS: 900,            // Durasi kunci brute-force: 15 menit
  MAX_UPLOAD_BYTES: 5 * 1024 * 1024, // Maksimal 5 MB (dukung PDF AD/ART & bundel BA Musdes)
  ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'application/pdf'],
  VALID_ROLES: [
    'BPKP_DEV', 'SUPER_ADMIN', 'PENASIHAT', 'PENGAWAS', 'DIREKTUR',
    'SEKRETARIS', 'BENDAHARA', 'PETUGAS_UNIT'
  ]
};

/**
 * ============================================================================
 * 1. AUTENTIKASI, SESI SERVER-SIDE (ANTI-IDOR), & RATE LIMITING
 * ============================================================================
 */

function loginUser(usernameInput, passwordInput, selectedYearInput, bpkpOptionsInput) {
  const username = String(usernameInput || '').trim().toLowerCase();
  const password = String(passwordInput || '');
  if (!username || !password) {
    return { ok: false, message: 'Username dan password wajib diisi.' };
  }

  const cache = CacheService.getScriptCache();
  const failKey = 'LOGIN_FAIL_' + username;
  const failCount = parseInt(cache.get(failKey) || '0', 10);
  if (failCount >= SECURITY_CONFIG.MAX_LOGIN_ATTEMPTS) {
    return {
      ok: false,
      message: 'Akun dikunci sementara selama 15 menit karena 5 kali percobaan login gagal.'
    };
  }

  const masterSs = getMasterDb_();
  const userSheet = masterSs.getSheetByName('tb_users');
  const rows = userSheet.getDataRange().getValues();

  let foundRowIdx = -1;
  let userRow = null;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toLowerCase() === username) {
      foundRowIdx = i + 1;
      userRow = rows[i];
      break;
    }
  }

  if (!userRow || String(userRow[10]).toUpperCase() !== 'AKTIF') {
    incrementLoginFail_(cache, failKey, failCount);
    return { ok: false, message: 'Username atau password salah, atau akun tidak aktif.' };
  }

  const saltHex = String(userRow[7]);
  const storedHash = String(userRow[8]);
  const isValid = verifyPassword_(password, saltHex, storedHash);

  if (!isValid) {
    incrementLoginFail_(cache, failKey, failCount);
    return { ok: false, message: 'Username atau password salah.' };
  }

  // Login valid -> reset counter gagal
  cache.remove(failKey);

  // Migrasi mulus hash v1 (2500x) ke v2 (5000x) saat login berhasil
  if (storedHash.indexOf('v2$') !== 0) {
    try {
      const upgradedSalt = generateRandomHex_(16);
      const upgradedHash = hashPassword_(password, upgradedSalt, SECURITY_CONFIG.HASH_ITERATIONS);
      userSheet.getRange(foundRowIdx, 8, 1, 2).setValues([[upgradedSalt, upgradedHash]]);
    } catch (eMig) { /* jangan blokir login bila gagal migrasi hash */ }
  }

  // Tarik metadata tenant (db_file_id & evidence_folder_id) LANGSUNG dari server
  const role = String(userRow[3]).toUpperCase();
  if (role === 'BPKP_DEV') {
    const devRows = rows.filter(function (r, idx) { return idx > 0 && String(r[3] || '').toUpperCase() === 'BPKP_DEV'; });
    if (devRows.length !== 1 ||
        String(userRow[0]) !== 'USR-BPKP-001' ||
        String(userRow[1]).toLowerCase() !== String(APP_CONFIG.DEFAULT_BPKP_USER).toLowerCase()) {
      return { ok: false, message: 'Identitas BPKP_DEV tidak tunggal atau tidak sesuai identitas pengembang yang ditetapkan.' };
    }
  }
  const kodeDesa = String(userRow[4]);
  const idBumdes = String(userRow[5]);
  let dbFileId = '';
  let evidenceFolderId = '';
  let jenisEntitas = '';
  let namaBumdes = 'Portal Pembina Provinsi Jambi';

  let activeYear = parseInt(selectedYearInput, 10) || 0;
  let activeTglMulai = '';
  let activeTglAkhir = '';
  let availableYears = [];

  const bpkpOpts = (bpkpOptionsInput && typeof bpkpOptionsInput === 'object') ? bpkpOptionsInput : {};
  let effectiveRole = role;
  let targetKodeDesa = kodeDesa;
  let targetIdBumdes = idBumdes;

  if (role === 'BPKP_DEV') {
    const reqRole = String(bpkpOpts.effective_role || 'ALL').toUpperCase().trim();
    const allowedBpkpSim = ['ALL', 'SUPER_ADMIN', 'DIREKTUR', 'BENDAHARA', 'SEKRETARIS', 'PENGAWAS', 'PENASIHAT', 'PETUGAS_UNIT'];
    effectiveRole = allowedBpkpSim.includes(reqRole) ? reqRole : 'ALL';
    if (bpkpOpts.id_bumdes) {
      const pickedReg = getBumdesRegistryById_(masterSs, String(bpkpOpts.id_bumdes).trim());
      if (pickedReg) {
        targetIdBumdes = pickedReg.id_bumdes;
        targetKodeDesa = pickedReg.kode_desa;
        dbFileId = pickedReg.db_file_id;
        evidenceFolderId = pickedReg.evidence_folder_id;
        jenisEntitas = pickedReg.jenis_entitas;
        namaBumdes = pickedReg.nama_bumdes;
      }
    }
  } else if (role !== 'SUPER_ADMIN') {
    const regInfo = getBumdesRegistryById_(masterSs, idBumdes);
    if (!regInfo || regInfo.status_aktif !== 'AKTIF') {
      return { ok: false, message: 'BUMDesa terkait tidak ditemukan atau sedang nonaktif.' };
    }
    dbFileId = regInfo.db_file_id;
    evidenceFolderId = regInfo.evidence_folder_id;
    jenisEntitas = regInfo.jenis_entitas;
    namaBumdes = regInfo.nama_bumdes;
  }

  if (dbFileId) {
    const tenantSsTmp = SpreadsheetApp.openById(dbFileId);
    const polRows = readTableAsObjects_(tenantSsTmp, 'tb_kebijakan_bumdes');
    if (polRows.length > 0) {
      polRows.sort(function (a, b) { return toNum_(b.tahun_buku) - toNum_(a.tahun_buku); });
      availableYears = polRows.map(function (p) { return parseInt(p.tahun_buku, 10); }).filter(Boolean);
      let chosenPol = polRows[0];
      if (activeYear) {
        const matched = polRows.find(function (p) { return parseInt(p.tahun_buku, 10) === activeYear; });
        if (!matched) {
          return {
            ok: false,
            message: 'Tahun buku ' + activeYear + ' belum terdaftar di kebijakan BUMDesa (' + availableYears.join(', ') + ').'
          };
        }
        chosenPol = matched;
      }
      activeYear = parseInt(chosenPol.tahun_buku, 10);
      activeTglMulai = String(chosenPol.tgl_mulai_buku || (activeYear + '-01-01'));
      activeTglAkhir = String(chosenPol.tgl_akhir_buku || (activeYear + '-12-31'));
    } else if (activeYear) {
      activeTglMulai = activeYear + '-01-01';
      activeTglAkhir = activeYear + '-12-31';
    }
  }

  // Terbitkan token acak 256-bit yang hanya disimpan di CacheService server
  const token = generateRandomHex_(32);
  const sessionObj = {
    user_id: String(userRow[0]),
    username: String(userRow[1]),
    nama_lengkap: String(userRow[2]),
    role: role,
    effective_role: effectiveRole,
    kode_desa: targetKodeDesa,
    id_bumdes: targetIdBumdes,
    kode_unit_akses: String(userRow[6] || 'ALL'),
    db_file_id: dbFileId,
    evidence_folder_id: evidenceFolderId,
    jenis_entitas: jenisEntitas,
    nama_bumdes: namaBumdes,
    selected_tahun_buku: activeYear || '',
    selected_tgl_mulai: activeTglMulai || '',
    selected_tgl_akhir: activeTglAkhir || '',
    available_years: availableYears,
    wajib_ganti_password: String(userRow[9]).toUpperCase() === 'TRUE'
  };

  storeSession_(token, sessionObj);
  userSheet.getRange(foundRowIdx, 13).setValue(nowWibIso_());

  if (dbFileId) {
    const tenantSs = SpreadsheetApp.openById(dbFileId);
    appendAuditTrail_(tenantSs, sessionObj, 'LOGIN', sessionObj.user_id, 'Login berhasil via Web App.');
  }

  // Jangan kirim ID file internal Google Drive ke client browser
  return {
    ok: true,
    token: token,
    profile: {
      user_id: sessionObj.user_id,
      username: sessionObj.username,
      nama_lengkap: sessionObj.nama_lengkap,
      role: sessionObj.role,
      effective_role: sessionObj.effective_role || sessionObj.role,
      kode_desa: sessionObj.kode_desa,
      id_bumdes: sessionObj.id_bumdes,
      kode_unit_akses: sessionObj.kode_unit_akses,
      jenis_entitas: sessionObj.jenis_entitas,
      nama_bumdes: sessionObj.nama_bumdes,
      selected_tahun_buku: sessionObj.selected_tahun_buku,
      selected_tgl_mulai: sessionObj.selected_tgl_mulai,
      selected_tgl_akhir: sessionObj.selected_tgl_akhir,
      available_years: sessionObj.available_years,
      wajib_ganti_password: sessionObj.wajib_ganti_password
    }
  };
}

/**
 * Ambil ulang profil sesi dari server ketika cache profil browser kosong.
 * Tidak pernah mengirim db_file_id atau evidence_folder_id ke client.
 */
function getSessionProfile(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  return {
    ok: true,
    profile: {
      user_id: session.user_id,
      username: session.username,
      nama_lengkap: session.nama_lengkap,
      role: session.role,
      effective_role: getEffectiveRoleForSession_(session) || session.role,
      kode_desa: session.kode_desa,
      id_bumdes: session.id_bumdes,
      kode_unit_akses: session.kode_unit_akses,
      jenis_entitas: session.jenis_entitas,
      nama_bumdes: session.nama_bumdes,
      selected_tahun_buku: session.selected_tahun_buku,
      selected_tgl_mulai: session.selected_tgl_mulai,
      selected_tgl_akhir: session.selected_tgl_akhir,
      available_years: session.available_years || [],
      wajib_ganti_password: !!session.wajib_ganti_password
    }
  };
}

function logoutUser(token) {
  if (!token) return { ok: true };
  const cleanToken = String(token);
  const sess = loadSession_(cleanToken, true);
  if (sess && sess.db_file_id) {
    try {
      appendAuditTrail_(SpreadsheetApp.openById(sess.db_file_id), sess, 'LOGOUT', sess.user_id, 'Logout pengguna.');
    } catch (e) { /* abaikan jika DB tidak dapat diakses */ }
  }
  deleteSession_(cleanToken);
  return { ok: true };
}

/**
 * Validasi Sesi Mutlak di Server (Mencegah Auth Bypass & IDOR)
 * Menggunakan CacheService primer + fallback aman ke ScriptProperties bila cache di-evict.
 * Seluruh endpoint backend wajib memanggil fungsi ini di baris pertama.
 */
function getEffectiveRoleForSession_(session) {
  if (!session) return '';
  const role = String(session.role || '').toUpperCase();
  if (role === 'BPKP_DEV') {
    const simulated = String(session.effective_role || 'ALL').toUpperCase();
    return simulated === 'ALL' ? 'DIREKTUR' : simulated;
  }
  return role;
}

/**
 * BPKP_DEV adalah identitas developer tunggal, bukan role yang dapat dibuat
 * melalui administrasi pengguna. Identitas awal mengikuti seed Setup.
 */
function assertUniqueBpkpDeveloper_(session) {
  if (!session || String(session.role || '').toUpperCase() !== 'BPKP_DEV') return false;
  const master = getMasterDb_();
  const sh = master.getSheetByName('tb_users');
  if (!sh || sh.getLastRow() < 2) throw new Error('FORBIDDEN: Identitas BPKP_DEV tidak terdaftar.');
  const rows = sh.getDataRange().getValues();
  const devRows = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][3] || '').toUpperCase() === 'BPKP_DEV') devRows.push(rows[i]);
  }
  const expectedId = 'USR-BPKP-001';
  const expectedUsername = String(APP_CONFIG.DEFAULT_BPKP_USER || 'bpkp_dev').toLowerCase();
  if (devRows.length !== 1 ||
      String(devRows[0][0] || '') !== expectedId ||
      String(devRows[0][1] || '').toLowerCase() !== expectedUsername ||
      String(devRows[0][10] || '').toUpperCase() !== 'AKTIF' ||
      String(session.user_id || '') !== expectedId ||
      String(session.username || '').toLowerCase() !== expectedUsername) {
    throw new Error('FORBIDDEN: Identitas BPKP_DEV harus tunggal, aktif, dan cocok dengan seed resmi USR-BPKP-001/bpkp_dev.');
  }
  return true;
}

function requireAuth_(token, allowedRoles) {
  if (!token || typeof token !== 'string' || token.length < 32) {
    throw new Error('AUTH_REQUIRED: Sesi tidak valid atau telah berakhir. Silakan login ulang.');
  }
  const session = loadSession_(token, false);
  if (!session) {
    throw new Error('AUTH_EXPIRED: Sesi telah habis (idle > 2 jam). Silakan login kembali.');
  }

  const roles = Array.isArray(allowedRoles)
    ? (typeof getConfiguredRolesForGuard_ === 'function'
      ? getConfiguredRolesForGuard_(allowedRoles)
      : allowedRoles.map(function (r) { return String(r).toUpperCase(); }))
    : [];
  if (String(session.role || '').toUpperCase() === 'BPKP_DEV') {
    assertUniqueBpkpDeveloper_(session);
  }
  if (roles.length) {
    let isAllowed = false;
    if (String(session.role || '').toUpperCase() === 'BPKP_DEV') {
      // BPKP_DEV hanya masuk endpoint developer-only bila secara eksplisit
      // diminta sebagai satu-satunya role; endpoint tenant memakai role simulasi.
      const developerOnly = roles.length === 1 && roles[0] === 'BPKP_DEV';
      isAllowed = developerOnly || roles.includes(getEffectiveRoleForSession_(session));
    } else {
      isAllowed = roles.includes(String(session.role || '').toUpperCase());
    }
    if (!isAllowed) {
      throw new Error('FORBIDDEN: Peran ' + session.role + ' (simulasi ' + (session.effective_role || '-') + ') tidak berwenang mengakses fungsi ini.');
    }
  }
  return session;
}

function sessionDigestKey_(token) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token || ''));
  return 'SFB_' + bytesToHex_(bytes).substring(0, 24);
}

function storeSession_(token, sessionObj) {
  const jsonSess = JSON.stringify(sessionObj);
  try {
    CacheService.getScriptCache().put('SESS_' + token, jsonSess, SECURITY_CONFIG.SESSION_TTL_SECONDS);
  } catch (eCache) { /* fallback di bawah tetap berjalan */ }

  try {
    const props = PropertiesService.getScriptProperties();
    const fbKey = sessionDigestKey_(token);
    const rec = {
      exp: Date.now() + (SECURITY_CONFIG.SESSION_TTL_SECONDS * 1000),
      ts: Date.now(),
      sess: sessionObj
    };
    props.setProperty(fbKey, JSON.stringify(rec));
    pruneExpiredSessionFallbacks_(props);
  } catch (eProp) { /* jangan gagal login jika ScriptProperties penuh */ }
}

function loadSession_(token, skipRefresh) {
  const cache = CacheService.getScriptCache();
  const cKey = 'SESS_' + token;
  let raw = null;
  try {
    raw = cache.get(cKey);
  } catch (e) { raw = null; }

  if (raw) {
    const sess = JSON.parse(raw);
    if (!skipRefresh) {
      try { cache.put(cKey, raw, SECURITY_CONFIG.SESSION_TTL_SECONDS); } catch (eC) {}
      maybeRefreshFallbackSession_(token, sess);
    }
    return sess;
  }

  // Fallback ke ScriptProperties bila CacheService di-evict oleh runtime GAS
  try {
    const props = PropertiesService.getScriptProperties();
    const fbKey = sessionDigestKey_(token);
    const fbRaw = props.getProperty(fbKey);
    if (!fbRaw) return null;
    const parsed = JSON.parse(fbRaw);
    if (!parsed || !parsed.sess || (parsed.exp && Date.now() > parsed.exp)) {
      props.deleteProperty(fbKey);
      return null;
    }
    // Pulihkan kembali ke CacheService agar request berikutnya cepat
    if (!skipRefresh) {
      try {
        cache.put(cKey, JSON.stringify(parsed.sess), SECURITY_CONFIG.SESSION_TTL_SECONDS);
      } catch (eR) {}
      maybeRefreshFallbackSession_(token, parsed.sess, parsed.ts);
    }
    return parsed.sess;
  } catch (eFb) {
    return null;
  }
}

function maybeRefreshFallbackSession_(token, sess, lastTsOpt) {
  try {
    const now = Date.now();
    const props = PropertiesService.getScriptProperties();
    const fbKey = sessionDigestKey_(token);
    let lastTs = Number(lastTsOpt || 0);
    if (!lastTs) {
      const existing = props.getProperty(fbKey);
      if (existing) {
        try { lastTs = Number(JSON.parse(existing).ts || 0); } catch (eP) {}
      }
    }
    if (!lastTs || (now - lastTs) >= (SECURITY_CONFIG.SESSION_FALLBACK_REFRESH_MS || 300000)) {
      props.setProperty(fbKey, JSON.stringify({
        exp: now + (SECURITY_CONFIG.SESSION_TTL_SECONDS * 1000),
        ts: now,
        sess: sess
      }));
    }
  } catch (e) { /* abaikan bila quota write terlewati */ }
}

function deleteSession_(token) {
  try { CacheService.getScriptCache().remove('SESS_' + token); } catch (e) {}
  try { PropertiesService.getScriptProperties().deleteProperty(sessionDigestKey_(token)); } catch (e2) {}
}

function pruneExpiredSessionFallbacks_(props) {
  try {
    const all = props.getProperties();
    const fbKeys = Object.keys(all).filter(function (k) { return k.indexOf('SFB_') === 0; });
    if (fbKeys.length <= (SECURITY_CONFIG.SESSION_FALLBACK_MAX_KEYS || 80)) return;
    const now = Date.now();
    fbKeys.forEach(function (k) {
      try {
        const obj = JSON.parse(all[k]);
        if (!obj || !obj.exp || now > obj.exp) {
          props.deleteProperty(k);
        }
      } catch (eBad) {
        props.deleteProperty(k);
      }
    });
  } catch (e) {}
}

function requireUserAdministration_(token) {
  if (!token || typeof token !== 'string' || token.length < 32) {
    throw new Error('AUTH_REQUIRED: Sesi tidak valid atau telah berakhir. Silakan login ulang.');
  }
  const session = loadSession_(token, false);
  if (!session) throw new Error('AUTH_EXPIRED: Sesi telah habis. Silakan login kembali.');
  if (String(session.role || '').toUpperCase() === 'BPKP_DEV') {
    return requireBpkpDeveloper_(token);
  }
  return requireAuth_(token, ['SUPER_ADMIN', 'DIREKTUR']);
}

/**
 * Audit otorisasi terpusat pada Master DB. Log ini melengkapi audit trail tenant
 * dan mencatat perubahan sebelum/sesudah tanpa menyimpan kredensial.
 */
function appendAuthorizationAudit_(session, action, targetId, beforeValue, afterValue, reason) {
  const master = getMasterDb_();
  const name = 'tb_authorization_audit';
  let sh = master.getSheetByName(name);
  const headers = ['id_audit', 'timestamp_wib', 'actor_user_id', 'actor_username', 'actor_role',
    'action', 'target_id', 'before_json', 'after_json', 'reason'];
  if (!sh) {
    sh = master.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  const safeJson = function (v) {
    try { return JSON.stringify(v == null ? null : v); } catch (e) { return String(v); }
  };
  sh.appendRow(sanitizeRowForSheet_([
    generateId_('AUTHLOG'), nowWibIso_(), session.user_id, session.username,
    session.role === 'BPKP_DEV' ? 'BPKP_DEV' : getEffectiveRoleForSession_(session),
    action, targetId || '', safeJson(beforeValue), safeJson(afterValue), reason || ''
  ]));
}

/**
 * Manajemen Akun Pengguna Baru (Hanya SUPER_ADMIN atau DIREKTUR untuk desanya sendiri)
 */
function assertTenantAssignmentMatches_(registry, expectedId, expectedKode) {
  if (!registry || String(registry.status_aktif || '').toUpperCase() !== 'AKTIF') {
    throw new Error('FORBIDDEN: BUMDesa tujuan tidak ditemukan atau tidak aktif di registry.');
  }
  if (String(registry.id_bumdes || '') !== String(expectedId || '') ||
      String(registry.kode_desa || '') !== String(expectedKode || '')) {
    throw new Error('FORBIDDEN: Pasangan id_bumdes dan kode_desa tidak cocok dengan registry resmi.');
  }
  if (!registry.db_file_id || !registry.evidence_folder_id) {
    throw new Error('DATA_INTEGRITY: Metadata database atau folder bukti tenant belum lengkap.');
  }
  return registry;
}

function assertUnitAccessExistsInTenant_(tenantSs, rawUnitAccess) {
  const normalized = normalizeUnitAccessList_(rawUnitAccess);
  if (!normalized) throw new Error('Untuk PETUGAS_UNIT, pilih minimal satu unit atau ALL.');
  if (normalized === 'ALL') return 'ALL';
  const activeCodes = readTableAsObjects_(tenantSs, 'tb_unit_usaha')
    .filter(function (u) { return String(u.status_aktif || '').toUpperCase() === 'AKTIF'; })
    .map(function (u) { return String(u.kode_unit || '').trim().toUpperCase(); });
  const requested = normalized.split(',').map(function (x) { return x.trim().toUpperCase(); });
  const invalid = requested.filter(function (code) { return activeCodes.indexOf(code) === -1; });
  if (invalid.length) {
    throw new Error('FORBIDDEN: Kode unit tidak terdaftar atau nonaktif pada BUMDesa tujuan: ' + invalid.join(', '));
  }
  return normalized;
}

function createUserAccount(token, payload) {
  const session = requireUserAdministration_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const username = String(payload.username || '').trim().toLowerCase();
    const namaLengkap = String(payload.nama_lengkap || '').trim();
    const role = String(payload.role || '').toUpperCase().trim();
    const password = String(payload.password || '');

    if (!/^[a-z0-9._-]{4,30}$/.test(username)) {
      throw new Error('Username harus 4–30 karakter (huruf kecil, angka, titik, garis bawah).');
    }
    if (!SECURITY_CONFIG.VALID_ROLES.includes(role)) {
      throw new Error('Peran pengguna tidak valid.');
    }
    if (role === 'BPKP_DEV') {
      throw new Error('FORBIDDEN: BPKP_DEV adalah identitas tunggal pengembang dan tidak dapat dibuat melalui manajemen pengguna.');
    }
    if (role === 'SUPER_ADMIN' && String(session.role).toUpperCase() !== 'BPKP_DEV') {
      throw new Error('FORBIDDEN: Hanya BPKP_DEV yang dapat membuat akun SUPER_ADMIN.');
    }
    validatePasswordStrength_(password);

    const isDeveloper = String(session.role || '').toUpperCase() === 'BPKP_DEV';
    const isGlobalAdmin = isDeveloper || getEffectiveRoleForSession_(session) === 'SUPER_ADMIN';
    const masterSs = getMasterDb_();
    let targetIdBumdes = '';
    let targetKodeDesa = '';
    let targetRegistry = null;
    if (role === 'SUPER_ADMIN') {
      if (!isDeveloper) throw new Error('FORBIDDEN: Hanya BPKP_DEV yang dapat membuat akun SUPER_ADMIN.');
      targetIdBumdes = 'ALL';
      targetKodeDesa = 'ALL';
    } else {
      targetIdBumdes = isGlobalAdmin ? String(payload.id_bumdes || '').trim() : String(session.id_bumdes || '');
      targetKodeDesa = isGlobalAdmin ? String(payload.kode_desa || '').trim() : String(session.kode_desa || '');
      targetRegistry = assertTenantAssignmentMatches_(
        getBumdesRegistryById_(masterSs, targetIdBumdes), targetIdBumdes, targetKodeDesa
      );
    }
    const userSheet = masterSs.getSheetByName('tb_users');
    const rows = userSheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toLowerCase() === username) {
        throw new Error('Username "' + username + '" sudah dipakai.');
      }
    }

    if (!namaLengkap) {
      throw new Error('Nama lengkap pengguna wajib diisi.');
    }
    let cleanUnitAccess = role === 'PETUGAS_UNIT'
      ? normalizeUnitAccessList_(payload.kode_unit_akses)
      : 'ALL';
    if (role === 'PETUGAS_UNIT') {
      if (!targetRegistry) throw new Error('FORBIDDEN: PETUGAS_UNIT wajib terikat pada BUMDesa yang terdaftar.');
      cleanUnitAccess = assertUnitAccessExistsInTenant_(
        SpreadsheetApp.openById(targetRegistry.db_file_id), cleanUnitAccess
      );
    }

    const userId = generateId_('USR');
    const salt = generateRandomHex_(16);
    const hash = hashPassword_(password, salt);

    const createdUserRow = userSheet.getLastRow() + 1;
    userSheet.appendRow(sanitizeRowForSheet_([
      userId, username, namaLengkap, role, targetKodeDesa, targetIdBumdes,
      cleanUnitAccess, salt, hash, 'TRUE', 'AKTIF', nowWibIso_(), ''
    ]));
    try {
      appendAuthorizationAudit_(session, 'CREATE_USER', userId, null, {
      username: username, role: role, kode_desa: targetKodeDesa,
      id_bumdes: targetIdBumdes, kode_unit_akses: cleanUnitAccess, status_aktif: 'AKTIF'
      }, String(payload.reason || 'Pembuatan akun'));
    } catch (auditError) {
      try { userSheet.deleteRow(createdUserRow); } catch (rollbackError) {}
      throw new Error('AUDIT_REQUIRED: Akun tidak dibuat karena audit otorisasi gagal dicatat: ' + auditError.message);
    }

    if (targetRegistry && targetRegistry.db_file_id) {
      appendAuditTrail_(SpreadsheetApp.openById(targetRegistry.db_file_id), session,
        'CREATE_USER', userId, 'Menambah akun ' + username + ' (' + role + ')');
    }
    return { ok: true, user_id: userId };
  } finally {
    lock.releaseLock();
  }
}

function changePassword(token, oldPassword, newPassword) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  validatePasswordStrength_(newPassword);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const masterSs = getMasterDb_();
    const userSheet = masterSs.getSheetByName('tb_users');
    const rows = userSheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === session.user_id) {
        if (!verifyPassword_(String(oldPassword || ''), String(rows[i][7]), String(rows[i][8]))) {
          throw new Error('Password lama tidak cocok.');
        }
        const newSalt = generateRandomHex_(16);
        const newHash = hashPassword_(String(newPassword), newSalt);
        userSheet.getRange(i + 1, 8, 1, 3).setValues([[newSalt, newHash, 'FALSE']]);

        // Perbarui flag sesi di cache & fallback storage
        session.wajib_ganti_password = false;
        storeSession_(token, session);
        return { ok: true, message: 'Password berhasil diperbarui.' };
      }
    }
    throw new Error('Akun tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * 2. PROXY BUKTI DUKUNG PRIVAT (Mencegah Kebocoran Dokumen di Google Drive)
 * Folder 02_BUKTI_DUKUNG tetap Restricted (Private); browser hanya menerima
 * Base64 Data URI setelah server memverifikasi kepemilikan tenant.
 * ============================================================================
 */

function uploadPrivateEvidence(token, base64Data, originalName, mimeType, noBukti, subFolderOpt) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'PETUGAS_UNIT']);
  if (!session.evidence_folder_id || !session.db_file_id) {
    throw new Error('Sesi tidak terikat pada folder bukti dan database tenant.');
  }
  const tenantSs = SpreadsheetApp.openById(session.db_file_id);
  if (!tenantSs.getSheetByName('tb_audit_trail')) {
    throw new Error('AUDIT_REQUIRED: Sheet audit tenant tidak tersedia; upload ditolak.');
  }
  if (!SECURITY_CONFIG.ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error('Tipe file ditolak. Hanya JPG, PNG, atau PDF yang diizinkan.');
  }

  const cleanB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '');
  if (cleanB64.length > Math.ceil(SECURITY_CONFIG.MAX_UPLOAD_BYTES * 4 / 3) + 8) {
    throw new Error('Ukuran file melebihi batas 5 MB.');
  }
  const bytes = Utilities.base64Decode(cleanB64);
  if (bytes.length > SECURITY_CONFIG.MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran file melebihi batas 5 MB.');
  }

  const now = new Date();
  const yyyy = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy');
  const mm = Utilities.formatDate(now, 'Asia/Jakarta', 'MM');
  const ts = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyyMMdd_HHmmss');

  const evidenceRootId = String(PropertiesService.getScriptProperties().getProperty('FOLDER_EVIDENCE_ID') || '').trim();
  if (!evidenceRootId) throw new Error('SECURITY_ERROR: Folder bukti dukung utama tidak terkonfigurasi.');
  enforcePrivateDriveFolder_(DriveApp.getFolderById(evidenceRootId), 'Folder bukti dukung utama');
  const desaFolder = DriveApp.getFolderById(session.evidence_folder_id);
  enforcePrivateDriveFolder_(desaFolder, 'Folder bukti tenant');
  const rootTarget = subFolderOpt ? getOrCreateSubfolder_(desaFolder, String(subFolderOpt).replace(/[^a-zA-Z0-9_-]/g, '_')) : desaFolder;
  const yearFolder = getOrCreateSubfolder_(rootTarget, yyyy);
  const monthFolder = getOrCreateSubfolder_(yearFolder, mm);

  const ext = mimeType === 'application/pdf' ? '.pdf' : (mimeType === 'image/png' ? '.png' : '.jpg');
  const safeBukti = String(noBukti || 'DOC').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);
  const finalName = safeBukti + '_' + ts + ext;

  const blob = Utilities.newBlob(bytes, mimeType, finalName);
  const createdFile = monthFolder.createFile(blob);
  try {
    // Pastikan izin file tetap Private (tanpa public link).
    createdFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    appendAuditTrail_(tenantSs, session, 'UPLOAD_PRIVATE_EVIDENCE',
      createdFile.getId(), 'Unggah bukti dukung: ' + finalName + ' (' + mimeType + ', ' + bytes.length + ' byte).');
  } catch (auditError) {
    try { createdFile.setTrashed(true); } catch (cleanupError) {}
    throw new Error('AUDIT_REQUIRED: File dibatalkan karena audit upload gagal dicatat: ' + auditError.message);
  }

  return {
    ok: true,
    file_id: createdFile.getId(),
    file_name: finalName
  };
}

function isEvidenceRecordWithinUnitScope_(session, record) {
  if (getEffectiveRoleForSession_(session) !== 'PETUGAS_UNIT') return true;
  const kodeUnit = String(record && record.kode_unit || '').trim().toUpperCase();
  if (!kodeUnit) return false;
  const assigned = String(session.kode_unit_akses || '').toUpperCase().split(',')
    .map(function (x) { return x.trim(); }).filter(Boolean);
  return assigned.indexOf('ALL') !== -1 || assigned.indexOf(kodeUnit) !== -1;
}

function assertPrivateEvidenceUnitScope_(tenantSs, session, fileId) {
  if (getEffectiveRoleForSession_(session) !== 'PETUGAS_UNIT') return true;
  const sh = tenantSs.getSheetByName('tb_jurnal_header');
  if (!sh || sh.getLastRow() < 2) {
    throw new Error('FORBIDDEN: Bukti unit tidak dapat diverifikasi karena jurnal tenant tidak tersedia.');
  }
  const matches = readTableAsObjects_(tenantSs, 'tb_jurnal_header').filter(function (row) {
    return String(row.url_bukti_dukung || '').trim() === String(fileId || '').trim();
  });
  if (!matches.length || matches.some(function (row) {
    return !isEvidenceRecordWithinUnitScope_(session, row);
  })) {
    throw new Error('FORBIDDEN: Bukti dukung tidak terhubung ke jurnal pada unit yang ditugaskan.');
  }
  return true;
}

function getPrivateEvidenceBase64(token, fileId) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  if (!fileId || !/^[a-zA-Z0-9_-]{10,60}$/.test(String(fileId))) {
    throw new Error('ID file tidak valid.');
  }

  const evidenceFolderId = String(session.evidence_folder_id || '').trim();
  const evidenceRootId = String(PropertiesService.getScriptProperties().getProperty('FOLDER_EVIDENCE_ID') || '').trim();
  if (!evidenceFolderId || !evidenceRootId) {
    throw new Error('FORBIDDEN: Sesi atau konfigurasi tidak terikat pada folder bukti dukung tenant.');
  }
  enforcePrivateDriveFolder_(DriveApp.getFolderById(evidenceRootId), 'Folder bukti dukung utama');
  enforcePrivateDriveFolder_(DriveApp.getFolderById(evidenceFolderId), 'Folder bukti tenant');
  if (!session.db_file_id) throw new Error('Sesi tidak terikat pada database tenant.');
  const tenantSs = SpreadsheetApp.openById(session.db_file_id);
  if (!tenantSs.getSheetByName('tb_audit_trail')) throw new Error('AUDIT_REQUIRED: Sheet audit tenant tidak tersedia.');
  // Petugas Unit hanya dapat membaca file yang direferensikan jurnal pada unit assignment-nya.
  // Dokumen legal tenant-wide tanpa relasi unit tidak dibuka melalui akun Petugas Unit.
  assertPrivateEvidenceUnitScope_(tenantSs, session, String(fileId));
  const file = DriveApp.getFileById(String(fileId));
  // Tidak ada bypass SUPER_ADMIN: semua pembaca wajib membuktikan file berada
  // di bawah folder bukti tenant yang terikat pada sesi aktif.
  if (file.isTrashed() ||
      !isFileInsideFolderTree_(file, evidenceFolderId, SECURITY_CONFIG.EVIDENCE_FOLDER_MAX_DEPTH)) {
    throw new Error('FORBIDDEN: File tidak berada dalam folder bukti dukung tenant yang sedang aktif.');
  }
  const fileMime = file.getMimeType();
  if (!SECURITY_CONFIG.ALLOWED_MIME_TYPES.includes(fileMime) ||
      file.getSize() > SECURITY_CONFIG.MAX_UPLOAD_BYTES) {
    throw new Error('FORBIDDEN: Tipe atau ukuran file bukan bukti dukung yang diizinkan.');
  }
  const blob = file.getBlob();
  try {
    appendAuditTrail_(tenantSs, session, 'READ_PRIVATE_EVIDENCE',
      file.getId(), 'Akses baca bukti dukung: ' + file.getName() + ' (' + blob.getContentType() + ').');
  } catch (auditError) {
    throw new Error('AUDIT_REQUIRED: Akses file ditolak karena audit pembacaan gagal dicatat: ' + auditError.message);
  }
  const mime = blob.getContentType();
  const b64 = Utilities.base64Encode(blob.getBytes());
  return {
    ok: true,
    file_name: file.getName(),
    mime_type: mime,
    data_uri: 'data:' + mime + ';base64,' + b64
  };
}

/**
 * ============================================================================
 * 3. VALIDATOR KEPATUHAN, SANITASI FORMULA INJECTION, & AUDIT TRAIL
 * ============================================================================
 */

/**
 * Sanitasi Anti-Spreadsheet Formula Injection (S-04)
 * Menambahkan kutip tunggal (') jika string diawali =, +, -, @, tab, atau newline.
 */
function sanitizeForSheet_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  const s = String(val);
  if (/^[=+\-@\t\r\n]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function sanitizeRowForSheet_(rowArray) {
  return rowArray.map(sanitizeForSheet_);
}

/**
 * Validator Nama BUMDesa sesuai PP 11/2021 Pasal 12 ayat (1) & Permendes 3/2021 Pasal 4
 */
function validateBumdesName_(namaBumdes, jenisEntitas, namaDesa) {
  const n = String(namaBumdes || '').trim();
  if (n.length < 10) {
    return { valid: false, message: 'Nama BUM Desa terlalu singkat.' };
  }
  if (jenisEntitas === 'BUMDES') {
    if (!/^BUM\s+Desa\s+/i.test(n)) {
      return { valid: false, message: 'Nama BUM Desa wajib diawali frasa "BUM Desa" (PP 11/2021 Pasal 12 ayat 1 huruf b).' };
    }
    const cleanDesa = String(namaDesa || '').trim().toLowerCase();
    if (cleanDesa && !n.toLowerCase().endsWith(cleanDesa)) {
      return {
        valid: false,
        message: 'Nama BUM Desa wajib diakhiri nama administratif Desa "' + namaDesa + '" (PP 11/2021 Pasal 12 ayat 1 huruf b).'
      };
    }
  } else {
    if (!/^BUM\s+Desa\s+Bersama\s+/i.test(n)) {
      return { valid: false, message: 'Nama BUMDesma/LKD wajib diawali frasa "BUM Desa Bersama" (PP 11/2021 Pasal 12 ayat 1 huruf c).' };
    }
  }
  return { valid: true };
}

/**
 * Pencatatan Jejak Audit Append-Only (No Hard Delete)
 */
function appendAuditTrail_(tenantSs, session, aksi, refId, ringkasan) {
  const sh = tenantSs.getSheetByName('tb_audit_trail');
  if (!sh) return;
  const idAudit = 'AUD-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMddHHmmssSSS') +
    '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 6).toUpperCase();
  sh.appendRow(sanitizeRowForSheet_([
    idAudit,
    nowWibIso_(),
    session ? session.user_id : 'SYSTEM',
    session ? session.username : 'SYSTEM',
    session ? session.role : 'SYSTEM',
    String(aksi || ''),
    String(refId || ''),
    String(ringkasan || '').substring(0, 500)
  ]));
}

/* =========================== KRIPTOGRAFI & UTIL =========================== */

function computeIteratedHmacHex_(plainPassword, saltHex, iterations, pepper) {
  const key = saltHex + ':' + pepper;
  const keyBytes = Utilities.newBlob(key).getBytes();
  let digestBytes = Utilities.computeHmacSha256Signature(plainPassword, key);
  for (let i = 1; i < iterations; i++) {
    digestBytes = Utilities.computeHmacSha256Signature(digestBytes, keyBytes);
  }
  return bytesToHex_(digestBytes);
}

function hashPassword_(plainPassword, saltHex, iterationsOpt, pepperOverrideOpt) {
  const pepper = pepperOverrideOpt || PropertiesService.getScriptProperties().getProperty('PEPPER_SECRET');
  if (!pepper) {
    throw new Error('SYSTEM_NOT_INITIALIZED: PEPPER_SECRET belum diinisialisasi. Jalankan Setup Awal Sistem terlebih dahulu.');
  }
  const iters = parseInt(iterationsOpt, 10) || SECURITY_CONFIG.HASH_ITERATIONS;
  const hex = computeIteratedHmacHex_(String(plainPassword || ''), String(saltHex || ''), iters, pepper);
  return 'v2$' + iters + '$' + hex;
}

function verifyPassword_(plainPassword, saltHex, expectedStored, pepperOverrideOpt) {
  const pepper = pepperOverrideOpt || PropertiesService.getScriptProperties().getProperty('PEPPER_SECRET');
  if (!pepper) {
    throw new Error('SYSTEM_NOT_INITIALIZED: PEPPER_SECRET belum diinisialisasi.');
  }
  const stored = String(expectedStored || '');
  if (stored.indexOf('v2$') === 0) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const iters = parseInt(parts[1], 10) || SECURITY_CONFIG.HASH_ITERATIONS;
    const computedHex = computeIteratedHmacHex_(String(plainPassword || ''), String(saltHex || ''), iters, pepper);
    return constantTimeEquals_(computedHex, parts[2]);
  }
  // Kompatibel mundur dengan hash v1 (2500 iterasi tanpa prefix)
  const legacyHex = computeIteratedHmacHex_(String(plainPassword || ''), String(saltHex || ''), SECURITY_CONFIG.LEGACY_HASH_ITERATIONS, pepper);
  return constantTimeEquals_(legacyHex, stored);
}

/**
 * Perlindungan NIK Opsional Pengurus (R7): Hash satu-arah HMAC-SHA256 ber-pepper.
 * Mencegah penyimpanan NIK plaintext di Google Sheet sekaligus menghindari double-hash.
 */
function hashSensitiveIdentifier_(rawVal, pepperOverrideOpt) {
  const clean = String(rawVal || '').trim();
  if (!clean) return '';
  if (clean.indexOf('H-SHA256:') === 0) return clean;
  const pepper = pepperOverrideOpt || PropertiesService.getScriptProperties().getProperty('PEPPER_SECRET') || 'SILK-ID-SALT';
  const sig = Utilities.computeHmacSha256Signature('ID:' + clean, pepper);
  return 'H-SHA256:' + bytesToHex_(sig).substring(0, 32);
}

function constantTimeEquals_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function validatePasswordStrength_(password) {
  const p = String(password || '');
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) {
    throw new Error('Password minimal 8 karakter dan wajib mengandung kombinasi huruf serta angka.');
  }
}

function generateRandomHex_(numBytes) {
  const seed = Utilities.getUuid() + ':' + Date.now() + ':' + Math.random() + ':' + Utilities.getUuid();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  return bytesToHex_(digest).substring(0, numBytes * 2);
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) {
    return ('0' + (b & 0xFF).toString(16)).slice(-2);
  }).join('');
}

function incrementLoginFail_(cache, failKey, currentCount) {
  cache.put(failKey, String(currentCount + 1), SECURITY_CONFIG.LOCKOUT_SECONDS);
}

function getMasterDb_() {
  const masterId = PropertiesService.getScriptProperties().getProperty('MASTER_DB_ID');
  if (!masterId) {
    throw new Error('SYSTEM_NOT_INITIALIZED: MASTER_DB_ID belum terdaftar. Buka halaman awal Web App untuk menjalankan Wizard Setup Sistem.');
  }
  return SpreadsheetApp.openById(masterId);
}

function getBumdesRegistryById_(masterSs, idBumdes) {
  const rows = masterSs.getSheetByName('tb_registry_bumdes').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(idBumdes)) {
      return {
        id_bumdes: String(rows[i][0]),
        kode_desa: String(rows[i][1]),
        nama_bumdes: String(rows[i][5]),
        jenis_entitas: String(rows[i][6]),
        tahun_buku_aktif: rows[i][7],
        db_file_id: String(rows[i][8]),
        evidence_folder_id: String(rows[i][9]),
        status_aktif: String(rows[i][10]).toUpperCase()
      };
    }
  }
  return null;
}

function isFileInsideFolderTree_(file, targetFolderId, maxDepth) {
  let queue = [];
  const parents = file.getParents();
  while (parents.hasNext()) {
    queue.push({ folder: parents.next(), depth: 1 });
  }
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.folder.getId() === targetFolderId) return true;
    if (cur.depth < maxDepth) {
      const grandParents = cur.folder.getParents();
      while (grandParents.hasNext()) {
        queue.push({ folder: grandParents.next(), depth: cur.depth + 1 });
      }
    }
  }
  return false;
}

function nowWibIso_() {
  return Utilities.formatDate(new Date(), 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}
function normalizeUnitAccessList_(rawVal) {
  const s = String(rawVal || '').trim().toUpperCase();
  if (!s) return '';
  const parts = s.split(',').map(function (p) { return p.trim(); }).filter(Boolean);
  if (parts.indexOf('ALL') !== -1) return 'ALL';
  const unique = [];
  parts.forEach(function (p) {
    const clean = p.replace(/[^A-Z0-9]/g, '').substring(0, 6);
    if (clean && unique.indexOf(clean) === -1) unique.push(clean);
  });
  return unique.join(',');
}

function assertCanManageTargetUser_(session, targetUserRow) {
  const targetRole = String(targetUserRow[3] || '').toUpperCase();
  const targetIdBumdes = String(targetUserRow[5] || '');
  const effectiveRole = getEffectiveRoleForSession_(session);
  if (String(session.role || '').toUpperCase() === 'BPKP_DEV') {
    assertUniqueBpkpDeveloper_(session);
    if (targetRole === 'BPKP_DEV') {
      throw new Error('FORBIDDEN: Identitas BPKP_DEV tidak dapat dikelola melalui administrasi akun.');
    }
    return true;
  }
  if (effectiveRole === 'SUPER_ADMIN') {
    if (targetRole === 'BPKP_DEV' || targetRole === 'SUPER_ADMIN') {
      throw new Error('FORBIDDEN: SUPER_ADMIN tidak berwenang mengelola akun BPKP_DEV atau SUPER_ADMIN lainnya.');
    }
    return true;
  }
  if (effectiveRole === 'DIREKTUR') {
    if (targetRole === 'SUPER_ADMIN') {
      throw new Error('FORBIDDEN: Direktur tidak berwenang mengelola akun SUPER_ADMIN.');
    }
    if (targetIdBumdes !== String(session.id_bumdes)) {
      throw new Error('FORBIDDEN: Akun berada di luar BUMDesa Anda.');
    }
    return true;
  }
  throw new Error('FORBIDDEN: Hanya SUPER_ADMIN atau DIREKTUR yang berwenang mengelola akun.');
}

/**
 * Pembaruan Atribut Akun (Nama, Peran, Unit Akses) — Username & Password TIDAK diubah di sini.
 */
function updateUserAccountScope(token, payload) {
  const session = requireUserAdministration_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const userId = String(payload.user_id || '').trim();
    const namaLengkap = String(payload.nama_lengkap || '').trim();
    const role = String(payload.role || '').toUpperCase().trim();
    if (!userId) throw new Error('ID pengguna wajib disertakan.');
    if (!namaLengkap) throw new Error('Nama lengkap wajib diisi.');
    if (!SECURITY_CONFIG.VALID_ROLES.includes(role)) throw new Error('Peran pengguna tidak valid.');
    if (role === 'BPKP_DEV') throw new Error('FORBIDDEN: Role BPKP_DEV tidak dapat ditetapkan melalui administrasi akun.');
    if (role === 'SUPER_ADMIN') {
      throw new Error('FORBIDDEN: Role SUPER_ADMIN hanya dapat ditetapkan saat pembuatan akun oleh BPKP_DEV; tidak dapat diberikan melalui perubahan akun.');
    }
    let cleanUnit = role === 'PETUGAS_UNIT'
      ? normalizeUnitAccessList_(payload.kode_unit_akses)
      : 'ALL';
    if (role === 'PETUGAS_UNIT' && !cleanUnit) {
      throw new Error('Pilih minimal satu unit usaha atau ALL untuk PETUGAS_UNIT.');
    }

    const masterSs = getMasterDb_();
    const userSheet = masterSs.getSheetByName('tb_users');
    const data = userSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === userId) {
        assertCanManageTargetUser_(session, data[i]);
        const existingTargetRole = String(data[i][3] || '').toUpperCase();
        if (existingTargetRole === 'SUPER_ADMIN') {
          throw new Error('FORBIDDEN: Akun SUPER_ADMIN tidak dapat diubah melalui formulir cakupan tenant; BPKP_DEV dapat melakukan reset sandi atau perubahan status melalui fungsi khusus.');
        }
        const targetRegistry = assertTenantAssignmentMatches_(
          getBumdesRegistryById_(masterSs, String(data[i][5] || '')),
          String(data[i][5] || ''), String(data[i][4] || '')
        );
        if (role === 'PETUGAS_UNIT') {
          cleanUnit = assertUnitAccessExistsInTenant_(
            SpreadsheetApp.openById(targetRegistry.db_file_id), cleanUnit
          );
        }
        const oldSummary = 'nama=' + data[i][2] + ', role=' + data[i][3] + ', unit=' + data[i][6];
        const beforeAuth = { nama_lengkap: data[i][2], role: data[i][3], kode_unit_akses: data[i][6] };
        const afterAuth = { nama_lengkap: namaLengkap, role: role, kode_unit_akses: cleanUnit };
        userSheet.getRange(i + 1, 3).setValue(sanitizeForSheet_(namaLengkap));
        userSheet.getRange(i + 1, 4).setValue(role);
        userSheet.getRange(i + 1, 7).setValue(cleanUnit);
        try {
          appendAuthorizationAudit_(session, 'UPDATE_USER_AUTHORIZATION', userId, beforeAuth, afterAuth,
            String(payload.reason || 'Perubahan role atau cakupan unit'));
        } catch (auditError) {
          userSheet.getRange(i + 1, 3).setValue(data[i][2]);
          userSheet.getRange(i + 1, 4).setValue(data[i][3]);
          userSheet.getRange(i + 1, 7).setValue(data[i][6]);
          throw new Error('AUDIT_REQUIRED: Perubahan akun dibatalkan karena audit otorisasi gagal dicatat: ' + auditError.message);
        }

        const logTargetSs = targetTenantDbForAudit_(session, String(data[i][5] || ''));
        if (logTargetSs) {
          appendAuditTrail_(logTargetSs, session, 'UPDATE_USER_SCOPE', userId,
            oldSummary + ' -> nama=' + namaLengkap + ', role=' + role + ', unit=' + cleanUnit);
        }
        return { ok: true, user_id: userId, kode_unit_akses: cleanUnit };
      }
    }
    throw new Error('Akun pengguna tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

/**
 * Nonaktifkan / Aktifkan Kembali Akun (Soft-Deactivate — Baris Akun TIDAK Dihapus)
 */
function setUserAccountStatus(token, userId, newStatus) {
  const session = requireUserAdministration_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cleanUserId = String(userId || '').trim();
    const statusUpper = String(newStatus || '').toUpperCase().trim();
    if (!['AKTIF', 'NONAKTIF'].includes(statusUpper)) {
      throw new Error('Status akun harus AKTIF atau NONAKTIF.');
    }
    if (cleanUserId === session.user_id && statusUpper === 'NONAKTIF') {
      throw new Error('Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang aktif.');
    }

    const masterSs = getMasterDb_();
    const userSheet = masterSs.getSheetByName('tb_users');
    const data = userSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === cleanUserId) {
        assertCanManageTargetUser_(session, data[i]);
        userSheet.getRange(i + 1, 11).setValue(statusUpper);
        try {
          appendAuthorizationAudit_(session, 'SET_USER_STATUS', cleanUserId,
            { status_aktif: data[i][10] }, { status_aktif: statusUpper },
            'Perubahan status akun');
        } catch (auditError) {
          userSheet.getRange(i + 1, 11).setValue(data[i][10]);
          throw new Error('AUDIT_REQUIRED: Perubahan status dibatalkan karena audit otorisasi gagal dicatat: ' + auditError.message);
        }
        const logTargetSs = targetTenantDbForAudit_(session, String(data[i][5] || ''));
        if (logTargetSs) {
          appendAuditTrail_(logTargetSs, session, 'SET_USER_STATUS', cleanUserId,
            'Akun ' + data[i][1] + ' diubah menjadi ' + statusUpper);
        }
        return { ok: true, user_id: cleanUserId, status_aktif: statusUpper };
      }
    }
    throw new Error('Akun pengguna tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

/**
 * Reset Password oleh Admin/Direktur (Wajib Ganti Password Saat Login Berikutnya)
 */
function resetUserPasswordByAdmin(token, userId, tempPassword) {
  const session = requireUserAdministration_(token);
  validatePasswordStrength_(tempPassword);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cleanUserId = String(userId || '').trim();
    const masterSs = getMasterDb_();
    const userSheet = masterSs.getSheetByName('tb_users');
    const data = userSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === cleanUserId) {
        assertCanManageTargetUser_(session, data[i]);
        const newSalt = generateRandomHex_(16);
        const newHash = hashPassword_(String(tempPassword), newSalt);
        userSheet.getRange(i + 1, 8, 1, 3).setValues([[newSalt, newHash, 'TRUE']]);
        try {
          appendAuthorizationAudit_(session, 'RESET_USER_PASSWORD', cleanUserId,
            { wajib_ganti_password: data[i][9] }, { wajib_ganti_password: 'TRUE' },
            'Reset password administratif; nilai password tidak dicatat.');
        } catch (auditError) {
          userSheet.getRange(i + 1, 8, 1, 3).setValues([[data[i][7], data[i][8], data[i][9]]]);
          throw new Error('AUDIT_REQUIRED: Reset sandi dibatalkan karena audit otorisasi gagal dicatat: ' + auditError.message);
        }
        const logTargetSs = targetTenantDbForAudit_(session, String(data[i][5] || ''));
        if (logTargetSs) {
          appendAuditTrail_(logTargetSs, session, 'RESET_USER_PASSWORD', cleanUserId,
            'Reset password akun ' + data[i][1] + ' (wajib ganti saat login).');
        }
        return { ok: true, user_id: cleanUserId };
      }
    }
    throw new Error('Akun pengguna tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

function targetTenantDbForAudit_(session, idBumdes) {
  const targetId = String(idBumdes || '').trim();
  if (targetId === 'ALL') return null;
  if (targetId) {
    try {
      const reg = getBumdesRegistryById_(getMasterDb_(), targetId);
      if (reg && reg.db_file_id) return SpreadsheetApp.openById(reg.db_file_id);
    } catch (e) { return null; }
  }
  if (session && session.db_file_id) {
    try { return SpreadsheetApp.openById(session.db_file_id); } catch (e) { return null; }
  }
  return null;
}

function switchBpkpContext(token, targetIdBumdes, effectiveRoleInput, unitAccessInput) {
  const session = requireAuth_(token, ['BPKP_DEV']);
  const masterSs = getMasterDb_();

  const reqRole = String(effectiveRoleInput || session.effective_role || 'ALL').toUpperCase().trim();
  const allowedSim = ['ALL', 'SUPER_ADMIN', 'DIREKTUR', 'BENDAHARA', 'SEKRETARIS', 'PENGAWAS', 'PENASIHAT', 'PETUGAS_UNIT'];
  session.effective_role = allowedSim.includes(reqRole) ? reqRole : 'ALL';

  const cleanId = String(targetIdBumdes || '').trim();
  if (!cleanId || cleanId === 'NONE') {
    session.id_bumdes = 'ALL';
    session.kode_desa = 'ALL';
    session.db_file_id = '';
    session.evidence_folder_id = '';
    session.jenis_entitas = '';
    session.nama_bumdes = 'Portal Pengembang & Pembina BPKP';
  } else {
    const reg = getBumdesRegistryById_(masterSs, cleanId);
    if (!reg) throw new Error('BUMDesa terpilih tidak ditemukan di registry.');
    session.id_bumdes = reg.id_bumdes;
    session.kode_desa = reg.kode_desa;
    session.db_file_id = reg.db_file_id;
    session.evidence_folder_id = reg.evidence_folder_id;
    session.jenis_entitas = reg.jenis_entitas;
    session.nama_bumdes = reg.nama_bumdes;
  }

  if (session.effective_role === 'PETUGAS_UNIT') {
    if (!session.db_file_id) throw new Error('Pilih BUMDesa sebelum mensimulasikan PETUGAS_UNIT.');
    const requestedUnits = Array.isArray(unitAccessInput) ? Array.from(new Set(unitAccessInput.map(function (x) { return String(x || '').trim().toUpperCase(); }).filter(Boolean))) : [];
    if (!requestedUnits.length) throw new Error('Pilih minimal satu unit yang diizinkan untuk PETUGAS_UNIT.');
    const activeUnits = readTableAsObjects_(SpreadsheetApp.openById(session.db_file_id), 'tb_unit_usaha')
      .filter(function (u) { return String(u.status_aktif).toUpperCase() === 'AKTIF'; })
      .map(function (u) { return String(u.kode_unit).toUpperCase(); });
    const invalidUnits = requestedUnits.filter(function (code) { return !activeUnits.includes(code); });
    if (invalidUnits.length) throw new Error('Unit simulasi tidak valid atau nonaktif: ' + invalidUnits.join(', '));
    session.kode_unit_akses = requestedUnits.join(',');
  } else {
    session.kode_unit_akses = 'ALL';
  }

  storeSession_(token, session);
  return {
    ok: true,
    profile: {
      user_id: session.user_id,
      username: session.username,
      nama_lengkap: session.nama_lengkap,
      role: session.role,
      effective_role: session.effective_role,
      kode_desa: session.kode_desa,
      id_bumdes: session.id_bumdes,
      kode_unit_akses: session.kode_unit_akses,
      jenis_entitas: session.jenis_entitas,
      nama_bumdes: session.nama_bumdes,
      selected_tahun_buku: session.selected_tahun_buku,
      selected_tgl_mulai: session.selected_tgl_mulai,
      selected_tgl_akhir: session.selected_tgl_akhir,
      available_years: session.available_years,
      wajib_ganti_password: session.wajib_ganti_password
    }
  };
}

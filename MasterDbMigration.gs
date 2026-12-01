/**
 * ============================================================================
 * MasterDbMigration.gs
 * Migrasi aditif Master DB, sinkronisasi referensi, review COA, backup & audit.
 * Seluruh endpoint mutasi hanya dapat dijalankan oleh BPKP_DEV.
 * ============================================================================
 */

const MASTER_DB_MIGRATION_VERSION = '2026.12.01.2';

function masterDbMigrationSchema_() {
  return {
    tb_wilayah_jambi: [
      'kode_desa', 'kode_prov', 'nama_prov', 'kode_kab', 'nama_kab_kota',
      'kode_kec', 'nama_kecamatan', 'status_wilayah', 'nama_desa'
    ],
    tb_coa_standar: [
      'kode_akun', 'nama_akun', 'level', 'tipe_baris', 'saldo_normal',
      'golongan', 'sub_tipe', 'kategori_lak_default', 'berlaku_bumdes',
      'berlaku_bumdesma', 'berlaku_lkd', 'is_ekstensi_aplikasi', 'catatan_koreksi'
    ],
    tb_registry_bumdes: [
      'id_bumdes', 'kode_desa', 'nama_kab_kota', 'nama_kecamatan', 'nama_desa',
      'nama_bumdes', 'jenis_entitas', 'tahun_buku_aktif', 'db_file_id',
      'evidence_folder_id', 'status_aktif', 'created_at', 'created_by'
    ],
    tb_users: [
      'user_id', 'username', 'nama_lengkap', 'role', 'kode_desa', 'id_bumdes',
      'kode_unit_akses', 'salt_hex', 'password_hash', 'wajib_ganti_password',
      'status_aktif', 'created_at', 'last_login'
    ],
    tb_authority_policy: [
      'id_policy', 'policy_key', 'policy_name', 'allowed_roles_json',
      'source_reference', 'source_article', 'effective_from', 'effective_to',
      'version', 'status', 'changed_by', 'changed_at', 'reason'
    ],
    tb_authorization_audit: [
      'id_audit', 'timestamp_wib', 'actor_user_id', 'actor_username', 'actor_role',
      'action', 'target_id', 'before_json', 'after_json', 'reason'
    ],
    tb_schema_migrations: [
      'id_migration', 'migration_version', 'migration_key', 'applied_at',
      'applied_by', 'status', 'summary_json'
    ],
    tb_master_data_change_review: [
      'id_request', 'dataset', 'record_key', 'change_type', 'before_json',
      'proposed_json', 'source_file', 'status', 'requested_at', 'requested_by',
      'reviewed_at', 'reviewed_by', 'review_note'
    ]
  };
}

function masterDbMigrationSource_(fileCandidates, requiredHeaders, keyHeader) {
  const props = PropertiesService.getScriptProperties();
  const rootId = String(props.getProperty('ROOT_FOLDER_ID') || '').trim();
  if (!rootId) throw new Error('ROOT_FOLDER_ID tidak tersedia untuk membaca sumber referensi.');
  const folder = DriveApp.getFolderById(rootId);
  const file = findCandidateFileInFolder_(folder, fileCandidates);
  if (!file) {
    return {
      file_name: '',
      rows: [],
      errors: ['Sumber CSV wajib tidak ditemukan (' + (fileCandidates || []).join(', ') + '). Migrasi diblokir; pulihkan file sumber sebelum mencoba lagi.']
    };
  }

  let raw = file.getBlob().getDataAsString('UTF-8');
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.substring(1);
  const parsed = Utilities.parseCsv(raw);
  if (!parsed || parsed.length === 0) return { file_name: file.getName(), rows: [], errors: ['CSV kosong atau tidak memiliki header.'] };

  const headers = parsed[0].map(function (h) { return String(h || '').trim().replace(/^\uFEFF/, ''); });
  const errors = [];
  requiredHeaders.forEach(function (h) {
    if (headers.indexOf(h) < 0) errors.push('Kolom wajib "' + h + '" tidak ditemukan pada ' + file.getName() + '.');
  });
  if (errors.length) return { file_name: file.getName(), rows: [], errors: errors };

  const seen = {};
  const rows = [];
  for (let i = 1; i < parsed.length; i++) {
    const cells = parsed[i] || [];
    if (!cells.some(function (v) { return String(v || '').trim() !== ''; })) continue;
    const obj = {};
    requiredHeaders.forEach(function (h) {
      const idx = headers.indexOf(h);
      obj[h] = String(cells[idx] === undefined ? '' : cells[idx]).trim();
    });
    const key = String(obj[keyHeader] || '').trim();
    if (!key) {
      errors.push('Baris CSV ' + (i + 1) + ' tidak memiliki ' + keyHeader + '.');
      continue;
    }
    if (seen[key]) {
      errors.push('Kunci duplikat "' + key + '" pada baris CSV ' + (i + 1) + '.');
      continue;
    }
    seen[key] = true;
    rows.push(obj);
  }
  return { file_name: file.getName(), rows: rows, errors: errors };
}

function masterDbComparable_(obj, headers) {
  const out = {};
  headers.forEach(function (h) { out[h] = String(obj && obj[h] !== undefined && obj[h] !== null ? obj[h] : '').trim(); });
  return JSON.stringify(out);
}

function masterDbSheetDiff_(ss, schema) {
  const diff = [];
  Object.keys(schema).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      diff.push({ sheet: name, action: 'CREATE_SHEET', missing_columns: schema[name].slice() });
      return;
    }
    if (sh.getLastColumn() === 0 || sh.getLastRow() === 0) {
      diff.push({ sheet: name, action: 'INITIALIZE_HEADER', missing_columns: schema[name].slice() });
      return;
    }
    const current = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v || '').trim(); });
    const nonEmpty = current.filter(Boolean);
    if (new Set(nonEmpty).size !== nonEmpty.length) {
      diff.push({ sheet: name, action: 'BLOCKED_DUPLICATE_HEADERS', missing_columns: [] });
      return;
    }
    const missing = schema[name].filter(function (h) { return current.indexOf(h) < 0; });
    if (missing.length) diff.push({ sheet: name, action: 'ADD_COLUMNS', missing_columns: missing });
  });
  return diff;
}

function masterDbReadSourcePlan_(master, schema) {
  const wilayahSource = masterDbMigrationSource_(
    APP_CONFIG.WILAYAH_CSV_CANDIDATES, schema.tb_wilayah_jambi, 'kode_desa'
  );
  const coaSource = masterDbMigrationSource_(
    APP_CONFIG.COA_CSV_CANDIDATES, schema.tb_coa_standar, 'kode_akun'
  );

  const wilayahExisting = {};
  if (master.getSheetByName('tb_wilayah_jambi')) {
    readTableAsObjects_(master, 'tb_wilayah_jambi').forEach(function (r) {
      const k = String(r.kode_desa || '').trim();
      if (k) {
        if (wilayahExisting[k]) throw new Error('MASTER_DUPLICATE_KEY: kode_desa duplikat pada Master DB: ' + k);
        wilayahExisting[k] = r;
      }
    });
  }
  const coaExisting = {};
  if (master.getSheetByName('tb_coa_standar')) {
    readTableAsObjects_(master, 'tb_coa_standar').forEach(function (r) {
      const k = String(r.kode_akun || '').trim();
      if (k) {
        if (coaExisting[k]) throw new Error('MASTER_DUPLICATE_KEY: kode_akun duplikat pada Master DB: ' + k);
        coaExisting[k] = r;
      }
    });
  }

  const wilayah = { insert: 0, update: 0, unchanged: 0 };
  wilayahSource.rows.forEach(function (r) {
    const old = wilayahExisting[r.kode_desa];
    if (!old) wilayah.insert++;
    else if (masterDbComparable_(old, schema.tb_wilayah_jambi) === masterDbComparable_(r, schema.tb_wilayah_jambi)) wilayah.unchanged++;
    else wilayah.update++;
  });

  const coa = { insert: 0, review: 0, unchanged: 0 };
  coaSource.rows.forEach(function (r) {
    const old = coaExisting[r.kode_akun];
    if (!old) coa.insert++;
    else if (masterDbComparable_(old, schema.tb_coa_standar) === masterDbComparable_(r, schema.tb_coa_standar)) coa.unchanged++;
    else coa.review++;
  });
  return {
    wilayah_source: wilayahSource,
    coa_source: coaSource,
    wilayah: wilayah,
    coa: coa
  };
}

function previewMasterDbMigration(token) {
  const session = requireBpkpDeveloper_(token);
  const master = getMasterDb_();
  const schema = masterDbMigrationSchema_();
  const schemaDiff = masterDbSheetDiff_(master, schema);
  const sourcePlan = masterDbReadSourcePlan_(master, schema);
  const errors = sourcePlan.wilayah_source.errors.concat(sourcePlan.coa_source.errors);
  schemaDiff.forEach(function (d) {
    if (d.action === 'BLOCKED_DUPLICATE_HEADERS') errors.push('Header duplikat pada sheet ' + d.sheet + '. Migrasi dihentikan sampai diperbaiki.');
  });
  return {
    ok: errors.length === 0,
    migration_version: MASTER_DB_MIGRATION_VERSION,
    master_db_id: master.getId(),
    master_db_name: master.getName(),
    executed_by: session.username,
    schema_changes: schemaDiff,
    wilayah: {
      source_file: sourcePlan.wilayah_source.file_name,
      source_rows: sourcePlan.wilayah_source.rows.length,
      insert: sourcePlan.wilayah.insert,
      update: sourcePlan.wilayah.update,
      unchanged: sourcePlan.wilayah.unchanged
    },
    coa: {
      source_file: sourcePlan.coa_source.file_name,
      source_rows: sourcePlan.coa_source.rows.length,
      insert: sourcePlan.coa.insert,
      review_required: sourcePlan.coa.review,
      unchanged: sourcePlan.coa.unchanged
    },
    errors: errors,
    warning: 'Preview tidak mengubah spreadsheet. Data wilayah yang tidak ada di CSV tidak dihapus. Perubahan COA existing masuk antrean review dan tidak diterapkan otomatis.'
  };
}

function createMasterDbBackup_(master) {
  const props = PropertiesService.getScriptProperties();
  let folderId = String(props.getProperty('FOLDER_BACKUP_ID') || '').trim();
  let folder;
  if (folderId) {
    folder = DriveApp.getFolderById(folderId);
    enforcePrivateDriveFolder_(folder, 'Folder backup Master DB');
  } else {
    const rootId = String(props.getProperty('ROOT_FOLDER_ID') || '').trim();
    if (!rootId) throw new Error('FOLDER_BACKUP_ID dan ROOT_FOLDER_ID tidak tersedia; backup tidak dapat dibuat.');
    const root = DriveApp.getFolderById(rootId);
    enforcePrivateDriveFolder_(root, 'Root folder SILK');
    folder = getOrCreateSubfolder_(root, APP_CONFIG.FOLDER_BACKUP_NAME);
    enforcePrivateDriveFolder_(folder, 'Folder backup Master DB');
    props.setProperty('FOLDER_BACKUP_ID', folder.getId());
  }
  const stamp = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmmss');
  const copy = DriveApp.getFileById(master.getId()).makeCopy('BACKUP_MASTER_PRE_MIGRATION_' + stamp, folder);
  return { file_id: copy.getId(), file_name: copy.getName(), url: copy.getUrl() };
}

function applyMasterDbMigration(token, reasonOpt) {
  const session = requireBpkpDeveloper_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const master = getMasterDb_();
    const preview = previewMasterDbMigration(token);
    if (!preview.ok) throw new Error('MIGRATION_PREVIEW_BLOCKED: ' + preview.errors.join(' | '));
    const backup = createMasterDbBackup_(master);
    const schema = masterDbMigrationSchema_();
    initSheetsBySchema_(master, schema);

    const sourcePlan = masterDbReadSourcePlan_(master, schema);
    let wilayahInserted = 0;
    let wilayahUpdated = 0;
    let wilayahUnchanged = 0;
    const wilayahSheet = master.getSheetByName('tb_wilayah_jambi');
    const wilayahHeaders = wilayahSheet.getRange(1, 1, 1, wilayahSheet.getLastColumn()).getValues()[0]
      .map(function (h) { return String(h || '').trim(); });
    const wilayahExistingRows = readTableAsObjects_(master, 'tb_wilayah_jambi');
    const wilayahExisting = {};
    wilayahExistingRows.forEach(function (r) { wilayahExisting[String(r.kode_desa || '').trim()] = r; });
    const wilayahInserts = [];
    sourcePlan.wilayah_source.rows.forEach(function (r) {
      const old = wilayahExisting[r.kode_desa];
      if (!old) {
        wilayahInserts.push(r);
        wilayahInserted++;
      } else if (masterDbComparable_(old, schema.tb_wilayah_jambi) !== masterDbComparable_(r, schema.tb_wilayah_jambi)) {
        const rawRow = wilayahSheet.getRange(old._rowNum, 1, 1, wilayahHeaders.length).getValues()[0];
        wilayahHeaders.forEach(function (h, idx) {
          if (Object.prototype.hasOwnProperty.call(r, h)) rawRow[idx] = sanitizeForSheet_(r[h]);
        });
        wilayahSheet.getRange(old._rowNum, 1, 1, wilayahHeaders.length).setValues([rawRow]);
        wilayahUpdated++;
      } else {
        wilayahUnchanged++;
      }
    });
    if (wilayahInserts.length) appendObjectsBatch_(master, 'tb_wilayah_jambi', wilayahInserts);

    let coaInserted = 0;
    let coaReviewQueued = 0;
    let coaUnchanged = 0;
    const coaExistingRows = readTableAsObjects_(master, 'tb_coa_standar');
    const coaExisting = {};
    coaExistingRows.forEach(function (r) { coaExisting[String(r.kode_akun || '').trim()] = r; });
    const existingRequests = readTableAsObjects_(master, 'tb_master_data_change_review').filter(function (r) {
      return r.dataset === 'COA_STANDAR' && (r.status === 'PENDING' || r.status === 'REJECTED');
    });
    const coaInserts = [];
    const coaReviewInserts = [];
    sourcePlan.coa_source.rows.forEach(function (r) {
      const old = coaExisting[r.kode_akun];
      if (!old) {
        coaInserts.push(r);
        coaInserted++;
      } else if (masterDbComparable_(old, schema.tb_coa_standar) === masterDbComparable_(r, schema.tb_coa_standar)) {
        coaUnchanged++;
      } else {
        const proposedJson = JSON.stringify(r);
        const duplicateRequest = existingRequests.some(function (p) {
          return String(p.record_key) === r.kode_akun && String(p.proposed_json) === proposedJson;
        });
        if (!duplicateRequest) {
          coaReviewInserts.push({
            id_request: generateId_('MDR'),
            dataset: 'COA_STANDAR',
            record_key: r.kode_akun,
            change_type: 'UPDATE',
            before_json: JSON.stringify(old),
            proposed_json: proposedJson,
            source_file: sourcePlan.coa_source.file_name,
            status: 'PENDING',
            requested_at: nowWibIso_(),
            requested_by: session.user_id,
            reviewed_at: '',
            reviewed_by: '',
            review_note: ''
          });
          coaReviewQueued++;
        }
      }
    });
    if (coaInserts.length) appendObjectsBatch_(master, 'tb_coa_standar', coaInserts);
    if (coaReviewInserts.length) appendObjectsBatch_(master, 'tb_master_data_change_review', coaReviewInserts);

    const summary = {
      backup: backup,
      schema_changes: preview.schema_changes,
      wilayah: { inserted: wilayahInserted, updated: wilayahUpdated, unchanged: wilayahUnchanged },
      coa: { inserted: coaInserted, review_queued: coaReviewQueued, unchanged: coaUnchanged }
    };
    appendObjectRow_(master, 'tb_schema_migrations', {
      id_migration: generateId_('MIG'),
      migration_version: MASTER_DB_MIGRATION_VERSION,
      migration_key: 'MASTER_DB_ADDITIVE_SYNC',
      applied_at: nowWibIso_(),
      applied_by: session.user_id,
      status: 'SUCCESS',
      summary_json: JSON.stringify(summary)
    });
    appendAuthorizationAudit_(session, 'MASTER_DB_MIGRATION_APPLIED', MASTER_DB_MIGRATION_VERSION, null, summary, String(reasonOpt || 'Migrasi dan sinkronisasi Master DB'));
    return { ok: true, summary: summary };
  } catch (e) {
    try {
      const master = getMasterDb_();
      appendAuthorizationAudit_(session, 'MASTER_DB_MIGRATION_FAILED', MASTER_DB_MIGRATION_VERSION, null,
        { error: String(e && e.message || e) }, 'Migrasi gagal; periksa backup dan log eksekusi.');
    } catch (auditError) {}
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getMasterDataChangeReviews(token, statusOpt) {
  requireBpkpDeveloper_(token);
  const master = getMasterDb_();
  const status = String(statusOpt || 'PENDING').toUpperCase();
  const rows = readTableAsObjects_(master, 'tb_master_data_change_review').filter(function (r) {
    return !status || status === 'ALL' || String(r.status || '').toUpperCase() === status;
  });
  return { ok: true, items: rows.reverse() };
}

function reviewMasterCoaChange(token, requestId, decision, reviewNote) {
  const session = requireBpkpDeveloper_(token);
  const action = String(decision || '').toUpperCase();
  if (action !== 'APPROVE' && action !== 'REJECT') throw new Error('Keputusan review harus APPROVE atau REJECT.');
  const note = String(reviewNote || '').trim();
  if (!note) throw new Error('Catatan review wajib diisi untuk persetujuan atau penolakan perubahan COA.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const master = getMasterDb_();
    const request = readTableAsObjects_(master, 'tb_master_data_change_review').find(function (r) {
      return String(r.id_request) === String(requestId);
    });
    if (!request) throw new Error('Permintaan perubahan master tidak ditemukan.');
    if (String(request.status).toUpperCase() !== 'PENDING') throw new Error('Permintaan ini sudah pernah direview.');

    const before = JSON.parse(String(request.before_json || '{}'));
    const proposed = JSON.parse(String(request.proposed_json || '{}'));
    if (request.dataset !== 'COA_STANDAR' || request.change_type !== 'UPDATE') {
      throw new Error('Jenis perubahan tidak didukung oleh workflow review COA.');
    }
    if (action === 'APPROVE') {
      const current = readTableAsObjects_(master, 'tb_coa_standar').find(function (r) {
        return String(r.kode_akun) === String(request.record_key);
      });
      if (!current) throw new Error('Akun COA tidak ditemukan; permintaan review sudah kedaluwarsa.');
      const headers = masterDbMigrationSchema_().tb_coa_standar;
      if (masterDbComparable_(current, headers) !== masterDbComparable_(before, headers)) {
        throw new Error('COA_STALE_REVIEW: Data COA berubah setelah permintaan dibuat. Buat preview dan permintaan review baru.');
      }
      updateRowByKey_(master, 'tb_coa_standar', 'kode_akun', request.record_key, proposed);
    }
    updateRowByKey_(master, 'tb_master_data_change_review', 'id_request', requestId, {
      status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      reviewed_at: nowWibIso_(),
      reviewed_by: session.user_id,
      review_note: note
    });
    appendAuthorizationAudit_(session, 'MASTER_COA_CHANGE_' + action, requestId, before, {
      record_key: request.record_key, proposed: proposed, review_note: note
    }, note);
    return { ok: true, status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED' };
  } finally {
    lock.releaseLock();
  }
}

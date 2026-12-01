/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : ImportEngine.gs (Modul Terpisah Import Excel/CSV, Snapshot Backup
 *           ke Google Drive, Rollback, & Impor Rincian Aset Tetap Anti-Ganda)
 * ============================================================================
 */

function ensureImportBackupSheet_(ss) {
  let sh = ss.getSheetByName('tb_import_backups');
  const headers = ['snapshot_id', 'created_at_wib', 'dibuat_oleh', 'keterangan', 'data_json'];
  if (!sh) {
    sh = ss.insertSheet('tb_import_backups');
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#1B365D').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }
  return sh;
}

function getRawSheetMatrix_(ss, sheetName) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) return { headers: [], rows: [] };
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return { headers: [], rows: [] };
  const all = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const hdrs = all[0].map(function (h) { return String(h).trim(); });
  const dataRows = lastRow > 1 ? all.slice(1) : [];
  return { headers: hdrs, rows: dataRows };
}

function restoreRawSheetMatrix_(ss, sheetName, snapObj) {
  if (!snapObj || !snapObj.headers || snapObj.headers.length === 0) return;
  let sh = ss.getSheetByName(sheetName);
  if (!sh) {
    sh = ss.insertSheet(sheetName);
  }
  sh.clearContents();
  sh.getRange(1, 1, 1, snapObj.headers.length).setValues([snapObj.headers])
    .setFontWeight('bold').setBackground('#1B365D').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
  if (snapObj.rows && snapObj.rows.length > 0) {
    sh.getRange(2, 1, snapObj.rows.length, snapObj.headers.length).setValues(snapObj.rows);
  }
}

function getTenantImportBackupFolder_(session, createIfMissing) {
  const rootId = String(PropertiesService.getScriptProperties().getProperty('FOLDER_BACKUP_ID') || '').trim();
  const tenantId = String(session && session.id_bumdes || '').trim();
  if (!rootId || !tenantId || tenantId === 'ALL') return null;
  const safeTenantId = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const root = DriveApp.getFolderById(rootId);
  enforcePrivateDriveFolder_(root, 'Folder backup');
  const folderName = 'TENANT_' + safeTenantId;
  const iter = root.getFoldersByName(folderName);
  if (iter.hasNext()) return enforcePrivateDriveFolder_(iter.next(), 'Folder backup tenant');
  return createIfMissing
    ? enforcePrivateDriveFolder_(root.createFolder(folderName), 'Folder backup tenant')
    : null;
}

function assertImportSnapshotTenant_(snapshot, expectedTenantId) {
  const profile = snapshot && snapshot.tb_profil_bumdes;
  const headers = profile && Array.isArray(profile.headers) ? profile.headers : [];
  const rows = profile && Array.isArray(profile.rows) ? profile.rows : [];
  const idIndex = headers.indexOf('id_bumdes');
  if (idIndex < 0 || !rows.some(function (row) {
    return String(row[idIndex] || '') === String(expectedTenantId || '');
  })) {
    throw new Error('FORBIDDEN: Snapshot tidak terbukti berasal dari BUMDesa yang sedang aktif.');
  }
  return true;
}

function createImportSnapshotBackup(token, keteranganOpt) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureImportBackupSheet_(ss);
    const snapId = 'SNP-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMddHHmmss') + '-' + Math.floor(100 + Math.random() * 900);
    const payloadObj = {
      tb_profil_bumdes: getRawSheetMatrix_(ss, 'tb_profil_bumdes'),
      tb_unit_usaha: getRawSheetMatrix_(ss, 'tb_unit_usaha'),
      tb_pengurus_sdm: getRawSheetMatrix_(ss, 'tb_pengurus_sdm'),
      tb_mitra: getRawSheetMatrix_(ss, 'tb_mitra'),
      tb_aset_tetap: getRawSheetMatrix_(ss, 'tb_aset_tetap'),
      tb_jurnal_header: getRawSheetMatrix_(ss, 'tb_jurnal_header'),
      tb_jurnal_detail: getRawSheetMatrix_(ss, 'tb_jurnal_detail'),
      tb_item_persediaan: getRawSheetMatrix_(ss, 'tb_item_persediaan'),
      tb_pelanggan: getRawSheetMatrix_(ss, 'tb_pelanggan')
    };
    const jsonStr = JSON.stringify(payloadObj);
    let storedRef = jsonStr;
    try {
      const backupFolderId = PropertiesService.getScriptProperties().getProperty('FOLDER_BACKUP_ID');
      if (backupFolderId) {
        const bFolder = getTenantImportBackupFolder_(session, true);
        if (!bFolder) throw new Error('Folder backup tenant tidak dapat ditentukan.');
        const f = bFolder.createFile(Utilities.newBlob(jsonStr, 'application/json', snapId + '.json'));
        f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        storedRef = 'DRIVE_FILE:' + f.getId();
      }
    } catch (eDrive) {
      if (jsonStr.length > 48000) {
        throw new Error('Ukuran snapshot melebihi batas sel Sheet dan folder backup Drive tidak dapat diakses.');
      }
    }
    sh.appendRow(sanitizeRowForSheet_([
      snapId,
      nowWibIso_(),
      session.username,
      String(keteranganOpt || 'Snapshot sebelum import data'),
      storedRef
    ]));
    appendAuditTrail_(ss, session, 'CREATE_IMPORT_SNAPSHOT', snapId, String(keteranganOpt || 'Snapshot sebelum import'));
    return { ok: true, snapshot_id: snapId };
  } finally {
    lock.releaseLock();
  }
}

function listImportSnapshots(token) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const sh = ss.getSheetByName('tb_import_backups');
  if (!sh || sh.getLastRow() <= 1) return { ok: true, items: [] };
  const rows = readTableAsObjects_(ss, 'tb_import_backups').reverse().slice(0, 20).map(function (r) {
    return {
      snapshot_id: r.snapshot_id,
      created_at_wib: r.created_at_wib,
      dibuat_oleh: r.dibuat_oleh,
      keterangan: r.keterangan
    };
  });
  return { ok: true, items: rows };
}

function rollbackImportSnapshot(token, snapshotId) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'BPKP_DEV']);
  const cleanId = String(snapshotId || '').trim();
  if (!cleanId) throw new Error('ID snapshot rollback wajib dipilih.');
  const ss = getTenantDb_(session);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = ss.getSheetByName('tb_import_backups');
    if (!sh || sh.getLastRow() <= 1) throw new Error('Riwayat snapshot backup tidak ditemukan.');
    const snaps = readTableAsObjects_(ss, 'tb_import_backups');
    const found = snaps.find(function (s) { return String(s.snapshot_id).trim() === cleanId; });
    if (!found || !found.data_json) throw new Error('Snapshot ' + cleanId + ' tidak ditemukan.');

    let rawJson = String(found.data_json || '');
    if (rawJson.indexOf('DRIVE_FILE:') === 0) {
      const fId = rawJson.substring('DRIVE_FILE:'.length).trim();
      const backupFile = DriveApp.getFileById(fId);
      const backupRootId = String(PropertiesService.getScriptProperties().getProperty('FOLDER_BACKUP_ID') || '').trim();
      const tenantFolder = getTenantImportBackupFolder_(session, false);
      const inTenantFolder = !!(tenantFolder &&
        isFileInsideFolderTree_(backupFile, tenantFolder.getId(), 4));
      const inLegacyBackupRoot = !!(backupRootId &&
        isFileInsideFolderTree_(backupFile, backupRootId, 4));
      if (backupFile.isTrashed() || backupFile.getName() !== cleanId + '.json' ||
          (!inTenantFolder && !inLegacyBackupRoot)) {
        throw new Error('FORBIDDEN: File snapshot tidak berada pada folder backup yang sah untuk tenant ini.');
      }
      rawJson = backupFile.getBlob().getDataAsString('UTF-8');
    }
    const parsed = JSON.parse(rawJson);
    assertImportSnapshotTenant_(parsed, session.id_bumdes);
    if (parsed.tb_profil_bumdes) restoreRawSheetMatrix_(ss, 'tb_profil_bumdes', parsed.tb_profil_bumdes);
    if (parsed.tb_unit_usaha) restoreRawSheetMatrix_(ss, 'tb_unit_usaha', parsed.tb_unit_usaha);
    if (parsed.tb_pengurus_sdm) restoreRawSheetMatrix_(ss, 'tb_pengurus_sdm', parsed.tb_pengurus_sdm);
    if (parsed.tb_mitra) restoreRawSheetMatrix_(ss, 'tb_mitra', parsed.tb_mitra);
    if (parsed.tb_aset_tetap) restoreRawSheetMatrix_(ss, 'tb_aset_tetap', parsed.tb_aset_tetap);
    restoreRawSheetMatrix_(ss, 'tb_jurnal_header', parsed.tb_jurnal_header);
    restoreRawSheetMatrix_(ss, 'tb_jurnal_detail', parsed.tb_jurnal_detail);
    restoreRawSheetMatrix_(ss, 'tb_item_persediaan', parsed.tb_item_persediaan);
    restoreRawSheetMatrix_(ss, 'tb_pelanggan', parsed.tb_pelanggan);

    appendAuditTrail_(ss, session, 'ROLLBACK_IMPORT_SNAPSHOT', cleanId, 'Rollback data ke snapshot ' + cleanId);
    return { ok: true, snapshot_id: cleanId, message: 'Data berhasil di-rollback ke kondisi snapshot ' + cleanId + '.' };
  } finally {
    lock.releaseLock();
  }
}

function inspectImportTargetTables(token, selectedTargets) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const targets = Array.isArray(selectedTargets) && selectedTargets.length > 0
    ? selectedTargets.map(function (t) { return String(t).toUpperCase(); })
    : ['SALDO_AWAL', 'JURNAL_UMUM', 'MASTER_ITEM_STOK', 'PELANGGAN_PAM_WIFI'];

  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const saExisting = headers.filter(function (h) { return String(h.jenis_jurnal).toUpperCase() === 'SALDO_AWAL'; }).length;
  const juExisting = headers.filter(function (h) { return String(h.jenis_jurnal).toUpperCase() !== 'SALDO_AWAL'; }).length;
  const unitExisting = readTableAsObjects_(ss, 'tb_unit_usaha').length;
  const sdmExisting = readTableAsObjects_(ss, 'tb_pengurus_sdm').length;
  const mitraExisting = readTableAsObjects_(ss, 'tb_mitra').length;
  const asetExisting = readTableAsObjects_(ss, 'tb_aset_tetap').length;
  const itmExisting = readTableAsObjects_(ss, 'tb_item_persediaan').length;
  const plgExisting = readTableAsObjects_(ss, 'tb_pelanggan').length;

  const warnings = [];
  if (targets.includes('UNIT_USAHA') && unitExisting > 1) {
    warnings.push('Unit Usaha: Sudah ada ' + unitExisting + ' unit terdaftar. Kode unit yang sama akan diperbarui (update).');
  }
  if (targets.includes('PENGURUS_SDM') && sdmExisting > 0) {
    warnings.push('Pengurus & SDM: Sudah ada ' + sdmExisting + ' data SDM. Periksa agar tidak duplikat nama/jabatan.');
  }
  if (targets.includes('MITRA') && mitraExisting > 0) {
    warnings.push('Mitra: Sudah ada ' + mitraExisting + ' mitra terdaftar. Periksa agar tidak duplikat.');
  }
  if (targets.includes('DAFTAR_ASET_TETAP') && asetExisting > 0) {
    warnings.push('Daftar Aset Tetap: Sudah ada ' + asetExisting + ' baris di tb_aset_tetap. Periksa agar tidak terjadi duplikasi daftar aset.');
  }
  if (targets.includes('SALDO_AWAL') && saExisting > 0) {
    warnings.push('Saldo Awal: Sudah ada ' + saExisting + ' jurnal SALDO_AWAL di database. Pastikan tidak terjadi duplikasi saldo awal.');
  }
  if (targets.includes('JURNAL_UMUM') && juExisting > 0) {
    warnings.push('Jurnal Umum: Sudah ada ' + juExisting + ' jurnal transaksi di database. Data import akan ditambahkan (append) setelah jurnal lama—periksa agar tidak ada duplikasi transaksi.');
  }
  if (targets.includes('MASTER_ITEM_STOK') && itmExisting > 0) {
    warnings.push('Master Item & Stok: Sudah ada ' + itmExisting + ' item di database. Nama/kode item yang sama berpotensi terduplikasi.');
  }
  if (targets.includes('PELANGGAN_PAM_WIFI') && plgExisting > 0) {
    warnings.push('Pelanggan PAM/WiFi: Sudah ada ' + plgExisting + ' pelanggan terdaftar di database. Periksa nomor sambungan/nama agar tidak duplikat.');
  }

  return {
    ok: true,
    counts: {
      saldo_awal: saExisting,
      jurnal_umum: juExisting,
      daftar_aset_tetap: asetExisting,
      master_item_stok: itmExisting,
      pelanggan_pam_wifi: plgExisting
    },
    has_existing_data: warnings.length > 0,
    warnings: warnings
  };
}

/**
 * Impor Rincian Aset Tetap dengan 2 mode anti-double-entry:
 * - REGISTER_ONLY (default): hanya mengisi register tb_aset_tetap untuk jadwal penyusutan
 *   tanpa memposting jurnal baru (aman bila nilai per akun sudah masuk di Saldo_Awal).
 * - POST_JOURNAL: memposting jurnal perolehan aset baru (gunakan hanya jika belum ada di Saldo_Awal).
 */
function importDaftarAsetTetap_(token, ss, session, astRows, modeImportAset) {
  const mode = String(modeImportAset || 'REGISTER_ONLY').toUpperCase().trim();
  const existingAsets = readTableAsObjects_(ss, 'tb_aset_tetap');
  const existingKeySet = {};
  existingAsets.forEach(function (a) {
    const k = String(a.kode_unit || '').toUpperCase().trim() + '|' + String(a.nama_aset || '').trim().toLowerCase();
    existingKeySet[k] = true;
  });

  const defaultBulanMap = {
    TANAH: 0, BANGUNAN: 240, KENDARAAN: 120, PERALATAN_MESIN: 60, MEBELER: 60
  };
  const akunMap = {
    TANAH: COA_KEYS.ASET_TANAH, KENDARAAN: COA_KEYS.ASET_KENDARAAN, PERALATAN_MESIN: COA_KEYS.ASET_PERALATAN,
    MEBELER: COA_KEYS.ASET_MEBELER, BANGUNAN: COA_KEYS.ASET_BANGUNAN
  };

  let count = 0;
  const errors = [];
  const nowStr = nowWibIso_();

  astRows.forEach(function (r, idx) {
    const nama = String(r.nama_aset || '').trim();
    const u = String(r.kode_unit || 'PST').toUpperCase().trim();
    if (!nama) {
      errors.push('Daftar Aset baris #' + (idx + 1) + ' dilewati: nama_aset kosong.');
      return;
    }
    const dupKey = u + '|' + nama.toLowerCase();
    if (existingKeySet[dupKey]) {
      errors.push('Daftar Aset "' + nama + '" (' + u + ') dilewati: sudah terdaftar di tb_aset_tetap.');
      return;
    }

    const kat = String(r.kategori_aset || 'PERALATAN_MESIN').toUpperCase().trim();
    const milik = String(r.status_kepemilikan || 'MILIK_BUMDES').toUpperCase().trim();
    const harga = roundRupiah_(r.harga_perolehan || 0);
    const qty = toNum_(r.jumlah_unit || 1) || 1;
    const masaBln = parseInt(r.masa_manfaat_bulan, 10) || (defaultBulanMap[kat] !== undefined ? defaultBulanMap[kat] : 60);
    const kodeAkun = String(r.kode_akun_aset || akunMap[kat] || '1.3.99.99').trim();
    const tglPerolehan = String(r.tgl_perolehan || '').trim() || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');

    if (mode === 'POST_JOURNAL' && milik === 'MILIK_BUMDES' && harga > 0) {
      try {
        submitPerolehanAsetTetap(token, {
          kode_unit: u,
          nama_aset: nama,
          kategori_aset: kat,
          status_kepemilikan: milik,
          kode_akun_lawan: String(r.kode_akun_lawan || '3.3.01.01').trim(),
          tgl_perolehan: tglPerolehan,
          jumlah_unit: qty,
          harga_perolehan: harga,
          masa_manfaat_bulan: masaBln
        });
        existingKeySet[dupKey] = true;
        count++;
      } catch (errJ) {
        errors.push('Daftar Aset "' + nama + '": ' + errJ.message);
      }
      return;
    }

    // Mode REGISTER_ONLY: catat ke tb_aset_tetap saja agar tidak menggandakan saldo Neraca dari Saldo_Awal
    appendObjectRow_(ss, 'tb_aset_tetap', {
      id_aset: generateId_('AST'),
      kode_unit: u,
      kode_akun_aset: milik === 'MILIK_BUMDES' ? kodeAkun : 'EKSTRAKOMPTABEL',
      nama_aset: nama,
      kategori_aset: kat,
      status_kepemilikan: milik,
      sumber_perolehan: milik === 'MILIK_BUMDES' ? 'SALDO_AWAL_REGISTER' : 'PINJAM_PAKAI_SEWA_DESA',
      kode_barang_aset_desa: String(r.kode_barang_aset_desa || '').trim(),
      status_tanah_berdiri: kat === 'TANAH' || kat === 'BANGUNAN' ? 'TANAH_MILIK_BUMDES' : '',
      tgl_akhir_hak_lahan: '',
      status_konstruksi: 'SIAP_PAKAI_AKTIF',
      dokumen_alas_hak: '',
      pemegang_alas_hak: milik === 'MILIK_BUMDES' ? (session.nama_bumdes || '') : 'Pemerintah Desa',
      url_dokumen_alas_hak: '',
      tgl_perolehan: tglPerolehan,
      tgl_siap_pakai: tglPerolehan,
      jumlah_unit: qty,
      harga_perolehan: harga,
      masa_manfaat_bulan: milik === 'MILIK_BUMDES' ? masaBln : 0,
      akum_penyusutan: 0,
      nilai_buku_akhir: milik === 'MILIK_BUMDES' ? harga : 0,
      status_aset: 'AKTIF',
      no_sk_hapus_musdes: '',
      updated_at: nowStr
    });
    existingKeySet[dupKey] = true;
    count++;
  });

  return { count: count, errors: errors };
}

function importDataFromTemplateRows(token, bundlePayload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const b = bundlePayload || {};
  const allowedTargets = Array.isArray(b.selected_targets) && b.selected_targets.length > 0
    ? b.selected_targets.map(function (t) { return String(t).toUpperCase(); })
    : ['SALDO_AWAL', 'JURNAL_UMUM', 'MASTER_ITEM_STOK', 'PELANGGAN_PAM_WIFI'];

  let snapshotId = String(b.snapshot_id || '').trim();
  if (!snapshotId) {
    const snapRes = createImportSnapshotBackup(token, 'Auto-backup sebelum import (' + allowedTargets.join(', ') + ')');
    snapshotId = snapRes.snapshot_id || '';
  }

  const summary = {
    ok: true,
    snapshot_id: snapshotId,
    profil_count: 0,
    unit_count: 0,
    sdm_count: 0,
    mitra_count: 0,
    aset_count: 0,
    saldo_awal_count: 0,
    jurnal_umum_count: 0,
    item_stok_count: 0,
    pelanggan_count: 0,
    failed_count: 0,
    errors: []
  };

  // 0A. Import Profil BUMDesa
  const profRows = allowedTargets.includes('PROFIL_BUMDESA') && Array.isArray(b.profil_bumdes) ? b.profil_bumdes : [];
  if (profRows.length > 0) {
    try {
      const pr = profRows[0];
      saveProfilDasar(token, {
        alamat_kedudukan: pr.alamat_kedudukan,
        no_perdes_pendirian: pr.no_perdes_pendirian,
        no_sertifikat_ahu: pr.no_sertifikat_ahu,
        npwp_bumdes: pr.npwp_bumdes,
        bank_rekening_resmi: pr.bank_rekening_resmi,
        no_rekening: pr.no_rekening,
        status_pemeringkatan: pr.status_pemeringkatan,
        visi: pr.visi,
        misi: pr.misi
      });
      summary.profil_count = 1;
    } catch (errPr) {
      summary.errors.push('Profil BUMDesa: ' + errPr.message);
    }
  }

  // 0B. Import Unit Usaha
  const unitRows = allowedTargets.includes('UNIT_USAHA') && Array.isArray(b.unit_usaha) ? b.unit_usaha : [];
  unitRows.forEach(function (r) {
    const ku = String(r.kode_unit || '').toUpperCase().trim();
    const nu = String(r.nama_unit || '').trim();
    if (!ku || !nu) return;
    try {
      saveUnitUsaha(token, {
        kode_unit: ku,
        nama_unit: nu,
        sektor_akuntansi: String(r.sektor_akuntansi || 'JASA_UMUM').toUpperCase().trim(),
        status_entitas_unit: String(r.status_entitas_unit || 'USAHA_MANDIRI').toUpperCase().trim(),
        kode_kbli_5digit: String(r.kode_kbli_5digit || '').trim(),
        is_program_ketahanan_pangan_dd: String(r.is_program_ketahanan_pangan_dd || 'FALSE').toUpperCase().trim(),
        deskripsi_produk_layanan: String(r.deskripsi_produk_layanan || '').trim()
      });
      summary.unit_count++;
    } catch (errUn) {
      summary.errors.push('Unit "' + ku + '": ' + errUn.message);
    }
  });

  // 0C. Import Pengurus & SDM
  const sdmRows = allowedTargets.includes('PENGURUS_SDM') && Array.isArray(b.pengurus_sdm) ? b.pengurus_sdm : [];
  sdmRows.forEach(function (r) {
    const nm = String(r.nama_lengkap || '').trim();
    if (!nm) return;
    try {
      savePengurusSdm(token, {
        nama_lengkap: nm,
        nik_opsional: String(r.nik_opsional || r.nik || '').trim(),
        jabatan: String(r.jabatan || 'PEGAWAI_UNIT').toUpperCase().trim(),
        kode_unit_tugas: String(r.kode_unit_tugas || 'PST').toUpperCase().trim(),
        no_wa: String(r.no_wa || '').trim(),
        tgl_mulai_jabatan: String(r.tgl_mulai_jabatan || '').trim(),
        tgl_akhir_jabatan: String(r.tgl_akhir_jabatan || '').trim(),
        periode_ke: parseInt(r.periode_ke, 10) || 1,
        no_sk_ba_musdes: String(r.no_sk_ba_musdes || '').trim(),
        status_aktif: String(r.status_aktif || 'AKTIF').toUpperCase().trim()
      });
      summary.sdm_count++;
    } catch (errSdm) {
      summary.errors.push('SDM "' + nm + '": ' + errSdm.message);
    }
  });

  // 0D. Import Mitra
  const mtrRows = allowedTargets.includes('MITRA') && Array.isArray(b.mitra) ? b.mitra : [];
  mtrRows.forEach(function (r) {
    const nm = String(r.nama_mitra || '').trim();
    if (!nm) return;
    try {
      saveMitra(token, {
        nama_mitra: nm,
        peran: String(r.peran || 'KEDUANYA').toUpperCase().trim(),
        kontak_wa: String(r.kontak_wa || '').trim(),
        alamat: String(r.alamat || '').trim()
      });
      summary.mitra_count++;
    } catch (errMtr) {
      summary.errors.push('Mitra "' + nm + '": ' + errMtr.message);
    }
  });

  // 0E. Import Rincian Daftar Aset Tetap
  const astRows = allowedTargets.includes('DAFTAR_ASET_TETAP') && Array.isArray(b.daftar_aset_tetap) ? b.daftar_aset_tetap : [];
  if (astRows.length > 0) {
    if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT') {
      summary.errors.push('Daftar Aset Tetap dilewati: peran PETUGAS_UNIT tidak berwenang mengimpor Aset Tetap.');
    } else {
      const astRes = importDaftarAsetTetap_(token, ss, session, astRows, b.import_aset_mode || 'REGISTER_ONLY');
      summary.aset_count = astRes.count;
      summary.errors = summary.errors.concat(astRes.errors);
    }
  }

  // 1. Import Saldo Awal
  const saRows = allowedTargets.includes('SALDO_AWAL') && Array.isArray(b.saldo_awal) ? b.saldo_awal : [];
  if (saRows.length > 0) {
    if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT') {
      summary.errors.push('Saldo Awal dilewati: peran PETUGAS_UNIT tidak berwenang mengimpor Saldo Awal.');
    } else {
      const byUnitDate = {};
      saRows.forEach(function (r, idx) {
        const u = String(r.kode_unit || 'PST').toUpperCase().trim();
        const tgl = String(r.tgl_saldo_awal || '').trim();
        const akun = String(r.kode_akun || '').trim();
        const dr = roundRupiah_(r.debit || 0);
        const cr = roundRupiah_(r.kredit || 0);
        if (!akun || (dr <= 0 && cr <= 0)) {
          summary.errors.push('Saldo Awal baris #' + (idx + 1) + ' dilewati: akun atau nominal kosong.');
          return;
        }
        const key = u + '|' + tgl;
        if (!byUnitDate[key]) byUnitDate[key] = { kode_unit: u, tgl: tgl, entries: [] };
        byUnitDate[key].entries.push({
          kode_akun: akun,
          debit: dr,
          kredit: cr,
          id_mitra: String(r.id_mitra || '').trim()
        });
      });
      Object.keys(byUnitDate).forEach(function (k) {
        const grp = byUnitDate[k];
        if (grp.entries.length > 0) {
          submitWizardSaldoAwal(token, {
            tgl_saldo_awal: grp.tgl || undefined,
            kode_unit: grp.kode_unit,
            auto_balance_ke_saldo_laba: !!b.auto_balance_saldo_awal,
            entries: grp.entries
          });
          summary.saldo_awal_count += grp.entries.length;
        }
      });
    }
  }

  // 2. Import Jurnal Umum
  const juRows = allowedTargets.includes('JURNAL_UMUM') && Array.isArray(b.jurnal_umum) ? b.jurnal_umum : [];
  if (juRows.length > 0) {
    if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT') {
      summary.errors.push('Jurnal Umum dilewati: peran PETUGAS_UNIT tidak berwenang mengimpor Jurnal Umum.');
    } else {
      const groups = {};
      const orderKeys = [];
      juRows.forEach(function (r, idx) {
        const tgl = String(r.tgl_transaksi || '').trim();
        const u = String(r.kode_unit || 'PST').toUpperCase().trim();
        const ket = String(r.keterangan_umum || '').trim();
        const akun = String(r.kode_akun || '').trim();
        const dr = roundRupiah_(r.debit || 0);
        const cr = roundRupiah_(r.kredit || 0);
        if (!tgl || !ket || !akun || (dr <= 0 && cr <= 0)) {
          summary.errors.push('Jurnal Umum baris #' + (idx + 1) + ' dilewati: data tanggal/keterangan/akun/nominal belum lengkap.');
          return;
        }
        const gKey = tgl + '||' + u + '||' + ket;
        if (!groups[gKey]) {
          groups[gKey] = { tgl_transaksi: tgl, kode_unit: u, keterangan_umum: ket, lines: [] };
          orderKeys.push(gKey);
        }
        groups[gKey].lines.push({
          kode_akun: akun,
          debit: dr,
          kredit: cr,
          id_mitra: String(r.id_mitra || '').trim()
        });
      });
      orderKeys.forEach(function (gk) {
        const g = groups[gk];
        try {
          submitJurnalUmum(token, {
            client_uuid: 'IMP-' + Utilities.getUuid(),
            tgl_transaksi: g.tgl_transaksi,
            kode_unit: g.kode_unit,
            keterangan_umum: g.keterangan_umum,
            lines: g.lines
          });
          summary.jurnal_umum_count++;
        } catch (errJu) {
          summary.errors.push('Jurnal "' + g.keterangan_umum + '" (' + g.tgl_transaksi + '): ' + errJu.message);
        }
      });
    }
  }

  // 3. Import Master Item Persediaan / Stok
  const itmRows = allowedTargets.includes('MASTER_ITEM_STOK') && Array.isArray(b.master_item_stok) ? b.master_item_stok : [];
  itmRows.forEach(function (r, idx) {
    const nama = String(r.nama_item || '').trim();
    const u = String(r.kode_unit || '').toUpperCase().trim();
    if (!nama || !u) {
      summary.errors.push('Master Item baris #' + (idx + 1) + ' dilewati: kode_unit atau nama_item kosong.');
      return;
    }
    try {
      saveItemPersediaan(token, {
        kode_unit: u,
        nama_item: nama,
        jenis_item: String(r.jenis_item || 'BARANG_DAGANG').toUpperCase().trim(),
        satuan: String(r.satuan || 'Unit').trim(),
        stok_akhir: toNum_(r.stok_awal || 0),
        hpp_rata_rata: toNum_(r.hpp_rata_rata || 0),
        harga_jual_default: roundRupiah_(r.harga_jual_default || 0),
        stok_minimum: toNum_(r.stok_minimum || 0)
      });
      summary.item_stok_count++;
    } catch (errItm) {
      summary.errors.push('Item "' + nama + '": ' + errItm.message);
    }
  });

  // 4. Import Pelanggan PAM / WiFi
  const plgRows = allowedTargets.includes('PELANGGAN_PAM_WIFI') && Array.isArray(b.pelanggan_pam_wifi) ? b.pelanggan_pam_wifi : [];
  if (plgRows.length > 0) {
    const tarifs = readTableAsObjects_(ss, 'tb_golongan_tarif');
    plgRows.forEach(function (r, idx) {
      const namaPlg = String(r.nama_pelanggan || '').trim();
      const u = String(r.kode_unit || '').toUpperCase().trim();
      if (!namaPlg || !u) {
        summary.errors.push('Pelanggan baris #' + (idx + 1) + ' dilewati: kode_unit atau nama_pelanggan kosong.');
        return;
      }
      const pktHint = String(r.nama_paket_tarif || r.id_tarif || '').trim().toLowerCase();
      const matchedTarif = tarifs.find(function (t) {
        return String(t.kode_unit).toUpperCase() === u &&
          (String(t.id_tarif).toLowerCase() === pktHint || String(t.nama_paket).toLowerCase().indexOf(pktHint) !== -1);
      }) || tarifs.find(function (t) { return String(t.kode_unit).toUpperCase() === u; }) || tarifs[0];

      if (!matchedTarif) {
        summary.errors.push('Pelanggan "' + namaPlg + '" dilewati: belum ada golongan tarif aktif pada unit ' + u + '.');
        return;
      }
      try {
        savePelanggan(token, {
          kode_unit: u,
          no_sambungan: String(r.no_sambungan || '').trim(),
          nama_pelanggan: namaPlg,
          no_wa: String(r.no_wa || '').trim(),
          alamat_rt_rw: String(r.alamat_rt_rw || '').trim(),
          id_tarif: matchedTarif.id_tarif,
          meter_awal_pasang: toNum_(r.meter_awal_pasang || 0),
          biaya_pemasangan: roundRupiah_(r.biaya_pemasangan || 0),
          deposit_awal: roundRupiah_(r.deposit_awal || 0)
        });
        summary.pelanggan_count++;
      } catch (errPlg) {
        summary.errors.push('Pelanggan "' + namaPlg + '": ' + errPlg.message);
      }
    });
  }

  summary.failed_count = summary.errors.length;
  appendAuditTrail_(ss, session, 'IMPORT_TEMPLATE_DATA', snapshotId || 'IMPORT-XLS',
    'Snap=' + snapshotId + ', Aset=' + summary.aset_count + ', SA=' + summary.saldo_awal_count +
    ', JU=' + summary.jurnal_umum_count + ', Item=' + summary.item_stok_count +
    ', Plg=' + summary.pelanggan_count + ', Err=' + summary.failed_count);

  return summary;
}

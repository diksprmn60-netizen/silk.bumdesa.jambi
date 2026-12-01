/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : Setup.gs (Inisialisasi Drive, Master DB, Multi-Tenant Provisioning)
 * Standar : Kepmendesa PDTT 136/2022, PP 11/2021, PP 16/2026, UU 3/2024,
 *           Permendes 3/2021, Permendes 16/2025, Kepmendesa 578/2026
 * ============================================================================
 */

const APP_CONFIG = {
  ROOT_FOLDER_ID: '', // Disimpan di ScriptProperties melalui Setup Pra-Login / Pengaturan Admin
  MASTER_DB_NAME: '00_MASTER_BUMDES_DB',
  FOLDER_DB_NAME: '01_DATABASE_BUMDES',
  FOLDER_EVIDENCE_NAME: '02_BUKTI_DUKUNG',
  FOLDER_BACKUP_NAME: '03_BACKUP_ARSIP',
  WILAYAH_CSV_CANDIDATES: ['tb_wilayah_jambi_desa.csv'],
  COA_CSV_CANDIDATES: ['tb_coa_standar_FINAL.csv', 'tb_coa_standar.csv'],
  DEFAULT_ADMIN_USER: 'admin',
  DEFAULT_BPKP_USER: 'bpkp_dev',
  MAX_BACKUP_FILES: 8,
  QUOTA_ALERT_PERCENT: 80,
  CRON_TIME_BUDGET_MS: 240000,
  CRON_ACCRUAL_STATUS_POSTING: 'PENDING_APPROVAL'
};

/**
 * Skema Database Terisolasi per BUMDesa (Multi-Tenant)
 */
const BUMDES_DB_SCHEMA = {
  // --- KELOMPOK A: PROFIL & TATA KELOLA (5 Tab Profil + COA & Mitra) ---
  tb_profil_bumdes: [
    'id_bumdes', 'kode_desa', 'kode_prov', 'nama_prov', 'kode_kab', 'nama_kab_kota',
    'kode_kec', 'nama_kecamatan', 'nama_desa', 'daftar_desa_pendiri_json',
    'jenis_entitas', 'nama_bumdes', 'alamat_kedudukan', 'tahun_pendirian', 'tgl_pendirian',
    'no_perdes_pendirian', 'tgl_perdes', 'url_pdf_perdes',
    'no_perkades_art', 'tgl_art', 'url_pdf_art',
    'no_sertifikat_ahu', 'tgl_terbit_ahu', 'url_pdf_ahu',
    'no_pendaftaran_nama_sid', 'npwp_bumdes',
    'bank_rekening_resmi', 'no_rekening', 'atas_nama_rekening',
    'status_operasional', 'status_pemeringkatan', 'tahun_pemeringkatan', 'skor_pemeringkatan',
    'visi', 'misi', 'sejarah_singkat', 'updated_at'
  ],
  tb_pengurus_sdm: [
    'id_sdm', 'nama_lengkap', 'nik_terenkripsi_opsional', 'no_wa',
    'pendidikan_terakhir', 'jenis_kelamin', 'jabatan', 'kode_unit_tugas',
    'dasar_pengangkatan', 'no_sk_ba_musdes', 'url_pdf_sk',
    'tgl_mulai_jabatan', 'tgl_akhir_jabatan', 'periode_ke', 'status_aktif', 'created_at'
  ],
  tb_kebijakan_bumdes: [
    'tahun_buku', 'tgl_mulai_buku', 'tgl_akhir_buku', 'status_kunci_periode', 'soft_close_sd_bulan',
    'modal_awal_ad_desa', 'modal_awal_ad_masyarakat',
    'persen_bagi_hasil_pades', 'persen_laba_ditahan', 'persen_bagi_hasil_masyarakat',
    'batas_nilai_pinjaman_musdes', 'batas_nilai_kerjasama_musdes',
    'no_sk_kebijakan_akuntansi', 'batas_kapitalisasi_aset',
    'tarif_penyisihan_lancar', 'tarif_penyisihan_kurang_lancar',
    'tarif_penyisihan_diragukan', 'tarif_penyisihan_macet',
    'no_sop_pengadaan_bj', 'batas_pengadaan_langsung', 'opsi_stok_opname_atk',
    'alokasi_laba_lainnya_json',
    'umur_bangunan_th', 'umur_kendaraan_th', 'umur_peralatan_th', 'umur_mebeler_th',
    'metode_pencatatan_atk',
    'penyisihan_mode_template', 'penyisihan_satuan_periode', 'penyisihan_lancar_sd_bln', 'penyisihan_kl_sd_bln', 'penyisihan_diragukan_sd_bln',
    'updated_at'
  ],
  tb_unit_usaha: [
    'kode_unit', 'nama_unit', 'sektor_akuntansi', 'status_entitas_unit',
    'persen_kepemilikan_bumdes', 'kode_kbli_5digit', 'is_unit_utama',
    'is_program_ketahanan_pangan_dd', 'no_izin_lkm_ojk',
    'deskripsi_produk_layanan', 'potensi_sda_desa', 'status_aktif', 'created_at'
  ],
  tb_kemitraan: [
    'id_kemitraan', 'nama_mitra', 'kategori_mitra', 'jenis_kerjasama',
    'bentuk_kerjasama', 'objek_sumber_daya', 'nilai_investasi',
    'persetujuan_oleh', 'no_pks', 'tgl_mulai', 'tgl_akhir',
    'url_dokumen_pks', 'status_aktif', 'created_at'
  ],
  tb_publikasi_profil: [
    'id_pub', 'url_logo_bumdes', 'url_logo_nasional', 'tagline_bumdes',
    'warna_identitas_hex', 'no_telp_wa_resmi', 'email_resmi', 'jam_operasional',
    'url_website', 'url_instagram', 'url_facebook', 'url_tiktok', 'url_youtube', 'url_marketplace',
    'lokasi_papan_pengumuman', 'sertifikasi_penghargaan',
    'skor_indeks_publikasi', 'status_kinerja_publikasi', 'updated_at'
  ],
  tb_coa_aktif: [
    'kode_akun', 'nama_akun', 'level', 'tipe_baris', 'saldo_normal',
    'golongan', 'sub_tipe', 'kategori_lak_default', 'is_ekstensi_aplikasi', 'status_aktif'
  ],
  tb_mitra: [
    'id_mitra', 'nama_mitra', 'peran', 'kontak_wa', 'alamat', 'batas_kredit', 'status_aktif', 'created_at'
  ],

  // --- KELOMPOK B: PERSEDIAAN, ASET TETAP, & MANUFAKTUR ---
  tb_item_persediaan: [
    'id_item', 'kode_unit', 'nama_item', 'jenis_item', 'satuan',
    'stok_akhir', 'hpp_rata_rata', 'harga_jual_default', 'stok_minimum', 'status_aktif', 'updated_at'
  ],
  tb_aset_tetap: [
    'id_aset', 'kode_unit', 'kode_akun_aset', 'nama_aset', 'kategori_aset',
    'status_kepemilikan', 'sumber_perolehan', 'kode_barang_aset_desa',
    'status_tanah_berdiri', 'tgl_akhir_hak_lahan', 'status_konstruksi',
    'dokumen_alas_hak', 'pemegang_alas_hak', 'url_dokumen_alas_hak',
    'tgl_perolehan', 'tgl_siap_pakai', 'jumlah_unit', 'harga_perolehan',
    'masa_manfaat_bulan', 'akum_penyusutan', 'nilai_buku_akhir',
    'status_aset', 'no_sk_hapus_musdes', 'updated_at'
  ],
  tb_batch_produksi: [
    'id_batch', 'kode_unit', 'nama_batch', 'tgl_mulai', 'tgl_selesai',
    'id_item_jadi', 'qty_hasil_jadi', 'total_bahan_baku', 'total_tkl',
    'total_overhead', 'total_biaya_produksi', 'hpp_per_unit',
    'status_batch', 'id_jurnal_selesai', 'dibuat_oleh'
  ],

  // --- KELOMPOK C: PELANGGAN RUTIN (PAM DESA / WIFI) & PINJAMAN LKD ---
  tb_golongan_tarif: [
    'id_tarif', 'kode_unit', 'kelompok_pelanggan', 'nama_paket', 'spesifikasi_layanan',
    'metode_hitung', 'tarif_dasar_atau_flat', 'biaya_beban_tetap', 'min_pakai_m3',
    'denda_telat', 'tgl_berlaku_mulai', 'terkunci_historis', 'status_aktif', 'created_at'
  ],
  tb_tarif_blok: [
    'id_blok', 'id_tarif', 'urutan_blok', 'batas_bawah_m3', 'batas_atas_m3', 'tarif_per_m3'
  ],
  tb_pelanggan: [
    'id_pelanggan', 'kode_unit', 'no_sambungan', 'nama_pelanggan', 'alamat_rt_rw',
    'no_wa', 'id_tarif', 'tgl_aktif', 'status_layanan', 'saldo_deposit',
    'meter_akhir_tercatat', 'created_at', 'updated_at'
  ],
  tb_tagihan_rutin: [
    'id_tagihan', 'periode_tagih', 'kode_unit', 'id_pelanggan',
    'id_tarif_snapshot', 'kelompok_snapshot', 'metode_hitung_snapshot', 'rincian_blok_json',
    'meter_awal', 'meter_akhir', 'pemakaian_m3', 'url_foto_meter',
    'tagihan_pokok', 'biaya_beban', 'denda', 'total_tagihan',
    'total_dibayar', 'sisa_piutang', 'status_bayar', 'id_jurnal_akru', 'created_at'
  ],
  tb_pembayaran_pelanggan: [
    'id_bayar', 'client_uuid', 'tgl_bayar', 'kode_unit', 'id_tagihan', 'id_pelanggan',
    'nominal_bayar', 'nominal_denda', 'metode_bayar', 'petugas_penagih',
    'status_setor', 'tgl_setor', 'id_jurnal_terima', 'id_jurnal_setor', 'url_bukti_bayar'
  ],
  tb_pinjaman_lkd: [
    'id_pinjaman', 'kode_unit', 'jenis_pinjaman', 'id_mitra_kelompok', 'tgl_cair',
    'pokok_pinjaman', 'tenor_bulan', 'persen_jasa_per_bulan',
    'total_pokok_terbayar', 'sisa_pokok', 'hari_tunggakan',
    'kualitas_piutang', 'status_pinjaman', 'id_jurnal_cair'
  ],

  // --- KELOMPOK D: INTI AKUNTANSI AKRUAL & JEJAK AUDIT ---
  tb_jurnal_header: [
    'id_jurnal', 'client_uuid', 'no_bukti', 'tgl_transaksi', 'kode_unit',
    'jenis_jurnal', 'ref_id_jurnal_asal', 'keterangan_umum', 'metode_pengadaan',
    'url_bukti_dukung', 'total_debit', 'total_kredit',
    'status_posting', 'dibuat_oleh', 'disetujui_oleh', 'created_at', 'posted_at'
  ],
  tb_jurnal_detail: [
    'id_detail', 'id_jurnal', 'tgl_transaksi', 'kode_unit', 'kode_akun',
    'debit', 'kredit', 'kode_arus_kas', 'id_mitra', 'id_item', 'id_aset',
    'qty_mutasi', 'catatan_baris'
  ],
  tb_mutasi_persediaan: [
    'id_mutasi', 'id_jurnal', 'tgl_mutasi', 'kode_unit', 'id_item',
    'tipe_mutasi', 'qty_masuk', 'qty_keluar', 'harga_satuan_pokok',
    'total_nilai', 'saldo_qty_setelah', 'saldo_nilai_setelah'
  ],
  tb_log_penyusutan: [
    'id_log', 'periode_bulan', 'id_aset', 'kode_unit', 'id_jurnal',
    'beban_bulan_ini', 'akumulasi_sd_bulan_ini', 'nilai_buku_akhir', 'created_at'
  ],
  tb_jadwal_deferral: [
    'id_deferral', 'jenis_deferral', 'id_jurnal_awal', 'kode_unit', 'uraian',
    'kode_akun_neraca', 'kode_akun_lr', 'tgl_mulai_manfaat', 'jumlah_bulan',
    'nilai_total', 'nilai_per_bulan', 'bulan_sudah_diakui', 'sisa_belum_diakui',
    'periode_terakhir_diakui', 'status_deferral'
  ],
  tb_audit_trail: [
    'id_audit', 'timestamp_wib', 'user_id', 'username', 'role',
    'aksi', 'id_referensi', 'ringkasan_perubahan'
  ],
  tb_jurnal_approval_log: [
    'id_log', 'id_jurnal', 'aksi', 'status_sebelum', 'status_sesudah',
    'alasan', 'aktor_user_id', 'aktor_username', 'aktor_role', 'waktu_wib'
  ],
  tb_dokumen_legal: [
    'id_dokumen', 'jenis_dokumen', 'versi_ke', 'nomor_dokumen', 'tgl_ditetapkan',
    'tgl_berlaku_mulai', 'tgl_berakhir_opsional', 'perihal_ringkas', 'pejabat_pengesah',
    'status_dokumen', 'ref_id_dokumen_asal', 'alasan_perubahan_atau_cabut',
    'target_selesai', 'penanggung_jawab', 'rencana_tindak_lanjut',
    'file_id_drive', 'nama_file', 'mime_type', 'diunggah_oleh', 'created_at', 'updated_at'
  ]
};

/**
 * ============================================================================
 * KONFIGURASI PRA-LOGIN & INISIALISASI SISTEM (PENGGANTI HARDCODE ROOT_FOLDER_ID)
 * ============================================================================
 */

function parseDriveFolderId_(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';
  const urlMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,80})/) || raw.match(/[?&]id=([a-zA-Z0-9_-]{10,80})/);
  if (urlMatch && urlMatch[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{10,80}$/.test(raw)) return raw;
  return '';
}

function isSystemInitialized_() {
  const props = PropertiesService.getScriptProperties();
  const rootId = String(props.getProperty('ROOT_FOLDER_ID') || '').trim();
  const masterId = String(props.getProperty('MASTER_DB_ID') || '').trim();
  return !!(rootId && masterId);
}

function isOwnerVerifiedForSetup_() {
  let effectiveEmail = '';
  let activeEmail = '';
  try { effectiveEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) {}
  try { activeEmail = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) {}
  const isOwner = !!(effectiveEmail && activeEmail && effectiveEmail === activeEmail);
  return { isOwner: isOwner, effectiveEmail: effectiveEmail, activeEmail: activeEmail };
}

/**
 * Jalankan fungsi ini 1 kali di Editor Apps Script sebelum deploy publik
 * untuk memasang Setup Passcode sementara bagi Wizard Setup Pra-Login.
 */
function setSetupPasscode(passcode) {
  const clean = String(passcode || '').trim();
  if (clean.length < 6) {
    throw new Error('Passcode setup minimal 6 karakter.');
  }
  PropertiesService.getScriptProperties().setProperty('SETUP_PASSCODE', clean);
  return 'SETUP_PASSCODE berhasil disimpan di ScriptProperties (berlaku 1 kali hingga inisialisasi selesai).';
}

function getPublicSystemStatus() {
  const props = PropertiesService.getScriptProperties();
  const initialized = isSystemInitialized_();
  const hasPasscode = !!String(props.getProperty('SETUP_PASSCODE') || '').trim();
  const ownerInfo = isOwnerVerifiedForSetup_();
  return {
    ok: true,
    initialized: initialized,
    requires_passcode: hasPasscode,
    owner_verified: ownerInfo.isOwner,
    setup_ready: !initialized && (hasPasscode || ownerInfo.isOwner)
  };
}

function assertSetupAuthorized_(setupPasscodeInput) {
  const props = PropertiesService.getScriptProperties();
  const storedPass = String(props.getProperty('SETUP_PASSCODE') || '').trim();
  if (storedPass) {
    if (!constantTimeEquals_(String(setupPasscodeInput || '').trim(), storedPass)) {
      throw new Error('SETUP_PASSCODE_INVALID: Kode otorisasi setup tidak sesuai.');
    }
    return true;
  }
  const ownerInfo = isOwnerVerifiedForSetup_();
  if (ownerInfo.isOwner) {
    return true;
  }
  throw new Error(
    'SETUP_UNAUTHORIZED: Untuk keamanan deployment publik, set property SETUP_PASSCODE terlebih dahulu di Project Settings -> Script Properties Google Apps Script (atau jalankan setSetupPasscode() di Editor).'
  );
}

function findCandidateFileInFolder_(folder, candidateNames) {
  for (let i = 0; i < candidateNames.length; i++) {
    const it = folder.getFilesByName(candidateNames[i]);
    if (it.hasNext()) return it.next();
  }
  return null;
}

function previewDriveFolderSetup(payload) {
  if (isSystemInitialized_()) {
    return { ok: false, already_initialized: true, message: 'Sistem sudah terinisialisasi.' };
  }
  const p = payload || {};
  assertSetupAuthorized_(p.setup_passcode);

  if (p.create_new_folder) {
    return {
      ok: true,
      mode: 'CREATE_NEW',
      folder_name: String(p.new_folder_name || 'SILK_BUMDesa_Root').trim() || 'SILK_BUMDesa_Root',
      has_master_db: false,
      has_existing_users: false,
      has_wilayah_csv: false,
      has_coa_csv: false,
      message: 'Folder Drive baru akan dibuat otomatis di Google Drive akun pengelola.'
    };
  }

  const folderId = parseDriveFolderId_(p.folder_input);
  if (!folderId) {
    throw new Error('Format Folder ID atau URL Google Drive tidak valid.');
  }
  let folder;
  try {
    folder = DriveApp.getFolderById(folderId);
  } catch (e) {
    throw new Error('Folder Drive tidak dapat diakses. Pastikan ID benar dan akun pengelola memiliki izin Editor pada folder tersebut.');
  }

  const masterIter = folder.getFilesByName(APP_CONFIG.MASTER_DB_NAME);
  let hasMasterDb = false;
  let hasExistingUsers = false;
  let existingWilayahCount = 0;
  let existingCoaCount = 0;

  if (masterIter.hasNext()) {
    hasMasterDb = true;
    try {
      const mSs = SpreadsheetApp.openById(masterIter.next().getId());
      const uSh = mSs.getSheetByName('tb_users');
      const wSh = mSs.getSheetByName('tb_wilayah_jambi');
      const cSh = mSs.getSheetByName('tb_coa_standar');
      hasExistingUsers = !!(uSh && uSh.getLastRow() > 1);
      existingWilayahCount = wSh ? Math.max(0, wSh.getLastRow() - 1) : 0;
      existingCoaCount = cSh ? Math.max(0, cSh.getLastRow() - 1) : 0;
    } catch (eRead) { /* abaikan detail jika belum berskema */ }
  }

  const hasWilayahCsv = !!findCandidateFileInFolder_(folder, APP_CONFIG.WILAYAH_CSV_CANDIDATES);
  const hasCoaCsv = !!findCandidateFileInFolder_(folder, APP_CONFIG.COA_CSV_CANDIDATES);

  return {
    ok: true,
    mode: hasExistingUsers ? 'RELINK_EXISTING' : 'FRESH_IN_FOLDER',
    folder_id: folder.getId(),
    folder_name: folder.getName(),
    has_master_db: hasMasterDb,
    has_existing_users: hasExistingUsers,
    existing_wilayah_rows: existingWilayahCount,
    existing_coa_rows: existingCoaCount,
    has_wilayah_csv: hasWilayahCsv,
    has_coa_csv: hasCoaCsv,
    message: hasExistingUsers
      ? ('Folder "' + folder.getName() + '" terdeteksi sudah memiliki 00_MASTER_BUMDES_DB dengan akun pengguna aktif. Mode Sambung Ulang akan menjaga seluruh data lama.')
      : ('Folder "' + folder.getName() + '" siap digunakan untuk instalasi sistem baru.')
  };
}

function submitSystemSetup(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (isSystemInitialized_()) {
      throw new Error('Sistem sudah pernah dikonfigurasi. Untuk mengubah Root Folder setelah inisialisasi, gunakan akun BPKP_DEV.');
    }
    const p = payload || {};
    assertSetupAuthorized_(p.setup_passcode);

    let rootFolder;
    if (p.create_new_folder) {
      const folderName = String(p.new_folder_name || 'SILK_BUMDesa_Root').trim() || 'SILK_BUMDesa_Root';
      rootFolder = DriveApp.createFolder(folderName);
    } else {
      const folderId = parseDriveFolderId_(p.folder_input);
      if (!folderId) {
        throw new Error('Masukkan Folder ID atau URL Google Drive yang valid.');
      }
      rootFolder = DriveApp.getFolderById(folderId);
    }

    // Simpan CSV jika diunggah melalui antarmuka Setup Pra-Login
    if (p.wilayah_csv_text && String(p.wilayah_csv_text).trim()) {
      upsertFolderTextFile_(rootFolder, APP_CONFIG.WILAYAH_CSV_CANDIDATES[0], String(p.wilayah_csv_text), 'text/csv');
    }
    if (p.coa_csv_text && String(p.coa_csv_text).trim()) {
      upsertFolderTextFile_(rootFolder, APP_CONFIG.COA_CSV_CANDIDATES[0], String(p.coa_csv_text), 'text/csv');
    }

    // Cek apakah akun admin sudah eksis pada folder yang disambung ulang
    let needsInitialPasswords = true;
    const existingMasterIt = rootFolder.getFilesByName(APP_CONFIG.MASTER_DB_NAME);
    if (existingMasterIt.hasNext()) {
      try {
        const tmpMaster = SpreadsheetApp.openById(existingMasterIt.next().getId());
        const uSh = tmpMaster.getSheetByName('tb_users');
        if (uSh && uSh.getLastRow() > 1) {
          needsInitialPasswords = false;
        }
      } catch (eChk) {}
    }

    const adminPass = String(p.admin_password || '');
    const bpkpPass = String(p.bpkp_password || '');
    if (needsInitialPasswords) {
      validatePasswordStrength_(adminPass);
      validatePasswordStrength_(bpkpPass);
    }

    const summary = runInitialSetup_({
      rootFolderId: rootFolder.getId(),
      adminPassword: adminPass,
      bpkpPassword: bpkpPass,
      installTriggers: p.install_triggers !== false
    });

    const props = PropertiesService.getScriptProperties();
    props.setProperty('SYSTEM_INITIALIZED', 'TRUE');
    props.deleteProperty('SETUP_PASSCODE');

    return {
      ok: true,
      mode: needsInitialPasswords ? 'FRESH_INSTALLED' : 'RELINKED_EXISTING',
      root_folder_name: rootFolder.getName(),
      summary: summary
    };
  } finally {
    lock.releaseLock();
  }
}

function upsertFolderTextFile_(folder, filename, content, mimeType) {
  const iter = folder.getFilesByName(filename);
  while (iter.hasNext()) {
    iter.next().setTrashed(true);
  }
  const f = folder.createFile(filename, content, mimeType || 'text/csv');
  f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  return f;
}

/**
 * ============================================================================
 * FUNGSI UTAMA: runInitialSetup_(options)
 * Dapat dijalankan dari Setup Pra-Login maupun dari editor Google Apps Script
 * dengan menyertakan { rootFolderId, adminPassword, bpkpPassword }.
 * ============================================================================
 */
function runInitialSetup_(options) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const opts = options || {};
    const props = PropertiesService.getScriptProperties();
    const rootFolderId = parseDriveFolderId_(opts.rootFolderId) ||
      String(props.getProperty('ROOT_FOLDER_ID') || '').trim() ||
      parseDriveFolderId_(APP_CONFIG.ROOT_FOLDER_ID);

    if (!rootFolderId) {
      throw new Error('ROOT_FOLDER_ID belum dikonfigurasi. Buka Web App untuk menjalankan Wizard Setup Pra-Login atau kirim { rootFolderId }.');
    }

    const rootFolder = DriveApp.getFolderById(rootFolderId);
    enforcePrivateDriveFolder_(rootFolder, 'Root folder SILK');

    // 1. Pastikan Pepper Secret kriptografis tersedia di ScriptProperties (bukan di Sheet)
    if (!props.getProperty('PEPPER_SECRET')) {
      const pepper = generateRandomHex_(32);
      props.setProperty('PEPPER_SECRET', pepper);
    }

    // 2. Buat / ambil struktur subfolder utama
    const folderDb = getOrCreateSubfolder_(rootFolder, APP_CONFIG.FOLDER_DB_NAME);
    const folderEvidence = getOrCreateSubfolder_(rootFolder, APP_CONFIG.FOLDER_EVIDENCE_NAME);
    const folderBackup = getOrCreateSubfolder_(rootFolder, APP_CONFIG.FOLDER_BACKUP_NAME);
    enforcePrivateDriveFolder_(folderDb, 'Folder database');
    enforcePrivateDriveFolder_(folderEvidence, 'Folder bukti dukung');
    enforcePrivateDriveFolder_(folderBackup, 'Folder backup');

    props.setProperties({
      ROOT_FOLDER_ID: rootFolder.getId(),
      FOLDER_DB_ID: folderDb.getId(),
      FOLDER_EVIDENCE_ID: folderEvidence.getId(),
      FOLDER_BACKUP_ID: folderBackup.getId()
    });

    // 3. Buat / ambil Master Database Spreadsheet (00_MASTER_BUMDES_DB)
    const masterSs = getOrCreateSpreadsheet_(rootFolder, APP_CONFIG.MASTER_DB_NAME);
    props.setProperty('MASTER_DB_ID', masterSs.getId());

    const masterSchema = {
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

    initSheetsBySchema_(masterSs, masterSchema);

    // 4. Jangan impor ulang CSV pada Master DB yang sudah memiliki pengguna.
    // Relink/setup ulang tidak boleh menimpa data referensi yang sudah berjalan.
    const userSheet = masterSs.getSheetByName('tb_users');
    const isExistingMasterWithUsers = !!(userSheet && userSheet.getLastRow() > 1);
    let wilayahCount = 0;
    let coaCount = 0;
    const wilayahSheet = masterSs.getSheetByName('tb_wilayah_jambi');
    const coaSheet = masterSs.getSheetByName('tb_coa_standar');
    if (!isExistingMasterWithUsers && wilayahSheet && wilayahSheet.getLastRow() <= 1) {
      wilayahCount = importCsvFromFolderToSheet_(
        rootFolder, APP_CONFIG.WILAYAH_CSV_CANDIDATES, wilayahSheet, [1, 2, 4, 6]
      );
    }
    if (!isExistingMasterWithUsers && coaSheet && coaSheet.getLastRow() <= 1) {
      coaCount = importCsvFromFolderToSheet_(
        rootFolder, APP_CONFIG.COA_CSV_CANDIDATES, coaSheet, [1]
      );
    }
    if (isExistingMasterWithUsers || (wilayahSheet && wilayahSheet.getLastRow() > 1) ||
        (coaSheet && coaSheet.getLastRow() > 1)) {
      Logger.log('MASTER_DB_RELINK: Impor CSV destruktif dilewati untuk menjaga data. Gunakan previewMasterDbMigration/applyMasterDbMigration.');
    }

    // 5. Buat akun SUPER_ADMIN & BPKP_DEV awal jika tb_users masih kosong (tanpa password hardcoded)
    let adminSeeded = false;
    let generatedNote = '';
    if (userSheet.getLastRow() <= 1) {
      let adminPass = String(opts.adminPassword || '');
      let bpkpPass = String(opts.bpkpPassword || '');
      let wajibGantiAdmin = 'FALSE';
      let wajibGantiBpkp = 'FALSE';

      if (!adminPass) {
        adminPass = 'Adm-' + generateRandomHex_(6) + '#9';
        wajibGantiAdmin = 'TRUE';
      } else {
        validatePasswordStrength_(adminPass);
      }

      if (!bpkpPass) {
        bpkpPass = 'Dev-' + generateRandomHex_(6) + '#9';
        wajibGantiBpkp = 'TRUE';
      } else {
        validatePasswordStrength_(bpkpPass);
      }

      const salt = generateRandomHex_(16);
      const hash = hashPassword_(adminPass, salt);
      userSheet.appendRow([
        'USR-ADMIN-001',
        APP_CONFIG.DEFAULT_ADMIN_USER,
        'Super Admin Provinsi Jambi',
        'SUPER_ADMIN',
        'ALL',
        'ALL',
        'ALL',
        salt,
        hash,
        wajibGantiAdmin,
        'AKTIF',
        nowWibIso_(),
        ''
      ]);
      const devSalt = generateRandomHex_(16);
      const devHash = hashPassword_(bpkpPass, devSalt);
      userSheet.appendRow([
        'USR-BPKP-001',
        APP_CONFIG.DEFAULT_BPKP_USER,
        'Pengembang SILK BUMDesa (BPKP_DEV)',
        'BPKP_DEV',
        'ALL',
        'ALL',
        'ALL',
        devSalt,
        devHash,
        wajibGantiBpkp,
        'AKTIF',
        nowWibIso_(),
        ''
      ]);
      adminSeeded = true;
      if (wajibGantiAdmin === 'TRUE' || wajibGantiBpkp === 'TRUE') {
        generatedNote = 'Password acak sementara dibuat — lihat Execution Log GAS.';
        Logger.log('CREDENTIAL_AWAL_ADMIN: username=' + APP_CONFIG.DEFAULT_ADMIN_USER + ' pass=' + adminPass);
        Logger.log('CREDENTIAL_AWAL_BPKP : username=' + APP_CONFIG.DEFAULT_BPKP_USER + ' pass=' + bpkpPass);
      }
    }

    props.setProperty('SYSTEM_INITIALIZED', 'TRUE');

    let triggersMsg = '';
    if (opts.installTriggers) {
      try {
        triggersMsg = installMaintenanceTriggers_();
      } catch (eTrig) {
        triggersMsg = 'Trigger dilewati (' + eTrig.message + ')';
      }
    }

    const summary = {
      status: 'SUKSES',
      root_folder_id: rootFolder.getId(),
      master_db_id: masterSs.getId(),
      master_db_url: masterSs.getUrl(),
      folder_db_id: folderDb.getId(),
      folder_evidence_id: folderEvidence.getId(),
      folder_backup_id: folderBackup.getId(),
      wilayah_jambi_diimpor: wilayahCount,
      coa_standar_diimpor: coaCount,
      super_admin_dibuat: adminSeeded,
      triggers: triggersMsg,
      catatan: generatedNote
    };
    Logger.log(JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function getSystemStorageConfig(token) {
  requireBpkpDeveloper_(token);
  const props = PropertiesService.getScriptProperties();
  const rootId = String(props.getProperty('ROOT_FOLDER_ID') || '');
  let rootName = '';
  let rootUrl = '';
  if (rootId) {
    try {
      const f = DriveApp.getFolderById(rootId);
      rootName = f.getName();
      rootUrl = f.getUrl();
    } catch (e) {
      rootName = '(Tidak dapat diakses / izin dicabut)';
    }
  }
  const triggers = ScriptApp.getProjectTriggers().map(function (t) {
    return { handler: t.getHandlerFunction(), type: String(t.getEventType()) };
  });
  return {
    ok: true,
    initialized: isSystemInitialized_(),
    root_folder_id: rootId,
    root_folder_name: rootName,
    root_folder_url: rootUrl,
    master_db_id: String(props.getProperty('MASTER_DB_ID') || ''),
    folder_db_id: String(props.getProperty('FOLDER_DB_ID') || ''),
    folder_evidence_id: String(props.getProperty('FOLDER_EVIDENCE_ID') || ''),
    folder_backup_id: String(props.getProperty('FOLDER_BACKUP_ID') || ''),
    triggers: triggers
  };
}

function updateRootFolderConfig(token, payload) {
  const session = requireBpkpDeveloper_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = payload || {};
    const newRootId = parseDriveFolderId_(p.folder_input);
    if (!newRootId) throw new Error('Format Folder ID atau URL Google Drive tidak valid.');
    const newRoot = DriveApp.getFolderById(newRootId);
    enforcePrivateDriveFolder_(newRoot, 'Root folder SILK');

    const props = PropertiesService.getScriptProperties();
    const updateProps = { ROOT_FOLDER_ID: newRoot.getId() };

    if (p.ensure_subfolders !== false) {
      const fDb = getOrCreateSubfolder_(newRoot, APP_CONFIG.FOLDER_DB_NAME);
      const fEv = getOrCreateSubfolder_(newRoot, APP_CONFIG.FOLDER_EVIDENCE_NAME);
      const fBk = getOrCreateSubfolder_(newRoot, APP_CONFIG.FOLDER_BACKUP_NAME);
      enforcePrivateDriveFolder_(fDb, 'Folder database');
      enforcePrivateDriveFolder_(fEv, 'Folder bukti dukung');
      enforcePrivateDriveFolder_(fBk, 'Folder backup');
      updateProps.FOLDER_DB_ID = fDb.getId();
      updateProps.FOLDER_EVIDENCE_ID = fEv.getId();
      updateProps.FOLDER_BACKUP_ID = fBk.getId();
    }
    if (p.ensure_subfolders === false) {
      [
        ['FOLDER_DB_ID', 'Folder database'],
        ['FOLDER_EVIDENCE_ID', 'Folder bukti dukung'],
        ['FOLDER_BACKUP_ID', 'Folder backup']
      ].forEach(function (entry) {
        const existingId = String(props.getProperty(entry[0]) || '').trim();
        if (!existingId) throw new Error('Konfigurasi ' + entry[0] + ' belum tersedia.');
        enforcePrivateDriveFolder_(DriveApp.getFolderById(existingId), entry[1]);
      });
    }
    if (p.use_existing_master_in_folder) {
      const mIt = newRoot.getFilesByName(APP_CONFIG.MASTER_DB_NAME);
      if (!mIt.hasNext()) {
        throw new Error('File ' + APP_CONFIG.MASTER_DB_NAME + ' tidak ditemukan di dalam folder tujuan.');
      }
      updateProps.MASTER_DB_ID = mIt.next().getId();
    }

    const previousValues = {};
    Object.keys(updateProps).forEach(function (key) {
      previousValues[key] = props.getProperty(key);
    });
    props.setProperties(updateProps);
    try {
      appendAuthorizationAudit_(session, 'UPDATE_ROOT_FOLDER_CONFIG', newRoot.getId(),
        previousValues, updateProps,
        String(p.reason || 'Perubahan konfigurasi lokasi penyimpanan Drive'));
    } catch (auditError) {
      Object.keys(previousValues).forEach(function (key) {
        if (previousValues[key] === null) props.deleteProperty(key);
        else props.setProperty(key, previousValues[key]);
      });
      throw new Error('AUDIT_REQUIRED: Perubahan ROOT_FOLDER_ID dibatalkan karena audit gagal dicatat: ' + auditError.message);
    }
    return {
      ok: true,
      root_folder_id: newRoot.getId(),
      root_folder_name: newRoot.getName(),
      message: 'ROOT_FOLDER_ID berhasil diperbarui ke folder "' + newRoot.getName() + '".'
    };
  } finally {
    lock.releaseLock();
  }
}

function installMaintenanceTriggers_Admin(token) {
  requireBpkpDeveloper_(token);
  const msg = installMaintenanceTriggers_();
  return { ok: true, message: msg };
}

/**
 * ============================================================================
 * PROVISIONING MULTI-TENANT: Membuat Database BUMDesa Baru (23 Tab Otomatis)
 * Hanya boleh dipanggil oleh BPKP_DEV melalui wrapper terautentikasi.
 * ============================================================================
 */
function registerNewBumdes(token, payload) {
  const session = requireBpkpDeveloper_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const props = PropertiesService.getScriptProperties();
    const masterSs = SpreadsheetApp.openById(props.getProperty('MASTER_DB_ID'));

    const kodeDesa = String(payload.kode_desa || '').trim();
    const jenisEntitas = String(payload.jenis_entitas || 'BUMDES').toUpperCase().trim();
    const tahunBuku = parseInt(payload.tahun_buku, 10) || new Date().getFullYear();
    const namaBumdes = String(payload.nama_bumdes || '').trim();

    if (!['BUMDES', 'BUMDESMA', 'BUMDESMA_LKD'].includes(jenisEntitas)) {
      throw new Error('Jenis entitas harus BUMDES, BUMDESMA, atau BUMDESMA_LKD.');
    }

    // 1. Cari & validasi kode_desa pada tb_wilayah_jambi
    const wilayahRow = findWilayahByKodeDesa_(masterSs, kodeDesa);
    if (!wilayahRow) {
      throw new Error('Kode desa ' + kodeDesa + ' tidak ditemukan pada master wilayah Jambi.');
    }

    // 2. Validasi aturan penamaan PP 11/2021 Pasal 12 ayat (1)
    const nameCheck = validateBumdesName_(namaBumdes, jenisEntitas, wilayahRow.nama_desa);
    if (!nameCheck.valid) {
      throw new Error(nameCheck.message);
    }

    // 3. Cegah duplikasi registrasi BUMDes tunggal di desa yang sama
    const regSheet = masterSs.getSheetByName('tb_registry_bumdes');
    const regData = regSheet.getDataRange().getValues();
    for (let i = 1; i < regData.length; i++) {
      if (String(regData[i][1]) === kodeDesa && String(regData[i][6]) === 'BUMDES' && jenisEntitas === 'BUMDES') {
        throw new Error('Desa ' + wilayahRow.nama_desa + ' sudah memiliki BUM Desa terdaftar.');
      }
      if (String(regData[i][5]).toLowerCase() === namaBumdes.toLowerCase()) {
        throw new Error('Nama "' + namaBumdes + '" sudah terdaftar. Gunakan nama unik sesuai PP 11/2021 Pasal 12.');
      }
    }

    // 4. Buat Spreadsheet DB terisolasi (23 Tab) di folder 01_DATABASE_BUMDES
    const folderDb = DriveApp.getFolderById(props.getProperty('FOLDER_DB_ID'));
    const folderEvidenceRoot = DriveApp.getFolderById(props.getProperty('FOLDER_EVIDENCE_ID'));
    enforcePrivateDriveFolder_(folderDb, 'Folder database');
    enforcePrivateDriveFolder_(folderEvidenceRoot, 'Folder bukti dukung');
    const safeName = namaBumdes.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 40);
    const dbName = 'DB_' + kodeDesa.replace(/\./g, '') + '_' + safeName + '_' + tahunBuku;
    const idBumdes = 'BMD-' + kodeDesa.replace(/\./g, '') + '-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmm');

    const dbSs = SpreadsheetApp.create(dbName);
    const dbFile = DriveApp.getFileById(dbSs.getId());
    dbFile.moveTo(folderDb);

    initSheetsBySchema_(dbSs, BUMDES_DB_SCHEMA);

    // 5. Buat folder bukti dukung khusus desa (tetap Private / Restricted)
    const evFolder = getOrCreateSubfolder_(folderEvidenceRoot, kodeDesa.replace(/\./g, '') + '_' + safeName);
    enforcePrivateDriveFolder_(evFolder, 'Folder bukti tenant ' + idBumdes);

    // 6. Isi Profil Awal, Kebijakan Default Kepmendesa 136/2022, Unit PUSAT, & COA Aktif
    const nowStr = nowWibIso_();
    dbSs.getSheetByName('tb_profil_bumdes').appendRow(sanitizeRowForSheet_([
      idBumdes, wilayahRow.kode_desa, wilayahRow.kode_prov, wilayahRow.nama_prov,
      wilayahRow.kode_kab, wilayahRow.nama_kab_kota, wilayahRow.kode_kec,
      wilayahRow.nama_kecamatan, wilayahRow.nama_desa,
      JSON.stringify(payload.daftar_desa_pendiri || [wilayahRow.kode_desa]),
      jenisEntitas, namaBumdes, payload.alamat_kedudukan || '',
      payload.tahun_pendirian || tahunBuku, payload.tgl_pendirian || '',
      payload.no_perdes_pendirian || '', payload.tgl_perdes || '', '',
      '', '', '', payload.no_sertifikat_ahu || 'DALAM PROSES', '', '',
      '', '', payload.bank_rekening_resmi || '', payload.no_rekening || '',
      namaBumdes, 'AKTIF', 'PERINTIS (D)', tahunBuku, 0,
      payload.visi || '', payload.misi || '', payload.sejarah_singkat || '', nowStr
    ]));

    appendObjectRow_(dbSs, 'tb_kebijakan_bumdes', {
      tahun_buku: tahunBuku,
      tgl_mulai_buku: tahunBuku + '-01-01',
      tgl_akhir_buku: tahunBuku + '-12-31',
      status_kunci_periode: 'FALSE',
      soft_close_sd_bulan: '',
      modal_awal_ad_desa: 0,
      modal_awal_ad_masyarakat: 0,
      persen_bagi_hasil_pades: 40,
      persen_laba_ditahan: 60,
      persen_bagi_hasil_masyarakat: 0,
      batas_nilai_pinjaman_musdes: 50000000,
      batas_nilai_kerjasama_musdes: 50000000,
      no_sk_kebijakan_akuntansi: '',
      batas_kapitalisasi_aset: 500000,
      tarif_penyisihan_lancar: 0.5,
      tarif_penyisihan_kurang_lancar: 10,
      tarif_penyisihan_diragukan: 50,
      tarif_penyisihan_macet: 100,
      no_sop_pengadaan_bj: '',
      batas_pengadaan_langsung: 10000000,
      opsi_stok_opname_atk: 'FALSE',
      alokasi_laba_lainnya_json: '[]',
      umur_bangunan_th: 20,
      umur_kendaraan_th: 10,
      umur_peralatan_th: 5,
      umur_mebeler_th: 5,
      metode_pencatatan_atk: 'BEBAN_LANGSUNG',
      penyisihan_mode_template: 'TEMPLATE_BULANAN',
      penyisihan_satuan_periode: 'BULAN',
      penyisihan_lancar_sd_bln: 2,
      penyisihan_kl_sd_bln: 4,
      penyisihan_diragukan_sd_bln: 12,
      updated_at: nowStr
    });

    dbSs.getSheetByName('tb_unit_usaha').appendRow(sanitizeRowForSheet_([
      'PST', 'Kantor Pusat BUM Desa', 'JASA_UMUM', 'USAHA_MANDIRI',
      100, '', 'FALSE', 'FALSE', '',
      'Pengelolaan administrasi pusat dan konsolidasi unit usaha', '', 'AKTIF', nowStr
    ]));

    const coaActiveCount = copyStandardCoaToTenant_(masterSs, dbSs, jenisEntitas);

    // 7. Daftarkan di tb_registry_bumdes & catat audit trail
    regSheet.appendRow(sanitizeRowForSheet_([
      idBumdes, wilayahRow.kode_desa, wilayahRow.nama_kab_kota, wilayahRow.nama_kecamatan,
      wilayahRow.nama_desa, namaBumdes, jenisEntitas, tahunBuku,
      dbSs.getId(), evFolder.getId(), 'AKTIF', nowStr, session.username
    ]));

    appendAuditTrail_(dbSs, session, 'REGISTER_BUMDES', idBumdes,
      'Registrasi baru ' + namaBumdes + ' (' + jenisEntitas + ') dengan ' + coaActiveCount + ' akun COA aktif.');

    return {
      ok: true,
      id_bumdes: idBumdes,
      db_file_id: dbSs.getId(),
      evidence_folder_id: evFolder.getId(),
      coa_aktif_count: coaActiveCount
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * PEMELIHARAAN OTOMATIS: Trigger Backup Mingguan & Peringatan Kuota 80% Drive
 * Jalankan installMaintenanceTriggers_() 1 kali setelah runInitialSetup_().
 * ============================================================================
 */
function installMaintenanceTriggers_() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'runWeeklyBackupAndQuotaCheck_' || fn === 'runMonthlyAccrualAutomation_' || fn === 'runMonthlyAccrualContinuation_') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('runWeeklyBackupAndQuotaCheck_')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .create();
  ScriptApp.newTrigger('runMonthlyAccrualAutomation_')
    .timeBased()
    .onMonthDay(1)
    .atHour(1)
    .create();
  return 'Trigger backup mingguan (Minggu 02:00 WIB) & otomatisasi akrual bulanan (Tgl 1 01:00 WIB) berhasil dipasang.';
}

function getPreviousMonthYmWib_(refDateOpt) {
  const dt = refDateOpt || new Date();
  const ymNow = Utilities.formatDate(dt, 'Asia/Jakarta', 'yyyy-MM');
  const parts = ymNow.split('-');
  let y = parseInt(parts[0], 10);
  let m = parseInt(parts[1], 10) - 1;
  if (m <= 0) {
    y -= 1;
    m = 12;
  }
  return y + '-' + ('0' + m).slice(-2);
}

function runMonthlyAccrualAutomation_() {
  if (!isSystemInitialized_()) return;
  const prevYm = getPreviousMonthYmWib_(new Date());
  const masterSs = getMasterDb_();
  const regs = readTableAsObjects_(masterSs, 'tb_registry_bumdes').filter(function (r) {
    return String(r.status_aktif || '').toUpperCase() === 'AKTIF' && String(r.db_file_id || '').trim() !== '';
  });
  const queueState = {
    periode_bulan: prevYm,
    cursor: 0,
    tenants: regs.map(function (r) {
      return { id_bumdes: r.id_bumdes, nama_bumdes: r.nama_bumdes, db_file_id: r.db_file_id };
    }),
    processed: 0,
    skipped: 0,
    errors: []
  };
  processMonthlyAccrualQueueChunk_(queueState);
}

function runMonthlyAccrualContinuation_() {
  // Hapus trigger kelanjutan sekali-jalan yang sudah terpicu agar kuota trigger bersih
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runMonthlyAccrualContinuation_') {
      ScriptApp.deleteTrigger(t);
    }
  });
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('ACCRUAL_QUEUE_STATE');
  if (!raw) return;
  try {
    const queueState = JSON.parse(raw);
    processMonthlyAccrualQueueChunk_(queueState);
  } catch (e) {
    props.deleteProperty('ACCRUAL_QUEUE_STATE');
    Logger.log('ACCRUAL_CONTINUATION_ERROR: ' + e.message);
  }
}

function processMonthlyAccrualQueueChunk_(queueState) {
  const startMs = Date.now();
  const props = PropertiesService.getScriptProperties();
  const tenants = Array.isArray(queueState.tenants) ? queueState.tenants : [];
  const periodeBulan = String(queueState.periode_bulan || getPreviousMonthYmWib_());
  const budgetMs = APP_CONFIG.CRON_TIME_BUDGET_MS || 240000;
  const defaultStatus = String(props.getProperty('AUTO_POST_CRON_ACCRUAL') || '').toUpperCase() === 'TRUE'
    ? 'POSTED'
    : (APP_CONFIG.CRON_ACCRUAL_STATUS_POSTING || 'PENDING_APPROVAL');

  while (queueState.cursor < tenants.length) {
    if ((Date.now() - startMs) >= budgetMs) {
      props.setProperty('ACCRUAL_QUEUE_STATE', JSON.stringify(queueState));
      ScriptApp.newTrigger('runMonthlyAccrualContinuation_')
        .timeBased()
        .after(60 * 1000)
        .create();
      Logger.log('ACCRUAL_QUEUE_PAUSED at ' + queueState.cursor + '/' + tenants.length);
      return;
    }

    const t = tenants[queueState.cursor];
    queueState.cursor++;
    try {
      const ss = SpreadsheetApp.openById(t.db_file_id);
      const res = runMonthlyAccrualForTenantInternal_(ss, null, periodeBulan, {
        status_posting: defaultStatus,
        source_tag: 'SYSTEM_CRON'
      });
      if (res && res.skipped) queueState.skipped++;
      else queueState.processed++;
    } catch (eTenant) {
      queueState.errors.push((t.id_bumdes || t.db_file_id) + ': ' + eTenant.message);
    }
  }

  props.deleteProperty('ACCRUAL_QUEUE_STATE');
  Logger.log('MONTHLY_ACCRUAL_DONE ' + periodeBulan + ': processed=' + queueState.processed +
    ', skipped=' + queueState.skipped + ', errors=' + queueState.errors.length);
}

function runWeeklyBackupAndQuotaCheck_() {
  const props = PropertiesService.getScriptProperties();
  const masterId = props.getProperty('MASTER_DB_ID');
  const backupFolderId = props.getProperty('FOLDER_BACKUP_ID');
  if (!masterId || !backupFolderId) return;

  const backupFolder = DriveApp.getFolderById(backupFolderId);
  enforcePrivateDriveFolder_(backupFolder, 'Folder backup');
  const stamp = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmm');
  DriveApp.getFileById(masterId).makeCopy('BACKUP_MASTER_' + stamp, backupFolder);

  // Rotasi backup: simpan maksimal MAX_BACKUP_FILES salinan terbaru
  const files = [];
  const iter = backupFolder.getFiles();
  while (iter.hasNext()) {
    const f = iter.next();
    if (f.getName().indexOf('BACKUP_MASTER_') === 0) {
      files.push({ file: f, created: f.getDateCreated().getTime() });
    }
  }
  files.sort(function (a, b) { return b.created - a.created; });
  for (let i = APP_CONFIG.MAX_BACKUP_FILES; i < files.length; i++) {
    files[i].file.setTrashed(true);
  }

  // Cek kuota penyimpanan Google Drive akun host
  const used = DriveApp.getStorageUsed();
  const limit = DriveApp.getStorageLimit();
  if (limit > 0) {
    const pct = (used / limit) * 100;
    if (pct >= APP_CONFIG.QUOTA_ALERT_PERCENT) {
      const ownerEmail = Session.getEffectiveUser().getEmail();
      if (ownerEmail) {
        MailApp.sendEmail(
          ownerEmail,
          '[PERINGATAN KUOTA] Penyimpanan Aplikasi BUMDesa Mencapai ' + pct.toFixed(1) + '%',
          'Kapasitas Google Drive aplikasi BUMDesa saat ini terpakai ' +
          (used / (1024 * 1024 * 1024)).toFixed(2) + ' GB dari ' +
          (limit / (1024 * 1024 * 1024)).toFixed(2) + ' GB (' + pct.toFixed(1) + '%).\n' +
          'Segera arsipkan bukti dukung tahun buku lama agar operasional tidak terhenti.'
        );
      }
    }
  }
}

/* =========================== HELPER INTERNAL =========================== */

function enforcePrivateDriveFolder_(folder, labelOpt) {
  if (!folder) throw new Error('SECURITY_ERROR: Folder Drive tidak tersedia.');
  try {
    if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    }
    if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      throw new Error('Mode akses folder masih bukan PRIVATE.');
    }
  } catch (e) {
    throw new Error('SECURITY_ERROR: Gagal memastikan ' + String(labelOpt || 'folder Drive') +
      ' berada pada mode PRIVATE: ' + e.message);
  }
  return folder;
}

function getOrCreateSubfolder_(parentFolder, name) {
  const iter = parentFolder.getFoldersByName(name);
  return iter.hasNext() ? iter.next() : parentFolder.createFolder(name);
}

function getOrCreateSpreadsheet_(parentFolder, name) {
  const iter = parentFolder.getFilesByName(name);
  if (iter.hasNext()) {
    return SpreadsheetApp.openById(iter.next().getId());
  }
  const ss = SpreadsheetApp.create(name);
  const file = DriveApp.getFileById(ss.getId());
  file.moveTo(parentFolder);
  return ss;
}

function initSheetsBySchema_(ss, schemaObj) {
  const tabNames = Object.keys(schemaObj);
  tabNames.forEach(function (tabName) {
    let sh = ss.getSheetByName(tabName);
    if (!sh) {
      sh = ss.insertSheet(tabName);
    }
    const headers = schemaObj[tabName];
    if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#1B365D')
        .setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
    } else {
      const existingHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
        .map(function (h) { return String(h || '').trim(); });
      const nonEmptyHeaders = existingHeaders.filter(Boolean);
      if (new Set(nonEmptyHeaders).size !== nonEmptyHeaders.length) {
        throw new Error('SCHEMA_DUPLICATE_HEADER: Header duplikat ditemukan pada sheet ' + tabName + '.');
      }
      const missingHeaders = headers.filter(function (h) { return existingHeaders.indexOf(h) === -1; });
      if (missingHeaders.length) {
        const startCol = sh.getLastColumn() + 1;
        sh.getRange(1, startCol, 1, missingHeaders.length).setValues([missingHeaders]);
        sh.getRange(1, startCol, 1, missingHeaders.length)
          .setFontWeight('bold')
          .setBackground('#1B365D')
          .setFontColor('#FFFFFF');
      }
      sh.setFrozenRows(1);
    }
  });
  // Hapus sheet bawaan kosong ("Sheet1") jika masih ada
  const def = ss.getSheetByName('Sheet1');
  // Jangan pernah menghapus Sheet1 yang berisi data buatan pengguna.
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0 && def.getLastColumn() === 0) {
    ss.deleteSheet(def);
  }
}

function importCsvFromFolderToSheet_(folder, candidateNames, sheet, textColIndices) {
  let file = null;
  for (let i = 0; i < candidateNames.length; i++) {
    const it = folder.getFilesByName(candidateNames[i]);
    if (it.hasNext()) {
      file = it.next();
      break;
    }
  }
  if (!file) {
    Logger.log('PERINGATAN: File CSV tidak ditemukan di folder Root Drive: ' + candidateNames.join(' / '));
    return 0;
  }

  let rawText = file.getBlob().getDataAsString('UTF-8');
  if (rawText.charCodeAt(0) === 0xFEFF) {
    rawText = rawText.substring(1); // Hapus UTF-8 BOM
  }
  const parsed = Utilities.parseCsv(rawText);
  if (!parsed || parsed.length <= 1) return 0;

  const dataRows = parsed.slice(1).filter(function (r) {
    return r.some(function (cell) { return String(cell).trim() !== ''; });
  });
  if (dataRows.length === 0) return 0;

  // Bersihkan isi lama di bawah header lalu tulis sekaligus (batch)
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).clearContent();
  }
  // Paksa format Teks (@) pada kolom kode agar Sheets tidak mengubah 15.01.01 jadi tanggal
  textColIndices.forEach(function (colIdx) {
    sheet.getRange(2, colIdx, dataRows.length, 1).setNumberFormat('@');
  });

  const safeRows = dataRows.map(sanitizeRowForSheet_);
  sheet.getRange(2, 1, safeRows.length, safeRows[0].length).setValues(safeRows);
  return safeRows.length;
}

function copyStandardCoaToTenant_(masterSs, tenantSs, jenisEntitas) {
  const srcRows = masterSs.getSheetByName('tb_coa_standar').getDataRange().getValues();
  if (srcRows.length <= 1) return 0;

  // Indeks kolom pada tb_coa_standar: 8=berlaku_bumdes, 9=berlaku_bumdesma, 10=berlaku_lkd
  const flagIdx = jenisEntitas === 'BUMDES' ? 8 : (jenisEntitas === 'BUMDESMA' ? 9 : 10);
  const out = [];
  for (let i = 1; i < srcRows.length; i++) {
    const r = srcRows[i];
    if (String(r[flagIdx]).toUpperCase() === 'YA') {
      let namaAkun = String(r[1]);
      if (jenisEntitas === 'BUMDES') {
        namaAkun = namaAkun.replace(' (atau Desa A)', '');
      } else {
        namaAkun = namaAkun.replace(' (atau Desa A)', ' Desa A');
      }
      out.push([
        String(r[0]), namaAkun, r[2], r[3], r[4], r[5], r[6], r[7], r[11], 'AKTIF'
      ]);
    }
  }
  if (out.length === 0) return 0;
  const dst = tenantSs.getSheetByName('tb_coa_aktif');
  dst.getRange(2, 1, out.length, 1).setNumberFormat('@');
  dst.getRange(2, 1, out.length, out[0].length).setValues(out);
  return out.length;
}

function findWilayahByKodeDesa_(masterSs, kodeDesa) {
  const rows = masterSs.getSheetByName('tb_wilayah_jambi').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === kodeDesa) {
      return {
        kode_desa: String(rows[i][0]).trim(),
        kode_prov: String(rows[i][1]).trim(),
        nama_prov: String(rows[i][2]).trim(),
        kode_kab: String(rows[i][3]).trim(),
        nama_kab_kota: String(rows[i][4]).trim(),
        kode_kec: String(rows[i][5]).trim(),
        nama_kecamatan: String(rows[i][6]).trim(),
        status_wilayah: String(rows[i][7]).trim(),
        nama_desa: String(rows[i][8]).trim()
      };
    }
  }
  return null;
}

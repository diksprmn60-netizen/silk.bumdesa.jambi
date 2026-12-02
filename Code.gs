/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : Code.gs (Web App Router, Data Access Layer, Cache Wilayah/COA,
 *           Manajemen Profil BUMDesa 5 Tab, Indeks Publikasi 578/2026)
 * ============================================================================
 */

function doGet(e) {
  const tmpl = HtmlService.createTemplateFromFile('Index');
  const sysStatus = getPublicSystemStatus();
  const reqPage = (e && e.parameter && e.parameter.page) ? String(e.parameter.page).trim().toLowerCase() : '';
  const allowedShortcutPages = ['dashboard', 'transaksi', 'dagang', 'billing', 'manufaktur', 'lkd', 'riwayat', 'laporan'];
  if (reqPage && allowedShortcutPages.indexOf(reqPage) !== -1) {
    sysStatus.shortcut_page = reqPage;
  }
  tmpl.initialSystemStatusJson = JSON.stringify(sysStatus);
  return tmpl
    .evaluate()
    .setTitle('SILK BUMDesa — Sistem Informasi Laporan Keuangan BUMDesa')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function includeHtml_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * ============================================================================
 * 1. DATA ACCESS LAYER (HEADER-DRIVEN, ANTI-OFFSET ERROR, ANTI-INJECTION)
 * ============================================================================
 */

function getTenantDb_(session) {
  if (!session || !session.db_file_id) {
    if (session && session.role === 'BPKP_DEV') {
      throw new Error('Silakan pilih Desa / BUMDesa pada bilah BPKP/DEV di bagian atas terlebih dahulu.');
    }
    throw new Error('Akun ini tidak terikat pada database BUMDesa tertentu.');
  }
  return SpreadsheetApp.openById(session.db_file_id);
}

function readTableAsObjects_(ss, sheetName) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('Sheet "' + sheetName + '" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  const data = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = data[0].map(function (h) { return String(h).trim(); });
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const obj = { _rowNum: i + 1 };
    let hasContent = false;
    for (let c = 0; c < headers.length; c++) {
      const val = data[i][c];
      if (val !== '' && val !== null && val !== undefined) hasContent = true;
      obj[headers[c]] = formatCellValue_(val);
    }
    if (hasContent) rows.push(obj);
  }
  return rows;
}

function formatCellValue_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  return val;
}

function appendObjectRow_(ss, sheetName, obj) {
  return appendObjectsBatch_(ss, sheetName, [obj]);
}

function appendObjectsBatch_(ss, sheetName, objList) {
  if (!objList || objList.length === 0) return 0;
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('Sheet "' + sheetName + '" tidak ditemukan.');
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
    .map(function (h) { return String(h).trim(); });

  const matrix = objList.map(function (obj) {
    return headers.map(function (h) {
      const v = obj.hasOwnProperty(h) ? obj[h] : '';
      return sanitizeForSheet_(v);
    });
  });

  const startRow = sh.getLastRow() + 1;
  sh.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
  return matrix.length;
}

function updateRowByKey_(ss, sheetName, keyCol, keyVal, patchObj) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('Sheet "' + sheetName + '" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow <= 1) return false;

  const data = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = data[0].map(function (h) { return String(h).trim(); });
  const keyIdx = headers.indexOf(keyCol);
  if (keyIdx === -1) throw new Error('Kolom kunci "' + keyCol + '" tidak ditemukan di ' + sheetName);

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][keyIdx]).trim() === String(keyVal).trim()) {
      const updated = data[i].slice();
      headers.forEach(function (h, cIdx) {
        if (patchObj.hasOwnProperty(h)) {
          updated[cIdx] = sanitizeForSheet_(patchObj[h]);
        }
      });
      sh.getRange(i + 1, 1, 1, headers.length).setValues([updated]);
      return true;
    }
  }
  return false;
}

/**
 * Pembulatan sesuai Kepmendesa 136/2022 Bab II.A.7:
 * >= Rp0,50 dibulatkan ke atas, < Rp0,50 dibulatkan ke bawah.
 */
function roundRupiah_(val) {
  const n = Number(val);
  if (isNaN(n)) return 0;
  return Math.round(n);
}

function toNum_(val) {
  const n = Number(val);
  return isNaN(n) ? 0 : n;
}

function getActivePolicy_(ss, sessionOpt) {
  const list = readTableAsObjects_(ss, 'tb_kebijakan_bumdes');
  if (list.length === 0) throw new Error('Kebijakan akuntansi tahun buku belum dikonfigurasi.');
  list.sort(function (a, b) { return toNum_(b.tahun_buku) - toNum_(a.tahun_buku); });
  if (sessionOpt && sessionOpt.selected_tahun_buku) {
    const reqYr = parseInt(sessionOpt.selected_tahun_buku, 10);
    const matched = list.find(function (row) { return parseInt(row.tahun_buku, 10) === reqYr; });
    if (matched) return matched;
  }
  return list[0];
}

function ensureFiscalYearPolicy(token, targetYear) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'SEKRETARIS']);
  const yr = parseInt(targetYear, 10);
  if (!yr || yr < 2015 || yr > 2050) {
    throw new Error('Tahun buku tidak valid.');
  }
  const ss = getTenantDb_(session);
  const rows = readTableAsObjects_(ss, 'tb_kebijakan_bumdes');
  const existing = rows.find(function (r) { return parseInt(r.tahun_buku, 10) === yr; });
  if (existing) {
    return { ok: true, existed: true, tahun_buku: yr, policy: existing };
  }
  const base = rows.length > 0 ? rows[rows.length - 1] : {};
  const newPol = {
    tahun_buku: yr,
    tgl_mulai_buku: yr + '-01-01',
    tgl_akhir_buku: yr + '-12-31',
    persen_bagi_hasil_pades: toNum_(base.persen_bagi_hasil_pades || 40),
    persen_laba_ditahan: toNum_(base.persen_laba_ditahan || 60),
    persen_bagi_hasil_masyarakat: toNum_(base.persen_bagi_hasil_masyarakat || 0),
    tarif_penyisihan_lancar: toNum_(base.tarif_penyisihan_lancar || 0.5),
    tarif_penyisihan_kurang_lancar: toNum_(base.tarif_penyisihan_kurang_lancar || 10),
    tarif_penyisihan_diragukan: toNum_(base.tarif_penyisihan_diragukan || 50),
    tarif_penyisihan_macet: toNum_(base.tarif_penyisihan_macet || 100),
    batas_nilai_kerjasama_musdes: toNum_(base.batas_nilai_kerjasama_musdes || 50000000),
    batas_kapitalisasi_aset: toNum_(base.batas_kapitalisasi_aset || 500000),
    no_sk_kebijakan_akuntansi: String(base.no_sk_kebijakan_akuntansi || 'SK-PILOTING-' + yr),
    soft_close_sd_bulan: '',
    status_kunci_periode: 'FALSE',
    created_at: nowWibIso_(),
    updated_at: nowWibIso_()
  };
  appendObjectRow_(ss, 'tb_kebijakan_bumdes', newPol);
  appendAuditTrail_(ss, session, 'OPEN_FISCAL_YEAR', 'THN-' + yr, 'Membuka periode kebijakan tahun buku ' + yr);
  return { ok: true, existed: false, tahun_buku: yr, policy: newPol };
}

function getCoaMap_(ss) {
  const rows = readTableAsObjects_(ss, 'tb_coa_aktif');
  const map = {};
  rows.forEach(function (r) {
    map[String(r.kode_akun).trim()] = r;
  });
  return map;
}

function assertUnitAccess_(session, kodeUnit) {
  const effectiveRole = getEffectiveRoleForSession_(session);
  if (effectiveRole === 'PETUGAS_UNIT' && session.kode_unit_akses !== 'ALL') {
    const allowed = String(session.kode_unit_akses || '').split(',').map(function (s) { return s.trim().toUpperCase(); });
    if (!allowed.includes(String(kodeUnit || '').trim().toUpperCase())) {
      throw new Error('FORBIDDEN: Petugas hanya berwenang pada unit ' + session.kode_unit_akses + '.');
    }
  }
}

function generateId_(prefix) {
  return prefix + '-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmmss') +
    '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 6).toUpperCase();
}

/**
 * ============================================================================
 * 2. DATA REFERENSI TER-CACHE (WILAYAH JAMBI, COA, REGISTRY BUMDES)
 * ============================================================================
 */

function getWilayahJambiCached(token) {
  requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const cache = CacheService.getScriptCache();
  const cachedKab = cache.get('WILAYAH_KAB_LIST');
  const masterSs = getMasterDb_();
  const rows = readTableAsObjects_(masterSs, 'tb_wilayah_jambi');

  // Bangun struktur ringkas Kab -> Kec -> Desa untuk dropdown berantai di browser
  const tree = {};
  rows.forEach(function (r) {
    const kabKey = r.kode_kab + '|' + r.nama_kab_kota;
    const kecKey = r.kode_kec + '|' + r.nama_kecamatan;
    if (!tree[kabKey]) tree[kabKey] = {};
    if (!tree[kabKey][kecKey]) tree[kabKey][kecKey] = [];
    tree[kabKey][kecKey].push({
      kode_desa: r.kode_desa,
      nama_desa: r.nama_desa
    });
  });

  if (!cachedKab) {
    cache.put('WILAYAH_KAB_LIST', String(Object.keys(tree).length), 21600);
  }
  return { ok: true, total_desa: rows.length, tree: tree };
}

function listRegisteredBumdes(token) {
  requireAuth_(token, ['SUPER_ADMIN', 'BPKP_DEV']);
  const masterSs = getMasterDb_();
  const regs = readTableAsObjects_(masterSs, 'tb_registry_bumdes');
  // Sembunyikan db_file_id dan evidence_folder_id dari respons browser
  const safeRegs = regs.map(function (r) {
    return {
      id_bumdes: r.id_bumdes,
      kode_desa: r.kode_desa,
      nama_kab_kota: r.nama_kab_kota,
      nama_kecamatan: r.nama_kecamatan,
      nama_desa: r.nama_desa,
      nama_bumdes: r.nama_bumdes,
      jenis_entitas: r.jenis_entitas,
      tahun_buku_aktif: r.tahun_buku_aktif,
      status_aktif: r.status_aktif,
      created_at: r.created_at
    };
  });
  return { ok: true, items: safeRegs };
}

function getCoaAktif(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const rows = readTableAsObjects_(ss, 'tb_coa_aktif');
  return { ok: true, items: rows };
}

/**
 * ============================================================================
 * 3. BOOTSTRAP DASHBOARD & PROFIL BUMDESA 5 TAB
 * ============================================================================
 */

function getAllBumdesRegistryInternal_() {
  const masterSs = getMasterDb_();
  const regs = readTableAsObjects_(masterSs, 'tb_registry_bumdes');
  return regs.map(function (r) {
    return {
      id_bumdes: r.id_bumdes,
      kode_desa: r.kode_desa,
      nama_kab_kota: r.nama_kab_kota,
      nama_kecamatan: r.nama_kecamatan,
      nama_desa: r.nama_desa,
      nama_bumdes: r.nama_bumdes,
      jenis_entitas: r.jenis_entitas,
      tahun_buku_aktif: r.tahun_buku_aktif,
      status_aktif: r.status_aktif,
      created_at: r.created_at
    };
  });
}

function getInitialDashboardData(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  if (session.role === 'SUPER_ADMIN') {
    const regs = listRegisteredBumdes(token);
    return {
      ok: true,
      mode: 'SUPER_ADMIN',
      registry: regs.items
    };
  }
  if (session.role === 'BPKP_DEV' && !session.db_file_id) {
    const allRegs = getAllBumdesRegistryInternal_();
    return {
      ok: true,
      mode: 'BPKP_DEV',
      effective_role: session.effective_role || 'ALL',
      registry: allRegs
    };
  }

  const ss = getTenantDb_(session);
  const profilList = readTableAsObjects_(ss, 'tb_profil_bumdes');
  const profil = profilList.length > 0 ? profilList[0] : {};
  const policy = getActivePolicy_(ss, session);
  const effectiveRole = getEffectiveRoleForSession_(session);
  const assignedUnitCodes = String(session.kode_unit_akses || '').toUpperCase().split(',').map(function (x) {
    return x.trim();
  }).filter(Boolean);
  const unitInScope = function (row) {
    if (effectiveRole !== 'PETUGAS_UNIT') return true;
    if (assignedUnitCodes.indexOf('ALL') !== -1) return true;
    return assignedUnitCodes.indexOf(String(row.kode_unit || '').toUpperCase()) !== -1;
  };
  const units = readTableAsObjects_(ss, 'tb_unit_usaha').filter(function (u) {
    return String(u.status_aktif).toUpperCase() === 'AKTIF' && unitInScope(u);
  });
  const pengurusAll = readTableAsObjects_(ss, 'tb_pengurus_sdm').filter(function (p) {
    return String(p.status_aktif).toUpperCase() === 'AKTIF';
  }).map(function (p) {
    return Object.assign({}, p, {
      nik_terenkripsi_opsional: p.nik_terenkripsi_opsional ? '[TERLINDUNGI]' : ''
    });
  });
  const pengurus = effectiveRole === 'PETUGAS_UNIT' ? [] : pengurusAll;
  const coa = readTableAsObjects_(ss, 'tb_coa_aktif').filter(function (c) {
    return String(c.status_aktif).toUpperCase() === 'AKTIF';
  });
  const mitraAll = readTableAsObjects_(ss, 'tb_mitra');
  // Petugas hanya memerlukan pilihan mitra untuk transaksi unit; jangan kirim data kontak/kredit tenant-wide.
  const mitra = effectiveRole === 'PETUGAS_UNIT'
    ? mitraAll.filter(function (m) { return String(m.status_aktif || 'AKTIF').toUpperCase() === 'AKTIF'; })
      .map(function (m) { return { id_mitra: m.id_mitra, nama_mitra: m.nama_mitra, peran: m.peran }; })
    : mitraAll;
  const items = readTableAsObjects_(ss, 'tb_item_persediaan').filter(unitInScope);

  // Dynamic Feature Toggle berdasarkan sektor unit usaha yang aktif
  const activeSectors = {};
  units.forEach(function (u) {
    activeSectors[String(u.sektor_akuntansi).toUpperCase()] = true;
  });

  // Pengingat tenggat kepatuhan PP 11/2021 (Laporan Semesteran & Musdes Tahunan maks 6 bulan)
  const alerts = buildComplianceAlerts_(profil, policy, pengurus, units);
  try {
    if (typeof buildDokumenAoiSummary_ === 'function') {
      const aoiSum = buildDokumenAoiSummary_(ss);
      if (aoiSum.aoi_count > 0) {
        alerts.push({
          level: aoiSum.count_hilang > 0 || aoiSum.count_belum_ada > 0 ? 'WARNING' : 'INFO',
          kode: 'AOI_DOKUMEN_LEGAL',
          pesan: 'Kepatuhan Dokumen Tata Kelola: ' + aoiSum.skor_kepatuhan_persen + '% (' +
            aoiSum.count_berlaku + '/' + aoiSum.total_wajib + ' berlaku). Terdapat ' + aoiSum.aoi_count +
            ' Area of Improvement (AoI) pada menu Kepatuhan & AoI.'
        });
      }
    }
  } catch (eAoi) { /* abaikan bila modul belum terpasang */ }

  // Cek apakah sudah ada Saldo Awal
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const hasSaldoAwal = headers.some(function (h) {
    return String(h.jenis_jurnal).toUpperCase() === 'SALDO_AWAL' && String(h.status_posting).toUpperCase() === 'POSTED';
  });
  const pendingApprovalCount = headers.filter(function (h) {
    return String(h.status_posting).toUpperCase() === 'PENDING_APPROVAL';
  }).length;

  const pubRow = readTableAsObjects_(ss, 'tb_publikasi_profil')[0] || {};
  return {
    ok: true,
    mode: 'TENANT',
    profil: profil,
    logo_bumdes: String(pubRow.url_logo_bumdes || ''),
    policy: policy,
    units: units,
    pengurus: pengurus,
    coa: coa,
    mitra: mitra,
    items: items,
    feature_flags: {
      dagang: !!activeSectors['DAGANG'],
      jasa_umum: !!activeSectors['JASA_UMUM'],
      jasa_pelanggan: !!activeSectors['JASA_PELANGGAN'],
      manufaktur: !!activeSectors['MANUFAKTUR_BUDIDAYA'],
      pinjaman_lkd: !!activeSectors['PINJAMAN_LKD']
    },
    has_saldo_awal: hasSaldoAwal,
    pending_approval_count: pendingApprovalCount,
    compliance_alerts: alerts,
    ui_permissions: buildTenantUiPermissionManifest_(session),
    all_bumdes_registry: session.role === 'BPKP_DEV' ? getAllBumdesRegistryInternal_() : []
  };
}

function buildComplianceAlerts_(profil, policy, pengurus, units) {
  const alerts = [];
  const today = new Date();
  const todayIso = Utilities.formatDate(today, 'Asia/Jakarta', 'yyyy-MM-dd');

  if (!profil.no_sertifikat_ahu || String(profil.no_sertifikat_ahu).toUpperCase() === 'DALAM PROSES') {
    alerts.push({
      level: 'WARNING',
      kode: 'AHU_BELUM_LENGKAP',
      pesan: 'Nomor Sertifikat Badan Hukum AHU Kemenkumham belum dilengkapi pada Profil BUMDesa (PP 11/2021 Pasal 8).'
    });
  }
  if (!profil.no_rekening) {
    alerts.push({
      level: 'WARNING',
      kode: 'REKENING_BELUM_DIISI',
      pesan: 'Nomor rekening bank resmi BUMDesa belum diisi (wajib untuk penyaluran langsung modal Desa sesuai PP 11/2021 Pasal 43).'
    });
  }

  // Cek masa jabatan Direktur & Pengawas (peringatan 90 hari sebelum berakhir)
  pengurus.forEach(function (p) {
    if (p.tgl_akhir_jabatan) {
      const endDt = new Date(p.tgl_akhir_jabatan + 'T00:00:00+07:00');
      const diffDays = Math.floor((endDt.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays <= 90 && diffDays >= 0) {
        alerts.push({
          level: 'INFO',
          kode: 'MASA_JABATAN',
          pesan: 'Masa jabatan ' + p.jabatan + ' (' + p.nama_lengkap + ') berakhir dalam ' + diffDays + ' hari (' + p.tgl_akhir_jabatan + ').'
        });
      } else if (diffDays < 0) {
        alerts.push({
          level: 'DANGER',
          kode: 'MASA_JABATAN_HABIS',
          pesan: 'Masa jabatan ' + p.jabatan + ' (' + p.nama_lengkap + ') telah berakhir sejak ' + p.tgl_akhir_jabatan + '. Segera mutakhirkan hasil Musdes.'
        });
      }
    }
  });

  // Pengingat Laporan Semesteran (Juli) & Musdes Tahunan (batas 30 Juni tahun N+1)
  const month = today.getMonth() + 1;
  if (month === 7) {
    alerts.push({
      level: 'INFO',
      kode: 'TENGGAT_SEMESTER',
      pesan: 'Waktunya penyusunan & penyampaian Laporan Semesteran kepada Penasihat dan Pengawas (PP 11/2021 Pasal 58).'
    });
  }
  if (month >= 1 && month <= 6 && String(policy.status_kunci_periode).toUpperCase() !== 'TRUE' && todayIso > String(policy.tgl_akhir_buku)) {
    alerts.push({
      level: 'WARNING',
      kode: 'TENGGAT_MUSDES',
      pesan: 'Tahun buku ' + policy.tahun_buku + ' belum ditutup. Musdes Tahunan wajib dilaksanakan paling lama 6 bulan setelah tahun buku berakhir (PP 11/2021 Pasal 19 ayat 3).'
    });
  }

  return alerts;
}

function getFullBumdesProfile(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT') {
    throw new Error('FORBIDDEN: Petugas Unit tidak memiliki akses ke data profil dan tata kelola tenant.');
  }
  const ss = getTenantDb_(session);
  const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
  const pengurus = readTableAsObjects_(ss, 'tb_pengurus_sdm').map(function (p) {
    return Object.assign({}, p, {
      nik_terenkripsi_opsional: p.nik_terenkripsi_opsional ? '[TERLINDUNGI]' : ''
    });
  });
  const kebijakan = getActivePolicy_(ss, session);
  const units = readTableAsObjects_(ss, 'tb_unit_usaha');
  const kemitraan = readTableAsObjects_(ss, 'tb_kemitraan');
  const publikasi = readTableAsObjects_(ss, 'tb_publikasi_profil')[0] || {};

  // Auto-summary keuangan read-only (tidak diinput manual)
  const autoFinance = computeQuickProfileFinanceSummary_(ss);

  return {
    ok: true,
    tab1_identitas: profil,
    tab2_pengurus_sdm: pengurus,
    tab3_kebijakan: kebijakan,
    tab4_unit_usaha: units,
    tab4_kemitraan: kemitraan,
    tab5_publikasi: publikasi,
    auto_summary_keuangan: autoFinance,
    serapan_tenaga_kerja: pengurus.filter(function (p) { return String(p.status_aktif).toUpperCase() === 'AKTIF'; }).length
  };
}

function computeQuickProfileFinanceSummary_(ss) {
  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const postedIds = {};
  headers.forEach(function (h) {
    if (String(h.status_posting).toUpperCase() === 'POSTED') postedIds[h.id_jurnal] = true;
  });

  let modalDesa = 0, modalMasy = 0, totalAset = 0, omzet = 0, bebanDanHpp = 0, bagiHasilPades = 0;
  details.forEach(function (d) {
    if (!postedIds[d.id_jurnal]) return;
    const code = String(d.kode_akun);
    const dr = toNum_(d.debit);
    const cr = toNum_(d.kredit);
    if (code.startsWith('1.') && !code.startsWith(COA_KEYS.PREFIX.RK_UNIT)) totalAset += (dr - cr);
    if (code.startsWith(COA_KEYS.PREFIX.MODAL_DESA)) modalDesa += (cr - dr);
    if (code.startsWith(COA_KEYS.PREFIX.MODAL_MASY) || code.startsWith(COA_KEYS.PREFIX.MODAL_MASY_LAIN)) modalMasy += (cr - dr);
    if (code.startsWith('4.')) omzet += (cr - dr);
    if (code.startsWith('5.') || code.startsWith('6.') || code.startsWith(COA_KEYS.PREFIX.BEBAN_LAIN) || code.startsWith(COA_KEYS.PREFIX.BEBAN_PAJAK)) bebanDanHpp += (dr - cr);
    if (code.startsWith(COA_KEYS.PREFIX.PEND_LAIN)) omzet += (cr - dr);
    if (code.startsWith(COA_KEYS.PREFIX.BAGI_HASIL_DESA)) bagiHasilPades += (dr - cr);
  });

  const totalModal = modalDesa + modalMasy;
  const persenModalDesa = totalModal > 0 ? Number(((modalDesa / totalModal) * 100).toFixed(2)) : 0;
  return {
    modal_disetor_desa: roundRupiah_(modalDesa),
    modal_disetor_masyarakat: roundRupiah_(modalMasy),
    total_modal_disetor: roundRupiah_(totalModal),
    persen_modal_desa: persenModalDesa,
    total_aset: roundRupiah_(totalAset),
    total_pendapatan: roundRupiah_(omzet),
    estimasi_laba_berjalan: roundRupiah_(omzet - bebanDanHpp),
    realisasi_bagi_hasil_pades: roundRupiah_(bagiHasilPades)
  };
}

function saveProfilDasar(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const existing = readTableAsObjects_(ss, 'tb_profil_bumdes')[0];
  if (!existing) throw new Error('Data profil BUMDesa belum diinisialisasi.');

  if (payload.nama_bumdes && payload.nama_bumdes !== existing.nama_bumdes) {
    const chk = validateBumdesName_(payload.nama_bumdes, existing.jenis_entitas, existing.nama_desa);
    if (!chk.valid) throw new Error(chk.message);
  }

  const patch = {
    nama_bumdes: payload.nama_bumdes || existing.nama_bumdes,
    alamat_kedudukan: payload.alamat_kedudukan !== undefined ? payload.alamat_kedudukan : existing.alamat_kedudukan,
    tahun_pendirian: payload.tahun_pendirian || existing.tahun_pendirian,
    tgl_pendirian: payload.tgl_pendirian !== undefined ? payload.tgl_pendirian : existing.tgl_pendirian,
    no_perdes_pendirian: payload.no_perdes_pendirian !== undefined ? payload.no_perdes_pendirian : existing.no_perdes_pendirian,
    tgl_perdes: payload.tgl_perdes !== undefined ? payload.tgl_perdes : existing.tgl_perdes,
    url_pdf_perdes: payload.url_pdf_perdes !== undefined ? payload.url_pdf_perdes : existing.url_pdf_perdes,
    no_perkades_art: payload.no_perkades_art !== undefined ? payload.no_perkades_art : existing.no_perkades_art,
    tgl_art: payload.tgl_art !== undefined ? payload.tgl_art : existing.tgl_art,
    url_pdf_art: payload.url_pdf_art !== undefined ? payload.url_pdf_art : existing.url_pdf_art,
    no_sertifikat_ahu: payload.no_sertifikat_ahu !== undefined ? payload.no_sertifikat_ahu : existing.no_sertifikat_ahu,
    tgl_terbit_ahu: payload.tgl_terbit_ahu !== undefined ? payload.tgl_terbit_ahu : existing.tgl_terbit_ahu,
    url_pdf_ahu: payload.url_pdf_ahu !== undefined ? payload.url_pdf_ahu : existing.url_pdf_ahu,
    no_pendaftaran_nama_sid: payload.no_pendaftaran_nama_sid !== undefined ? payload.no_pendaftaran_nama_sid : existing.no_pendaftaran_nama_sid,
    npwp_bumdes: payload.npwp_bumdes !== undefined ? payload.npwp_bumdes : existing.npwp_bumdes,
    bank_rekening_resmi: payload.bank_rekening_resmi !== undefined ? payload.bank_rekening_resmi : existing.bank_rekening_resmi,
    no_rekening: payload.no_rekening !== undefined ? payload.no_rekening : existing.no_rekening,
    atas_nama_rekening: payload.atas_nama_rekening !== undefined ? payload.atas_nama_rekening : existing.atas_nama_rekening,
    status_operasional: payload.status_operasional || existing.status_operasional,
    status_pemeringkatan: payload.status_pemeringkatan || existing.status_pemeringkatan,
    tahun_pemeringkatan: payload.tahun_pemeringkatan || existing.tahun_pemeringkatan,
    skor_pemeringkatan: payload.skor_pemeringkatan !== undefined ? toNum_(payload.skor_pemeringkatan) : existing.skor_pemeringkatan,
    visi: payload.visi !== undefined ? payload.visi : existing.visi,
    misi: payload.misi !== undefined ? payload.misi : existing.misi,
    sejarah_singkat: payload.sejarah_singkat !== undefined ? payload.sejarah_singkat : existing.sejarah_singkat,
    updated_at: nowWibIso_()
  };

  updateRowByKey_(ss, 'tb_profil_bumdes', 'id_bumdes', existing.id_bumdes, patch);
  appendAuditTrail_(ss, session, 'UPDATE_PROFIL', existing.id_bumdes, 'Pembaruan profil dasar & legalitas BUMDesa.');
  return { ok: true, message: 'Profil dasar BUMDesa berhasil disimpan.' };
}

function savePengurusSdm(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS']);
  const ss = getTenantDb_(session);

  const jabatan = String(payload.jabatan || '').toUpperCase().trim();
  const periodeKe = parseInt(payload.periode_ke, 10) || 1;
  if (['DIREKTUR_UTAMA', 'DIREKTUR', 'KETUA_PENGAWAS', 'ANGGOTA_PENGAWAS', 'PENASIHAT_KADES'].includes(jabatan) && periodeKe > 2) {
    throw new Error('Melanggar batas periodisasi: masa jabatan maksimal 2 periode (PP 11/2021 Pasal 26 & 30 / UU 3/2024 Pasal 39).');
  }

  const record = {
    id_sdm: payload.id_sdm || generateId_('SDM'),
    nama_lengkap: String(payload.nama_lengkap || '').trim(),
    nik_terenkripsi_opsional: hashSensitiveIdentifier_(payload.nik_opsional || ''),
    no_wa: String(payload.no_wa || '').trim(),
    pendidikan_terakhir: String(payload.pendidikan_terakhir || ''),
    jenis_kelamin: String(payload.jenis_kelamin || ''),
    jabatan: jabatan,
    kode_unit_tugas: String(payload.kode_unit_tugas || 'PST').toUpperCase(),
    dasar_pengangkatan: String(payload.dasar_pengangkatan || ''),
    no_sk_ba_musdes: String(payload.no_sk_ba_musdes || ''),
    url_pdf_sk: String(payload.url_pdf_sk || ''),
    tgl_mulai_jabatan: String(payload.tgl_mulai_jabatan || ''),
    tgl_akhir_jabatan: String(payload.tgl_akhir_jabatan || ''),
    periode_ke: periodeKe,
    status_aktif: String(payload.status_aktif || 'AKTIF').toUpperCase(),
    created_at: nowWibIso_()
  };

  if (!record.nama_lengkap) throw new Error('Nama lengkap pengurus/pegawai wajib diisi.');

  const updated = payload.id_sdm ? updateRowByKey_(ss, 'tb_pengurus_sdm', 'id_sdm', payload.id_sdm, record) : false;
  if (!updated) {
    appendObjectRow_(ss, 'tb_pengurus_sdm', record);
  }
  appendAuditTrail_(ss, session, 'SAVE_SDM', record.id_sdm, record.jabatan + ': ' + record.nama_lengkap + ' (' + record.status_aktif + ')');
  return { ok: true, id_sdm: record.id_sdm };
}

function ensureSheetColumns_(ss, sheetName, requiredCols) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) return;
  const lastCol = sh.getLastColumn();
  if (lastCol === 0) return;
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  const missing = requiredCols.filter(function (c) { return headers.indexOf(c) === -1; });
  if (missing.length > 0) {
    sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
}

function saveKebijakanBumdes(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  ensureSheetColumns_(ss, 'tb_kebijakan_bumdes', [
    'alokasi_laba_lainnya_json',
    'umur_bangunan_th', 'umur_kendaraan_th', 'umur_peralatan_th', 'umur_mebeler_th',
    'metode_pencatatan_atk',
    'penyisihan_mode_template', 'penyisihan_satuan_periode', 'penyisihan_lancar_sd_bln', 'penyisihan_kl_sd_bln', 'penyisihan_diragukan_sd_bln'
  ]);
  const existing = getActivePolicy_(ss, session);

  const pPades = toNum_(payload.persen_bagi_hasil_pades);
  const pDitahan = toNum_(payload.persen_laba_ditahan);
  const pMasy = toNum_(payload.persen_bagi_hasil_masyarakat);

  const rawCustom = Array.isArray(payload.alokasi_laba_lainnya) ? payload.alokasi_laba_lainnya : [];
  const cleanCustom = [];
  let sumCustom = 0;
  rawCustom.forEach(function (item) {
    const nama = String(item && item.nama || '').trim();
    const persen = toNum_(item && item.persen);
    if (nama && persen > 0) {
      cleanCustom.push({ nama: nama, persen: persen });
      sumCustom += persen;
    }
  });

  const totalAlokasi = pPades + pDitahan + pMasy + sumCustom;
  if (Math.abs(totalAlokasi - 100) > 0.01) {
    throw new Error('Total persentase pembagian laba (PADes + Laba Ditahan + Masyarakat + Alokasi Tambahan = ' + totalAlokasi.toFixed(2) + '%) harus tepat 100%.');
  }

  const pnyMode = String(payload.penyisihan_mode_template || 'MANUAL').toUpperCase();
  const pnySatuan = String(payload.penyisihan_satuan_periode || 'BULAN').toUpperCase();
  const blnLancar = parseInt(payload.penyisihan_lancar_sd_bln, 10) || 2;
  const blnKl = parseInt(payload.penyisihan_kl_sd_bln, 10) || 4;
  const blnDiragukan = parseInt(payload.penyisihan_diragukan_sd_bln, 10) || 12;
  if (!(blnLancar < blnKl && blnKl < blnDiragukan)) {
    throw new Error('Batas periode umur piutang harus berurutan naik: Lancar < Kurang Lancar < Diragukan.');
  }

  const metodeAtk = String(payload.metode_pencatatan_atk || 'BEBAN_LANGSUNG').toUpperCase();
  const patch = {
    soft_close_sd_bulan: payload.soft_close_sd_bulan !== undefined ? String(payload.soft_close_sd_bulan) : existing.soft_close_sd_bulan,
    modal_awal_ad_desa: toNum_(payload.modal_awal_ad_desa),
    modal_awal_ad_masyarakat: toNum_(payload.modal_awal_ad_masyarakat),
    persen_bagi_hasil_pades: pPades,
    persen_laba_ditahan: pDitahan,
    persen_bagi_hasil_masyarakat: pMasy,
    alokasi_laba_lainnya_json: JSON.stringify(cleanCustom),
    batas_nilai_pinjaman_musdes: toNum_(payload.batas_nilai_pinjaman_musdes),
    batas_nilai_kerjasama_musdes: toNum_(payload.batas_nilai_kerjasama_musdes),
    no_sk_kebijakan_akuntansi: String(payload.no_sk_kebijakan_akuntansi || ''),
    batas_kapitalisasi_aset: toNum_(payload.batas_kapitalisasi_aset || 500000),
    umur_bangunan_th: parseInt(payload.umur_bangunan_th, 10) || 20,
    umur_kendaraan_th: parseInt(payload.umur_kendaraan_th, 10) || 10,
    umur_peralatan_th: parseInt(payload.umur_peralatan_th, 10) || 5,
    umur_mebeler_th: parseInt(payload.umur_mebeler_th, 10) || 5,
    metode_pencatatan_atk: metodeAtk,
    opsi_stok_opname_atk: metodeAtk === 'PERSEDIAAN_OPNAME' ? 'TRUE' : 'FALSE',
    tarif_penyisihan_lancar: toNum_(payload.tarif_penyisihan_lancar !== undefined ? payload.tarif_penyisihan_lancar : 0.5),
    tarif_penyisihan_kurang_lancar: toNum_(payload.tarif_penyisihan_kurang_lancar !== undefined ? payload.tarif_penyisihan_kurang_lancar : 10),
    tarif_penyisihan_diragukan: toNum_(payload.tarif_penyisihan_diragukan !== undefined ? payload.tarif_penyisihan_diragukan : 50),
    tarif_penyisihan_macet: toNum_(payload.tarif_penyisihan_macet !== undefined ? payload.tarif_penyisihan_macet : 100),
    penyisihan_mode_template: pnyMode,
    penyisihan_satuan_periode: pnySatuan,
    penyisihan_lancar_sd_bln: blnLancar,
    penyisihan_kl_sd_bln: blnKl,
    penyisihan_diragukan_sd_bln: blnDiragukan,
    no_sop_pengadaan_bj: String(payload.no_sop_pengadaan_bj || ''),
    batas_pengadaan_langsung: toNum_(payload.batas_pengadaan_langsung || 10000000),
    updated_at: nowWibIso_()
  };

  updateRowByKey_(ss, 'tb_kebijakan_bumdes', 'tahun_buku', existing.tahun_buku, patch);
  appendAuditTrail_(ss, session, 'UPDATE_KEBIJAKAN', String(existing.tahun_buku), 'Pembaruan SK kebijakan akuntansi & AD/ART tahun ' + existing.tahun_buku);
  return { ok: true, message: 'Kebijakan akuntansi & AD/ART berhasil diperbarui.' };
}

function saveUnitUsaha(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA']);
  const ss = getTenantDb_(session);

  const kodeUnit = String(payload.kode_unit || '').toUpperCase().replace(/[^A-Z0-9]/g, '').substring(0, 6);
  if (kodeUnit.length < 2) throw new Error('Kode unit usaha minimal 2–6 huruf/angka (contoh: LPG, PAM, WIFI).');

  const sektor = String(payload.sektor_akuntansi || 'JASA_UMUM').toUpperCase();
  const validSektors = ['DAGANG', 'JASA_UMUM', 'JASA_PELANGGAN', 'MANUFAKTUR_BUDIDAYA', 'PINJAMAN_LKD'];
  if (!validSektors.includes(sektor)) throw new Error('Sektor akuntansi unit tidak valid.');

  const statusEntitas = String(payload.status_entitas_unit || 'USAHA_MANDIRI').toUpperCase();
  const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
  if (sektor === 'PINJAMAN_LKD' && profil.jenis_entitas !== 'BUMDESMA_LKD' && !String(payload.no_izin_lkm_ojk || '').trim()) {
    throw new Error('Unit usaha jasa keuangan (selain BUMDesma LKD eks-PNPM) wajib berbadan hukum terpisah dan mengisi Nomor Izin LKM OJK (PP 11/2021 Pasal 50 huruf d).');
  }

  const record = {
    kode_unit: kodeUnit,
    nama_unit: String(payload.nama_unit || '').trim(),
    sektor_akuntansi: sektor,
    status_entitas_unit: statusEntitas,
    persen_kepemilikan_bumdes: toNum_(payload.persen_kepemilikan_bumdes !== undefined ? payload.persen_kepemilikan_bumdes : 100),
    kode_kbli_5digit: String(payload.kode_kbli_5digit || '').trim(),
    is_unit_utama: String(payload.is_unit_utama || 'FALSE').toUpperCase(),
    is_program_ketahanan_pangan_dd: String(payload.is_program_ketahanan_pangan_dd || 'FALSE').toUpperCase(),
    no_izin_lkm_ojk: String(payload.no_izin_lkm_ojk || '').trim(),
    deskripsi_produk_layanan: String(payload.deskripsi_produk_layanan || ''),
    potensi_sda_desa: String(payload.potensi_sda_desa || ''),
    status_aktif: String(payload.status_aktif || 'AKTIF').toUpperCase(),
    created_at: nowWibIso_()
  };

  if (!record.nama_unit) throw new Error('Nama unit usaha wajib diisi.');

  const updated = updateRowByKey_(ss, 'tb_unit_usaha', 'kode_unit', kodeUnit, record);
  if (!updated) appendObjectRow_(ss, 'tb_unit_usaha', record);

  appendAuditTrail_(ss, session, 'SAVE_UNIT_USAHA', kodeUnit, record.nama_unit + ' [' + sektor + ' / ' + statusEntitas + ']');
  return { ok: true, kode_unit: kodeUnit };
}

function saveKemitraan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS']);
  const ss = getTenantDb_(session);
  const policy = getActivePolicy_(ss, session);

  const nilaiInv = toNum_(payload.nilai_investasi);
  const persetujuan = String(payload.persetujuan_oleh || 'PENASIHAT_PENGAWAS').toUpperCase();
  if (nilaiInv >= toNum_(policy.batas_nilai_kerjasama_musdes) && persetujuan !== 'MUSDES') {
    throw new Error('Nilai investasi kerja sama >= Rp' + policy.batas_nilai_kerjasama_musdes + ' wajib mendapat persetujuan Musyawarah Desa (PP 11/2021 Pasal 56).');
  }

  const record = {
    id_kemitraan: payload.id_kemitraan || generateId_('KMT'),
    nama_mitra: String(payload.nama_mitra || '').trim(),
    kategori_mitra: String(payload.kategori_mitra || 'SWASTA').toUpperCase(),
    jenis_kerjasama: String(payload.jenis_kerjasama || 'USAHA').toUpperCase(),
    bentuk_kerjasama: String(payload.bentuk_kerjasama || '').toUpperCase(),
    objek_sumber_daya: String(payload.objek_sumber_daya || ''),
    nilai_investasi: nilaiInv,
    persetujuan_oleh: persetujuan,
    no_pks: String(payload.no_pks || ''),
    tgl_mulai: String(payload.tgl_mulai || ''),
    tgl_akhir: String(payload.tgl_akhir || ''),
    url_dokumen_pks: String(payload.url_dokumen_pks || ''),
    status_aktif: String(payload.status_aktif || 'AKTIF').toUpperCase(),
    created_at: nowWibIso_()
  };

  if (!record.nama_mitra) throw new Error('Nama mitra kerja sama wajib diisi.');
  const updated = payload.id_kemitraan ? updateRowByKey_(ss, 'tb_kemitraan', 'id_kemitraan', payload.id_kemitraan, record) : false;
  if (!updated) appendObjectRow_(ss, 'tb_kemitraan', record);

  appendAuditTrail_(ss, session, 'SAVE_KEMITRAAN', record.id_kemitraan, record.nama_mitra + ' (' + record.kategori_mitra + ')');
  return { ok: true, id_kemitraan: record.id_kemitraan };
}

/**
 * Simpan Profil Publikasi & Hitung Indeks Kinerja Publikasi (Kepmendesa PDT 578/2026)
 * Total 14 indikator, skor maksimal 45:
 * Maju (>=85%), Berkembang (70% - <85%), Pemula (55% - <70%), Perintis (<55%)
 */
function savePublikasiProfil(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS']);
  const ss = getTenantDb_(session);

  let skorTotal = 0;
  let indeksPct = 0;
  let statusKinerja = 'Perintis';
  if (Array.isArray(payload.skor_14_indikator) && payload.skor_14_indikator.length === 14) {
    skorTotal = payload.skor_14_indikator.reduce(function (acc, v) { return acc + toNum_(v); }, 0);
    indeksPct = Number(((skorTotal / 45) * 100).toFixed(2));
    if (indeksPct >= 85) statusKinerja = 'Maju';
    else if (indeksPct >= 70) statusKinerja = 'Berkembang';
    else if (indeksPct >= 55) statusKinerja = 'Pemula';
    else statusKinerja = 'Perintis';
  }

  const existing = readTableAsObjects_(ss, 'tb_publikasi_profil')[0];
  const incomingLogo = payload.url_logo_bumdes !== undefined ? String(payload.url_logo_bumdes || '') : (existing ? String(existing.url_logo_bumdes || '') : '');
  const record = {
    id_pub: existing ? existing.id_pub : 'PUB-001',
    url_logo_bumdes: incomingLogo,
    url_logo_nasional: String(payload.url_logo_nasional || ''),
    tagline_bumdes: String(payload.tagline_bumdes || ''),
    warna_identitas_hex: String(payload.warna_identitas_hex || '#1B365D'),
    no_telp_wa_resmi: String(payload.no_telp_wa_resmi || ''),
    email_resmi: String(payload.email_resmi || ''),
    jam_operasional: String(payload.jam_operasional || ''),
    url_website: String(payload.url_website || ''),
    url_instagram: String(payload.url_instagram || ''),
    url_facebook: String(payload.url_facebook || ''),
    url_tiktok: String(payload.url_tiktok || ''),
    url_youtube: String(payload.url_youtube || ''),
    url_marketplace: String(payload.url_marketplace || ''),
    lokasi_papan_pengumuman: String(payload.lokasi_papan_pengumuman || ''),
    sertifikasi_penghargaan: String(payload.sertifikasi_penghargaan || ''),
    skor_indeks_publikasi: indeksPct,
    status_kinerja_publikasi: statusKinerja,
    updated_at: nowWibIso_()
  };

  if (existing) {
    updateRowByKey_(ss, 'tb_publikasi_profil', 'id_pub', existing.id_pub, record);
  } else {
    appendObjectRow_(ss, 'tb_publikasi_profil', record);
  }
  appendAuditTrail_(ss, session, 'SAVE_PUBLIKASI', record.id_pub, 'Indeks Publikasi: ' + indeksPct + '% (' + statusKinerja + ')');
  return { ok: true, indeks_persen: indeksPct, status_kinerja: statusKinerja };
}

function saveMitra(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const peran = String(payload.peran || 'KEDUANYA').toUpperCase();
  if (!['DEBITUR', 'KREDITUR', 'KEDUANYA'].includes(peran)) {
    throw new Error('Peran mitra hanya boleh DEBITUR, KREDITUR, atau KEDUANYA (simpanan masyarakat dinonaktifkan).');
  }
  const record = {
    id_mitra: payload.id_mitra || generateId_('MTR'),
    nama_mitra: String(payload.nama_mitra || '').trim(),
    peran: peran,
    kontak_wa: String(payload.kontak_wa || '').trim(),
    alamat: String(payload.alamat || ''),
    batas_kredit: toNum_(payload.batas_kredit || 0),
    status_aktif: String(payload.status_aktif || 'AKTIF').toUpperCase(),
    created_at: nowWibIso_()
  };
  if (!record.nama_mitra) throw new Error('Nama mitra wajib diisi.');
  const updated = payload.id_mitra ? updateRowByKey_(ss, 'tb_mitra', 'id_mitra', payload.id_mitra, record) : false;
  if (!updated) appendObjectRow_(ss, 'tb_mitra', record);
  return { ok: true, id_mitra: record.id_mitra };
}

function updateBumdesInitialYear(token, idBumdes, newYear) {
  const session = requireBpkpDeveloper_(token);
  const yr = parseInt(newYear, 10);
  if (!yr || yr < 2015 || yr > 2050) {
    throw new Error('Tahun buku awal tidak valid (masukkan tahun 4 digit, mis. 2025 atau 2026).');
  }
  const cleanId = String(idBumdes || '').trim();
  if (!cleanId) throw new Error('ID BUMDesa wajib disertakan.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const masterSs = getMasterDb_();
    const regSheet = masterSs.getSheetByName('tb_registry_bumdes');
    const regData = regSheet.getDataRange().getValues();
    const regHeaders = regData[0].map(function (h) { return String(h).trim(); });
    const idCol = regHeaders.indexOf('id_bumdes');
    const yrCol = regHeaders.indexOf('tahun_buku_aktif');
    const dbCol = regHeaders.indexOf('db_file_id');
    if (idCol === -1 || yrCol === -1 || dbCol === -1) {
      throw new Error('Struktur kolom tb_registry_bumdes tidak lengkap.');
    }

    let targetRowIdx = -1;
    let dbFileId = '';
    let oldYear = '';
    for (let i = 1; i < regData.length; i++) {
      if (String(regData[i][idCol]).trim() === cleanId) {
        targetRowIdx = i + 1;
        oldYear = String(regData[i][yrCol]);
        dbFileId = String(regData[i][dbCol]);
        break;
      }
    }
    if (targetRowIdx === -1) throw new Error('BUMDesa dengan ID ' + cleanId + ' tidak ditemukan.');

    regSheet.getRange(targetRowIdx, yrCol + 1).setValue(yr);

    if (dbFileId) {
      const tenantSs = SpreadsheetApp.openById(dbFileId);
      const polRows = readTableAsObjects_(tenantSs, 'tb_kebijakan_bumdes');
      if (polRows.length === 0) {
        appendObjectRow_(tenantSs, 'tb_kebijakan_bumdes', {
          tahun_buku: yr,
          tgl_mulai_buku: yr + '-01-01',
          tgl_akhir_buku: yr + '-12-31',
          status_kunci_periode: 'FALSE',
          soft_close_sd_bulan: '',
          persen_bagi_hasil_pades: 40,
          persen_laba_ditahan: 60,
          persen_bagi_hasil_masyarakat: 0,
          batas_nilai_pinjaman_musdes: 50000000,
          batas_nilai_kerjasama_musdes: 50000000,
          batas_kapitalisasi_aset: 500000,
          tarif_penyisihan_lancar: 0.5,
          tarif_penyisihan_kurang_lancar: 10,
          tarif_penyisihan_diragukan: 50,
          tarif_penyisihan_macet: 100,
          penyisihan_lancar_sd_bln: 2,
          penyisihan_kl_sd_bln: 4,
          penyisihan_diragukan_sd_bln: 12,
          updated_at: nowWibIso_()
        });
      } else {
        polRows.sort(function (a, b) { return toNum_(a.tahun_buku) - toNum_(b.tahun_buku); });
        const firstPol = polRows[0];
        updateRowByKey_(tenantSs, 'tb_kebijakan_bumdes', 'tahun_buku', firstPol.tahun_buku, {
          tahun_buku: yr,
          tgl_mulai_buku: yr + '-01-01',
          tgl_akhir_buku: yr + '-12-31',
          updated_at: nowWibIso_()
        });
      }
      const profList = readTableAsObjects_(tenantSs, 'tb_profil_bumdes');
      if (profList.length > 0) {
        updateRowByKey_(tenantSs, 'tb_profil_bumdes', 'id_bumdes', profList[0].id_bumdes, {
          tahun_pemeringkatan: yr,
          updated_at: nowWibIso_()
        });
      }
      appendAuditTrail_(tenantSs, session, 'UPDATE_INITIAL_YEAR', cleanId,
        'Ubah tahun buku awal ' + cleanId + ': ' + (oldYear || '-') + ' -> ' + yr);
    }

    return { ok: true, id_bumdes: cleanId, tahun_buku_awal: yr };
  } finally {
    lock.releaseLock();
  }
}

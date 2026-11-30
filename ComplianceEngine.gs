/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : ComplianceEngine.gs (Checklist Kepatuhan Dokumen Wajib Berversi,
 *           Pengendalian Otorisasi/Waktu, & Generator Area of Improvement)
 * Standar : PP 11/2021, UU 3/2024, Permendes 3/2021, Kepmendesa 136/2022,
 *           Kepmendesa PDT 578/2026
 * ============================================================================
 */

const COMPLIANCE_DOC_CATALOG = [
  { kode: 'PERDES_PENDIRIAN', nama: 'Perdes / Permakades Pendirian BUMDesa', kategori: 'Legalitas', penyusun: 'Pemerintah Desa & BPD', pengesah_wajib: 'KADES_BPD', regulasi: 'PP 11/2021 Pasal 7', batas_waktu: 'Sekali saat pendirian / bila diubah' },
  { kode: 'ANGGARAN_DASAR', nama: 'Anggaran Dasar (AD) BUMDesa', kategori: 'Legalitas', penyusun: 'Tim Perumus / Musdes', pengesah_wajib: 'MUSDES', regulasi: 'PP 11/2021 Pasal 13', batas_waktu: 'Ditetapkan bersama Perdes Pendirian' },
  { kode: 'ANGGARAN_RUMAH_TANGGA', nama: 'Anggaran Rumah Tangga (ART)', kategori: 'Legalitas', penyusun: 'Pelaksana Operasional', pengesah_wajib: 'KADES_BPD', regulasi: 'PP 11/2021 Pasal 14', batas_waktu: 'Ditetapkan dengan Perkades' },
  { kode: 'AHU', nama: 'Sertifikat Badan Hukum AHU Kemenkumham', kategori: 'Legalitas', penyusun: 'Direktur / Pemerintah Desa', pengesah_wajib: 'KEMENKUMHAM', regulasi: 'PP 11/2021 Pasal 8', batas_waktu: 'Wajib dimiliki agar berstatus Badan Hukum' },
  { kode: 'SK_PENGURUS', nama: 'SK Pengangkatan Pengurus, Pengawas, & Penasihat', kategori: 'Organisasi', penyusun: 'Musdes / Kepala Desa', pengesah_wajib: 'KADES_BPD', regulasi: 'PP 11/2021 Pasal 26 & 30; UU 3/2024', batas_waktu: 'Direktur/Pengawas 5 th (maks 2 periode)' },
  { kode: 'RPKA', nama: 'Rencana Program Kerja & Anggaran (RPKA)', kategori: 'Perencanaan', penyusun: 'Direktur', pengesah_wajib: 'MUSDES', regulasi: 'PP 11/2021 Pasal 59', batas_waktu: 'Disahkan sebelum tahun buku berjalan' },
  { kode: 'SK_KEBIJAKAN_AKUNTANSI', nama: 'SK Kebijakan Akuntansi BUMDesa', kategori: 'Akuntansi', penyusun: 'Direktur & Bendahara', pengesah_wajib: 'DIREKTUR', regulasi: 'Kepmendesa 136/2022', batas_waktu: 'Berlaku tetap & direviu berkala' },
  { kode: 'SOP_PBJ', nama: 'SOP Pengadaan Barang & Jasa (PBJ)', kategori: 'Pengadaan', penyusun: 'Direktur', pengesah_wajib: 'DIREKTUR', regulasi: 'Permendes 3/2021', batas_waktu: 'Wajib sebelum pengadaan operasional' },
  { kode: 'BA_MUSDES_UNDANGAN', nama: 'BA Musdes — Undangan Resmi Musyawarah Desa', kategori: 'Musdes', penyusun: 'BPD / Pemerintah Desa', pengesah_wajib: 'KADES_BPD', regulasi: 'PP 11/2021 Pasal 15–19', batas_waktu: 'Setiap pelaksanaan Musdes' },
  { kode: 'BA_MUSDES_ABSEN', nama: 'BA Musdes — Daftar Hadir / Absensi Peserta', kategori: 'Musdes', penyusun: 'Panitia / Sekretaris', pengesah_wajib: 'MUSDES', regulasi: 'PP 11/2021 Pasal 15–19', batas_waktu: 'Setiap pelaksanaan Musdes' },
  { kode: 'BA_MUSDES_NOTULEN', nama: 'BA Musdes — Notulen Jalannya Musyawarah', kategori: 'Musdes', penyusun: 'Sekretaris / Notulis', pengesah_wajib: 'MUSDES', regulasi: 'PP 11/2021 Pasal 15–19', batas_waktu: 'Setiap pelaksanaan Musdes' },
  { kode: 'BA_MUSDES_KEPUTUSAN', nama: 'BA Musdes — Berita Acara & Keputusan Musyawarah', kategori: 'Musdes', penyusun: 'Pimpinan Musdes', pengesah_wajib: 'MUSDES', regulasi: 'PP 11/2021 Pasal 19 ayat (3)', batas_waktu: 'Tahunan maks 6 bln setelah akhir tahun buku' },
  { kode: 'LAPORAN_SEMESTERAN', nama: 'Laporan Semesteran kepada Penasihat & Pengawas', kategori: 'Pelaporan', penyusun: 'Direktur & Bendahara', pengesah_wajib: 'DIREKTUR', regulasi: 'PP 11/2021 Pasal 58', batas_waktu: 'Paling lambat akhir Juli setiap tahun' },
  { kode: 'BUKTI_PUBLIKASI_578', nama: 'Bukti Publikasi Papan Pengumuman / Media Digital', kategori: 'Transparansi', penyusun: 'Sekretaris', pengesah_wajib: 'DIREKTUR', regulasi: 'Kepmendesa PDT 578/2026', batas_waktu: 'Rutin minimal setiap 3 bulan' }
];

const DOKUMEN_LEGAL_HEADERS = [
  'id_dokumen', 'jenis_dokumen', 'versi_ke', 'nomor_dokumen', 'tgl_ditetapkan',
  'tgl_berlaku_mulai', 'tgl_berakhir_opsional', 'perihal_ringkas', 'pejabat_pengesah',
  'status_dokumen', 'ref_id_dokumen_asal', 'alasan_perubahan_atau_cabut',
  'target_selesai', 'penanggung_jawab', 'rencana_tindak_lanjut',
  'file_id_drive', 'nama_file', 'mime_type', 'diunggah_oleh', 'created_at', 'updated_at'
];

function ensureDokumenLegalSheet_(ss) {
  let sh = ss.getSheetByName('tb_dokumen_legal');
  if (!sh) {
    sh = ss.insertSheet('tb_dokumen_legal');
    sh.getRange(1, 1, 1, DOKUMEN_LEGAL_HEADERS.length).setValues([DOKUMEN_LEGAL_HEADERS])
      .setFontWeight('bold').setBackground('#1B365D').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  } else {
    ensureSheetColumns_(ss, 'tb_dokumen_legal', DOKUMEN_LEGAL_HEADERS);
  }
  return sh;
}

function buildDokumenAoiSummary_(ss) {
  ensureDokumenLegalSheet_(ss);
  const allDocs = readTableAsObjects_(ss, 'tb_dokumen_legal');
  const todayIso = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const todayDt = new Date(todayIso + 'T00:00:00+07:00');

  // Kelompokkan dokumen per jenis_dokumen untuk menentukan status terkini
  const byType = {};
  allDocs.forEach(function (d) {
    const k = String(d.jenis_dokumen || '').toUpperCase().trim();
    if (!k) return;
    if (!byType[k]) byType[k] = [];
    byType[k].push(d);
  });

  const aoiList = [];
  const checklist = [];
  let countBerlaku = 0;
  let countDisusun = 0;
  let countBelumAda = 0;
  let countHilang = 0;

  COMPLIANCE_DOC_CATALOG.forEach(function (cat) {
    const list = byType[cat.kode] || [];
    // Urutkan versi terbaru di depan
    list.sort(function (a, b) {
      const vDiff = (parseInt(b.versi_ke, 10) || 0) - (parseInt(a.versi_ke, 10) || 0);
      if (vDiff !== 0) return vDiff;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

    const activeDoc = list.find(function (d) { return String(d.status_dokumen).toUpperCase() === 'BERLAKU'; });
    const latestDoc = activeDoc || list[0] || null;
    const status = latestDoc ? String(latestDoc.status_dokumen || 'BELUM_ADA').toUpperCase() : 'BELUM_ADA';

    let prioritas = 'TUNTAS';
    let catatanAoi = '';
    let rekomendasi = '';

    if (status === 'BERLAKU') {
      countBerlaku++;
      // Cek celah otorisasi pengesahan
      if (latestDoc.pejabat_pengesah && String(latestDoc.pejabat_pengesah).toUpperCase() !== cat.pengesah_wajib) {
        prioritas = 'SEDANG';
        catatanAoi = 'Pejabat pengesah tercatat (' + latestDoc.pejabat_pengesah + ') berbeda dari standar regulasi (' + cat.pengesah_wajib + ').';
        rekomendasi = 'Verifikasi kewenangan pengesahan sesuai ' + cat.regulasi + ' dan lakukan pengesahan ulang bila diperlukan.';
      }
      // Cek masa berlaku (kedaluwarsa atau <= 90 hari)
      if (latestDoc.tgl_berakhir_opsional) {
        const endDt = new Date(String(latestDoc.tgl_berakhir_opsional) + 'T00:00:00+07:00');
        const diffDays = Math.floor((endDt.getTime() - todayDt.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays < 0) {
          prioritas = 'TINGGI';
          catatanAoi = 'Masa berlaku dokumen telah habis sejak ' + latestDoc.tgl_berakhir_opsional + '.';
          rekomendasi = 'Segera terbitkan dokumen pengganti/perpanjangan melalui ' + cat.pengesah_wajib + ' (' + cat.regulasi + ').';
        } else if (diffDays <= 90) {
          prioritas = prioritas === 'TINGGI' ? 'TINGGI' : 'SEDANG';
          catatanAoi = 'Masa berlaku dokumen akan habis dalam ' + diffDays + ' hari (' + latestDoc.tgl_berakhir_opsional + ').';
          rekomendasi = 'Siapkan draf pembaruan/Musdes sebelum ' + latestDoc.tgl_berakhir_opsional + '.';
        }
      }
    } else if (status === 'SEDANG_DISUSUN') {
      countDisusun++;
      const overdue = latestDoc && latestDoc.target_selesai && String(latestDoc.target_selesai) < todayIso;
      prioritas = overdue ? 'TINGGI' : 'SEDANG';
      catatanAoi = overdue
        ? ('Melewati target selesai (' + latestDoc.target_selesai + ').')
        : ('Sedang dalam proses penyusunan' + (latestDoc && latestDoc.target_selesai ? (' (Target: ' + latestDoc.target_selesai + ')') : '') + '.');
      rekomendasi = (latestDoc && latestDoc.rencana_tindak_lanjut)
        ? latestDoc.rencana_tindak_lanjut
        : ('Selesaikan penyusunan bersama ' + cat.penyusun + ' dan sahkan melalui ' + cat.pengesah_wajib + '.');
    } else if (status === 'HILANG') {
      countHilang++;
      prioritas = 'TINGGI';
      catatanAoi = 'Dokumen tercatat HILANG / RUSAK.';
      rekomendasi = (latestDoc && latestDoc.rencana_tindak_lanjut)
        ? latestDoc.rencana_tindak_lanjut
        : ('Buat Berita Acara Kehilangan, rekonstruksi arsip, dan terbitkan salinan resmi/pengganti melalui ' + cat.pengesah_wajib + '.');
    } else if (status === 'DICABUT') {
      countBelumAda++;
      prioritas = 'TINGGI';
      catatanAoi = 'Dokumen sebelumnya telah DICABUT dan belum ada versi pengganti yang berlaku.';
      rekomendasi = 'Segera tetapkan dokumen pengganti yang baru melalui ' + cat.pengesah_wajib + ' (' + cat.regulasi + ').';
    } else {
      countBelumAda++;
      prioritas = 'TINGGI';
      catatanAoi = 'Dokumen wajib belum tersedia / belum diunggah.';
      rekomendasi = (latestDoc && latestDoc.rencana_tindak_lanjut)
        ? latestDoc.rencana_tindak_lanjut
        : ('Susun dokumen oleh ' + cat.penyusun + ' dan sahkan melalui ' + cat.pengesah_wajib + ' (' + cat.regulasi + ').');
    }

    const rowSummary = {
      kode: cat.kode,
      nama: cat.nama,
      kategori: cat.kategori,
      regulasi: cat.regulasi,
      penyusun: cat.penyusun,
      pengesah_wajib: cat.pengesah_wajib,
      batas_waktu: cat.batas_waktu,
      status_terkini: status,
      versi_terkini: latestDoc ? (parseInt(latestDoc.versi_ke, 10) || 1) : 0,
      id_dokumen_terkini: latestDoc ? latestDoc.id_dokumen : '',
      nomor_dokumen: latestDoc ? (latestDoc.nomor_dokumen || '-') : '-',
      target_selesai: latestDoc ? (latestDoc.target_selesai || '') : '',
      penanggung_jawab: latestDoc ? (latestDoc.penanggung_jawab || cat.penyusun) : cat.penyusun,
      prioritas_aoi: prioritas,
      catatan_aoi: catatanAoi,
      rekomendasi: rekomendasi
    };
    checklist.push(rowSummary);

    if (prioritas !== 'TUNTAS') {
      aoiList.push(rowSummary);
    }
  });

  const totalWajib = COMPLIANCE_DOC_CATALOG.length;
  const skorPersen = totalWajib > 0 ? Number(((countBerlaku / totalWajib) * 100).toFixed(1)) : 0;

  return {
    total_wajib: totalWajib,
    count_berlaku: countBerlaku,
    count_disusun: countDisusun,
    count_belum_ada: countBelumAda,
    count_hilang: countHilang,
    skor_kepatuhan_persen: skorPersen,
    aoi_count: aoiList.length,
    aoi_list: aoiList,
    checklist: checklist,
    all_docs: allDocs
  };
}

function getComplianceDashboardData(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const summary = buildDokumenAoiSummary_(ss);
  return {
    ok: true,
    catalog: COMPLIANCE_DOC_CATALOG,
    summary: {
      total_wajib: summary.total_wajib,
      count_berlaku: summary.count_berlaku,
      count_disusun: summary.count_disusun,
      count_belum_ada: summary.count_belum_ada,
      count_hilang: summary.count_hilang,
      skor_kepatuhan_persen: summary.skor_kepatuhan_persen,
      aoi_count: summary.aoi_count
    },
    aoi_list: summary.aoi_list,
    checklist: summary.checklist,
    documents: summary.all_docs.reverse()
  };
}

/**
 * Simpan Dokumen Baru / Revisi / Pengganti / Pencatatan Status (BELUM_ADA, SEDANG_DISUSUN, HILANG)
 * Menjaga seluruh histori versi tanpa pernah menghapus dokumen lama (No Hard Delete).
 */
function saveDokumenKepatuhan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS', 'BENDAHARA', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureDokumenLegalSheet_(ss);
    const p = payload || {};
    const jenis = String(p.jenis_dokumen || '').toUpperCase().trim();
    const statusBaru = String(p.status_dokumen || 'BERLAKU').toUpperCase().trim();
    const modeAksi = String(p.mode_aksi || 'BARU').toUpperCase().trim(); // BARU | REVISI | GANTI
    const validStatus = ['BERLAKU', 'SEDANG_DISUSUN', 'BELUM_ADA', 'HILANG'];

    if (!jenis) throw new Error('Jenis dokumen wajib dipilih.');
    if (!validStatus.includes(statusBaru)) throw new Error('Status dokumen tidak valid.');
    if (statusBaru === 'BERLAKU' && !String(p.file_id_drive || '').trim()) {
      throw new Error('Untuk status BERLAKU, file dokumen (PDF/JPG/PNG) wajib diunggah.');
    }

    const existingAll = readTableAsObjects_(ss, 'tb_dokumen_legal');
    const sameType = existingAll.filter(function (d) { return String(d.jenis_dokumen).toUpperCase() === jenis; });
    let maxVer = 0;
    sameType.forEach(function (d) {
      const v = parseInt(d.versi_ke, 10) || 0;
      if (v > maxVer) maxVer = v;
    });

    const nowStr = nowWibIso_();
    let refAsalId = String(p.ref_id_dokumen_asal || '').trim();

    // Jika mengunggah versi BERLAKU / REVISI / GANTI, ubah status versi sebelumnya yang masih aktif/proses
    // agar histori tetap terjaga (DIREVISI atau DIGANTI)
    const oldStatusTransition = modeAksi === 'GANTI' ? 'DIGANTI' : 'DIREVISI';
    sameType.forEach(function (oldDoc) {
      const st = String(oldDoc.status_dokumen || '').toUpperCase();
      if (['BERLAKU', 'SEDANG_DISUSUN', 'BELUM_ADA', 'HILANG'].includes(st)) {
        if (!refAsalId) refAsalId = oldDoc.id_dokumen;
        updateRowByKey_(ss, 'tb_dokumen_legal', 'id_dokumen', oldDoc.id_dokumen, {
          status_dokumen: oldStatusTransition,
          updated_at: nowStr
        });
      }
    });

    const idDok = generateId_('DOK');
    const newRecord = {
      id_dokumen: idDok,
      jenis_dokumen: jenis,
      versi_ke: maxVer + 1,
      nomor_dokumen: String(p.nomor_dokumen || '').trim(),
      tgl_ditetapkan: String(p.tgl_ditetapkan || '').trim(),
      tgl_berlaku_mulai: String(p.tgl_berlaku_mulai || p.tgl_ditetapkan || '').trim(),
      tgl_berakhir_opsional: String(p.tgl_berakhir_opsional || '').trim(),
      perihal_ringkas: String(p.perihal_ringkas || '').trim(),
      pejabat_pengesah: String(p.pejabat_pengesah || '').toUpperCase().trim(),
      status_dokumen: statusBaru,
      ref_id_dokumen_asal: refAsalId,
      alasan_perubahan_atau_cabut: String(p.alasan_perubahan_atau_cabut || '').trim(),
      target_selesai: String(p.target_selesai || '').trim(),
      penanggung_jawab: String(p.penanggung_jawab || '').trim(),
      rencana_tindak_lanjut: String(p.rencana_tindak_lanjut || '').trim(),
      file_id_drive: String(p.file_id_drive || '').trim(),
      nama_file: String(p.nama_file || '').trim(),
      mime_type: String(p.mime_type || '').trim(),
      diunggah_oleh: session.username,
      created_at: nowStr,
      updated_at: nowStr
    };

    appendObjectRow_(ss, 'tb_dokumen_legal', newRecord);
    appendAuditTrail_(ss, session, 'SAVE_DOKUMEN_' + modeAksi, idDok,
      jenis + ' v' + newRecord.versi_ke + ' [' + statusBaru + '] No: ' + (newRecord.nomor_dokumen || '-'));

    return { ok: true, id_dokumen: idDok, versi_ke: newRecord.versi_ke, status_dokumen: statusBaru };
  } finally {
    lock.releaseLock();
  }
}

function cabutDokumenKepatuhan(token, idDokumen, alasanCabut) {
  const session = requireAuth_(token, ['DIREKTUR', 'SEKRETARIS', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  const cleanId = String(idDokumen || '').trim();
  const alasan = String(alasanCabut || '').trim();
  if (!cleanId) throw new Error('ID dokumen wajib dipilih.');
  if (!alasan) throw new Error('Alasan pencabutan dokumen wajib diisi untuk jejak audit.');

  ensureDokumenLegalSheet_(ss);
  const ok = updateRowByKey_(ss, 'tb_dokumen_legal', 'id_dokumen', cleanId, {
    status_dokumen: 'DICABUT',
    alasan_perubahan_atau_cabut: alasan,
    updated_at: nowWibIso_()
  });
  if (!ok) throw new Error('Dokumen tidak ditemukan.');

  appendAuditTrail_(ss, session, 'CABUT_DOKUMEN_LEGAL', cleanId, 'Dicabut: ' + alasan);
  return { ok: true, id_dokumen: cleanId };
}

function getDokumenVersionHistory(token, jenisDokumen) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  ensureDokumenLegalSheet_(ss);
  const jenis = String(jenisDokumen || '').toUpperCase().trim();
  const list = readTableAsObjects_(ss, 'tb_dokumen_legal').filter(function (d) {
    return String(d.jenis_dokumen).toUpperCase() === jenis;
  });
  list.sort(function (a, b) { return (parseInt(b.versi_ke, 10) || 0) - (parseInt(a.versi_ke, 10) || 0); });
  return { ok: true, jenis_dokumen: jenis, items: list };
}

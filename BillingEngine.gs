/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : BillingEngine.gs (Sub-Ledger Pelanggan PAM Desa & Provider WiFi,
 *           Layer Tarif Flat/Meter Tunggal/Meter Progresif, Kontrol Kolektor,
 *           Kuitansi WA Gratis, Rekonsiliasi Control Account, NRW, & LKD)
 * ============================================================================
 */

/**
 * ============================================================================
 * 1. PENGATURAN LAYER TARIF & BLOK PROGRESIF (IMMUTABLE HISTORIS)
 * ============================================================================
 */

function saveGolonganTarif(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const kodeUnit = String(payload.kode_unit || '').toUpperCase().trim();
  const metode = String(payload.metode_hitung || 'FLAT_BULANAN').toUpperCase();
  if (!['FLAT_BULANAN', 'METER_TUNGGAL', 'METER_PROGRESIF'].includes(metode)) {
    throw new Error('Metode hitung tarif harus FLAT_BULANAN, METER_TUNGGAL, atau METER_PROGRESIF.');
  }

  // Immutability check: jika tarif sudah dipakai tagihan, larang edit nominal langsung
  if (payload.id_tarif) {
    const existingList = readTableAsObjects_(ss, 'tb_golongan_tarif');
    const oldTarif = existingList.find(function (t) { return String(t.id_tarif) === String(payload.id_tarif); });
    if (oldTarif && String(oldTarif.terkunci_historis).toUpperCase() === 'TRUE') {
      throw new Error(
        'Tarif ini sudah dipakai pada histori tagihan dan terkunci. ' +
        'Gunakan fungsi "Buat Versi Tarif Baru" (createVersiTarifBaru) untuk menjaga audit trail.'
      );
    }
  }

  const idTarif = payload.id_tarif || generateId_('TRF');
  const record = {
    id_tarif: idTarif,
    kode_unit: kodeUnit,
    kelompok_pelanggan: String(payload.kelompok_pelanggan || 'RUMAH_TANGGA').toUpperCase(),
    nama_paket: String(payload.nama_paket || '').trim(),
    spesifikasi_layanan: String(payload.spesifikasi_layanan || '').trim(),
    metode_hitung: metode,
    tarif_dasar_atau_flat: roundRupiah_(payload.tarif_dasar_atau_flat || 0),
    biaya_beban_tetap: roundRupiah_(payload.biaya_beban_tetap || 0),
    min_pakai_m3: toNum_(payload.min_pakai_m3 || 0),
    denda_telat: roundRupiah_(payload.denda_telat || 0),
    tgl_berlaku_mulai: payload.tgl_berlaku_mulai || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    terkunci_historis: 'FALSE',
    status_aktif: 'AKTIF',
    created_at: nowWibIso_()
  };

  if (!record.nama_paket) throw new Error('Nama paket tarif wajib diisi.');
  const updated = payload.id_tarif ? updateRowByKey_(ss, 'tb_golongan_tarif', 'id_tarif', payload.id_tarif, record) : false;
  if (!updated) appendObjectRow_(ss, 'tb_golongan_tarif', record);

  // Simpan lapisan blok kontinu jika METER_PROGRESIF
  if (metode === 'METER_PROGRESIF') {
    const bloks = Array.isArray(payload.blok_progresif) ? payload.blok_progresif : [];
    if (bloks.length === 0) throw new Error('Tarif METER_PROGRESIF wajib memiliki minimal 1 lapisan blok pada tb_tarif_blok.');
    const blokObjs = bloks.map(function (b, idx) {
      return {
        id_blok: idTarif + '-B' + (idx + 1),
        id_tarif: idTarif,
        urutan_blok: idx + 1,
        batas_bawah_m3: toNum_(b.batas_bawah_m3),
        batas_atas_m3: b.batas_atas_m3 === '' || b.batas_atas_m3 === null || b.batas_atas_m3 === undefined ? '' : toNum_(b.batas_atas_m3),
        tarif_per_m3: roundRupiah_(b.tarif_per_m3)
      };
    });
    appendObjectsBatch_(ss, 'tb_tarif_blok', blokObjs);
  }

  appendAuditTrail_(ss, session, 'SAVE_TARIF', idTarif, record.nama_paket + ' [' + metode + ']');
  return { ok: true, id_tarif: idTarif };
}

function createVersiTarifBaru(token, idTarifLama, payloadBaru) {
  const session = requireAuth_(token, tariffVersionBaseRoles_()); // Aksi risiko tinggi; role set dikelola melalui policy BPKP_DEV
  const ss = getTenantDb_(session);
  const ok = updateRowByKey_(ss, 'tb_golongan_tarif', 'id_tarif', idTarifLama, { status_aktif: 'NONAKTIF' });
  if (!ok) throw new Error('Tarif lama tidak ditemukan.');

  const cleanPayload = Object.assign({}, payloadBaru, { id_tarif: '' });
  const res = saveGolonganTarif(token, cleanPayload);
  appendAuditTrail_(ss, session, 'VERSI_TARIF_BARU', res.id_tarif, 'Menggantikan tarif lama ' + idTarifLama);
  return res;
}

/**
 * ============================================================================
 * 2. MASTER PELANGGAN (TERMASUK PEMASANGAN BARU & DEPOSIT BUKAN PENDAPATAN)
 * ============================================================================
 */

function savePelanggan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const kodeUnit = String(payload.kode_unit || '').toUpperCase().trim();
  assertUnitAccess_(session, kodeUnit);

  const isNew = !payload.id_pelanggan;
  const idPelanggan = payload.id_pelanggan || generateId_('PLG');
  const depositAwal = roundRupiah_(payload.deposit_awal || 0);
  const biayaPasang = roundRupiah_(payload.biaya_pemasangan || 0);

  const record = {
    id_pelanggan: idPelanggan,
    kode_unit: kodeUnit,
    no_sambungan: String(payload.no_sambungan || idPelanggan).trim(),
    nama_pelanggan: String(payload.nama_pelanggan || '').trim(),
    alamat_rt_rw: String(payload.alamat_rt_rw || '').trim(),
    no_wa: String(payload.no_wa || '').trim(),
    id_tarif: String(payload.id_tarif || '').trim(),
    tgl_aktif: payload.tgl_aktif || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    status_layanan: String(payload.status_layanan || 'AKTIF').toUpperCase(),
    saldo_deposit: isNew ? depositAwal : toNum_(payload.saldo_deposit || 0),
    meter_akhir_tercatat: toNum_(payload.meter_awal_pasang || payload.meter_akhir_tercatat || 0),
    created_at: nowWibIso_(),
    updated_at: nowWibIso_()
  };

  if (!record.nama_pelanggan || !record.id_tarif) {
    throw new Error('Nama pelanggan dan golongan tarif wajib diisi.');
  }

  if (isNew) {
    appendObjectRow_(ss, 'tb_pelanggan', record);
    // Jurnal otomatis jika ada Biaya Pemasangan Baru (4.1.12.02) dan/atau Deposit (2.1.05.02)
    const totalMasuk = biayaPasang + depositAwal;
    if (totalMasuk > 0) {
      const lines = [{ kode_akun: String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI), debit: totalMasuk, kredit: 0 }];
      if (biayaPasang > 0) lines.push({ kode_akun: COA_KEYS.PEND_PASANG_BARU, debit: 0, kredit: biayaPasang });
      if (depositAwal > 0) lines.push({ kode_akun: COA_KEYS.TITIPAN_DEPOSIT_PLG, debit: 0, kredit: depositAwal });

      postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'CUSTOMER_MASTER_FEE' },
        tgl_transaksi: record.tgl_aktif,
        kode_unit: kodeUnit,
        jenis_jurnal: 'UMUM',
        keterangan_umum: 'Registrasi Pelanggan Baru ' + record.nama_pelanggan + ' (' + record.no_sambungan + ')',
        lines: lines
      });
    }
  } else {
    updateRowByKey_(ss, 'tb_pelanggan', 'id_pelanggan', idPelanggan, {
      nama_pelanggan: record.nama_pelanggan,
      alamat_rt_rw: record.alamat_rt_rw,
      no_wa: record.no_wa,
      id_tarif: record.id_tarif,
      status_layanan: record.status_layanan,
      meter_akhir_tercatat: record.meter_akhir_tercatat,
      updated_at: nowWibIso_()
    });
  }

  return { ok: true, id_pelanggan: idPelanggan };
}

/**
 * Filter Otomatis Form Catat Meter Lapangan:
 * Hanya menampilkan pelanggan PAM yang tarif aktifnya METER_TUNGGAL / METER_PROGRESIF.
 * Pelanggan PAM FLAT_BULANAN otomatis disembunyikan agar petugas lapangan tidak bingung.
 */
function getDaftarCatatMeter(token, kodeUnit, periodeTagih) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const unitCode = String(kodeUnit || '').toUpperCase();
  assertUnitAccess_(session, unitCode);

  const tarifs = readTableAsObjects_(ss, 'tb_golongan_tarif');
  const tarifMap = {};
  tarifs.forEach(function (t) { tarifMap[t.id_tarif] = t; });

  const tagihans = readTableAsObjects_(ss, 'tb_tagihan_rutin');
  const alreadyBilled = {};
  const histPakai = {};
  tagihans.forEach(function (tg) {
    if (String(tg.kode_unit) !== unitCode) return;
    if (String(tg.periode_tagih) === String(periodeTagih)) {
      alreadyBilled[tg.id_pelanggan] = true;
    }
    if (tg.pemakaian_m3 !== '' && tg.pemakaian_m3 !== null) {
      if (!histPakai[tg.id_pelanggan]) histPakai[tg.id_pelanggan] = [];
      histPakai[tg.id_pelanggan].push(toNum_(tg.pemakaian_m3));
    }
  });

  const pelanggans = readTableAsObjects_(ss, 'tb_pelanggan').filter(function (p) {
    if (String(p.kode_unit) !== unitCode || String(p.status_layanan) !== 'AKTIF') return false;
    const t = tarifMap[p.id_tarif];
    if (!t) return false;
    return t.metode_hitung === 'METER_TUNGGAL' || t.metode_hitung === 'METER_PROGRESIF';
  });

  const result = pelanggans.map(function (p) {
    const t = tarifMap[p.id_tarif];
    const last3 = (histPakai[p.id_pelanggan] || []).slice(-3);
    const avg3 = last3.length > 0 ? last3.reduce(function (a, b) { return a + b; }, 0) / last3.length : 0;
    return {
      id_pelanggan: p.id_pelanggan,
      no_sambungan: p.no_sambungan,
      nama_pelanggan: p.nama_pelanggan,
      alamat_rt_rw: p.alamat_rt_rw,
      nama_paket: t.nama_paket,
      metode_hitung: t.metode_hitung,
      meter_awal: toNum_(p.meter_akhir_tercatat),
      rata_rata_3bln_m3: Number(avg3.toFixed(1)),
      sudah_ditagih_periode_ini: !!alreadyBilled[p.id_pelanggan]
    };
  });

  return { ok: true, items: result };
}

/**
 * ============================================================================
 * 3. KALKULATOR 3 JALUR TARIF & BILLING RUN BATCH (ANTI-TIMEOUT + AKRUAL)
 * ============================================================================
 */

function calculateTagihanAmount_(tarifObj, blokList, meterAwal, meterAkhir) {
  const metode = String(tarifObj.metode_hitung || 'FLAT_BULANAN').toUpperCase();
  const bebanTetap = roundRupiah_(tarifObj.biaya_beban_tetap || 0);

  if (metode === 'FLAT_BULANAN') {
    const pokok = roundRupiah_(tarifObj.tarif_dasar_atau_flat || 0);
    return {
      pemakaian_m3: '',
      tagihan_pokok: pokok,
      biaya_beban: bebanTetap,
      total_tagihan: pokok + bebanTetap,
      rincian_blok: []
    };
  }

  const mAwal = toNum_(meterAwal);
  const mAkhir = toNum_(meterAkhir);
  if (mAkhir < mAwal) {
    throw new Error('Angka meter akhir (' + mAkhir + ') tidak boleh lebih kecil dari meter awal (' + mAwal + ').');
  }
  const pemakaianAktual = mAkhir - mAwal;
  const volEfektif = Math.max(pemakaianAktual, toNum_(tarifObj.min_pakai_m3 || 0));

  if (metode === 'METER_TUNGGAL') {
    const pokok = roundRupiah_(volEfektif * toNum_(tarifObj.tarif_dasar_atau_flat || 0));
    return {
      pemakaian_m3: pemakaianAktual,
      tagihan_pokok: pokok,
      biaya_beban: bebanTetap,
      total_tagihan: pokok + bebanTetap,
      rincian_blok: [{ blok: 1, volume: volEfektif, tarif: toNum_(tarifObj.tarif_dasar_atau_flat), subtotal: pokok }]
    };
  }

  // Jalur METER_PROGRESIF (Interval Kontinu anti off-by-one: 0-10, 10-20, >20)
  const sortedBlok = (blokList || []).slice().sort(function (a, b) {
    return toNum_(a.urutan_blok) - toNum_(b.urutan_blok);
  });
  let totalPokok = 0;
  const rincian = [];
  sortedBlok.forEach(function (b) {
    const bawah = toNum_(b.batas_bawah_m3);
    const atas = (b.batas_atas_m3 === '' || b.batas_atas_m3 === null || b.batas_atas_m3 === undefined) ? Infinity : toNum_(b.batas_atas_m3);
    const volK = Math.max(0, Math.min(volEfektif, atas) - bawah);
    const subK = roundRupiah_(volK * toNum_(b.tarif_per_m3));
    if (volK > 0) {
      totalPokok += subK;
      rincian.push({
        blok: b.urutan_blok,
        rentang: bawah + '-' + (atas === Infinity ? 'dst' : atas) + ' m3',
        volume: volK,
        tarif: toNum_(b.tarif_per_m3),
        subtotal: subK
      });
    }
  });

  return {
    pemakaian_m3: pemakaianAktual,
    tagihan_pokok: totalPokok,
    biaya_beban: bebanTetap,
    total_tagihan: totalPokok + bebanTetap,
    rincian_blok: rincian
  };
}

/**
 * Eksekusi Billing Run Batch (1x setValues anti-timeout + 1 Jurnal Rekap Akrual)
 * payload: { kode_unit, periode_tagih ('YYYY-MM'), jenis_layanan ('PAM'|'WIFI'),
 *            mode ('FLAT_SEMUA'|'INPUT_METER'), bacaan_meter: [{id_pelanggan, meter_akhir, url_foto_meter}] }
 */
function runBillingBulananBatch(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const kodeUnit = String(payload.kode_unit || '').toUpperCase().trim();
  const periodeTagih = String(payload.periode_tagih || '').trim();
  const jenisLayanan = String(payload.jenis_layanan || 'PAM').toUpperCase();
  assertUnitAccess_(session, kodeUnit);

  if (!/^\d{4}-\d{2}$/.test(periodeTagih)) throw new Error('Format periode tagih wajib YYYY-MM.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const tarifs = readTableAsObjects_(ss, 'tb_golongan_tarif');
    const tarifMap = {};
    tarifs.forEach(function (t) { tarifMap[t.id_tarif] = t; });

    const allBloks = readTableAsObjects_(ss, 'tb_tarif_blok');
    const blokByTarif = {};
    allBloks.forEach(function (b) {
      if (!blokByTarif[b.id_tarif]) blokByTarif[b.id_tarif] = [];
      blokByTarif[b.id_tarif].push(b);
    });

    const existingTags = readTableAsObjects_(ss, 'tb_tagihan_rutin');
    const idempotencySet = {};
    const histPakai = {};
    existingTags.forEach(function (tg) {
      idempotencySet[tg.periode_tagih + '|' + tg.id_pelanggan] = true;
      if (tg.pemakaian_m3 !== '' && tg.pemakaian_m3 !== null) {
        if (!histPakai[tg.id_pelanggan]) histPakai[tg.id_pelanggan] = [];
        histPakai[tg.id_pelanggan].push(toNum_(tg.pemakaian_m3));
      }
    });

    const pelanggans = readTableAsObjects_(ss, 'tb_pelanggan').filter(function (p) {
      return String(p.kode_unit) === kodeUnit && String(p.status_layanan) === 'AKTIF';
    });
    const plgMap = {};
    pelanggans.forEach(function (p) { plgMap[p.id_pelanggan] = p; });

    const newTagihanRows = [];
    const meterUpdates = [];
    const tarifUsedIds = {};
    const anomaliAlerts = [];
    let grandTotalTagihan = 0;

    if (String(payload.mode || 'FLAT_SEMUA').toUpperCase() === 'FLAT_SEMUA') {
      pelanggans.forEach(function (p) {
        const t = tarifMap[p.id_tarif];
        if (!t || t.metode_hitung !== 'FLAT_BULANAN') return;
        if (idempotencySet[periodeTagih + '|' + p.id_pelanggan]) return;

        const calc = calculateTagihanAmount_(t, [], '', '');
        const idTag = 'TAG-' + periodeTagih.replace('-', '') + '-' + p.no_sambungan;
        newTagihanRows.push({
          id_tagihan: idTag,
          periode_tagih: periodeTagih,
          kode_unit: kodeUnit,
          id_pelanggan: p.id_pelanggan,
          id_tarif_snapshot: t.id_tarif,
          kelompok_snapshot: t.kelompok_pelanggan,
          metode_hitung_snapshot: t.metode_hitung,
          rincian_blok_json: '',
          meter_awal: '',
          meter_akhir: '',
          pemakaian_m3: '',
          url_foto_meter: '',
          tagihan_pokok: calc.tagihan_pokok,
          biaya_beban: calc.biaya_beban,
          denda: 0,
          total_tagihan: calc.total_tagihan,
          total_dibayar: 0,
          sisa_piutang: calc.total_tagihan,
          status_bayar: 'BELUM_BAYAR',
          id_jurnal_akru: '',
          created_at: nowWibIso_()
        });
        grandTotalTagihan += calc.total_tagihan;
        tarifUsedIds[t.id_tarif] = true;
      });
    } else {
      const bacaan = Array.isArray(payload.bacaan_meter) ? payload.bacaan_meter : [];
      bacaan.forEach(function (b) {
        const p = plgMap[b.id_pelanggan];
        if (!p) return;
        if (idempotencySet[periodeTagih + '|' + p.id_pelanggan]) return;
        const t = tarifMap[p.id_tarif];
        if (!t || t.metode_hitung === 'FLAT_BULANAN') return;

        const mAwal = toNum_(p.meter_akhir_tercatat);
        const mAkhir = toNum_(b.meter_akhir);
        const calc = calculateTagihanAmount_(t, blokByTarif[t.id_tarif] || [], mAwal, mAkhir);

        // Deteksi anomali pemakaian > 200% rata-rata 3 bulan terakhir
        const last3 = (histPakai[p.id_pelanggan] || []).slice(-3);
        if (last3.length > 0) {
          const avg3 = last3.reduce(function (x, y) { return x + y; }, 0) / last3.length;
          if (avg3 > 0 && calc.pemakaian_m3 > (avg3 * 2)) {
            anomaliAlerts.push(p.nama_pelanggan + ' (' + p.no_sambungan + '): pemakaian ' + calc.pemakaian_m3 + ' m3 > 200% rata-rata (' + avg3.toFixed(1) + ' m3).');
          }
        }

        const idTag = 'TAG-' + periodeTagih.replace('-', '') + '-' + p.no_sambungan;
        newTagihanRows.push({
          id_tagihan: idTag,
          periode_tagih: periodeTagih,
          kode_unit: kodeUnit,
          id_pelanggan: p.id_pelanggan,
          id_tarif_snapshot: t.id_tarif,
          kelompok_snapshot: t.kelompok_pelanggan,
          metode_hitung_snapshot: t.metode_hitung,
          rincian_blok_json: JSON.stringify(calc.rincian_blok),
          meter_awal: mAwal,
          meter_akhir: mAkhir,
          pemakaian_m3: calc.pemakaian_m3,
          url_foto_meter: String(b.url_foto_meter || ''),
          tagihan_pokok: calc.tagihan_pokok,
          biaya_beban: calc.biaya_beban,
          denda: 0,
          total_tagihan: calc.total_tagihan,
          total_dibayar: 0,
          sisa_piutang: calc.total_tagihan,
          status_bayar: 'BELUM_BAYAR',
          id_jurnal_akru: '',
          created_at: nowWibIso_()
        });
        grandTotalTagihan += calc.total_tagihan;
        tarifUsedIds[t.id_tarif] = true;
        meterUpdates.push({ id_pelanggan: p.id_pelanggan, meter_akhir: mAkhir });
      });
    }

    if (newTagihanRows.length === 0) {
      return { ok: true, tagihan_terbit: 0, message: 'Tidak ada tagihan baru yang diterbitkan untuk periode ' + periodeTagih + '.' };
    }

    // Terbitkan 1 Jurnal Rekap Akrual Bulanan (Control Account)
    const isWifi = jenisLayanan === 'WIFI';
    const akunPiutang = isWifi ? COA_KEYS.PIUTANG_WIFI : COA_KEYS.PIUTANG_PAM;
    const akunPendapatan = isWifi ? COA_KEYS.PEND_WIFI : COA_KEYS.PEND_AIR_PAM;
    const tglAkru = payload.tgl_terbit || (periodeTagih + '-01');

    const jrn = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'RECURRING_BILLING_BATCH' },
      tgl_transaksi: tglAkru,
      kode_unit: kodeUnit,
      jenis_jurnal: 'BILLING_AKRUAL',
      keterangan_umum: 'Rekap Tagihan ' + jenisLayanan + ' Periode ' + periodeTagih + ' (' + newTagihanRows.length + ' pelanggan)',
      _internal_allow_control_account: true,
      _lock_already_held: true,
      lines: [
        { kode_akun: akunPiutang, debit: grandTotalTagihan, kredit: 0 },
        { kode_akun: akunPendapatan, debit: 0, kredit: grandTotalTagihan }
      ]
    });

    newTagihanRows.forEach(function (r) { r.id_jurnal_akru = jrn.id_jurnal; });
    appendObjectsBatch_(ss, 'tb_tagihan_rutin', newTagihanRows);

    // Perbarui meter akhir tercatat pelanggan & kunci historis tarif yang terpakai
    meterUpdates.forEach(function (u) {
      updateRowByKey_(ss, 'tb_pelanggan', 'id_pelanggan', u.id_pelanggan, {
        meter_akhir_tercatat: u.meter_akhir,
        updated_at: nowWibIso_()
      });
    });
    Object.keys(tarifUsedIds).forEach(function (tId) {
      updateRowByKey_(ss, 'tb_golongan_tarif', 'id_tarif', tId, { terkunci_historis: 'TRUE' });
    });

    return {
      ok: true,
      tagihan_terbit: newTagihanRows.length,
      total_tagihan: grandTotalTagihan,
      id_jurnal_akru: jrn.id_jurnal,
      anomali_pemakaian: anomaliAlerts
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * 4. PEMBAYARAN PELANGGAN, KONTROL KAS KOLEKTOR (2 TAHAP), & KUITANSI WA
 * ============================================================================
 */

function submitPembayaranPelanggan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const clientUuid = String(payload.client_uuid || '');
    const existingPays = readTableAsObjects_(ss, 'tb_pembayaran_pelanggan');
    if (clientUuid) {
      const dup = existingPays.find(function (p) { return String(p.client_uuid) === clientUuid; });
      if (dup) return { ok: true, duplicate_ignored: true, id_bayar: dup.id_bayar };
    }

    const tagihans = readTableAsObjects_(ss, 'tb_tagihan_rutin');
    const tag = tagihans.find(function (t) { return String(t.id_tagihan) === String(payload.id_tagihan); });
    if (!tag) throw new Error('Tagihan tidak ditemukan.');
    assertUnitAccess_(session, tag.kode_unit);

    const sisa = roundRupiah_(tag.sisa_piutang);
    const bayarPokok = roundRupiah_(payload.nominal_bayar);
    const denda = roundRupiah_(payload.nominal_denda || 0);
    if (bayarPokok <= 0 || bayarPokok > sisa) {
      throw new Error('Nominal bayar pokok (Rp' + bayarPokok + ') harus antara Rp1 s.d. sisa piutang Rp' + sisa + '.');
    }

    const metode = String(payload.metode_bayar || 'LOKET_TUNAI').toUpperCase(); // LOKET_TUNAI | KOLEKTOR | TRANSFER
    const isWifi = String(payload.jenis_layanan || '').toUpperCase() === 'WIFI' || String(tag.kode_unit).includes('WIF');
    const akunPiutang = isWifi ? COA_KEYS.PIUTANG_WIFI : COA_KEYS.PIUTANG_PAM;
    const akunKasDebit = metode === 'KOLEKTOR' ? COA_KEYS.KAS_KOLEKTOR : (metode === 'TRANSFER' ? String(payload.kode_akun_bank || COA_KEYS.KAS_BANK) : COA_KEYS.KAS_TUNAI);
    const totalKasMasuk = bayarPokok + denda;

    const lines = [
      { kode_akun: akunKasDebit, debit: totalKasMasuk, kredit: 0 },
      { kode_akun: akunPiutang, debit: 0, kredit: bayarPokok }
    ];
    if (denda > 0) lines.push({ kode_akun: COA_KEYS.PEND_DENDA_LAIN, debit: 0, kredit: denda });

    const tglBayar = payload.tgl_bayar || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
    const jrn = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'CUSTOMER_PAYMENT' },
      client_uuid: clientUuid,
      tgl_transaksi: tglBayar,
      kode_unit: tag.kode_unit,
      jenis_jurnal: 'PEMBAYARAN_PELANGGAN',
      keterangan_umum: 'Pelunasan Tagihan ' + tag.id_tagihan + ' (' + metode + ')',
      url_bukti_dukung: payload.url_bukti_bayar || '',
      _internal_allow_control_account: true,
      _lock_already_held: true,
      lines: lines
    });

    const idBayar = generateId_('BYR');
    const statusSetor = metode === 'KOLEKTOR' ? 'DI_KOLEKTOR' : 'SUDAH_DISETOR';
    appendObjectRow_(ss, 'tb_pembayaran_pelanggan', {
      id_bayar: idBayar,
      client_uuid: clientUuid,
      tgl_bayar: tglBayar,
      kode_unit: tag.kode_unit,
      id_tagihan: tag.id_tagihan,
      id_pelanggan: tag.id_pelanggan,
      nominal_bayar: bayarPokok,
      nominal_denda: denda,
      metode_bayar: metode,
      petugas_penagih: session.username,
      status_setor: statusSetor,
      tgl_setor: metode === 'KOLEKTOR' ? '' : tglBayar,
      id_jurnal_terima: jrn.id_jurnal,
      id_jurnal_setor: metode === 'KOLEKTOR' ? '' : jrn.id_jurnal,
      url_bukti_bayar: String(payload.url_bukti_bayar || '')
    });

    const totalDibayarBaru = roundRupiah_(tag.total_dibayar) + bayarPokok;
    const sisaBaru = roundRupiah_(tag.total_tagihan) - totalDibayarBaru;
    const statusBayarBaru = sisaBaru <= 0 ? 'LUNAS' : 'SEBAGIAN';
    updateRowByKey_(ss, 'tb_tagihan_rutin', 'id_tagihan', tag.id_tagihan, {
      denda: roundRupiah_(tag.denda) + denda,
      total_dibayar: totalDibayarBaru,
      sisa_piutang: sisaBaru,
      status_bayar: statusBayarBaru
    });

    // Rangkai Kuitansi WhatsApp Gratis (https://wa.me/62...)
    const plg = readTableAsObjects_(ss, 'tb_pelanggan').find(function (p) { return p.id_pelanggan === tag.id_pelanggan; }) || {};
    const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
    const waData = buildWhatsAppReceipt_(profil, plg, tag, idBayar, tglBayar, bayarPokok, denda, statusBayarBaru);

    return {
      ok: true,
      id_bayar: idBayar,
      id_jurnal: jrn.id_jurnal,
      status_bayar: statusBayarBaru,
      status_setor: statusSetor,
      wa_receipt_text: waData.text,
      wa_receipt_url: waData.url
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Tahap 2 Kolektor Lapangan: Setoran Kas Kolektor ke Bendahara / Bank
 * Mutasi internal 1.1.01.97 -> 1.1.01.01/02 otomatis dikecualikan dari LAK.
 */
function submitSetoranKolektor(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const idBayarList = Array.isArray(payload.id_bayar_list) ? payload.id_bayar_list : [];
  if (idBayarList.length === 0) throw new Error('Pilih minimal 1 kuitansi kolektor untuk disetor.');

  const allPays = readTableAsObjects_(ss, 'tb_pembayaran_pelanggan');
  let totalSetor = 0;
  let kodeUnit = '';
  const matched = [];
  idBayarList.forEach(function (idB) {
    const row = allPays.find(function (p) { return String(p.id_bayar) === String(idB) && String(p.status_setor) === 'DI_KOLEKTOR'; });
    if (row) {
      totalSetor += roundRupiah_(row.nominal_bayar) + roundRupiah_(row.nominal_denda);
      kodeUnit = kodeUnit || row.kode_unit;
      matched.push(row);
    }
  });

  if (matched.length === 0 || totalSetor <= 0) {
    throw new Error('Tidak ada pembayaran berstatus DI_KOLEKTOR yang valid untuk disetor.');
  }

  const tglSetor = payload.tgl_setor || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const akunTujuan = String(payload.kode_akun_tujuan || COA_KEYS.KAS_TUNAI);
  const jrn = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'COLLECTOR_SETTLEMENT' },
    tgl_transaksi: tglSetor,
    kode_unit: kodeUnit,
    jenis_jurnal: 'SETOR_KOLEKTOR',
    keterangan_umum: 'Setoran Kolektor (' + matched.length + ' kuitansi) ke ' + akunTujuan,
    url_bukti_dukung: payload.url_bukti_setor || '',
    lines: [
      { kode_akun: akunTujuan, debit: totalSetor, kredit: 0 },
      { kode_akun: COA_KEYS.KAS_KOLEKTOR, debit: 0, kredit: totalSetor }
    ]
  });

  matched.forEach(function (m) {
    updateRowByKey_(ss, 'tb_pembayaran_pelanggan', 'id_bayar', m.id_bayar, {
      status_setor: 'SUDAH_DISETOR',
      tgl_setor: tglSetor,
      id_jurnal_setor: jrn.id_jurnal
    });
  });

  appendAuditTrail_(ss, session, 'TERIMA_SETORAN_KOLEKTOR', jrn.id_jurnal,
    matched.length + ' kuitansi disetor senilai Rp' + totalSetor);

  return { ok: true, jumlah_kuitansi: matched.length, total_setor: totalSetor, id_jurnal_setor: jrn.id_jurnal };
}

function buildWhatsAppReceipt_(profil, plg, tag, idBayar, tglBayar, pokok, denda, statusBayar) {
  const meterLine = tag.pemakaian_m3 !== '' && tag.pemakaian_m3 !== null
    ? 'Meteran: ' + tag.meter_awal + ' -> ' + tag.meter_akhir + ' (' + tag.pemakaian_m3 + ' m3)\n'
    : 'Layanan: Paket Flat Bulanan\n';
  const text =
    '*KUITANSI PEMBAYARAN RESMI*\n' +
    (profil.nama_bumdes || 'BUM Desa') + '\n' +
    '------------------------\n' +
    'No. Kuitansi: ' + idBayar + '\n' +
    'Tanggal: ' + tglBayar + '\n' +
    'Pelanggan: ' + (plg.nama_pelanggan || '-') + ' (' + (plg.no_sambungan || '-') + ')\n' +
    'Periode: ' + tag.periode_tagih + '\n' +
    meterLine +
    'Bayar Pokok: Rp' + pokok.toLocaleString('id-ID') + '\n' +
    (denda > 0 ? 'Denda: Rp' + denda.toLocaleString('id-ID') + '\n' : '') +
    'Total Diterima: Rp' + (pokok + denda).toLocaleString('id-ID') + '\n' +
    'Status: *' + statusBayar + '*\n' +
    '------------------------\nTerima kasih atas partisipasi Anda membangun Desa.';

  let waPhone = String(plg.no_wa || '').replace(/[^0-9]/g, '');
  if (waPhone.startsWith('0')) waPhone = '62' + waPhone.substring(1);
  const url = waPhone ? ('https://wa.me/' + waPhone + '?text=' + encodeURIComponent(text)) : '';
  return { text: text, url: url };
}

/**
 * ============================================================================
 * 5. REKONSILIASI CONTROL ACCOUNT, AGING, ISOLIR, COLLECTION RATIO, & NRW
 * ============================================================================
 */

function getRekonsiliasiDanKpiPelanggan(token, kodeUnit, periodeTagih, meterIndukProduksiM3) {
  const session = requireAuth_(token, ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const unitCode = String(kodeUnit || '').toUpperCase();
  const isWifi = unitCode.includes('WIF');
  const akunKontrol = isWifi ? COA_KEYS.PIUTANG_WIFI : COA_KEYS.PIUTANG_PAM;

  const allTags = readTableAsObjects_(ss, 'tb_tagihan_rutin').filter(function (t) { return String(t.kode_unit) === unitCode; });
  const plgMap = {};
  readTableAsObjects_(ss, 'tb_pelanggan').forEach(function (p) { plgMap[p.id_pelanggan] = p; });

  // 1. Sub-ledger saldo piutang vs Buku Besar Control Account (selaras dengan batas umur di Kebijakan Akuntansi)
  const policy = getActivePolicy_(ss, session);
  const satPny = String(policy.penyisihan_satuan_periode || 'BULAN').toUpperCase();
  const multDays = satPny === 'TAHUN' ? 365 : 30;
  const maxLancarDays = (parseInt(policy.penyisihan_lancar_sd_bln, 10) || 2) * multDays;
  const maxKlDays = (parseInt(policy.penyisihan_kl_sd_bln, 10) || 4) * multDays;
  const maxDiragukanDays = (parseInt(policy.penyisihan_diragukan_sd_bln, 10) || 12) * multDays;

  let totalSubLedgerPiutang = 0;
  const aging = {
    lancar_0_30: 0,
    kl_31_60: 0,
    diragukan_61_90: 0,
    macet_90plus: 0,
    batas_hari: { lancar: maxLancarDays, kurang_lancar: maxKlDays, diragukan: maxDiragukanDays }
  };
  const tunggakanCountByPlg = {};
  const perGolongan = {};
  let terbitPeriode = 0, terbayarPeriode = 0, totalPemakaianM3 = 0, countFlatPeriode = 0, countMeterPeriode = 0;

  const now = new Date();
  allTags.forEach(function (t) {
    const sisa = roundRupiah_(t.sisa_piutang);
    totalSubLedgerPiutang += sisa;
    if (sisa > 0) {
      const pDate = new Date(String(t.periode_tagih) + '-28T00:00:00+07:00');
      const ageDays = Math.max(0, Math.floor((now.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24)));
      if (ageDays <= maxLancarDays) aging.lancar_0_30 += sisa;
      else if (ageDays <= maxKlDays) aging.kl_31_60 += sisa;
      else if (ageDays <= maxDiragukanDays) aging.diragukan_61_90 += sisa;
      else aging.macet_90plus += sisa;

      tunggakanCountByPlg[t.id_pelanggan] = (tunggakanCountByPlg[t.id_pelanggan] || 0) + 1;
    }

    if (!periodeTagih || String(t.periode_tagih) === String(periodeTagih)) {
      const tot = roundRupiah_(t.total_tagihan);
      const byr = roundRupiah_(t.total_dibayar);
      terbitPeriode += tot;
      terbayarPeriode += byr;

      const grp = t.kelompok_snapshot || 'LAINNYA';
      if (!perGolongan[grp]) perGolongan[grp] = { pelanggan: 0, tagihan: 0, terbayar: 0, collection_ratio: 0 };
      perGolongan[grp].pelanggan += 1;
      perGolongan[grp].tagihan += tot;
      perGolongan[grp].terbayar += byr;

      if (t.metode_hitung_snapshot === 'FLAT_BULANAN') {
        countFlatPeriode++;
      } else {
        countMeterPeriode++;
        totalPemakaianM3 += toNum_(t.pemakaian_m3);
      }
    }
  });

  Object.keys(perGolongan).forEach(function (g) {
    perGolongan[g].collection_ratio = perGolongan[g].tagihan > 0
      ? Number(((perGolongan[g].terbayar / perGolongan[g].tagihan) * 100).toFixed(2)) : 0;
  });

  // Saldo Control Account di Buku Besar
  const postedIds = getPostedJournalIdSet_(ss);
  let glControlSaldo = 0;
  readTableAsObjects_(ss, 'tb_jurnal_detail').forEach(function (d) {
    if (postedIds[d.id_jurnal] && d.kode_unit === unitCode && d.kode_akun === akunKontrol) {
      glControlSaldo += (toNum_(d.debit) - toNum_(d.kredit));
    }
  });
  glControlSaldo = roundRupiah_(glControlSaldo);

  // Daftar peringatan isolir (menunggak >= 2 bulan)
  const daftarIsolir = [];
  Object.keys(tunggakanCountByPlg).forEach(function (idP) {
    if (tunggakanCountByPlg[idP] >= 2) {
      const p = plgMap[idP] || {};
      daftarIsolir.push({
        id_pelanggan: idP,
        no_sambungan: p.no_sambungan || '-',
        nama_pelanggan: p.nama_pelanggan || '-',
        bulan_menunggak: tunggakanCountByPlg[idP]
      });
    }
  });

  // Perhitungan NRW: HANYA valid jika PAM 100% bermeter (countFlatPeriode === 0)
  let nrwInfo = { berlaku: false, status: 'Tidak Berlaku — Layanan WiFi atau Terdapat Pelanggan Non-Meter (Flat)', nrw_persen: null };
  if (!isWifi && countFlatPeriode === 0 && countMeterPeriode > 0 && toNum_(meterIndukProduksiM3) > 0) {
    const prod = toNum_(meterIndukProduksiM3);
    const nrwPct = Number((((prod - totalPemakaianM3) / prod) * 100).toFixed(2));
    nrwInfo = {
      berlaku: true,
      status: nrwPct > 25 ? 'WASPADA_KEBOCORAN' : 'NORMAL',
      produksi_m3: prod,
      terjual_m3: totalPemakaianM3,
      nrw_persen: nrwPct
    };
  }

  // Kas tertahan di kolektor + kontrol umur setoran (> 7 hari = waspada)
  let kasDiKolektor = 0;
  let maxHariMengendap = 0;
  let countKolektorLewat7Hari = 0;
  readTableAsObjects_(ss, 'tb_pembayaran_pelanggan').forEach(function (p) {
    if (p.kode_unit === unitCode && p.status_setor === 'DI_KOLEKTOR') {
      kasDiKolektor += roundRupiah_(p.nominal_bayar) + roundRupiah_(p.nominal_denda);
      if (p.tgl_bayar) {
        const bDt = new Date(String(p.tgl_bayar) + 'T00:00:00+07:00');
        const holdDays = Math.max(0, Math.floor((now.getTime() - bDt.getTime()) / (1000 * 60 * 60 * 24)));
        if (holdDays > maxHariMengendap) maxHariMengendap = holdDays;
        if (holdDays > 7) countKolektorLewat7Hari++;
      }
    }
  });

  return {
    ok: true,
    rekonsiliasi: {
      akun_kontrol: akunKontrol,
      saldo_subledger: totalSubLedgerPiutang,
      saldo_buku_besar: glControlSaldo,
      selisih: totalSubLedgerPiutang - glControlSaldo,
      is_reconciled: totalSubLedgerPiutang === glControlSaldo
    },
    collection_ratio_persen: terbitPeriode > 0 ? Number(((terbayarPeriode / terbitPeriode) * 100).toFixed(2)) : 0,
    kas_tertahan_di_kolektor: kasDiKolektor,
    kontrol_kolektor: {
      max_hari_mengendap: maxHariMengendap,
      jumlah_transaksi_lewat_7_hari: countKolektorLewat7Hari,
      status_waspada: countKolektorLewat7Hari > 0
    },
    per_golongan: perGolongan,
    aging_piutang: aging,
    daftar_peringatan_isolir: daftarIsolir,
    nrw: nrwInfo
  };
}

/**
 * ============================================================================
 * 6. MODUL PINJAMAN LKD (BUMDesma LKD eks-PNPM / Unit LKM Berizin OJK)
 * Mengunci kode benar 1.1.03.04 (SPP) & 1.1.03.05 (UEP), bukan typo PDF 4.1.04.10.
 * ============================================================================
 */

function submitPencairanPinjamanLkd(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const jenis = String(payload.jenis_pinjaman || 'SPP').toUpperCase(); // SPP | UEP | LEMBAGA_LAIN
  const akunPiutang = jenis === 'UEP' ? COA_KEYS.PIUTANG_UEP_LKD : (jenis === 'LEMBAGA_LAIN' ? COA_KEYS.PIUTANG_LKD_LAIN : COA_KEYS.PIUTANG_SPP_LKD);
  const pokok = roundRupiah_(payload.pokok_pinjaman);
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);

  const jrn = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'LKD_DISBURSEMENT' },
    tgl_transaksi: payload.tgl_cair,
    kode_unit: payload.kode_unit,
    jenis_jurnal: 'PINJAMAN_LKD',
    keterangan_umum: 'Pencairan Pinjaman ' + jenis + ' - ' + (payload.nama_kelompok || payload.id_mitra_kelompok),
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunPiutang, debit: pokok, kredit: 0, id_mitra: payload.id_mitra_kelompok },
      { kode_akun: akunKas, debit: 0, kredit: pokok }
    ]
  });

  const idPinj = generateId_('LKD');
  appendObjectRow_(ss, 'tb_pinjaman_lkd', {
    id_pinjaman: idPinj,
    kode_unit: String(payload.kode_unit).toUpperCase(),
    jenis_pinjaman: jenis,
    id_mitra_kelompok: String(payload.id_mitra_kelompok || ''),
    tgl_cair: payload.tgl_cair,
    pokok_pinjaman: pokok,
    tenor_bulan: parseInt(payload.tenor_bulan, 10) || 12,
    persen_jasa_per_bulan: toNum_(payload.persen_jasa_per_bulan || 1.5),
    total_pokok_terbayar: 0,
    sisa_pokok: pokok,
    hari_tunggakan: 0,
    kualitas_piutang: 'LANCAR',
    status_pinjaman: 'AKTIF',
    id_jurnal_cair: jrn.id_jurnal
  });
  return { ok: true, id_pinjaman: idPinj, id_jurnal: jrn.id_jurnal };
}

function submitAngsuranPinjamanLkd(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const list = readTableAsObjects_(ss, 'tb_pinjaman_lkd');
  const pinj = list.find(function (p) { return String(p.id_pinjaman) === String(payload.id_pinjaman); });
  if (!pinj || pinj.status_pinjaman !== 'AKTIF') throw new Error('Kartu pinjaman LKD tidak ditemukan atau sudah lunas.');

  const angsPokok = roundRupiah_(payload.angsuran_pokok || 0);
  const angsJasa = roundRupiah_(payload.angsuran_jasa || 0);
  const angsDenda = roundRupiah_(payload.angsuran_denda || 0);
  const totalMasuk = angsPokok + angsJasa + angsDenda;
  if (angsPokok > roundRupiah_(pinj.sisa_pokok)) throw new Error('Angsuran pokok melebihi sisa pokok pinjaman.');

  const akunPiutang = pinj.jenis_pinjaman === 'UEP' ? COA_KEYS.PIUTANG_UEP_LKD : (pinj.jenis_pinjaman === 'LEMBAGA_LAIN' ? COA_KEYS.PIUTANG_LKD_LAIN : COA_KEYS.PIUTANG_SPP_LKD);
  const akunJasa = pinj.jenis_pinjaman === 'UEP' ? COA_KEYS.PEND_JASA_UEP : (pinj.jenis_pinjaman === 'LEMBAGA_LAIN' ? COA_KEYS.PEND_JASA_LKD_LAIN : COA_KEYS.PEND_JASA_SPP);
  const akunDenda = pinj.jenis_pinjaman === 'UEP' ? COA_KEYS.PEND_DENDA_UEP : (pinj.jenis_pinjaman === 'LEMBAGA_LAIN' ? COA_KEYS.PEND_DENDA_LKD_LAIN : COA_KEYS.PEND_DENDA_SPP);

  const lines = [{ kode_akun: String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI), debit: totalMasuk, kredit: 0 }];
  if (angsPokok > 0) lines.push({ kode_akun: akunPiutang, debit: 0, kredit: angsPokok, id_mitra: pinj.id_mitra_kelompok });
  if (angsJasa > 0) lines.push({ kode_akun: akunJasa, debit: 0, kredit: angsJasa });
  if (angsDenda > 0) lines.push({ kode_akun: akunDenda, debit: 0, kredit: angsDenda });

  const jrn = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'LKD_INSTALLMENT' },
    tgl_transaksi: payload.tgl_bayar,
    kode_unit: pinj.kode_unit,
    jenis_jurnal: 'PINJAMAN_LKD',
    keterangan_umum: 'Angsuran ' + pinj.jenis_pinjaman + ' (' + pinj.id_pinjaman + ') | Pokok Rp' + angsPokok + ' Jasa Rp' + angsJasa,
    lines: lines
  });

  const paidNew = roundRupiah_(pinj.total_pokok_terbayar) + angsPokok;
  const sisaNew = roundRupiah_(pinj.pokok_pinjaman) - paidNew;
  updateRowByKey_(ss, 'tb_pinjaman_lkd', 'id_pinjaman', pinj.id_pinjaman, {
    total_pokok_terbayar: paidNew,
    sisa_pokok: sisaNew,
    status_pinjaman: sisaNew <= 0 ? 'LUNAS' : 'AKTIF'
  });

  return { ok: true, id_jurnal: jrn.id_jurnal, sisa_pokok: sisaNew, status_pinjaman: sisaNew <= 0 ? 'LUNAS' : 'AKTIF' };
}

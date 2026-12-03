/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : AccountingEngine.gs (Inti Double-Entry Akrual, Validasi Regulasi,
 *           Form Awam 4+1 Sektor, HPP Moving Average, Manufaktur WIP,
 *           KDP/Aset Tetap, Penyusutan, Deferral, Penyisihan Piutang, Koreksi)
 * ============================================================================
 */

// Evaluasi dinamis via fungsi agar kebal terhadap urutan pemuatan file .gs di Google Apps Script
function getAkunKontrolTerkunci_() {
  return [COA_KEYS.PIUTANG_PAM, COA_KEYS.PIUTANG_WIFI]; // Piutang Pelanggan PAM & WiFi
}

function getAkunTanahBangunan_() {
  return [COA_KEYS.ASET_TANAH, COA_KEYS.ASET_BANGUNAN, COA_KEYS.ASET_KDP];
}

/**
 * ============================================================================
 * 1. MESIN INTI PENJURNALAN (CORE ENGINE DENGAN LOCK & VALIDASI KERAS)
 * ============================================================================
 */

function postJournalCore_(ss, session, input) {
  const ownLock = !input._lock_already_held;
  const lock = ownLock ? LockService.getScriptLock() : null;
  if (ownLock) lock.waitLock(30000);
  try {
    const tglTransaksi = String(input.tgl_transaksi || '').trim();
    const kodeUnit = String(input.kode_unit || 'PST').toUpperCase().trim();
    const jenisJurnal = String(input.jenis_jurnal || 'UMUM').toUpperCase().trim();
    const keterangan = String(input.keterangan_umum || '').trim();
    const clientUuid = String(input.client_uuid || '');
    const allowControlAccount = !!input._internal_allow_control_account;
    const statusPosting = String(input.status_posting || 'POSTED').toUpperCase();
    const lines = Array.isArray(input.lines) ? input.lines : [];

    assertUnitAccess_(session, kodeUnit);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglTransaksi)) {
      throw new Error('Format tanggal transaksi wajib YYYY-MM-DD.');
    }
    if (!keterangan) throw new Error('Keterangan transaksi wajib diisi.');
    if (lines.length < 2) throw new Error('Transaksi akuntansi minimal terdiri atas 2 baris akun.');

    // 1. Cek periode buku, kunci tahunan, soft-close bulanan, & peringatan retroaktif > 30 hari
    const warnings = [];
    const policy = getActivePolicy_(ss, session);
    if (String(policy.status_kunci_periode).toUpperCase() === 'TRUE') {
      throw new Error('Tahun buku ' + policy.tahun_buku + ' sudah dikunci (Tutup Buku). Tidak dapat menambah transaksi.');
    }
    if (jenisJurnal !== 'SALDO_AWAL' && (tglTransaksi < String(policy.tgl_mulai_buku) || tglTransaksi > String(policy.tgl_akhir_buku))) {
      throw new Error('Tanggal transaksi ' + tglTransaksi + ' berada di luar rentang tahun buku (' + policy.tgl_mulai_buku + ' s.d. ' + policy.tgl_akhir_buku + ').');
    }
    const ymTrans = tglTransaksi.substring(0, 7);
    if (policy.soft_close_sd_bulan && ymTrans <= String(policy.soft_close_sd_bulan) && jenisJurnal !== 'PENUTUP') {
      throw new Error('Periode ' + ymTrans + ' sudah ditutup sementara (Soft-Close s.d. ' + policy.soft_close_sd_bulan + ').');
    }

    let retroAuditTag = '';
    if (jenisJurnal !== 'SALDO_AWAL' && !input._skip_retroactive_warning) {
      const todayWibIso = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
      const txMs = new Date(tglTransaksi + 'T00:00:00+07:00').getTime();
      const todayMs = new Date(todayWibIso + 'T00:00:00+07:00').getTime();
      const diffRetroDays = Math.floor((todayMs - txMs) / (1000 * 60 * 60 * 24));
      if (diffRetroDays > 30) {
        retroAuditTag = '[RETROAKTIF ' + diffRetroDays + 'H] ';
        warnings.push(
          'PERINGATAN AUDIT (R3): Tanggal transaksi (' + tglTransaksi + ') mundur ' + diffRetroDays +
          ' hari (> 30 hari dari hari ini). Catatan telah ditandai pada Jejak Audit; pastikan didukung bukti sah.'
        );
      }
    }

    // 2. Anti-duplikasi berbasis client_uuid (penting untuk antrean offline lapangan)
    const existingHeaders = readTableAsObjects_(ss, 'tb_jurnal_header');
    if (clientUuid) {
      const dup = existingHeaders.find(function (h) { return String(h.client_uuid) === clientUuid; });
      if (dup) {
        return { ok: true, duplicate_ignored: true, id_jurnal: dup.id_jurnal, no_bukti: dup.no_bukti };
      }
    }

    // 3. Validasi tiap baris akun terhadap COA & aturan hukum
    const coaMap = getCoaMap_(ss);
    let totalDebit = 0;
    let totalKredit = 0;
    let hasModalDesaKredit = false;
    let hasTanahBangunanDebit = false;
    let hasUtangJangkaPanjangKredit = false;
    const kasLinesIdx = [];
    const nonKasAccounts = [];

    const normalizedLines = lines.map(function (ln, idx) {
      const kodeAkun = String(ln.kode_akun || '').trim();
      const akun = coaMap[kodeAkun];
      if (!akun || String(akun.tipe_baris).toUpperCase() !== 'DETAIL') {
        throw new Error('Baris #' + (idx + 1) + ': Akun "' + kodeAkun + '" tidak ditemukan atau bukan akun Detail Level 4.');
      }
      if (!allowControlAccount && jenisJurnal !== 'SALDO_AWAL' && jenisJurnal !== 'KOREKSI' && getAkunKontrolTerkunci_().includes(kodeAkun)) {
        throw new Error('Akun kontrol ' + kodeAkun + ' (' + akun.nama_akun + ') terkunci dari jurnal manual. Gunakan Modul Pelanggan PAM/WiFi.');
      }

      const dr = roundRupiah_(ln.debit || 0);
      const cr = roundRupiah_(ln.kredit || 0);
      if (dr < 0 || cr < 0) throw new Error('Nominal debit/kredit tidak boleh bernilai negatif.');
      if ((dr === 0 && cr === 0) || (dr > 0 && cr > 0)) {
        throw new Error('Baris #' + (idx + 1) + ': Setiap baris harus memiliki nilai di salah satu sisi (Debit ATAU Kredit saja).');
      }

      // Cek kewajiban buku pembantu pada akun piutang/utang non-pelanggan
      if (jenisJurnal !== 'PENUTUP' && jenisJurnal !== 'KOREKSI' && !allowControlAccount) {
        if ((kodeAkun === COA_KEYS.PIUTANG_USAHA || kodeAkun === COA_KEYS.UTANG_USAHA) && !ln.id_mitra) {
          throw new Error('Akun ' + akun.nama_akun + ' wajib memilih Mitra (Debitur/Kreditur) untuk Buku Pembantu.');
        }
      }

      if (kodeAkun.startsWith(COA_KEYS.PREFIX.MODAL_DESA) && cr > 0) hasModalDesaKredit = true;
      if (getAkunTanahBangunan_().includes(kodeAkun) && dr > 0) hasTanahBangunanDebit = true;
      if (kodeAkun.startsWith(COA_KEYS.PREFIX.UTANG_JPJ) && cr > 0) hasUtangJangkaPanjangKredit = true;

      if (akun.sub_tipe === 'KAS_BANK' || akun.sub_tipe === 'SETARA_KAS') {
        kasLinesIdx.push(idx);
      } else {
        nonKasAccounts.push({ kode_akun: kodeAkun, akun: akun, debit: dr, kredit: cr });
      }

      totalDebit += dr;
      totalKredit += cr;

      return {
        kode_akun: kodeAkun,
        debit: dr,
        kredit: cr,
        kode_arus_kas: ln.kode_arus_kas ? String(ln.kode_arus_kas).trim() : '',
        id_mitra: ln.id_mitra ? String(ln.id_mitra).trim() : '',
        id_item: ln.id_item ? String(ln.id_item).trim() : '',
        id_aset: ln.id_aset ? String(ln.id_aset).trim() : '',
        qty_mutasi: ln.qty_mutasi !== undefined && ln.qty_mutasi !== '' ? toNum_(ln.qty_mutasi) : '',
        catatan_baris: String(ln.catatan_baris || '')
      };
    });

    if (totalDebit <= 0 || totalDebit !== totalKredit) {
      throw new Error('Jurnal TIDAK BALANCE! Total Debit (Rp' + totalDebit + ') != Total Kredit (Rp' + totalKredit + ').');
    }

    // 4. VALIDASI PP 11/2021 PASAL 41 AYAT (2) HURUF b:
    // Blokir keras inbreng Tanah/Bangunan sebagai Penyertaan Modal Desa (3.1.01.xx).
    // (Pembelian dengan kas BUMDesa, modal masyarakat 3.1.02.xx, & hibah 3.4.01.01 tetap DIIZINKAN).
    if (hasModalDesaKredit && hasTanahBangunanDebit) {
      throw new Error(
        'DITOLAK (PP 11/2021 Pasal 41 ayat 2 huruf b): Penyertaan Modal Desa tidak boleh berupa Tanah atau Bangunan. ' +
        'Jika aset Desa dipinjam-pakaikan/disewakan, catat sebagai Aset Ekstrakomptabel di menu Aset Tetap. ' +
        'Jika membeli/membangun memakai uang kas BUMDesa, catat transaksi pembelian dengan akun lawan Kas/Bank.'
      );
    }

    // 5. VALIDASI PP 11/2021 PASAL 48 AYAT (2) UNTUK PINJAMAN JANGKA PANJANG (2.2.xx)
    if (hasUtangJangkaPanjangKredit && jenisJurnal !== 'SALDO_AWAL') {
      const pengurus = readTableAsObjects_(ss, 'tb_pengurus_sdm');
      const direkturAktif = pengurus.find(function (p) {
        return (p.jabatan === 'DIREKTUR_UTAMA' || p.jabatan === 'DIREKTUR') && String(p.status_aktif).toUpperCase() === 'AKTIF';
      });
      if (input.tgl_jatuh_tempo_pinjaman && direkturAktif && direkturAktif.tgl_akhir_jabatan) {
        if (String(input.tgl_jatuh_tempo_pinjaman) > String(direkturAktif.tgl_akhir_jabatan)) {
          throw new Error(
            'DITOLAK (PP 11/2021 Pasal 48 ayat 2 huruf b): Jatuh tempo pinjaman (' + input.tgl_jatuh_tempo_pinjaman +
            ') melebihi sisa masa jabatan Direktur (' + direkturAktif.tgl_akhir_jabatan + ').'
          );
        }
      }
      if (input.id_aset_agunan) {
        const asets = readTableAsObjects_(ss, 'tb_aset_tetap');
        const agunan = asets.find(function (a) { return String(a.id_aset) === String(input.id_aset_agunan); });
        if (agunan && String(agunan.status_kepemilikan) !== 'MILIK_BUMDES') {
          throw new Error('DITOLAK (PP 11/2021 Pasal 52 & PP 16/2026 Pasal 133): Aset Desa (pinjam pakai/sewa) dilarang dijadikan agunan pinjaman.');
        }
      }
      warnings.push('Pastikan pinjaman telah memenuhi syarat laporan keuangan sehat 2 tahun berturut-turut & persetujuan Musdes/Penasihat+Pengawas (PP 11/2021 Pasal 48).');
    }

    // 6. Peringatan komposisi modal Desa >= 51% (PP 11/2021 Pasal 39 ayat 1, kecuali LKD Pasal 73 ayat 4)
    const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
    if (profil.jenis_entitas !== 'BUMDESMA_LKD') {
      const hasModalMasyKredit = normalizedLines.some(function (l) { return l.kode_akun.startsWith('3.1.02.') && l.kredit > 0; });
      if (hasModalMasyKredit) {
        const fin = computeQuickProfileFinanceSummary_(ss);
        const addMasy = normalizedLines.reduce(function (acc, l) { return acc + (l.kode_akun.startsWith('3.1.02.') ? l.kredit : 0); }, 0);
        const addDesa = normalizedLines.reduce(function (acc, l) { return acc + (l.kode_akun.startsWith('3.1.01.') ? l.kredit : 0); }, 0);
        const newDesa = fin.modal_disetor_desa + addDesa;
        const newTotal = fin.total_modal_disetor + addDesa + addMasy;
        if (newTotal > 0 && ((newDesa / newTotal) * 100) < 51) {
          throw new Error(
            'DITOLAK (PP 11/2021 Penjelasan Pasal 39 ayat 1): Penambahan modal masyarakat ini membuat porsi Modal Desa turun menjadi ' +
            ((newDesa / newTotal) * 100).toFixed(2) + '% (wajib minimal 51%).'
          );
        }
      }
    }

    // 7. Pemetaan Laporan Arus Kas (LAK) Otomatis Metode Langsung
    const isInternalCashTransfer = (kasLinesIdx.length > 0 && nonKasAccounts.length === 0);
    if (kasLinesIdx.length > 0 && jenisJurnal !== 'SALDO_AWAL' && jenisJurnal !== 'PENUTUP') {
      kasLinesIdx.forEach(function (idx) {
        const kLine = normalizedLines[idx];
        if (isInternalCashTransfer) {
          kLine.kode_arus_kas = ''; // Mutasi Kas <-> Bank dikecualikan dari LAK
        } else if (!kLine.kode_arus_kas) {
          kLine.kode_arus_kas = inferLakFromCounterparts_(kLine, nonKasAccounts);
        }
      });
    } else {
      // Jurnal non-kas / saldo awal / penutup tidak boleh mengisi kode_arus_kas
      normalizedLines.forEach(function (l) { l.kode_arus_kas = ''; });
    }

    // Shadow-only policy observation. It never changes the existing posting status.
    const postingPolicyShadow = journalPostingPolicyMode_() === 'SHADOW'
      ? evaluateJournalPostingPolicyShadow_(session, input)
      : null;

    // 8. Bangkitkan Nomor Bukti Otomatis: NNN/MM/KODE_UNIT/YYYY
    const noBukti = input.no_bukti || generateNextNoBukti_(existingHeaders, tglTransaksi, kodeUnit);
    const idJurnal = generateId_('JRN');
    const nowStr = nowWibIso_();

    appendObjectRow_(ss, 'tb_jurnal_header', {
      id_jurnal: idJurnal,
      client_uuid: clientUuid,
      no_bukti: noBukti,
      tgl_transaksi: tglTransaksi,
      kode_unit: kodeUnit,
      jenis_jurnal: jenisJurnal,
      ref_id_jurnal_asal: String(input.ref_id_jurnal_asal || ''),
      keterangan_umum: keterangan,
      metode_pengadaan: String(input.metode_pengadaan || ''),
      url_bukti_dukung: String(input.url_bukti_dukung || ''),
      total_debit: totalDebit,
      total_kredit: totalKredit,
      status_posting: statusPosting,
      dibuat_oleh: session.username,
      disetujui_oleh: statusPosting === 'POSTED' ? session.username : '',
      created_at: nowStr,
      posted_at: statusPosting === 'POSTED' ? nowStr : ''
    });

    const detailObjs = normalizedLines.map(function (l, i) {
      return {
        id_detail: idJurnal + '-L' + (i + 1),
        id_jurnal: idJurnal,
        tgl_transaksi: tglTransaksi,
        kode_unit: kodeUnit,
        kode_akun: l.kode_akun,
        debit: l.debit,
        kredit: l.kredit,
        kode_arus_kas: l.kode_arus_kas,
        id_mitra: l.id_mitra,
        id_item: l.id_item,
        id_aset: l.id_aset,
        qty_mutasi: l.qty_mutasi,
        catatan_baris: l.catatan_baris
      };
    });
    appendObjectsBatch_(ss, 'tb_jurnal_detail', detailObjs);

    appendAuditTrail_(ss, session, 'POST_JURNAL_' + jenisJurnal, idJurnal,
      retroAuditTag + noBukti + ' | ' + kodeUnit + ' | Rp' + totalDebit + ' | ' + statusPosting + ' | ' + keterangan);

    return {
      ok: true,
      id_jurnal: idJurnal,
      no_bukti: noBukti,
      total_debit: totalDebit,
      status_posting: statusPosting,
      warnings: warnings
    };
  } finally {
    if (ownLock && lock) lock.releaseLock();
  }
}

function inferLakFromCounterparts_(kasLine, nonKasAccounts) {
  if (!nonKasAccounts || nonKasAccounts.length === 0) return '';
  // Prioritaskan akun lawan utama (nilai terbesar) yang memiliki kategori_lak_default valid
  const sorted = nonKasAccounts.slice().sort(function (a, b) {
    return Math.max(b.debit, b.kredit) - Math.max(a.debit, a.kredit);
  });
  for (let i = 0; i < sorted.length; i++) {
    const def = String(sorted[i].akun.kategori_lak_default || '');
    if (def && def !== 'NONE' && def !== 'NON_KAS' && def !== 'INTERNAL_KAS_BANK') {
      // Sesuaikan arah masuk/keluar untuk pos investasi & utang jangka panjang
      const isCashIn = kasLine.debit > 0;
      if (def === 'INV_ASET_TETAP') return isCashIn ? 'INV_MASUK_JUAL_ASET' : 'INV_KELUAR_BELI_ASET';
      if (def === 'INV_INVESTASI') return isCashIn ? 'INV_MASUK_JUAL_INV' : 'INV_KELUAR_BELI_INV';
      if (def === 'DAN_UTANG_JK_PANJANG') return isCashIn ? 'DAN_MASUK_UTANG_JK_PANJANG' : 'DAN_KELUAR_BAYAR_UTANG_JK_PANJANG';
      return def;
    }
  }
  return kasLine.debit > 0 ? 'OP_MASUK_PELANGGAN' : 'OP_KELUAR_BEBAN_LAIN';
}

function generateNextNoBukti_(existingHeaders, tglIso, kodeUnit) {
  const yyyy = tglIso.substring(0, 4);
  const mm = tglIso.substring(5, 7);
  const suffix = '/' + mm + '/' + kodeUnit + '/' + yyyy;
  let maxSeq = 0;
  existingHeaders.forEach(function (h) {
    const nb = String(h.no_bukti || '');
    if (nb.endsWith(suffix)) {
      const seq = parseInt(nb.split('/')[0], 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  const nextSeq = ('000' + (maxSeq + 1)).slice(-3);
  return nextSeq + suffix;
}

/**
 * ============================================================================
 * 2. WIZARD SALDO AWAL, JURNAL UMUM, & KOREKSI / PEMBALIK (NO HARD DELETE)
 * ============================================================================
 */

function submitWizardSaldoAwal(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const policy = getActivePolicy_(ss, session);
  const tglAwal = String(payload.tgl_saldo_awal || policy.tgl_mulai_buku);
  const kodeUnit = String(payload.kode_unit || 'PST').toUpperCase();
  const entries = Array.isArray(payload.entries) ? payload.entries : [];

  if (entries.length === 0) throw new Error('Daftar akun saldo awal tidak boleh kosong.');

  let sumDr = 0, sumCr = 0;
  const lines = entries.map(function (e) {
    const dr = roundRupiah_(e.debit || 0);
    const cr = roundRupiah_(e.kredit || 0);
    sumDr += dr;
    sumCr += cr;
    return {
      kode_akun: e.kode_akun,
      debit: dr,
      kredit: cr,
      id_mitra: e.id_mitra || '',
      id_item: e.id_item || '',
      id_aset: e.id_aset || '',
      qty_mutasi: e.qty_mutasi || '',
      catatan_baris: 'Saldo Awal ' + policy.tahun_buku
    };
  });

  // Jika ada selisih historis pada Wizard 4 Langkah, tutup otomatis ke 3.3.01.01 Saldo Laba Tidak Dicadangkan
  const diff = sumDr - sumCr;
  if (diff !== 0 && payload.auto_balance_ke_saldo_laba) {
    lines.push({
      kode_akun: COA_KEYS.SALDO_LABA_TIDAK_DICADANGKAN,
      debit: diff < 0 ? Math.abs(diff) : 0,
      kredit: diff > 0 ? diff : 0,
      catatan_baris: 'Penyeimbang historis Saldo Awal (otomatis)'
    });
  }

  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'OPENING_BALANCE' },
    tgl_transaksi: tglAwal,
    kode_unit: kodeUnit,
    jenis_jurnal: 'SALDO_AWAL',
    keterangan_umum: 'Saldo Awal Tahun Buku ' + policy.tahun_buku,
    url_bukti_dukung: payload.url_bukti_dukung || '',
    status_posting: getEffectiveRoleForSession_(session) === 'DIREKTUR' ? 'POSTED' : 'PENDING_APPROVAL',
    _internal_allow_control_account: true,
    lines: lines
  });
}

function submitJurnalUmum(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'GENERAL_JOURNAL' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'UMUM',
    keterangan_umum: payload.keterangan_umum,
    metode_pengadaan: payload.metode_pengadaan || '',
    url_bukti_dukung: payload.url_bukti_dukung || '',
    tgl_jatuh_tempo_pinjaman: payload.tgl_jatuh_tempo_pinjaman || '',
    id_aset_agunan: payload.id_aset_agunan || '',
    lines: payload.lines
  });
}

/**
 * Prinsip No Hard Delete: Kesalahan jurnal hanya boleh diperbaiki via Jurnal Pembalik/Koreksi.
 * Wajib persetujuan Direktur (Maker-Checker berbasis risiko).
 */
function createJurnalKoreksi(token, idJurnalAsal, alasanKoreksi, tglKoreksiOpt) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  if (!String(alasanKoreksi || '').trim()) {
    throw new Error('Alasan koreksi/pembalikan jurnal wajib diisi untuk jejak audit.');
  }

  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const asal = headers.find(function (h) { return String(h.id_jurnal) === String(idJurnalAsal); });
  if (!asal) throw new Error('Jurnal asal tidak ditemukan.');
  if (String(asal.status_posting).toUpperCase() !== 'POSTED') {
    throw new Error('Hanya jurnal berstatus POSTED yang dapat dibuatkan jurnal pembalik.');
  }

  const alreadyReversed = headers.some(function (h) {
    return String(h.jenis_jurnal).toUpperCase() === 'KOREKSI' && String(h.ref_id_jurnal_asal) === String(idJurnalAsal);
  });
  if (alreadyReversed) {
    throw new Error('Jurnal ' + asal.no_bukti + ' sudah pernah dibuatkan jurnal pembalik/koreksi sebelumnya.');
  }

  const allDetails = readTableAsObjects_(ss, 'tb_jurnal_detail');
  const asalLines = allDetails.filter(function (d) { return String(d.id_jurnal) === String(idJurnalAsal); });
  const reversedLines = asalLines.map(function (l) {
    return {
      kode_akun: l.kode_akun,
      debit: toNum_(l.kredit),
      kredit: toNum_(l.debit),
      kode_arus_kas: l.kode_arus_kas || '',
      id_mitra: l.id_mitra || '',
      id_item: l.id_item || '',
      id_aset: l.id_aset || '',
      qty_mutasi: l.qty_mutasi ? -toNum_(l.qty_mutasi) : '',
      catatan_baris: 'Pembalik ' + asal.no_bukti
    };
  });

  const policy = getActivePolicy_(ss, session);
  let tglEfektif = String(tglKoreksiOpt || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tglEfektif)) {
    const todayWib = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
    if (policy.tgl_mulai_buku && policy.tgl_akhir_buku) {
      if (todayWib < String(policy.tgl_mulai_buku)) tglEfektif = String(policy.tgl_mulai_buku);
      else if (todayWib > String(policy.tgl_akhir_buku)) tglEfektif = String(policy.tgl_akhir_buku);
      else tglEfektif = todayWib;
    } else {
      tglEfektif = todayWib;
    }
  }

  const asalTgl = String(asal.tgl_transaksi || '');
  const crossPeriodNote = (asalTgl && asalTgl.substring(0, 7) !== tglEfektif.substring(0, 7))
    ? (' [Pisah Batas: asal ' + asalTgl + ' -> koreksi ' + tglEfektif + ']')
    : '';

  const status = getEffectiveRoleForSession_(session) === 'DIREKTUR' ? 'POSTED' : 'PENDING_APPROVAL';
  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'JOURNAL_CORRECTION' },
    tgl_transaksi: tglEfektif,
    kode_unit: asal.kode_unit,
    jenis_jurnal: 'KOREKSI',
    ref_id_jurnal_asal: asal.id_jurnal,
    keterangan_umum: 'KOREKSI/PEMBALIK [' + asal.no_bukti + ']: ' + alasanKoreksi + crossPeriodNote,
    status_posting: status,
    _internal_allow_control_account: true,
    lines: reversedLines
  });
}

function ensureJournalApprovalLogSheet_(ss) {
  const name = 'tb_jurnal_approval_log';
  let sh = ss.getSheetByName(name);
  const headers = ['id_log', 'id_jurnal', 'aksi', 'status_sebelum', 'status_sesudah', 'alasan', 'aktor_user_id', 'aktor_username', 'aktor_role', 'waktu_wib'];
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  } else {
    const current = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String) : [];
    if (current.join('|') !== headers.join('|')) throw new Error('Skema tb_jurnal_approval_log tidak sesuai. Periksa struktur sheet sebelum melanjutkan.');
  }
  return sh;
}

function decidePendingJournal_(token, idJurnal, decision, reason) {
  const session = requireAuth_(token, journalDecisionBaseRoles_());
  const action = String(decision || '').toUpperCase();
  const targetStatus = action === 'APPROVE' ? 'POSTED' : (action === 'REJECT' ? 'REJECTED' : (action === 'RETURN' ? 'RETURNED' : ''));
  if (!targetStatus) throw new Error('Keputusan persetujuan tidak dikenal.');
  const note = String(reason || '').trim();
  if (action !== 'APPROVE' && note.length < 5) throw new Error('Alasan penolakan atau pengembalian wajib diisi (minimal 5 karakter).');
  if (note.length > 1000) throw new Error('Alasan maksimal 1.000 karakter.');
  const ss = getTenantDb_(session);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const row = readTableAsObjects_(ss, 'tb_jurnal_header').find(function (r) {
      return String(r.id_jurnal) === String(idJurnal);
    });
    if (!row) throw new Error('Jurnal tidak ditemukan pada BUMDesa aktif.');
    if (String(row.status_posting || '').toUpperCase() !== 'PENDING_APPROVAL') {
      throw new Error('Keputusan ditolak: jurnal sudah tidak berstatus PENDING_APPROVAL. Muat ulang riwayat jurnal.');
    }

    const log = ensureJournalApprovalLogSheet_(ss);
    const now = nowWibIso_();
    const patch = { status_posting: targetStatus };
    if (action === 'APPROVE') {
      patch.disetujui_oleh = session.username;
      patch.posted_at = now;
    }
    if (!updateRowByKey_(ss, 'tb_jurnal_header', 'id_jurnal', idJurnal, patch)) {
      throw new Error('Jurnal gagal diperbarui.');
    }

    log.appendRow(sanitizeRowForSheet_([
      'JAL-' + Utilities.getUuid().replace(/-/g, '').toUpperCase(),
      String(idJurnal), action, 'PENDING_APPROVAL', targetStatus, note,
      session.user_id, session.username, session.role === 'BPKP_DEV' ? 'BPKP_DEV/' + session.effective_role : session.role, now
    ]));
    appendAuditTrail_(ss, session, action + '_JURNAL', idJurnal,
      (action === 'APPROVE' ? 'Disetujui dan diposting. ' : (action === 'REJECT' ? 'Ditolak. ' : 'Dikembalikan kepada pengaju. ')) + note);
    return { ok: true, id_jurnal: idJurnal, status_posting: targetStatus, waktu_wib: now };
  } finally {
    lock.releaseLock();
  }
}

function approvePendingJournal(token, idJurnal) {
  return decidePendingJournal_(token, idJurnal, 'APPROVE', '');
}

function rejectPendingJournal(token, idJurnal, alasan) {
  return decidePendingJournal_(token, idJurnal, 'REJECT', alasan);
}

function returnPendingJournal(token, idJurnal, alasan) {
  return decidePendingJournal_(token, idJurnal, 'RETURN', alasan);
}

/**
 * ============================================================================
 * 3. FORM BAHASA AWAM RAMAH USER DESA (KAS, BEBAN/DEFERRAL, UTANG, RK, AGEN)
 * ============================================================================
 */

function submitPenerimaanKas(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit || 'PST');
  const nominal = roundRupiah_(payload.nominal);
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);
  const akunLawan = String(payload.kode_akun_sumber || COA_KEYS.PEND_JASA_LAIN);
  const isPrepaid = !!payload.is_diterima_dimuka && toNum_(payload.jumlah_bulan_manfaat) > 1;

  // Peringatan kepatuhan PP 11/2021 Pasal 43 ayat (2) jika Modal Desa diterima tunai
  const extraWarnings = [];
  if (akunLawan.startsWith(COA_KEYS.PREFIX.MODAL_DESA) && akunKas === COA_KEYS.KAS_TUNAI) {
    extraWarnings.push('PERHATIAN (PP 11/2021 Pasal 43 ayat 2): Penyertaan modal Desa berbentuk uang seharusnya disalurkan langsung ke rekening bank BUMDesa.');
  }

  const kreditAkun = isPrepaid ? COA_KEYS.PENDAPATAN_DIMUKA : akunLawan;
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'CASH_RECEIPT' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'UMUM',
    keterangan_umum: payload.keterangan_umum,
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunKas, debit: nominal, kredit: 0 },
      { kode_akun: kreditAkun, debit: 0, kredit: nominal, id_mitra: payload.id_mitra || '' }
    ]
  });

  // Jika Pendapatan Diterima di Muka (> 1 bulan), daftarkan otomatis ke tb_jadwal_deferral
  if (res.ok && !res.duplicate_ignored && isPrepaid) {
    const jmlBulan = parseInt(payload.jumlah_bulan_manfaat, 10);
    appendObjectRow_(ss, 'tb_jadwal_deferral', {
      id_deferral: generateId_('DFR'),
      jenis_deferral: 'PENDAPATAN_DIMUKA',
      id_jurnal_awal: res.id_jurnal,
      kode_unit: payload.kode_unit || 'PST',
      uraian: payload.keterangan_umum,
      kode_akun_neraca: COA_KEYS.PENDAPATAN_DIMUKA,
      kode_akun_lr: akunLawan,
      tgl_mulai_manfaat: payload.tgl_mulai_manfaat || payload.tgl_transaksi,
      jumlah_bulan: jmlBulan,
      nilai_total: nominal,
      nilai_per_bulan: roundRupiah_(nominal / jmlBulan),
      bulan_sudah_diakui: 0,
      sisa_belum_diakui: nominal,
      periode_terakhir_diakui: '',
      status_deferral: 'AKTIF'
    });
  }

  res.warnings = (res.warnings || []).concat(extraWarnings);
  return res;
}

function submitPengeluaranBeban(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit || 'PST');
  const nominal = roundRupiah_(payload.nominal);
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);
  const akunBeban = String(payload.kode_akun_beban || COA_KEYS.BEBAN_OP_LAIN);
  const isPrepaid = !!payload.is_dibayar_dimuka && toNum_(payload.jumlah_bulan_manfaat) > 1;
  const akunNeracaPrepaid = String(payload.kode_akun_prepaid || COA_KEYS.SEWA_DIBAYAR_DIMUKA);

  const debitAkun = isPrepaid ? akunNeracaPrepaid : akunBeban;
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'OPERATING_EXPENSE' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'UMUM',
    keterangan_umum: payload.keterangan_umum,
    metode_pengadaan: payload.metode_pengadaan || '',
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: debitAkun, debit: nominal, kredit: 0 },
      { kode_akun: akunKas, debit: 0, kredit: nominal }
    ]
  });

  if (res.ok && !res.duplicate_ignored && isPrepaid) {
    const jmlBulan = parseInt(payload.jumlah_bulan_manfaat, 10);
    appendObjectRow_(ss, 'tb_jadwal_deferral', {
      id_deferral: generateId_('DFR'),
      jenis_deferral: akunNeracaPrepaid.startsWith(COA_KEYS.PREFIX.INTANGIBLE) ? 'AMORTISASI_INTANGIBLE' : 'BEBAN_DIMUKA',
      id_jurnal_awal: res.id_jurnal,
      kode_unit: payload.kode_unit || 'PST',
      uraian: payload.keterangan_umum,
      kode_akun_neraca: akunNeracaPrepaid.startsWith(COA_KEYS.PREFIX.INTANGIBLE) ? COA_KEYS.AKUM_INTANGIBLE : akunNeracaPrepaid,
      kode_akun_lr: akunBeban,
      tgl_mulai_manfaat: payload.tgl_mulai_manfaat || payload.tgl_transaksi,
      jumlah_bulan: jmlBulan,
      nilai_total: nominal,
      nilai_per_bulan: roundRupiah_(nominal / jmlBulan),
      bulan_sudah_diakui: 0,
      sisa_belum_diakui: nominal,
      periode_terakhir_diakui: '',
      status_deferral: 'AKTIF'
    });
  }
  return res;
}

/**
 * Akrual 2 Tahap Anti Double-Counting: (1) Catat Tagihan Belum Dibayar (Utang), (2) Pelunasan 1-Klik
 */
function submitTagihanUtang(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const nominal = roundRupiah_(payload.nominal);
  const akunDebit = String(payload.kode_akun_beban_atau_aset || COA_KEYS.BEBAN_LISTRIK);
  const akunUtang = String(payload.kode_akun_utang || COA_KEYS.UTANG_USAHA);

  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'SUPPLIER_PAYABLE_RECOGNITION' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'AKRUAL_BEBAN',
    keterangan_umum: 'Tagihan/Akrual Utang: ' + payload.keterangan_umum,
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunDebit, debit: nominal, kredit: 0 },
      { kode_akun: akunUtang, debit: 0, kredit: nominal, id_mitra: payload.id_mitra || '' }
    ]
  });
}

function submitPelunasanUtang(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const nominal = roundRupiah_(payload.nominal);
  const akunUtang = String(payload.kode_akun_utang || COA_KEYS.UTANG_USAHA);
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);

  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'SUPPLIER_PAYABLE_SETTLEMENT' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'UMUM',
    ref_id_jurnal_asal: payload.id_jurnal_utang || '',
    keterangan_umum: 'Pelunasan Utang: ' + payload.keterangan_umum,
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunUtang, debit: nominal, kredit: 0, id_mitra: payload.id_mitra || '' },
      { kode_akun: akunKas, debit: 0, kredit: nominal }
    ]
  });
}

function submitPindahKasBank(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit || 'PST');
  const nominal = roundRupiah_(payload.nominal);
  if (payload.kode_akun_dari === payload.kode_akun_ke) {
    throw new Error('Akun Kas/Bank asal dan tujuan tidak boleh sama.');
  }
  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'CASH_BANK_TRANSFER' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'UMUM',
    keterangan_umum: 'Mutasi Kas/Bank: ' + (payload.keterangan_umum || 'Setor/Tarik Tunai'),
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: payload.kode_akun_ke, debit: nominal, kredit: 0 },
      { kode_akun: payload.kode_akun_dari, debit: 0, kredit: nominal }
    ]
  });
}

/**
 * Transfer Internal Pusat <-> Unit (Kepmendesa 136/2022 Bab IV.B.3)
 * 1 tombol otomatis menerbitkan pasangan jurnal serentak agar Eliminasi RK selalu 0.
 */
function submitTransferInternalRK(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const nominal = roundRupiah_(payload.nominal);
  const arah = String(payload.arah || 'UNIT_KE_PUSAT').toUpperCase(); // UNIT_KE_PUSAT | PUSAT_KE_UNIT
  const kodeUnit = String(payload.kode_unit || '').toUpperCase();
  const akunRkUnit = String(payload.kode_akun_rk_unit || COA_KEYS.RK_UNIT_DEFAULT);
  const akunKasPusat = String(payload.kode_akun_kas_pusat || COA_KEYS.KAS_BANK);
  const akunKasUnit = String(payload.kode_akun_kas_unit || COA_KEYS.KAS_TUNAI);

  if (!kodeUnit || kodeUnit === 'PST') throw new Error('Pilih Unit Usaha tujuan/asal selain Kantor Pusat (PST).');
  if (!akunRkUnit.startsWith(COA_KEYS.PREFIX.RK_UNIT)) throw new Error('Akun RK Unit harus berasal dari kelompok 1.1.99.xx.');

  let resUnit, resPusat;
  if (arah === 'UNIT_KE_PUSAT') {
    resUnit = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INTERNAL_RK_TRANSFER' },
      tgl_transaksi: payload.tgl_transaksi,
      kode_unit: kodeUnit,
      jenis_jurnal: 'TRANSFER_RK',
      keterangan_umum: 'Setoran ke Kantor Pusat: ' + (payload.keterangan_umum || ''),
      url_bukti_dukung: payload.url_bukti_dukung || '',
      lines: [
        { kode_akun: COA_KEYS.RK_KANTOR_PUSAT, debit: nominal, kredit: 0 },
        { kode_akun: akunKasUnit, debit: 0, kredit: nominal }
      ]
    });
    resPusat = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INTERNAL_RK_TRANSFER' },
      tgl_transaksi: payload.tgl_transaksi,
      kode_unit: 'PST',
      jenis_jurnal: 'TRANSFER_RK',
      ref_id_jurnal_asal: resUnit.id_jurnal,
      keterangan_umum: 'Penerimaan Setoran dari Unit ' + kodeUnit + ': ' + (payload.keterangan_umum || ''),
      url_bukti_dukung: payload.url_bukti_dukung || '',
      lines: [
        { kode_akun: akunKasPusat, debit: nominal, kredit: 0 },
        { kode_akun: akunRkUnit, debit: 0, kredit: nominal }
      ]
    });
  } else {
    resPusat = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INTERNAL_RK_TRANSFER' },
      tgl_transaksi: payload.tgl_transaksi,
      kode_unit: 'PST',
      jenis_jurnal: 'TRANSFER_RK',
      keterangan_umum: 'Droping Modal Kerja ke Unit ' + kodeUnit + ': ' + (payload.keterangan_umum || ''),
      url_bukti_dukung: payload.url_bukti_dukung || '',
      lines: [
        { kode_akun: akunRkUnit, debit: nominal, kredit: 0 },
        { kode_akun: akunKasPusat, debit: 0, kredit: nominal }
      ]
    });
    resUnit = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INTERNAL_RK_TRANSFER' },
      tgl_transaksi: payload.tgl_transaksi,
      kode_unit: kodeUnit,
      jenis_jurnal: 'TRANSFER_RK',
      ref_id_jurnal_asal: resPusat.id_jurnal,
      keterangan_umum: 'Penerimaan Droping dari Kantor Pusat: ' + (payload.keterangan_umum || ''),
      url_bukti_dukung: payload.url_bukti_dukung || '',
      lines: [
        { kode_akun: akunKasUnit, debit: nominal, kredit: 0 },
        { kode_akun: COA_KEYS.RK_KANTOR_PUSAT, debit: 0, kredit: nominal }
      ]
    });
  }
  return { ok: true, jurnal_pusat: resPusat, jurnal_unit: resUnit };
}

/**
 * Transaksi Jasa Keagenan / Brokering (BRILink, BNI 46, PPOB PLN) — Net Method
 * Memisahkan dana pokok transaksi titipan dari pendapatan fee/komisi murni.
 */
function submitTransaksiKeagenan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit);
  const pokokTransaksi = roundRupiah_(payload.pokok_transaksi);
  const feeAdmin = roundRupiah_(payload.fee_admin);
  const totalDiterima = pokokTransaksi + feeAdmin;
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);
  const akunFee = String(payload.kode_akun_fee || COA_KEYS.PEND_JASA_LISTRIK);
  const sumberDanaAgen = String(payload.sumber_dana_agen || 'DEPOSIT_AGEN'); // DEPOSIT_AGEN (1.1.98.01) | TITIPAN_AGEN (2.1.05.06)
  const akunPokok = sumberDanaAgen === 'TITIPAN_AGEN' ? COA_KEYS.TITIPAN_AGEN : COA_KEYS.DEPOSIT_AGEN;

  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'AGENCY_TRANSACTION' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: payload.kode_unit,
    jenis_jurnal: 'UMUM',
    keterangan_umum: 'Jasa Agen (' + (payload.keterangan_umum || 'PPOB/Transfer') + ') | Pokok Rp' + pokokTransaksi + ' + Fee Rp' + feeAdmin,
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunKas, debit: totalDiterima, kredit: 0 },
      { kode_akun: akunPokok, debit: 0, kredit: pokokTransaksi, catatan_baris: 'Pengembalian deposit/titipan transaksi agen' },
      { kode_akun: akunFee, debit: 0, kredit: feeAdmin, catatan_baris: 'Pendapatan fee/komisi neto agen' }
    ]
  });
}

/**
 * ============================================================================
 * 4. USAHA DAGANG (PEMBELIAN + KAPITALISASI ONGKIR, PENJUALAN PERPETUAL, RETUR)
 * ============================================================================
 */

function saveItemPersediaan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit);
  const jenis = String(payload.jenis_item || 'BARANG_DAGANG').toUpperCase();
  if (!['BARANG_DAGANG', 'BAHAN_BAKU', 'BARANG_JADI'].includes(jenis)) {
    throw new Error('Jenis item harus BARANG_DAGANG, BAHAN_BAKU, atau BARANG_JADI.');
  }

  const record = {
    id_item: payload.id_item || generateId_('ITM'),
    kode_unit: String(payload.kode_unit || '').toUpperCase(),
    nama_item: String(payload.nama_item || '').trim(),
    jenis_item: jenis,
    satuan: String(payload.satuan || 'Unit').trim(),
    stok_akhir: toNum_(payload.stok_akhir || 0),
    hpp_rata_rata: toNum_(payload.hpp_rata_rata || 0),
    harga_jual_default: roundRupiah_(payload.harga_jual_default || 0),
    stok_minimum: toNum_(payload.stok_minimum || 0),
    status_aktif: String(payload.status_aktif || 'AKTIF').toUpperCase(),
    updated_at: nowWibIso_()
  };
  if (!record.nama_item) throw new Error('Nama barang wajib diisi.');
  const updated = payload.id_item ? updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', payload.id_item, record) : false;
  if (!updated) appendObjectRow_(ss, 'tb_item_persediaan', record);
  return { ok: true, id_item: record.id_item };
}

function submitPembelianStok(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit);

  const items = readTableAsObjects_(ss, 'tb_item_persediaan');
  const item = items.find(function (x) { return String(x.id_item) === String(payload.id_item); });
  if (!item) throw new Error('Item persediaan tidak ditemukan.');

  const qtyBeli = toNum_(payload.qty_beli);
  const hargaBeliTotal = roundRupiah_(payload.harga_beli_total);
  const biayaAngkut = roundRupiah_(payload.biaya_angkut || 0);
  const diskonBeli = roundRupiah_(payload.diskon_pembelian || 0);
  if (qtyBeli <= 0 || hargaBeliTotal <= 0) throw new Error('Kuantitas dan harga beli harus > 0.');

  const totalPerolehan = hargaBeliTotal + biayaAngkut - diskonBeli;
  const hargaSatuanBaru = totalPerolehan / qtyBeli;
  const stokLama = toNum_(item.stok_akhir);
  const hppLama = toNum_(item.hpp_rata_rata);
  const stokBaru = stokLama + qtyBeli;
  const hppAvgBaru = ((stokLama * hppLama) + totalPerolehan) / stokBaru;

  const akunPersediaan = item.jenis_item === 'BAHAN_BAKU' ? COA_KEYS.PERSEDIAAN_BAHAN_BAKU : COA_KEYS.PERSEDIAAN_DAGANG;
  const isKredit = String(payload.metode_bayar || 'TUNAI').toUpperCase() === 'KREDIT';
  const akunLawan = isKredit ? COA_KEYS.UTANG_USAHA : String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);

  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INVENTORY_PURCHASE' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: item.kode_unit,
    jenis_jurnal: 'PEMBELIAN',
    keterangan_umum: 'Beli ' + item.nama_item + ' (' + qtyBeli + ' ' + item.satuan + ')' + (biayaAngkut > 0 ? ' + Ongkir Rp' + biayaAngkut : ''),
    metode_pengadaan: payload.metode_pengadaan || '',
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: akunPersediaan, debit: totalPerolehan, kredit: 0, id_item: item.id_item, qty_mutasi: qtyBeli },
      { kode_akun: akunLawan, debit: 0, kredit: totalPerolehan, id_mitra: payload.id_mitra || '' }
    ]
  });

  if (res.ok && !res.duplicate_ignored) {
    updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', item.id_item, {
      stok_akhir: stokBaru,
      hpp_rata_rata: Number(hppAvgBaru.toFixed(2)),
      updated_at: nowWibIso_()
    });
    appendObjectRow_(ss, 'tb_mutasi_persediaan', {
      id_mutasi: generateId_('MTS'),
      id_jurnal: res.id_jurnal,
      tgl_mutasi: payload.tgl_transaksi,
      kode_unit: item.kode_unit,
      id_item: item.id_item,
      tipe_mutasi: 'BELI',
      qty_masuk: qtyBeli,
      qty_keluar: 0,
      harga_satuan_pokok: Number(hargaSatuanBaru.toFixed(2)),
      total_nilai: totalPerolehan,
      saldo_qty_setelah: stokBaru,
      saldo_nilai_setelah: roundRupiah_(stokBaru * hppAvgBaru)
    });
  }
  res.hpp_rata_rata_baru = Number(hppAvgBaru.toFixed(2));
  res.stok_akhir_baru = stokBaru;
  return res;
}

function submitPenjualanDagang(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit);

  const items = readTableAsObjects_(ss, 'tb_item_persediaan');
  const item = items.find(function (x) { return String(x.id_item) === String(payload.id_item); });
  if (!item) throw new Error('Item persediaan tidak ditemukan.');

  const qtyJual = toNum_(payload.qty_jual);
  const hargaJualSatuan = roundRupiah_(payload.harga_jual_satuan);
  const diskonJual = roundRupiah_(payload.diskon_penjualan || 0);
  const stokLama = toNum_(item.stok_akhir);
  const hppUnit = toNum_(item.hpp_rata_rata);

  if (qtyJual <= 0 || hargaJualSatuan <= 0) throw new Error('Kuantitas dan harga jual harus > 0.');
  if (qtyJual > stokLama) {
    throw new Error('Stok tidak mencukupi! Stok tersedia ' + stokLama + ' ' + item.satuan + ', diminta ' + qtyJual + '.');
  }

  const omzetBruto = roundRupiah_(qtyJual * hargaJualSatuan);
  const omzetNeto = omzetBruto - diskonJual;
  const totalHpp = roundRupiah_(qtyJual * hppUnit);
  const bayarTunai = roundRupiah_(payload.nominal_tunai !== undefined ? payload.nominal_tunai : omzetNeto);
  const sisaPiutang = omzetNeto - bayarTunai;
  if (sisaPiutang < 0) throw new Error('Nominal tunai melebihi total tagihan bersih.');

  const isBarangJadi = item.jenis_item === 'BARANG_JADI';
  const akunPendapatan = String(payload.kode_akun_pendapatan || (isBarangJadi ? COA_KEYS.PEND_BARANG_JADI : COA_KEYS.PEND_DAGANG));
  const akunDiskon = isBarangJadi ? COA_KEYS.DISKON_BARANG_JADI : COA_KEYS.DISKON_DAGANG;
  const akunHpp = isBarangJadi ? COA_KEYS.HPP_BARANG_JADI : COA_KEYS.HPP_DAGANG;
  const akunStok = isBarangJadi ? COA_KEYS.PERSEDIAAN_BARANG_JADI : COA_KEYS.PERSEDIAAN_DAGANG;
  const akunKas = String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);

  const lines = [];
  if (bayarTunai > 0) lines.push({ kode_akun: akunKas, debit: bayarTunai, kredit: 0 });
  if (sisaPiutang > 0) lines.push({ kode_akun: COA_KEYS.PIUTANG_USAHA, debit: sisaPiutang, kredit: 0, id_mitra: payload.id_mitra || '' });
  if (diskonJual > 0) lines.push({ kode_akun: akunDiskon, debit: diskonJual, kredit: 0 });
  lines.push({ kode_akun: akunPendapatan, debit: 0, kredit: omzetBruto });
  if (totalHpp > 0) {
    lines.push({ kode_akun: akunHpp, debit: totalHpp, kredit: 0, id_item: item.id_item, qty_mutasi: qtyJual });
    lines.push({ kode_akun: akunStok, debit: 0, kredit: totalHpp, id_item: item.id_item, qty_mutasi: -qtyJual });
  }

  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'INVENTORY_SALE' },
    client_uuid: payload.client_uuid || '',
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: item.kode_unit,
    jenis_jurnal: 'PENJUALAN',
    keterangan_umum: 'Jual ' + item.nama_item + ' (' + qtyJual + ' ' + item.satuan + ' @Rp' + hargaJualSatuan + ')',
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: lines
  });

  if (res.ok && !res.duplicate_ignored) {
    const stokBaru = stokLama - qtyJual;
    updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', item.id_item, {
      stok_akhir: stokBaru,
      updated_at: nowWibIso_()
    });
    appendObjectRow_(ss, 'tb_mutasi_persediaan', {
      id_mutasi: generateId_('MTS'),
      id_jurnal: res.id_jurnal,
      tgl_mutasi: payload.tgl_transaksi,
      kode_unit: item.kode_unit,
      id_item: item.id_item,
      tipe_mutasi: 'JUAL',
      qty_masuk: 0,
      qty_keluar: qtyJual,
      harga_satuan_pokok: hppUnit,
      total_nilai: totalHpp,
      saldo_qty_setelah: stokBaru,
      saldo_nilai_setelah: roundRupiah_(stokBaru * hppUnit)
    });
  }

  if (omzetNeto < totalHpp) {
    res.warnings = (res.warnings || []).concat(['PERINGATAN MARGIN: Harga jual bersih (Rp' + omzetNeto + ') lebih rendah dari HPP (Rp' + totalHpp + ').']);
  }
  res.total_hpp = totalHpp;
  res.laba_kotor = omzetNeto - totalHpp;
  return res;
}

function submitReturPenjualan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const items = readTableAsObjects_(ss, 'tb_item_persediaan');
  const item = items.find(function (x) { return String(x.id_item) === String(payload.id_item); });
  if (!item) throw new Error('Item persediaan tidak ditemukan.');

  const qtyRetur = toNum_(payload.qty_retur);
  const nilaiRetur = roundRupiah_(payload.nilai_retur);
  const hppUnit = toNum_(item.hpp_rata_rata);
  const totalHppBalik = roundRupiah_(qtyRetur * hppUnit);

  const isBarangJadi = item.jenis_item === 'BARANG_JADI';
  const akunRetur = isBarangJadi ? COA_KEYS.RETUR_BARANG_JADI : COA_KEYS.RETUR_DAGANG;
  const akunHpp = isBarangJadi ? COA_KEYS.HPP_BARANG_JADI : COA_KEYS.HPP_DAGANG;
  const akunStok = isBarangJadi ? COA_KEYS.PERSEDIAAN_BARANG_JADI : COA_KEYS.PERSEDIAAN_DAGANG;
  const akunRefund = payload.kurangi_piutang ? COA_KEYS.PIUTANG_USAHA : String(payload.kode_akun_kas || COA_KEYS.KAS_TUNAI);

  const lines = [
    { kode_akun: akunRetur, debit: nilaiRetur, kredit: 0 },
    { kode_akun: akunRefund, debit: 0, kredit: nilaiRetur, id_mitra: payload.id_mitra || '' }
  ];
  if (totalHppBalik > 0 && payload.barang_layak_jual_kembali !== false) {
    lines.push({ kode_akun: akunStok, debit: totalHppBalik, kredit: 0, id_item: item.id_item, qty_mutasi: qtyRetur });
    lines.push({ kode_akun: akunHpp, debit: 0, kredit: totalHppBalik, id_item: item.id_item, qty_mutasi: -qtyRetur });
  }

  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'SALES_RETURN' },
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: item.kode_unit,
    jenis_jurnal: 'RETUR',
    keterangan_umum: 'Retur Penjualan ' + item.nama_item + ' (' + qtyRetur + ' ' + item.satuan + '): ' + (payload.alasan || ''),
    lines: lines
  });

  if (res.ok && payload.barang_layak_jual_kembali !== false) {
    const stokBaru = toNum_(item.stok_akhir) + qtyRetur;
    updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', item.id_item, { stok_akhir: stokBaru, updated_at: nowWibIso_() });
    appendObjectRow_(ss, 'tb_mutasi_persediaan', {
      id_mutasi: generateId_('MTS'),
      id_jurnal: res.id_jurnal,
      tgl_mutasi: payload.tgl_transaksi,
      kode_unit: item.kode_unit,
      id_item: item.id_item,
      tipe_mutasi: 'RETUR_JUAL',
      qty_masuk: qtyRetur,
      qty_keluar: 0,
      harga_satuan_pokok: hppUnit,
      total_nilai: totalHppBalik,
      saldo_qty_setelah: stokBaru,
      saldo_nilai_setelah: roundRupiah_(stokBaru * hppUnit)
    });
  }
  return res;
}

/**
 * ============================================================================
 * 5. MANUFAKTUR / BUDI DAYA (BAHAN BAKU -> WIP 1.1.05.03 -> BARANG JADI 1.1.05.04)
 * ============================================================================
 */

function createBatchProduksi(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  assertUnitAccess_(session, payload.kode_unit);
  const idBatch = generateId_('BCH');
  appendObjectRow_(ss, 'tb_batch_produksi', {
    id_batch: idBatch,
    kode_unit: String(payload.kode_unit).toUpperCase(),
    nama_batch: String(payload.nama_batch || '').trim(),
    tgl_mulai: payload.tgl_mulai || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    tgl_selesai: '',
    id_item_jadi: String(payload.id_item_jadi || ''),
    qty_hasil_jadi: 0,
    total_bahan_baku: 0,
    total_tkl: 0,
    total_overhead: 0,
    total_biaya_produksi: 0,
    hpp_per_unit: 0,
    status_batch: 'DALAM_PROSES',
    id_jurnal_selesai: '',
    dibuat_oleh: session.username
  });
  return { ok: true, id_batch: idBatch };
}

function addBiayaBatchProduksi(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const batches = readTableAsObjects_(ss, 'tb_batch_produksi');
  const batch = batches.find(function (b) { return String(b.id_batch) === String(payload.id_batch); });
  if (!batch || batch.status_batch !== 'DALAM_PROSES') {
    throw new Error('Batch produksi tidak ditemukan atau sudah selesai.');
  }
  assertUnitAccess_(session, batch.kode_unit);

  const unsur = String(payload.unsur_biaya || 'BAHAN_BAKU').toUpperCase(); // BAHAN_BAKU | TKL | OVERHEAD
  let nilai = roundRupiah_(payload.nominal || 0);
  let akunKredit = String(payload.kode_akun_kredit || COA_KEYS.KAS_TUNAI);
  let idItemBahan = '';
  let qtyPakai = 0;

  if (unsur === 'BAHAN_BAKU') {
    const items = readTableAsObjects_(ss, 'tb_item_persediaan');
    const bahan = items.find(function (x) { return String(x.id_item) === String(payload.id_item_bahan); });
    if (!bahan) throw new Error('Item bahan baku tidak ditemukan.');
    qtyPakai = toNum_(payload.qty_pakai);
    if (qtyPakai <= 0 || qtyPakai > toNum_(bahan.stok_akhir)) {
      throw new Error('Stok bahan baku tidak mencukupi (tersedia ' + bahan.stok_akhir + ').');
    }
    nilai = roundRupiah_(qtyPakai * toNum_(bahan.hpp_rata_rata));
    akunKredit = COA_KEYS.PERSEDIAAN_BAHAN_BAKU;
    idItemBahan = bahan.id_item;

    // Kurangi stok bahan baku
    const stokBaru = toNum_(bahan.stok_akhir) - qtyPakai;
    updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', bahan.id_item, { stok_akhir: stokBaru, updated_at: nowWibIso_() });
  }

  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'PRODUCTION_INPUT' },
    tgl_transaksi: payload.tgl_transaksi,
    kode_unit: batch.kode_unit,
    jenis_jurnal: 'PRODUKSI',
    keterangan_umum: 'Biaya ' + unsur + ' Batch ' + batch.nama_batch + ': ' + (payload.keterangan || ''),
    lines: [
      { kode_akun: COA_KEYS.PERSEDIAAN_WIP, debit: nilai, kredit: 0, catatan_baris: 'WIP ' + batch.id_batch },
      { kode_akun: akunKredit, debit: 0, kredit: nilai, id_item: idItemBahan, qty_mutasi: qtyPakai ? -qtyPakai : '' }
    ]
  });

  if (res.ok) {
    if (unsur === 'BAHAN_BAKU') {
      const bItem = readTableAsObjects_(ss, 'tb_item_persediaan').find(function (x) { return x.id_item === idItemBahan; });
      appendObjectRow_(ss, 'tb_mutasi_persediaan', {
        id_mutasi: generateId_('MTS'),
        id_jurnal: res.id_jurnal,
        tgl_mutasi: payload.tgl_transaksi,
        kode_unit: batch.kode_unit,
        id_item: idItemBahan,
        tipe_mutasi: 'PAKAI_PRODUKSI',
        qty_masuk: 0,
        qty_keluar: qtyPakai,
        harga_satuan_pokok: toNum_(bItem.hpp_rata_rata),
        total_nilai: nilai,
        saldo_qty_setelah: toNum_(bItem.stok_akhir),
        saldo_nilai_setelah: roundRupiah_(toNum_(bItem.stok_akhir) * toNum_(bItem.hpp_rata_rata))
      });
    }

    const tBb = toNum_(batch.total_bahan_baku) + (unsur === 'BAHAN_BAKU' ? nilai : 0);
    const tTkl = toNum_(batch.total_tkl) + (unsur === 'TKL' ? nilai : 0);
    const tOh = toNum_(batch.total_overhead) + (unsur === 'OVERHEAD' ? nilai : 0);
    updateRowByKey_(ss, 'tb_batch_produksi', 'id_batch', batch.id_batch, {
      total_bahan_baku: tBb,
      total_tkl: tTkl,
      total_overhead: tOh,
      total_biaya_produksi: tBb + tTkl + tOh
    });
  }
  return res;
}

function finishBatchProduksi(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const batches = readTableAsObjects_(ss, 'tb_batch_produksi');
  const batch = batches.find(function (b) { return String(b.id_batch) === String(payload.id_batch); });
  if (!batch || batch.status_batch !== 'DALAM_PROSES') throw new Error('Batch tidak ditemukan atau sudah selesai.');
  assertUnitAccess_(session, batch.kode_unit);

  const qtyHasil = toNum_(payload.qty_hasil_jadi);
  const totalBiaya = roundRupiah_(batch.total_biaya_produksi);
  if (qtyHasil <= 0 || totalBiaya <= 0) throw new Error('Kuantitas hasil jadi dan total biaya produksi harus > 0.');

  const idItemJadi = String(payload.id_item_jadi || batch.id_item_jadi);
  const items = readTableAsObjects_(ss, 'tb_item_persediaan');
  const itemJadi = items.find(function (x) { return String(x.id_item) === idItemJadi; });
  if (!itemJadi) throw new Error('Item barang jadi tujuan tidak ditemukan di master persediaan.');

  const hppProduksiUnit = totalBiaya / qtyHasil;
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'PRODUCTION_COMPLETION' },
    tgl_transaksi: payload.tgl_selesai || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    kode_unit: batch.kode_unit,
    jenis_jurnal: 'PRODUKSI',
    keterangan_umum: 'Selesai Produksi/Panen ' + batch.nama_batch + ' (' + qtyHasil + ' ' + itemJadi.satuan + ')',
    lines: [
      { kode_akun: COA_KEYS.PERSEDIAAN_BARANG_JADI, debit: totalBiaya, kredit: 0, id_item: itemJadi.id_item, qty_mutasi: qtyHasil },
      { kode_akun: COA_KEYS.PERSEDIAAN_WIP, debit: 0, kredit: totalBiaya, catatan_baris: 'Transfer WIP -> Barang Jadi ' + batch.id_batch }
    ]
  });

  if (res.ok) {
    const stokLama = toNum_(itemJadi.stok_akhir);
    const hppLama = toNum_(itemJadi.hpp_rata_rata);
    const stokBaru = stokLama + qtyHasil;
    const hppAvgBaru = ((stokLama * hppLama) + totalBiaya) / stokBaru;

    updateRowByKey_(ss, 'tb_item_persediaan', 'id_item', itemJadi.id_item, {
      stok_akhir: stokBaru,
      hpp_rata_rata: Number(hppAvgBaru.toFixed(2)),
      updated_at: nowWibIso_()
    });
    appendObjectRow_(ss, 'tb_mutasi_persediaan', {
      id_mutasi: generateId_('MTS'),
      id_jurnal: res.id_jurnal,
      tgl_mutasi: payload.tgl_selesai || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
      kode_unit: batch.kode_unit,
      id_item: itemJadi.id_item,
      tipe_mutasi: 'HASIL_PRODUKSI',
      qty_masuk: qtyHasil,
      qty_keluar: 0,
      harga_satuan_pokok: Number(hppProduksiUnit.toFixed(2)),
      total_nilai: totalBiaya,
      saldo_qty_setelah: stokBaru,
      saldo_nilai_setelah: roundRupiah_(stokBaru * hppAvgBaru)
    });
    updateRowByKey_(ss, 'tb_batch_produksi', 'id_batch', batch.id_batch, {
      tgl_selesai: payload.tgl_selesai || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
      id_item_jadi: itemJadi.id_item,
      qty_hasil_jadi: qtyHasil,
      hpp_per_unit: Number(hppProduksiUnit.toFixed(2)),
      status_batch: 'SELESAI',
      id_jurnal_selesai: res.id_jurnal
    });
  }
  res.hpp_produksi_per_unit = Number(hppProduksiUnit.toFixed(2));
  return res;
}

/**
 * ============================================================================
 * 6. ASET TETAP, KDP, KAPITALISASI, & MESIN AKRUAL AKHIR PERIODE
 * ============================================================================
 */

function submitPerolehanAsetTetap(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);

  const kategori = String(payload.kategori_aset || 'PERALATAN_MESIN').toUpperCase();
  const statusKepemilikan = String(payload.status_kepemilikan || 'MILIK_BUMDES').toUpperCase();
  const sumberPerolehan = String(payload.sumber_perolehan || 'BELI_KAS_BUMDES').toUpperCase();
  const isKdp = String(payload.status_konstruksi || 'SIAP_PAKAI_AKTIF').toUpperCase() === 'KDP_DALAM_PROSES';
  const hargaPerolehan = roundRupiah_(payload.harga_perolehan || 0);

  // Hitung masa manfaat bulan (Kepmendesa 136/2022 + batas hak lahan jika berdiri di atas TKD)
  const defaultBulanMap = {
    TANAH: 0, BANGUNAN: 240, KENDARAAN: 120, PERALATAN_MESIN: 60, MEBELER: 60
  };
  let masaManfaatBulan = payload.masa_manfaat_bulan !== undefined ? parseInt(payload.masa_manfaat_bulan, 10) : (defaultBulanMap[kategori] || 60);
  if (kategori === 'TANAH') masaManfaatBulan = 0;

  if (kategori === 'BANGUNAN' && payload.status_tanah_berdiri && payload.status_tanah_berdiri !== 'TANAH_MILIK_BUMDES' && payload.tgl_akhir_hak_lahan) {
    const startDt = new Date((payload.tgl_siap_pakai || payload.tgl_perolehan) + 'T00:00:00+07:00');
    const endDt = new Date(payload.tgl_akhir_hak_lahan + 'T00:00:00+07:00');
    const sisaBulanKontrak = Math.max(1, (endDt.getFullYear() - startDt.getFullYear()) * 12 + (endDt.getMonth() - startDt.getMonth()));
    if (sisaBulanKontrak < masaManfaatBulan) {
      masaManfaatBulan = sisaBulanKontrak;
    }
  }

  const akunMap = {
    TANAH: COA_KEYS.ASET_TANAH, KENDARAAN: COA_KEYS.ASET_KENDARAAN, PERALATAN_MESIN: COA_KEYS.ASET_PERALATAN,
    MEBELER: COA_KEYS.ASET_MEBELER, BANGUNAN: isKdp ? COA_KEYS.ASET_KDP : COA_KEYS.ASET_BANGUNAN
  };
  const kodeAkunAset = akunMap[kategori] || COA_KEYS.ASET_TETAP_LAIN;
  const idAset = generateId_('AST');

  // Aset Pinjam Pakai / Sewa Desa dicatat ekstrakomptabel (di luar Neraca, tanpa jurnal aset)
  if (statusKepemilikan !== 'MILIK_BUMDES') {
    appendObjectRow_(ss, 'tb_aset_tetap', {
      id_aset: idAset,
      kode_unit: String(payload.kode_unit || 'PST').toUpperCase(),
      kode_akun_aset: 'EKSTRAKOMPTABEL',
      nama_aset: String(payload.nama_aset || '').trim(),
      kategori_aset: kategori,
      status_kepemilikan: statusKepemilikan,
      sumber_perolehan: 'PINJAM_PAKAI_SEWA_DESA',
      kode_barang_aset_desa: String(payload.kode_barang_aset_desa || ''),
      status_tanah_berdiri: String(payload.status_tanah_berdiri || 'TANAH_KAS_DESA_KSP_SEWA_BGS'),
      tgl_akhir_hak_lahan: String(payload.tgl_akhir_hak_lahan || ''),
      status_konstruksi: 'SIAP_PAKAI_AKTIF',
      dokumen_alas_hak: String(payload.dokumen_alas_hak || ''),
      pemegang_alas_hak: String(payload.pemegang_alas_hak || 'Pemerintah Desa'),
      url_dokumen_alas_hak: String(payload.url_dokumen_alas_hak || ''),
      tgl_perolehan: payload.tgl_perolehan,
      tgl_siap_pakai: payload.tgl_perolehan,
      jumlah_unit: toNum_(payload.jumlah_unit || 1),
      harga_perolehan: hargaPerolehan,
      masa_manfaat_bulan: 0,
      akum_penyusutan: 0,
      nilai_buku_akhir: 0,
      status_aset: 'AKTIF',
      no_sk_hapus_musdes: '',
      updated_at: nowWibIso_()
    });
    appendAuditTrail_(ss, session, 'ASET_EKSTRAKOMPTABEL', idAset, 'Catat inventaris Aset Desa (' + statusKepemilikan + '): ' + payload.nama_aset);
    return { ok: true, id_aset: idAset, ekstrakomptabel: true };
  }

  // Aset MILIK_BUMDES -> Buat jurnal terlebih dahulu (termasuk pengecekan PP 11/2021)
  const akunLawan = String(payload.kode_akun_lawan || COA_KEYS.KAS_BANK);
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'FIXED_ASSET_ACQUISITION' },
    tgl_transaksi: payload.tgl_perolehan,
    kode_unit: payload.kode_unit || 'PST',
    jenis_jurnal: 'PEMBELIAN',
    keterangan_umum: (isKdp ? 'Biaya KDP: ' : 'Perolehan Aset Tetap: ') + payload.nama_aset,
    metode_pengadaan: payload.metode_pengadaan || '',
    url_bukti_dukung: payload.url_bukti_dukung || '',
    lines: [
      { kode_akun: kodeAkunAset, debit: hargaPerolehan, kredit: 0, id_aset: idAset, qty_mutasi: toNum_(payload.jumlah_unit || 1) },
      { kode_akun: akunLawan, debit: 0, kredit: hargaPerolehan, id_mitra: payload.id_mitra || '' }
    ]
  });

  if (res.ok) {
    appendObjectRow_(ss, 'tb_aset_tetap', {
      id_aset: idAset,
      kode_unit: String(payload.kode_unit || 'PST').toUpperCase(),
      kode_akun_aset: kodeAkunAset,
      nama_aset: String(payload.nama_aset || '').trim(),
      kategori_aset: kategori,
      status_kepemilikan: 'MILIK_BUMDES',
      sumber_perolehan: sumberPerolehan,
      kode_barang_aset_desa: '',
      status_tanah_berdiri: String(payload.status_tanah_berdiri || 'TANAH_MILIK_BUMDES'),
      tgl_akhir_hak_lahan: String(payload.tgl_akhir_hak_lahan || ''),
      status_konstruksi: isKdp ? 'KDP_DALAM_PROSES' : 'SIAP_PAKAI_AKTIF',
      dokumen_alas_hak: String(payload.dokumen_alas_hak || ''),
      pemegang_alas_hak: String(payload.pemegang_alas_hak || ''),
      url_dokumen_alas_hak: String(payload.url_dokumen_alas_hak || ''),
      tgl_perolehan: payload.tgl_perolehan,
      tgl_siap_pakai: isKdp ? '' : (payload.tgl_siap_pakai || payload.tgl_perolehan),
      jumlah_unit: toNum_(payload.jumlah_unit || 1),
      harga_perolehan: hargaPerolehan,
      masa_manfaat_bulan: masaManfaatBulan,
      akum_penyusutan: 0,
      nilai_buku_akhir: hargaPerolehan,
      status_aset: 'AKTIF',
      no_sk_hapus_musdes: '',
      updated_at: nowWibIso_()
    });
  }

  // Peringatan kuning jika alas hak tanah/bangunan bukan atas nama BUMDesa
  const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
  if (['TANAH', 'BANGUNAN'].includes(kategori) && payload.pemegang_alas_hak &&
      !String(payload.pemegang_alas_hak).toLowerCase().includes('bum')) {
    res.warnings = (res.warnings || []).concat([
      'PERINGATAN LEGALITAS ASET: Nama pemegang alas hak ("' + payload.pemegang_alas_hak + '") bukan atas nama badan hukum ' + (profil.nama_bumdes || 'BUMDesa') + '.'
    ]);
  }
  res.id_aset = idAset;
  res.masa_manfaat_bulan = masaManfaatBulan;
  return res;
}

function kapitalisasiKdpKeGedung(token, idAsetKdp, tglSiapPakai, noBast) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const asets = readTableAsObjects_(ss, 'tb_aset_tetap');
  const kdp = asets.find(function (a) { return String(a.id_aset) === String(idAsetKdp); });
  if (!kdp || kdp.status_konstruksi !== 'KDP_DALAM_PROSES') {
    throw new Error('Aset KDP tidak ditemukan atau sudah dikapitalisasi.');
  }
  const nilai = roundRupiah_(kdp.harga_perolehan);
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'KDP_CAPITALIZATION' },
    tgl_transaksi: tglSiapPakai,
    kode_unit: kdp.kode_unit,
    jenis_jurnal: 'UMUM',
    keterangan_umum: 'Kapitalisasi KDP ke Gedung & Bangunan: ' + kdp.nama_aset + ' (BAST: ' + (noBast || '-') + ')',
    lines: [
      { kode_akun: COA_KEYS.ASET_BANGUNAN, debit: nilai, kredit: 0, id_aset: kdp.id_aset },
      { kode_akun: COA_KEYS.ASET_KDP, debit: 0, kredit: nilai, id_aset: kdp.id_aset }
    ]
  });

  if (res.ok) {
    updateRowByKey_(ss, 'tb_aset_tetap', 'id_aset', kdp.id_aset, {
      kode_akun_aset: COA_KEYS.ASET_BANGUNAN,
      status_konstruksi: 'SIAP_PAKAI_AKTIF',
      tgl_siap_pakai: tglSiapPakai,
      updated_at: nowWibIso_()
    });
  }
  return res;
}

/**
 * Mesin Penyusutan Bulanan (Kepmendesa 136/2022 Bab II.F.3.g):
 * - Metode Garis Lurus TANPA nilai residu.
 * - Mulai dibebankan pada BULAN BERIKUTNYA sejak tgl_siap_pakai.
 * - Idempotent pada kombinasi (periode_bulan, id_aset).
 */
function runPenyusutanBulanan(token, periodeBulan) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  return runPenyusutanBulananInternal_(ss, session, periodeBulan, { status_posting: 'POSTED' });
}

function runPenyusutanBulananInternal_(ss, session, periodeBulan, opts) {
  if (!/^\d{4}-\d{2}$/.test(String(periodeBulan || ''))) {
    throw new Error('Format periode bulan wajib YYYY-MM (contoh: 2026-11).');
  }
  const statusPosting = (opts && opts.status_posting) || 'POSTED';

  const asets = readTableAsObjects_(ss, 'tb_aset_tetap');
  const logs = readTableAsObjects_(ss, 'tb_log_penyusutan');
  const alreadyDone = {};
  logs.forEach(function (l) {
    alreadyDone[l.periode_bulan + '|' + l.id_aset] = true;
  });

  const pairMap = {
    KENDARAAN: { beban: COA_KEYS.BEBAN_SUSUT_KENDARAAN, akum: COA_KEYS.AKUM_KENDARAAN },
    PERALATAN_MESIN: { beban: COA_KEYS.BEBAN_SUSUT_PERALATAN, akum: COA_KEYS.AKUM_PERALATAN },
    MEBELER: { beban: COA_KEYS.BEBAN_SUSUT_MEBELER, akum: COA_KEYS.AKUM_MEBELER },
    BANGUNAN: { beban: COA_KEYS.BEBAN_SUSUT_BANGUNAN, akum: COA_KEYS.AKUM_BANGUNAN }
  };

  // Kelompokkan penyusutan per kode_unit
  const byUnit = {};
  const newLogs = [];
  const asetPatches = [];

  asets.forEach(function (a) {
    if (String(a.status_kepemilikan) !== 'MILIK_BUMDES') return;
    if (String(a.status_aset) !== 'AKTIF') return;
    if (String(a.status_konstruksi) !== 'SIAP_PAKAI_AKTIF') return;
    if (String(a.kategori_aset) === 'TANAH') return;
    if (alreadyDone[periodeBulan + '|' + a.id_aset]) return;

    const bulanSiap = String(a.tgl_siap_pakai || a.tgl_perolehan).substring(0, 7);
    // Mulai dibebankan pada BULAN BERIKUTNYA dari tanggal perolehan/siap pakai
    if (!bulanSiap || periodeBulan <= bulanSiap) return;

    const harga = toNum_(a.harga_perolehan);
    const akumLama = toNum_(a.akum_penyusutan);
    const sisaNilaiBuku = harga - akumLama;
    const masaBulan = toNum_(a.masa_manfaat_bulan);
    if (sisaNilaiBuku <= 0 || masaBulan <= 0) return;

    const bebanNormal = roundRupiah_(harga / masaBulan);
    const bebanBulanIni = Math.min(bebanNormal, sisaNilaiBuku);
    if (bebanBulanIni <= 0) return;

    const pair = pairMap[a.kategori_aset] || pairMap.PERALATAN_MESIN;
    const u = a.kode_unit || 'PST';
    if (!byUnit[u]) byUnit[u] = {};
    const pKey = pair.beban + '|' + pair.akum;
    byUnit[u][pKey] = (byUnit[u][pKey] || 0) + bebanBulanIni;

    const akumBaru = akumLama + bebanBulanIni;
    const nbBaru = harga - akumBaru;
    asetPatches.push({ id_aset: a.id_aset, akum_penyusutan: akumBaru, nilai_buku_akhir: nbBaru });
    newLogs.push({
      id_log: generateId_('DEP'),
      periode_bulan: periodeBulan,
      id_aset: a.id_aset,
      kode_unit: u,
      id_jurnal: '',
      beban_bulan_ini: bebanBulanIni,
      akumulasi_sd_bulan_ini: akumBaru,
      nilai_buku_akhir: nbBaru,
      created_at: nowWibIso_()
    });
  });

  if (newLogs.length === 0) {
    return { ok: true, aset_disusutkan: 0, message: 'Tidak ada aset yang perlu disusutkan untuk periode ' + periodeBulan + '.' };
  }

  // Tanggal akhir bulan untuk jurnal penyusutan
  const parts = periodeBulan.split('-');
  const lastDay = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10), 0).getDate();
  const tglAkhirBulan = periodeBulan + '-' + ('0' + lastDay).slice(-2);

  const unitJournals = {};
  Object.keys(byUnit).forEach(function (u) {
    const lines = [];
    Object.keys(byUnit[u]).forEach(function (pKey) {
      const p = pKey.split('|');
      const amt = byUnit[u][pKey];
      lines.push({ kode_akun: p[0], debit: amt, kredit: 0 });
      lines.push({ kode_akun: p[1], debit: 0, kredit: amt });
    });
    const r = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'DEPRECIATION_BATCH' },
      tgl_transaksi: tglAkhirBulan,
      kode_unit: u,
      jenis_jurnal: 'PENYUSUTAN',
      status_posting: statusPosting,
      _skip_retroactive_warning: !!(opts && opts._skip_retroactive_warning),
      keterangan_umum: 'Penyusutan Aset Tetap Periode ' + periodeBulan + ' (Garis Lurus Tanpa Nilai Residu)',
      lines: lines
    });
    unitJournals[u] = r.id_jurnal;
  });

  newLogs.forEach(function (lg) { lg.id_jurnal = unitJournals[lg.kode_unit] || ''; });
  appendObjectsBatch_(ss, 'tb_log_penyusutan', newLogs);
  asetPatches.forEach(function (pt) {
    updateRowByKey_(ss, 'tb_aset_tetap', 'id_aset', pt.id_aset, {
      akum_penyusutan: pt.akum_penyusutan,
      nilai_buku_akhir: pt.nilai_buku_akhir,
      updated_at: nowWibIso_()
    });
  });

  return { ok: true, periode_bulan: periodeBulan, aset_disusutkan: newLogs.length, jurnal_per_unit: unitJournals };
}

/**
 * Mesin Amortisasi Bulanan tb_jadwal_deferral (Beban Dimuka, Aset Takberwujud, Pendapatan Dimuka)
 */
function runAmortisasiDeferralBulanan(token, periodeBulan) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  return runAmortisasiDeferralBulananInternal_(ss, session, periodeBulan, { status_posting: 'POSTED' });
}

function runAmortisasiDeferralBulananInternal_(ss, session, periodeBulan, opts) {
  if (!/^\d{4}-\d{2}$/.test(String(periodeBulan || ''))) throw new Error('Format periode bulan wajib YYYY-MM.');
  const statusPosting = (opts && opts.status_posting) || 'POSTED';

  const list = readTableAsObjects_(ss, 'tb_jadwal_deferral');
  const parts = periodeBulan.split('-');
  const lastDay = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10), 0).getDate();
  const tglAkhirBulan = periodeBulan + '-' + ('0' + lastDay).slice(-2);

  let count = 0;
  list.forEach(function (d) {
    if (String(d.status_deferral) !== 'AKTIF') return;
    if (String(d.periode_terakhir_diakui) >= periodeBulan) return;
    if (String(d.tgl_mulai_manfaat).substring(0, 7) > periodeBulan) return;

    const sisa = roundRupiah_(d.sisa_belum_diakui);
    const sudah = parseInt(d.bulan_sudah_diakui, 10) || 0;
    const totalBulan = parseInt(d.jumlah_bulan, 10) || 1;
    if (sisa <= 0) return;

    const isLastMonth = (sudah + 1) >= totalBulan;
    const nominalBulanIni = isLastMonth ? sisa : Math.min(roundRupiah_(d.nilai_per_bulan), sisa);

    let lines = [];
    if (d.jenis_deferral === 'PENDAPATAN_DIMUKA') {
      lines = [
        { kode_akun: d.kode_akun_neraca, debit: nominalBulanIni, kredit: 0 },
        { kode_akun: d.kode_akun_lr, debit: 0, kredit: nominalBulanIni }
      ];
    } else {
      lines = [
        { kode_akun: d.kode_akun_lr, debit: nominalBulanIni, kredit: 0 },
        { kode_akun: d.kode_akun_neraca, debit: 0, kredit: nominalBulanIni }
      ];
    }

    postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'DEFERRAL_AMORTIZATION_BATCH' },
      tgl_transaksi: tglAkhirBulan,
      kode_unit: d.kode_unit || 'PST',
      jenis_jurnal: 'AMORTISASI',
      status_posting: statusPosting,
      _skip_retroactive_warning: !!(opts && opts._skip_retroactive_warning),
      keterangan_umum: 'Amortisasi ' + d.jenis_deferral + ' (' + (sudah + 1) + '/' + totalBulan + '): ' + d.uraian,
      lines: lines
    });

    const sisaBaru = sisa - nominalBulanIni;
    updateRowByKey_(ss, 'tb_jadwal_deferral', 'id_deferral', d.id_deferral, {
      bulan_sudah_diakui: sudah + 1,
      sisa_belum_diakui: sisaBaru,
      periode_terakhir_diakui: periodeBulan,
      status_deferral: sisaBaru <= 0 ? 'SELESAI' : 'AKTIF'
    });
    count++;
  });

  return { ok: true, periode_bulan: periodeBulan, jadwal_diproses: count };
}

/**
 * Helper Bersama Batas Umur Piutang Sesuai Kebijakan Akuntansi
 */
function getPolicyAgingDayBounds_(policy) {
  const sat = String(policy.penyisihan_satuan_periode || 'BULAN').toUpperCase();
  const multDays = sat === 'TAHUN' ? 365 : 30;
  return {
    lancar: (parseInt(policy.penyisihan_lancar_sd_bln, 10) || 2) * multDays,
    kurang_lancar: (parseInt(policy.penyisihan_kl_sd_bln, 10) || 4) * multDays,
    diragukan: (parseInt(policy.penyisihan_diragukan_sd_bln, 10) || 12) * multDays
  };
}

function accumulateBucketByDays_(agingObj, amount, ageDays, bounds) {
  agingObj.total_subledger += amount;
  if (ageDays <= bounds.lancar) agingObj.lancar += amount;
  else if (ageDays <= bounds.kurang_lancar) agingObj.kurang_lancar += amount;
  else if (ageDays <= bounds.diragukan) agingObj.diragukan += amount;
  else agingObj.macet += amount;
}

/**
 * Mesin Penyisihan Piutang Tak Tertagih (Kepmendesa 136/2022 Bab II.D.4: 0.5%, 10%, 50%, 100%)
 */
function computeTagihanAgingByPolicy_(ss, policy, unitCode, asOfIso) {
  const refIso = String(asOfIso || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd')).trim();
  const refDt = new Date(refIso + 'T00:00:00+07:00');
  const bounds = getPolicyAgingDayBounds_(policy);
  const aging = {
    lancar: 0, kurang_lancar: 0, diragukan: 0, macet: 0, total_subledger: 0,
    batas_hari: bounds
  };

  const tags = readTableAsObjects_(ss, 'tb_tagihan_rutin');
  tags.forEach(function (t) {
    if (unitCode && unitCode !== 'ALL' && String(t.kode_unit).toUpperCase() !== unitCode) return;
    const sisa = roundRupiah_(t.sisa_piutang);
    if (sisa <= 0) return;
    const pDate = new Date(String(t.periode_tagih) + '-28T00:00:00+07:00');
    const ageDays = Math.max(0, Math.floor((refDt.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24)));
    accumulateBucketByDays_(aging, sisa, ageDays, bounds);
  });
  return aging;
}

/**
 * Hitung Aging Otomatis Pinjaman LKD (SPP / UEP) berbasis jadwal pokok bulanan vs realisasi bayar (Opsi 4C)
 */
function computeLkdAgingByPolicy_(ss, policy, unitCode, jenisPinjamanOpt, asOfIso) {
  const refIso = String(asOfIso || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd')).trim();
  const refDt = new Date(refIso + 'T00:00:00+07:00');
  const bounds = getPolicyAgingDayBounds_(policy);
  const aging = {
    lancar: 0, kurang_lancar: 0, diragukan: 0, macet: 0, total_subledger: 0,
    batas_hari: bounds
  };

  const jenisTarget = String(jenisPinjamanOpt || '').toUpperCase().trim();
  const loans = readTableAsObjects_(ss, 'tb_pinjaman_lkd');
  loans.forEach(function (p) {
    if (String(p.status_pinjaman || '').toUpperCase() !== 'AKTIF') return;
    if (unitCode && unitCode !== 'ALL' && String(p.kode_unit).toUpperCase() !== unitCode) return;
    if (jenisTarget && String(p.jenis_pinjaman).toUpperCase() !== jenisTarget) return;

    const sisa = roundRupiah_(p.sisa_pokok);
    if (sisa <= 0) return;

    const tglCairStr = String(p.tgl_cair || refIso).substring(0, 10);
    const cairDt = new Date(tglCairStr + 'T00:00:00+07:00');
    const tenor = Math.max(1, parseInt(p.tenor_bulan, 10) || 12);
    const elapsedMonths = Math.max(0, (refDt.getFullYear() - cairDt.getFullYear()) * 12 + (refDt.getMonth() - cairDt.getMonth()));
    const monthsDue = Math.min(elapsedMonths, tenor);

    const pokok = roundRupiah_(p.pokok_pinjaman);
    const paid = roundRupiah_(p.total_pokok_terbayar);
    const expectedDue = roundRupiah_(pokok * (monthsDue / tenor));
    const shortfall = Math.max(0, expectedDue - paid);
    const monthlyPrincipal = pokok > 0 ? (pokok / tenor) : 0;
    const monthsBehind = monthlyPrincipal > 0 ? (shortfall / monthlyPrincipal) : 0;
    const estOverdueDays = Math.round(monthsBehind * 30);
    const ageDays = Math.max(toNum_(p.hari_tunggakan || 0), estOverdueDays);

    accumulateBucketByDays_(aging, sisa, ageDays, bounds);
  });
  return aging;
}

function getSuggestedPenyisihanPiutang(token, kodeUnit, kodeAkunPenyisihan, tglPenilaian) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PENGAWAS', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  return getSuggestedPenyisihanPiutangInternal_(ss, session, kodeUnit, kodeAkunPenyisihan, tglPenilaian);
}

function getSuggestedPenyisihanPiutangInternal_(ss, session, kodeUnit, kodeAkunPenyisihan, tglPenilaian) {
  const policy = getActivePolicy_(ss, session);
  const u = String(kodeUnit || 'PST').toUpperCase().trim();
  const akunPny = String(kodeAkunPenyisihan || COA_KEYS.PENYISIHAN_USAHA).trim();
  const piutangAkun = COA_KEYS.PREFIX.PIUTANG + akunPny.slice(-2);

  // Saldo Piutang Bruto di Buku Besar
  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');
  const postedIds = getPostedJournalIdSet_(ss);
  let glPiutangBruto = 0;
  let glPenyisihanEksisting = 0;
  details.forEach(function (d) {
    if (!postedIds[d.id_jurnal]) return;
    if (u !== 'ALL' && String(d.kode_unit).toUpperCase() !== u) return;
    if (String(d.kode_akun) === piutangAkun) glPiutangBruto += (toNum_(d.debit) - toNum_(d.kredit));
    if (String(d.kode_akun) === akunPny) glPenyisihanEksisting += (toNum_(d.kredit) - toNum_(d.debit));
  });
  glPiutangBruto = roundRupiah_(glPiutangBruto);
  glPenyisihanEksisting = roundRupiah_(glPenyisihanEksisting);

  const isTagihanRutin = (akunPny === COA_KEYS.PENYISIHAN_PAM || akunPny === COA_KEYS.PENYISIHAN_WIFI);
  const isLkdSpp = (akunPny === COA_KEYS.PENYISIHAN_SPP_LKD);
  const isLkdUep = (akunPny === COA_KEYS.PENYISIHAN_UEP_LKD);

  let suggested = { lancar: Math.max(0, glPiutangBruto), kurang_lancar: 0, diragukan: 0, macet: 0 };
  let sourceInfo = 'Saldo Piutang Buku Besar (' + piutangAkun + ')';
  if (isTagihanRutin) {
    const ag = computeTagihanAgingByPolicy_(ss, policy, u, tglPenilaian);
    suggested = { lancar: ag.lancar, kurang_lancar: ag.kurang_lancar, diragukan: ag.diragukan, macet: ag.macet };
    sourceInfo = 'Sub-Ledger Tagihan Rutin (diselaraskan dengan kebijakan umur piutang)';
  } else if (isLkdSpp || isLkdUep) {
    const jenisLkd = isLkdSpp ? 'SPP' : 'UEP';
    const agLkd = computeLkdAgingByPolicy_(ss, policy, u, jenisLkd, tglPenilaian);
    suggested = { lancar: agLkd.lancar, kurang_lancar: agLkd.kurang_lancar, diragukan: agLkd.diragukan, macet: agLkd.macet };
    sourceInfo = 'Sub-Ledger Pinjaman LKD ' + jenisLkd + ' (estimasi jadwal angsuran pokok & tunggakan)';
  }

  return {
    ok: true,
    kode_unit: u,
    akun_piutang: piutangAkun,
    akun_penyisihan: akunPny,
    gl_piutang_bruto: glPiutangBruto,
    gl_penyisihan_eksisting: glPenyisihanEksisting,
    suggested: suggested,
    source_info: sourceInfo,
    tarif: {
      lancar: toNum_(policy.tarif_penyisihan_lancar),
      kurang_lancar: toNum_(policy.tarif_penyisihan_kurang_lancar),
      diragukan: toNum_(policy.tarif_penyisihan_diragukan),
      macet: toNum_(policy.tarif_penyisihan_macet)
    }
  };
}

function runPenyisihanPiutang(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  return runPenyisihanPiutangInternal_(ss, session, payload, { status_posting: 'POSTED' });
}

function runPenyisihanPiutangInternal_(ss, session, payload, opts) {
  const policy = getActivePolicy_(ss, session);
  const statusPosting = (opts && opts.status_posting) || 'POSTED';
  const kodeAkunPenyisihan = String(payload.kode_akun_penyisihan || COA_KEYS.PENYISIHAN_USAHA);
  const kodeUnit = String(payload.kode_unit || 'PST').toUpperCase();
  const piutangAkun = COA_KEYS.PREFIX.PIUTANG + kodeAkunPenyisihan.slice(-2);

  const sLancar = toNum_(payload.saldo_lancar);
  const sKl = toNum_(payload.saldo_kurang_lancar);
  const sDir = toNum_(payload.saldo_diragukan);
  const sMacet = toNum_(payload.saldo_macet);
  const totalInputPiutang = roundRupiah_(sLancar + sKl + sDir + sMacet);

  const targetTotal = roundRupiah_(
    (sLancar * toNum_(policy.tarif_penyisihan_lancar) / 100) +
    (sKl * toNum_(policy.tarif_penyisihan_kurang_lancar) / 100) +
    (sDir * toNum_(policy.tarif_penyisihan_diragukan) / 100) +
    (sMacet * toNum_(policy.tarif_penyisihan_macet) / 100)
  );

  // Hitung saldo piutang bruto & penyisihan eksisting pada unit & akun tersebut
  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');
  const postedIds = getPostedJournalIdSet_(ss);
  let saldoPiutangBruto = 0;
  let saldoEksisting = 0;
  details.forEach(function (d) {
    if (!postedIds[d.id_jurnal] || d.kode_unit !== kodeUnit) return;
    if (d.kode_akun === piutangAkun) saldoPiutangBruto += (toNum_(d.debit) - toNum_(d.kredit));
    if (d.kode_akun === kodeAkunPenyisihan) saldoEksisting += (toNum_(d.kredit) - toNum_(d.debit));
  });

  const warnings = [];
  if (totalInputPiutang > roundRupiah_(saldoPiutangBruto)) {
    warnings.push('Perhatian Audit: Total dasar piutang yang dinilai (Rp' + totalInputPiutang.toLocaleString('id-ID') +
      ') melebihi saldo Buku Besar ' + piutangAkun + ' (Rp' + roundRupiah_(saldoPiutangBruto).toLocaleString('id-ID') + ').');
  }

  const selisih = targetTotal - roundRupiah_(saldoEksisting);
  if (selisih === 0) {
    return { ok: true, selisih: 0, target_penyisihan: targetTotal, selisih_dijurnal: 0, warnings: warnings, message: 'Saldo penyisihan piutang sudah sesuai target (Rp' + targetTotal + ').' };
  }

  const lines = selisih > 0
    ? [
      { kode_akun: COA_KEYS.BEBAN_PENYISIHAN_PIUTANG, debit: selisih, kredit: 0 },
      { kode_akun: kodeAkunPenyisihan, debit: 0, kredit: selisih }
    ]
    : [
      { kode_akun: kodeAkunPenyisihan, debit: Math.abs(selisih), kredit: 0 },
      { kode_akun: COA_KEYS.BEBAN_PENYISIHAN_PIUTANG, debit: 0, kredit: Math.abs(selisih) }
    ];

  const periodTag = opts && opts.period_tag ? (' [' + opts.period_tag + ' | ' + kodeAkunPenyisihan + ']') : '';
  const res = postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'RECEIVABLE_ALLOWANCE' },
    tgl_transaksi: payload.tgl_penilaian,
    kode_unit: kodeUnit,
    jenis_jurnal: 'PENYESUAIAN',
    status_posting: statusPosting,
    _skip_retroactive_warning: !!(opts && opts._skip_retroactive_warning),
    keterangan_umum: 'Penyesuaian Penyisihan Piutang Tak Tertagih' + periodTag + ' (Target Rp' + targetTotal + ', Eksisting Rp' + saldoEksisting + ')',
    lines: lines
  });
  res.target_penyisihan = targetTotal;
  res.selisih_dijurnal = selisih;
  res.warnings = (res.warnings || []).concat(warnings);
  return res;
}

/**
 * Penyesuaian Penyisihan Piutang Otomatis (PAM, WiFi, LKD SPP/UEP, & Piutang Usaha) per Unit Aktif
 */
function runAutoPenyisihanBulananInternal_(ss, session, tglPenilaian, opts) {
  const ymPeriod = String(tglPenilaian).substring(0, 7);
  const units = readTableAsObjects_(ss, 'tb_unit_usaha').filter(function (u) {
    return String(u.status_aktif || '').toUpperCase() === 'AKTIF';
  });
  const pendingHeaders = readTableAsObjects_(ss, 'tb_jurnal_header').filter(function (h) {
    return String(h.status_posting || '').toUpperCase() === 'PENDING_APPROVAL';
  });

  const akunCandidates = [
    COA_KEYS.PENYISIHAN_PAM,
    COA_KEYS.PENYISIHAN_WIFI,
    COA_KEYS.PENYISIHAN_SPP_LKD,
    COA_KEYS.PENYISIHAN_UEP_LKD,
    COA_KEYS.PENYISIHAN_USAHA
  ];

  let processedCount = 0;
  const results = [];
  units.forEach(function (uObj) {
    const uCode = String(uObj.kode_unit || 'PST').toUpperCase();
    akunCandidates.forEach(function (akunPny) {
      // Hindari duplikasi bila sudah ada draf PENDING_APPROVAL untuk periode & akun ini pada unit tsb
      const dupPending = pendingHeaders.some(function (h) {
        return String(h.kode_unit).toUpperCase() === uCode &&
          String(h.keterangan_umum || '').indexOf('[' + ymPeriod + ' | ' + akunPny + ']') !== -1;
      });
      if (dupPending) return;

      const sugRes = getSuggestedPenyisihanPiutangInternal_(ss, session, uCode, akunPny, tglPenilaian);
      const s = sugRes.suggested || {};
      const basisTotal = roundRupiah_(s.lancar + s.kurang_lancar + s.diragukan + s.macet);
      if (basisTotal <= 0 && roundRupiah_(sugRes.gl_penyisihan_eksisting) <= 0) return;

      const r = runPenyisihanPiutangInternal_(ss, session, {
        tgl_penilaian: tglPenilaian,
        kode_unit: uCode,
        kode_akun_penyisihan: akunPny,
        saldo_lancar: s.lancar || 0,
        saldo_kurang_lancar: s.kurang_lancar || 0,
        saldo_diragukan: s.diragukan || 0,
        saldo_macet: s.macet || 0
      }, Object.assign({}, opts, { period_tag: ymPeriod }));

      if (r && r.selisih_dijurnal && r.selisih_dijurnal !== 0) {
        processedCount++;
        results.push({ unit: uCode, akun: akunPny, selisih: r.selisih_dijurnal });
      }
    });
  });

  return { ok: true, periode_bulan: ymPeriod, pos_disesuaikan: processedCount, details: results };
}

/**
 * Orkestrator Paket Penyesuaian Akrual Bulanan (Penyusutan + Deferral + Penyisihan Piutang)
 */
function runMonthlyAccrualForTenantInternal_(ss, sessionOpt, periodeBulan, opts) {
  if (!/^\d{4}-\d{2}$/.test(String(periodeBulan || ''))) {
    throw new Error('Format periode bulan wajib YYYY-MM.');
  }
  const targetYr = parseInt(periodeBulan.substring(0, 4), 10);
  const policies = readTableAsObjects_(ss, 'tb_kebijakan_bumdes');
  const pol = policies.find(function (p) { return parseInt(p.tahun_buku, 10) === targetYr; });
  if (!pol) {
    return { ok: true, skipped: true, reason: 'Kebijakan tahun buku ' + targetYr + ' belum dibuka.' };
  }
  if (String(pol.status_kunci_periode).toUpperCase() === 'TRUE') {
    return { ok: true, skipped: true, reason: 'Tahun buku ' + targetYr + ' sudah dikunci.' };
  }
  if (pol.soft_close_sd_bulan && periodeBulan <= String(pol.soft_close_sd_bulan)) {
    return { ok: true, skipped: true, reason: 'Periode ' + periodeBulan + ' sudah di-soft-close.' };
  }

  const effSession = Object.assign({}, sessionOpt || {
    user_id: 'SYSTEM-CRON',
    username: 'system_cron',
    role: 'DIREKTUR',
    kode_unit_akses: 'ALL'
  }, { selected_tahun_buku: targetYr });

  const parts = periodeBulan.split('-');
  const lastDay = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10), 0).getDate();
  const tglAkhirBulan = periodeBulan + '-' + ('0' + lastDay).slice(-2);

  const runOpts = Object.assign({ status_posting: 'PENDING_APPROVAL', _skip_retroactive_warning: true }, opts || {});
  if (!runOpts.status_posting) runOpts.status_posting = 'PENDING_APPROVAL';
  const depRes = runPenyusutanBulananInternal_(ss, effSession, periodeBulan, runOpts);
  const defRes = runAmortisasiDeferralBulananInternal_(ss, effSession, periodeBulan, runOpts);
  const pnyRes = runAutoPenyisihanBulananInternal_(ss, effSession, tglAkhirBulan, runOpts);

  return {
    ok: true,
    skipped: false,
    periode_bulan: periodeBulan,
    status_posting: runOpts.status_posting,
    penyusutan_count: depRes.aset_disusutkan || 0,
    deferral_count: defRes.jadwal_diproses || 0,
    penyisihan_count: pnyRes.pos_disesuaikan || 0
  };
}

function runBatchPenyesuaianBulan(token, periodeBulan) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const statusMode = getEffectiveRoleForSession_(session) === 'DIREKTUR' ? 'POSTED' : 'PENDING_APPROVAL';
  return runMonthlyAccrualForTenantInternal_(ss, session, periodeBulan, {
    status_posting: statusMode,
    _skip_retroactive_warning: false
  });
}

function submitStokOpnameAtk(token, tglPenyesuaian, kodeUnit, nilaiSisaFisik) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA']);
  const ss = getTenantDb_(session);
  const sisa = roundRupiah_(nilaiSisaFisik);
  if (sisa <= 0) throw new Error('Nilai sisa fisik ATK harus lebih besar dari 0.');
  return postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'STOCKTAKE_ADJUSTMENT' },
    tgl_transaksi: tglPenyesuaian,
    kode_unit: kodeUnit || 'PST',
    jenis_jurnal: 'PENYESUAIAN',
    keterangan_umum: 'Penyesuaian Stok Opname Sisa Fisik ATK Akhir Periode (Kepmendesa 136/2022 Bab IV.C.1)',
    lines: [
      { kode_akun: COA_KEYS.PERLENGKAPAN_ATK, debit: sisa, kredit: 0 },
      { kode_akun: COA_KEYS.BEBAN_ATK, debit: 0, kredit: sisa }
    ]
  });
}

function getPostedJournalIdSet_(ss) {
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const set = {};
  headers.forEach(function (h) {
    if (String(h.status_posting).toUpperCase() === 'POSTED') {
      set[h.id_jurnal] = true;
    }
  });
  return set;
}

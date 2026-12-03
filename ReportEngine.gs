/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : ReportEngine.gs (Buku Besar, Neraca Saldo, 5 Laporan Keuangan
 *           Kepmendesa 136/2022, Eliminasi RK Konsolidasi, LAK Langsung &
 *           Tidak Langsung, Jembatan Laba->Kas, Poster 578/2026, Tutup Buku)
 * ============================================================================
 */

/**
 * ============================================================================
 * 1. BUKU BESAR & NERACA SALDO (PER UNIT ATAU GABUNGAN)
 * ============================================================================
 */

function getTrialBalanceAndLedger(token, filter) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const f = filter || {};
  const kodeUnitFilter = f.kode_unit ? String(f.kode_unit).toUpperCase() : 'ALL';
  const tglMulai = f.tgl_mulai || '1900-01-01';
  const tglAkhir = f.tgl_akhir || '2999-12-31';
  const akunFilter = f.kode_akun ? String(f.kode_akun).trim() : '';
  const effectiveRole = getEffectiveRoleForSession_(session);
  const allowedUnitCodes = effectiveRole === 'PETUGAS_UNIT'
    ? String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
    : null;
  if (effectiveRole === 'PETUGAS_UNIT' && kodeUnitFilter !== 'ALL') assertUnitAccess_(session, kodeUnitFilter);

  const coaMap = getCoaMap_(ss);
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const headerMap = {};
  headers.forEach(function (h) {
    if (String(h.status_posting).toUpperCase() === 'POSTED') {
      headerMap[h.id_jurnal] = h;
    }
  });

  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');
  const tb = {};
  const ledgerRows = [];

  details.forEach(function (d) {
    const h = headerMap[d.id_jurnal];
    if (!h) return;
    if (kodeUnitFilter !== 'ALL' && String(d.kode_unit).toUpperCase() !== kodeUnitFilter) return;
    if (allowedUnitCodes && !allowedUnitCodes.includes('ALL') && !allowedUnitCodes.includes(String(d.kode_unit).toUpperCase())) return;
    if (String(d.tgl_transaksi) < tglMulai || String(d.tgl_transaksi) > tglAkhir) return;

    const code = String(d.kode_akun);
    const akun = coaMap[code] || { nama_akun: code, saldo_normal: 'D', golongan: '' };
    const dr = roundRupiah_(d.debit);
    const cr = roundRupiah_(d.kredit);

    if (!tb[code]) {
      tb[code] = {
        kode_akun: code,
        nama_akun: akun.nama_akun,
        golongan: akun.golongan,
        saldo_normal: akun.saldo_normal,
        total_debit: 0,
        total_kredit: 0,
        saldo_akhir: 0
      };
    }
    tb[code].total_debit += dr;
    tb[code].total_kredit += cr;

    if (akunFilter && code === akunFilter) {
      ledgerRows.push({
        tgl_transaksi: d.tgl_transaksi,
        no_bukti: h.no_bukti,
        kode_unit: d.kode_unit,
        keterangan: h.keterangan_umum + (d.catatan_baris ? ' — ' + d.catatan_baris : ''),
        debit: dr,
        kredit: cr,
        url_bukti_dukung: h.url_bukti_dukung || ''
      });
    }
  });

  let sumDr = 0, sumCr = 0;
  const trialBalance = Object.keys(tb).sort().map(function (c) {
    const item = tb[c];
    item.saldo_akhir = item.saldo_normal === 'K'
      ? (item.total_kredit - item.total_debit)
      : (item.total_debit - item.total_kredit);
    sumDr += item.total_debit;
    sumCr += item.total_kredit;
    return item;
  });

  // Running balance untuk Buku Besar
  if (akunFilter && ledgerRows.length > 0) {
    ledgerRows.sort(function (a, b) { return String(a.tgl_transaksi).localeCompare(String(b.tgl_transaksi)); });
    const sn = (coaMap[akunFilter] && coaMap[akunFilter].saldo_normal) || 'D';
    let running = 0;
    ledgerRows.forEach(function (r) {
      running += (sn === 'K' ? (r.kredit - r.debit) : (r.debit - r.kredit));
      r.saldo_berjalan = running;
    });
  }

  return {
    ok: true,
    filter: { kode_unit: kodeUnitFilter, tgl_mulai: tglMulai, tgl_akhir: tglAkhir },
    total_debit: sumDr,
    total_kredit: sumCr,
    is_balanced: sumDr === sumCr,
    trial_balance: trialBalance,
    ledger: ledgerRows
  };
}

/**
 * ============================================================================
 * 2. 5 LAPORAN KEUANGAN LENGKAP KEPMENDESA PDTT 136/2022 + KONSOLIDASI RK
 *    (Mencegah Double Deduction Bagi Hasil antara Laba Rugi dan LPE)
 * ============================================================================
 */

function sumBalDrMinusCr_(balObj, prefixList) {
  const src = balObj || {};
  let tot = 0;
  Object.keys(src).forEach(function (c) {
    if (prefixList.some(function (p) { return c.startsWith(p); })) tot += src[c];
  });
  return roundRupiah_(tot);
}

function sumBalCrMinusDr_(balObj, prefixList) {
  return -sumBalDrMinusCr_(balObj, prefixList);
}

function aggregateReportBalances_(details, headerMap, kodeUnitFilter, tglMulai, tglAkhir) {
  const isGabungan = (kodeUnitFilter === 'ALL');
  const bal = {};
  const balAwal = {};
  const lakDirect = {};
  let kasAwal = 0;
  let rkUnitTotal = 0;
  let rkPusatTotal = 0;

  details.forEach(function (d) {
    const h = headerMap[d.id_jurnal];
    if (!h) return;
    if (!isGabungan && String(d.kode_unit) !== kodeUnitFilter) return;
    if (String(d.tgl_transaksi) > tglAkhir) return;

    const code = String(d.kode_akun);
    const dr = roundRupiah_(d.debit);
    const cr = roundRupiah_(d.kredit);
    const isSaldoAwal = String(h.jenis_jurnal).toUpperCase() === 'SALDO_AWAL' || String(d.tgl_transaksi) < tglMulai;
    const isPenutup = String(h.jenis_jurnal).toUpperCase() === 'PENUTUP';

    if (code.startsWith(COA_KEYS.PREFIX.RK_UNIT)) rkUnitTotal += (dr - cr);
    if (code.startsWith(COA_KEYS.PREFIX.RK_PUSAT)) rkPusatTotal += (cr - dr);

    const isNominalOrDrawing = ['4', '5', '6', '7'].includes(code[0]) || code.startsWith(COA_KEYS.PREFIX.BAGI_HASIL_ALL);
    if (isNominalOrDrawing) {
      if (!isPenutup && String(d.tgl_transaksi) >= tglMulai && String(d.tgl_transaksi) <= tglAkhir) {
        bal[code] = (bal[code] || 0) + (dr - cr);
      }
    } else {
      bal[code] = (bal[code] || 0) + (dr - cr);
      if (isSaldoAwal) {
        balAwal[code] = (balAwal[code] || 0) + (dr - cr);
        if (code.startsWith(COA_KEYS.PREFIX.KAS) || code.startsWith(COA_KEYS.PREFIX.SETARA_KAS)) {
          kasAwal += (dr - cr);
        }
      }
    }

    if (!isSaldoAwal && !isPenutup && String(d.tgl_transaksi) >= tglMulai && d.kode_arus_kas) {
      const kLak = String(d.kode_arus_kas).trim();
      lakDirect[kLak] = (lakDirect[kLak] || 0) + (dr - cr);
    }
  });

  return {
    bal: bal,
    balAwal: balAwal,
    lakDirect: lakDirect,
    kasAwal: kasAwal,
    rkUnitTotal: rkUnitTotal,
    rkPusatTotal: rkPusatTotal
  };
}

function buildLabaRugiReport_(bal) {
  const pendJasa = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.PEND_JASA]);
  const pendDagang = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.PEND_DAGANG]);
  const pendBarangJadi = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.PEND_JADI]);
  const totalPendapatan = pendJasa + pendDagang + pendBarangJadi;

  const hppDagang = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.HPP_DAGANG]);
  const hppJadi = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.HPP_JADI_1, COA_KEYS.PREFIX.HPP_JADI_2]);
  const totalHpp = hppDagang + hppJadi;
  const labaKotor = totalPendapatan - totalHpp;

  const bebanAdum = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BEBAN_ADUM]);
  const bebanOps = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BEBAN_OPS]);
  const bebanPemasaran = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BEBAN_PEMASARAN]);
  const totalBebanUsaha = bebanAdum + bebanOps + bebanPemasaran;
  const labaOperasi = labaKotor - totalBebanUsaha;

  const pendLain = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.PEND_LAIN]);
  const bebanLain = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BEBAN_LAIN]);
  const bebanPajak = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BEBAN_PAJAK]);
  const totalLainNeto = pendLain - bebanLain - bebanPajak;

  const labaSebelumBagiHasil = labaOperasi + totalLainNeto;
  const bagiHasilDesa = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BAGI_HASIL_DESA]);
  const bagiHasilMasy = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BAGI_HASIL_MASY, COA_KEYS.PREFIX.BAGI_HASIL_LAIN]);
  const labaSetelahBagiHasil = labaSebelumBagiHasil - bagiHasilDesa - bagiHasilMasy;

  return {
    pendapatan_jasa: pendJasa,
    pendapatan_dagang_neto: pendDagang,
    pendapatan_barang_jadi_neto: pendBarangJadi,
    total_pendapatan: totalPendapatan,
    hpp_dagang: hppDagang,
    hpp_barang_jadi: hppJadi,
    total_hpp: totalHpp,
    laba_kotor: labaKotor,
    beban_adum: bebanAdum,
    beban_operasional: bebanOps,
    beban_pemasaran: bebanPemasaran,
    total_beban_usaha: totalBebanUsaha,
    laba_operasi: labaOperasi,
    pendapatan_lain: pendLain,
    beban_lain: bebanLain,
    beban_pajak: bebanPajak,
    total_lain_neto: totalLainNeto,
    laba_sebelum_bagi_hasil: labaSebelumBagiHasil,
    bagi_hasil_desa_info: bagiHasilDesa,
    bagi_hasil_masyarakat_info: bagiHasilMasy,
    laba_bersih_setelah_bagi_hasil: labaSetelahBagiHasil
  };
}

function buildPerubahanEkuitasReport_(bal, balAwal, labaRugi) {
  const modalDesaAwal = sumBalCrMinusDr_(balAwal, [COA_KEYS.PREFIX.MODAL_DESA]);
  const modalMasyAwal = sumBalCrMinusDr_(balAwal, [COA_KEYS.PREFIX.MODAL_MASY, COA_KEYS.PREFIX.MODAL_MASY_LAIN]);
  const modalDesaAkhir = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.MODAL_DESA]);
  const modalMasyAkhir = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.MODAL_MASY, COA_KEYS.PREFIX.MODAL_MASY_LAIN]);
  const tambahModalDesa = modalDesaAkhir - modalDesaAwal;
  const tambahModalMasy = modalMasyAkhir - modalMasyAwal;
  const penyertaanModalAkhir = modalDesaAkhir + modalMasyAkhir;

  const saldoLabaAwalTidakDicadangkan = sumBalCrMinusDr_(balAwal, [COA_KEYS.SALDO_LABA_TIDAK_DICADANGKAN]);
  const saldoLabaAwalDicadangkan = sumBalCrMinusDr_(balAwal, [COA_KEYS.SALDO_LABA_DICADANGKAN, COA_KEYS.SALDO_LABA_LAIN]);
  const saldoLabaMutasiLain = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.SALDO_LABA]) - (saldoLabaAwalTidakDicadangkan + saldoLabaAwalDicadangkan);
  const saldoLabaAkhir = saldoLabaAwalTidakDicadangkan + saldoLabaAwalDicadangkan + saldoLabaMutasiLain +
    labaRugi.laba_sebelum_bagi_hasil - labaRugi.bagi_hasil_desa_info - labaRugi.bagi_hasil_masyarakat_info;

  const modalDonasiAkhir = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.DONASI]);
  const ekuitasAkhir = penyertaanModalAkhir + saldoLabaAkhir + modalDonasiAkhir;

  return {
    penyertaan_modal_desa_awal: modalDesaAwal,
    penyertaan_modal_masyarakat_awal: modalMasyAwal,
    penambahan_modal_desa: tambahModalDesa,
    penambahan_modal_masyarakat: tambahModalMasy,
    penyertaan_modal_akhir: penyertaanModalAkhir,
    saldo_laba_awal_tidak_dicadangkan: saldoLabaAwalTidakDicadangkan,
    saldo_laba_awal_dicadangkan: saldoLabaAwalDicadangkan,
    laba_rugi_periode_berjalan: labaRugi.laba_sebelum_bagi_hasil,
    bagi_hasil_modal_desa: labaRugi.bagi_hasil_desa_info,
    bagi_hasil_modal_masyarakat: labaRugi.bagi_hasil_masyarakat_info,
    saldo_laba_akhir: saldoLabaAkhir,
    modal_donasi_sumbangan: modalDonasiAkhir,
    ekuitas_akhir: ekuitasAkhir
  };
}

function buildNeracaReport_(bal, ekuitasAkhir, isGabungan) {
  const kas = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.KAS]);
  const setaraKas = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.SETARA_KAS]);
  const piutangBruto = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.PIUTANG]);
  const penyisihanPiutang = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.PENYISIHAN]);
  const persediaan = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.PERSEDIAAN]);
  const perlengkapan = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.PERLENGKAPAN]);
  const pembayaranDimuka = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.DIMUKA]);
  const asetLancarLain = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.ASET_LANCAR_LAIN]);
  const rkUnitNeraca = isGabungan ? 0 : sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.RK_UNIT]);
  const totalAsetLancar = kas + setaraKas + piutangBruto + penyisihanPiutang + persediaan + perlengkapan + pembayaranDimuka + asetLancarLain + rkUnitNeraca;

  const investasi = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.INVESTASI]);
  const tanah = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.TANAH]);
  const kendaraan = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.KENDARAAN]);
  const peralatanMesin = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.PERALATAN]);
  const meubelair = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.MEBELER]);
  const gedungBangunan = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.BANGUNAN]);
  const kdp = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.KDP]);
  const akumPenyusutan = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.AKUM_SUSUT]);
  const asetTetapLain = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.ASET_TETAP_LAIN]);
  const totalAsetTetap = tanah + kendaraan + peralatanMesin + meubelair + gedungBangunan + kdp + akumPenyusutan + asetTetapLain;

  const asetTakberwujudNeto = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.INTANGIBLE]);
  const asetLainNeto = sumBalDrMinusCr_(bal, [COA_KEYS.PREFIX.ASET_LAIN]);
  const totalAset = totalAsetLancar + investasi + totalAsetTetap + asetTakberwujudNeto + asetLainNeto;

  const utangUsaha = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_USAHA]);
  const utangPajak = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_PAJAK]);
  const utangGaji = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_GAJI]);
  const utangUtilitas = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_UTILITAS]);
  const utangPihakKetigaJp = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_PIHAK3_JP]);
  const utangJpLain = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_JP_LAIN]);
  const totalKewajibanJp = utangUsaha + utangPajak + utangGaji + utangUtilitas + utangPihakKetigaJp + utangJpLain;

  const utangBank = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_BANK]);
  const utangPihakKetigaJpj = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_PIHAK3_JPJ]);
  const utangJpjLain = sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.UTANG_JPJ_LAIN]);
  const totalKewajibanJpj = utangBank + utangPihakKetigaJpj + utangJpjLain;
  const totalKewajiban = totalKewajibanJp + totalKewajibanJpj;

  const rkPusatNeraca = isGabungan ? 0 : sumBalCrMinusDr_(bal, [COA_KEYS.PREFIX.RK_PUSAT]);
  const totalEkuitasNeraca = ekuitasAkhir + rkPusatNeraca;
  const totalKewajibanDanEkuitas = totalKewajiban + totalEkuitasNeraca;

  return {
    aset: {
      kas: kas, setara_kas: setaraKas, piutang_bruto: piutangBruto, penyisihan_piutang: penyisihanPiutang,
      piutang_neto: piutangBruto + penyisihanPiutang, persediaan: persediaan, perlengkapan: perlengkapan,
      pembayaran_dimuka: pembayaranDimuka, aset_lancar_lainnya: asetLancarLain, rk_unit_usaha: rkUnitNeraca,
      total_aset_lancar: totalAsetLancar, investasi: investasi,
      tanah: tanah, kendaraan: kendaraan, peralatan_mesin: peralatanMesin, meubelair: meubelair,
      gedung_bangunan: gedungBangunan, kdp: kdp, akumulasi_penyusutan: akumPenyusutan,
      aset_tetap_lainnya: asetTetapLain, total_aset_tetap: totalAsetTetap,
      aset_takberwujud_neto: asetTakberwujudNeto, aset_lain_neto: asetLainNeto,
      total_aset: totalAset
    },
    kewajiban: {
      utang_usaha: utangUsaha, utang_pajak: utangPajak, utang_gaji: utangGaji, utang_utilitas: utangUtilitas,
      utang_pihak_ketiga_jp: utangPihakKetigaJp, utang_jp_lainnya: utangJpLain, total_kewajiban_jp: totalKewajibanJp,
      utang_bank: utangBank, utang_pihak_ketiga_jpj: utangPihakKetigaJpj, utang_jpj_lainnya: utangJpjLain,
      total_kewajiban_jpj: totalKewajibanJpj, total_kewajiban: totalKewajiban
    },
    ekuitas: {
      ekuitas_akhir: ekuitasAkhir,
      rk_kantor_pusat: rkPusatNeraca,
      total_ekuitas: totalEkuitasNeraca
    },
    total_kewajiban_dan_ekuitas: totalKewajibanDanEkuitas,
    selisih_neraca: totalAset - totalKewajibanDanEkuitas,
    is_balanced: totalAset === totalKewajibanDanEkuitas
  };
}

function buildArusKasReport_(bal, balAwal, lakDirect, kasAwal, labaRugi, neraca) {
  const opMasukPelanggan = roundRupiah_(lakDirect['OP_MASUK_PELANGGAN'] || 0);
  const opMasukBungaDiv = roundRupiah_(lakDirect['OP_MASUK_BUNGA_DIVIDEN'] || 0);
  const opKeluarPemasok = roundRupiah_(lakDirect['OP_KELUAR_PEMASOK'] || 0);
  const opKeluarGaji = roundRupiah_(lakDirect['OP_KELUAR_GAJI'] || 0);
  const opKeluarPajak = roundRupiah_(lakDirect['OP_KELUAR_PAJAK'] || 0);
  const opKeluarBunga = roundRupiah_(lakDirect['OP_KELUAR_BUNGA'] || 0);
  const opKeluarLain = roundRupiah_(lakDirect['OP_KELUAR_BEBAN_LAIN'] || 0);
  const arusKasOperasiLangsung = opMasukPelanggan + opMasukBungaDiv + opKeluarPemasok + opKeluarGaji + opKeluarPajak + opKeluarBunga + opKeluarLain;

  const invMasukAset = roundRupiah_(lakDirect['INV_MASUK_JUAL_ASET'] || 0);
  const invMasukInv = roundRupiah_(lakDirect['INV_MASUK_JUAL_INV'] || 0);
  const invKeluarAset = roundRupiah_(lakDirect['INV_KELUAR_BELI_ASET'] || 0);
  const invKeluarInv = roundRupiah_(lakDirect['INV_KELUAR_BELI_INV'] || 0);
  const arusKasInvestasi = invMasukAset + invMasukInv + invKeluarAset + invKeluarInv;

  const danMasukModalDesa = roundRupiah_(lakDirect['DAN_MASUK_MODAL_DESA'] || 0);
  const danMasukModalMasy = roundRupiah_(lakDirect['DAN_MASUK_MODAL_MASYARAKAT'] || 0);
  const danMasukDonasi = roundRupiah_(lakDirect['DAN_MASUK_DONASI'] || 0);
  const danMasukUtangJpj = roundRupiah_(lakDirect['DAN_MASUK_UTANG_JK_PANJANG'] || 0);
  const danKeluarBagiDesa = roundRupiah_(lakDirect['DAN_KELUAR_BAGI_HASIL_DESA'] || 0);
  const danKeluarBagiMasy = roundRupiah_(lakDirect['DAN_KELUAR_BAGI_HASIL_MASY'] || 0);
  const danKeluarUtangJpj = roundRupiah_(lakDirect['DAN_KELUAR_BAYAR_UTANG_JK_PANJANG'] || 0);
  const arusKasPendanaan = danMasukModalDesa + danMasukModalMasy + danMasukDonasi + danMasukUtangJpj +
    danKeluarBagiDesa + danKeluarBagiMasy + danKeluarUtangJpj;

  const kenaikanKasLangsung = arusKasOperasiLangsung + arusKasInvestasi + arusKasPendanaan;
  const kasAkhirNeraca = neraca.aset.kas + neraca.aset.setara_kas;

  const bebanNonKasPenyusutan = sumBalDrMinusCr_(bal, [
    COA_KEYS.BEBAN_SUSUT_KENDARAAN,
    COA_KEYS.BEBAN_SUSUT_PERALATAN,
    COA_KEYS.BEBAN_SUSUT_MEBELER,
    COA_KEYS.BEBAN_SUSUT_BANGUNAN,
    COA_KEYS.BEBAN_AMORTISASI_INTANGIBLE
  ]);
  const bebanNonKasPenyisihan = sumBalDrMinusCr_(bal, [COA_KEYS.BEBAN_PENYISIHAN_PIUTANG]);
  const perubahanPiutang = (neraca.aset.piutang_bruto - sumBalDrMinusCr_(balAwal, [COA_KEYS.PREFIX.PIUTANG]));
  const perubahanPersediaan = (neraca.aset.persediaan - sumBalDrMinusCr_(balAwal, [COA_KEYS.PREFIX.PERSEDIAAN]));
  const perubahanPrepaid = ((neraca.aset.perlengkapan + neraca.aset.pembayaran_dimuka + neraca.aset.aset_lancar_lainnya) -
    sumBalDrMinusCr_(balAwal, [COA_KEYS.PREFIX.PERLENGKAPAN, COA_KEYS.PREFIX.DIMUKA, COA_KEYS.PREFIX.ASET_LANCAR_LAIN]));
  const perubahanUtangLancar = (neraca.kewajiban.total_kewajiban_jp - sumBalCrMinusDr_(balAwal, [COA_KEYS.PREFIX.UTANG_JP]));
  const arusKasOperasiTidakLangsung = labaRugi.laba_sebelum_bagi_hasil + bebanNonKasPenyusutan + bebanNonKasPenyisihan -
    perubahanPiutang - perubahanPersediaan - perubahanPrepaid + perubahanUtangLancar;

  return {
    metode_langsung: {
      operasi: {
        masuk_pelanggan: opMasukPelanggan, masuk_bunga_dividen: opMasukBungaDiv,
        keluar_pemasok: opKeluarPemasok, keluar_gaji: opKeluarGaji, keluar_pajak: opKeluarPajak,
        keluar_bunga: opKeluarBunga, keluar_beban_lain: opKeluarLain, bersih: arusKasOperasiLangsung
      },
      investasi: {
        masuk_jual_aset: invMasukAset, masuk_jual_investasi: invMasukInv,
        keluar_beli_aset: invKeluarAset, keluar_beli_investasi: invKeluarInv, bersih: arusKasInvestasi
      },
      pendanaan: {
        masuk_modal_desa: danMasukModalDesa, masuk_modal_masyarakat: danMasukModalMasy,
        masuk_donasi: danMasukDonasi, masuk_utang_jpj: danMasukUtangJpj,
        keluar_bagi_hasil_desa: danKeluarBagiDesa, keluar_bagi_hasil_masyarakat: danKeluarBagiMasy,
        keluar_bayar_utang_jpj: danKeluarUtangJpj, bersih: arusKasPendanaan
      },
      kenaikan_penurunan_kas: kenaikanKasLangsung,
      saldo_kas_awal: kasAwal,
      saldo_kas_akhir_lak: kasAwal + kenaikanKasLangsung,
      saldo_kas_akhir_neraca: kasAkhirNeraca,
      selisih_rekonsiliasi_kas: (kasAwal + kenaikanKasLangsung) - kasAkhirNeraca
    },
    jembatan_laba_ke_kas: {
      laba_akrual_sebelum_bagi_hasil: labaRugi.laba_sebelum_bagi_hasil,
      tambah_penyusutan_amortisasi: bebanNonKasPenyusutan,
      tambah_penyisihan_piutang: bebanNonKasPenyisihan,
      kurang_kenaikan_piutang: -perubahanPiutang,
      kurang_kenaikan_persediaan: -perubahanPersediaan,
      kurang_kenaikan_prepaid_lain: -perubahanPrepaid,
      tambah_kenaikan_utang_lancar: perubahanUtangLancar,
      arus_kas_operasi_tidak_langsung: arusKasOperasiTidakLangsung,
      arus_kas_investasi: arusKasInvestasi,
      arus_kas_pendanaan: arusKasPendanaan,
      perubahan_kas_nyata: kasAkhirNeraca - kasAwal
    }
  };
}

function buildKonsolidasiRkSummary_(rkUnitTotal, rkPusatTotal) {
  return {
    total_rk_unit_di_pusat: roundRupiah_(rkUnitTotal),
    total_rk_pusat_di_unit: roundRupiah_(rkPusatTotal),
    selisih_eliminasi: roundRupiah_(rkUnitTotal - rkPusatTotal),
    is_eliminated_zero: roundRupiah_(rkUnitTotal - rkPusatTotal) === 0
  };
}

function buildCalkDraft_(ss, profil, policy, tglMulai, tglAkhir, kdpNilai) {
  const asetEkstra = readTableAsObjects_(ss, 'tb_aset_tetap').filter(function (a) {
    return String(a.status_kepemilikan) !== 'MILIK_BUMDES' && String(a.status_aset) === 'AKTIF';
  });
  return {
    a_pernyataan_kepatuhan: 'Laporan keuangan ' + (profil.nama_bumdes || 'BUM Desa') +
      ' disusun berdasarkan Keputusan Menteri Desa, PDTT Nomor 136 Tahun 2022, PP Nomor 11 Tahun 2021, dan PP Nomor 16 Tahun 2026.',
    b_dasar_penyusunan: 'Basis Akrual (kecuali Laporan Arus Kas menggunakan Metode Langsung), mata uang Rupiah, periode ' + tglMulai + ' s.d. ' + tglAkhir + '.',
    c_kebijakan_akuntansi: {
      no_sk_direksi: policy.no_sk_kebijakan_akuntansi || '(Belum diisi)',
      batas_kapitalisasi_aset: policy.batas_kapitalisasi_aset,
      metode_penyusutan: 'Garis lurus tanpa nilai residu, mulai bulan berikutnya sejak tanggal perolehan/siap pakai.',
      tarif_penyisihan_piutang: 'Lancar ' + policy.tarif_penyisihan_lancar + '%, Kurang Lancar ' + policy.tarif_penyisihan_kurang_lancar +
        '%, Diragukan ' + policy.tarif_penyisihan_diragukan + '%, Macet ' + policy.tarif_penyisihan_macet + '%.'
    },
    e_pengungkapan_lain: {
      nilai_kdp_akhir_periode: kdpNilai,
      jumlah_aset_desa_pinjam_pakai_sewa: asetEkstra.length,
      daftar_aset_desa_ekstrakomptabel: asetEkstra.map(function (a) {
        return { nama_aset: a.nama_aset, status: a.status_kepemilikan, kode_barang_desa: a.kode_barang_aset_desa, tgl_akhir_hak: a.tgl_akhir_hak_lahan };
      })
    }
  };
}

function getLaporanKeuanganLengkap(token, filter) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  return buildLaporanKeuanganLengkapFromSs_(ss, session, filter);
}

function resolveReportUnitScope_(session, requestedUnit, ss) {
  const requested = String(requestedUnit || 'ALL').toUpperCase().trim() || 'ALL';
  if (getEffectiveRoleForSession_(session) !== 'PETUGAS_UNIT') return requested;
  const allowed = String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
  if (allowed.includes('ALL')) return requested;
  if (requested === 'ALL') {
    if (allowed.length === 1) return allowed[0];
    throw new Error('FORBIDDEN: Petugas Unit wajib memilih satu unit yang menjadi cakupan aksesnya; laporan konsolidasi tidak diizinkan.');
  }
  assertUnitAccess_(session, requested);
  return requested;
}

function buildLaporanKeuanganLengkapFromSs_(ss, sessionOpt, filter) {
  const f = filter || {};
  const policy = getActivePolicy_(ss, sessionOpt);
  const profil = readTableAsObjects_(ss, 'tb_profil_bumdes')[0] || {};
  const kodeUnitFilter = resolveReportUnitScope_(sessionOpt, f.kode_unit, ss);
  const isGabungan = (kodeUnitFilter === 'ALL');
  const tglMulai = f.tgl_mulai || String(policy.tgl_mulai_buku);
  const tglAkhir = f.tgl_akhir || String(policy.tgl_akhir_buku);

  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const headerMap = {};
  headers.forEach(function (h) {
    if (String(h.status_posting).toUpperCase() === 'POSTED') headerMap[h.id_jurnal] = h;
  });
  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');

  const agg = aggregateReportBalances_(details, headerMap, kodeUnitFilter, tglMulai, tglAkhir);
  const labaRugi = buildLabaRugiReport_(agg.bal);
  const lpe = buildPerubahanEkuitasReport_(agg.bal, agg.balAwal, labaRugi);
  const neraca = buildNeracaReport_(agg.bal, lpe.ekuitas_akhir, isGabungan);
  const lak = buildArusKasReport_(agg.bal, agg.balAwal, agg.lakDirect, agg.kasAwal, labaRugi, neraca);
  const konsolidasiRk = buildKonsolidasiRkSummary_(agg.rkUnitTotal, agg.rkPusatTotal);
  const calk = buildCalkDraft_(ss, profil, policy, tglMulai, tglAkhir, neraca.aset.kdp);
  const pubInfo = readTableAsObjects_(ss, 'tb_publikasi_profil')[0] || {};

  return {
    ok: true,
    entitas: profil.nama_bumdes || '',
    jenis_entitas: profil.jenis_entitas || '',
    desa: profil.nama_desa || '',
    kecamatan: profil.nama_kecamatan || '',
    kabupaten: profil.nama_kab_kota || '',
    alamat: profil.alamat_kedudukan || '',
    logo_bumdes: String(pubInfo.url_logo_bumdes || ''),
    generated_at_server: nowWibIso_(),
    generator_version: 'SILK BUMDesa v2.6 (Kepmendesa 136/2022)',
    lingkup: isGabungan ? 'GABUNGAN_KONSOLIDASIAN' : ('UNIT_' + kodeUnitFilter),
    periode: { mulai: tglMulai, akhir: tglAkhir },
    laba_rugi: labaRugi,
    perubahan_ekuitas: lpe,
    neraca: neraca,
    arus_kas: lak,
    konsolidasi_rk: konsolidasiRk,
    calk: calk
  };
}

/**
 * ============================================================================
 * 3. BUKU PEMBANTU & GENERATOR RINGKASAN PAPAN PENGUMUMAN (KEPMENDESA 578/2026)
 * ============================================================================
 */

function getBukuPembantu(token, jenisBp, filterOpt) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const j = String(jenisBp || '').toUpperCase();
  const allowedUnits = getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT'
    ? String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
    : ['ALL'];
  const inUnitScope = function (row) {
    return allowedUnits.includes('ALL') || allowedUnits.includes(String(row.kode_unit || '').toUpperCase());
  };

  if (j === 'PERSEDIAAN') {
    return {
      ok: true,
      items: readTableAsObjects_(ss, 'tb_item_persediaan').filter(inUnitScope),
      mutasi: readTableAsObjects_(ss, 'tb_mutasi_persediaan').filter(inUnitScope)
    };
  }
  if (j === 'ASET_TETAP') {
    const all = readTableAsObjects_(ss, 'tb_aset_tetap').filter(inUnitScope);
    return {
      ok: true,
      milik_bumdes: all.filter(function (a) { return a.status_kepemilikan === 'MILIK_BUMDES'; }),
      ekstrakomptabel_desa: all.filter(function (a) { return a.status_kepemilikan !== 'MILIK_BUMDES'; }),
      log_penyusutan: readTableAsObjects_(ss, 'tb_log_penyusutan').filter(inUnitScope)
    };
  }
  if (j === 'PIUTANG' || j === 'UTANG') {
    const prefix = j === 'PIUTANG' ? COA_KEYS.PREFIX.PIUTANG : COA_KEYS.PREFIX.UTANG_USAHA;
    const postedIds = getPostedJournalIdSet_(ss);
    const mitraMap = {};
    readTableAsObjects_(ss, 'tb_mitra').forEach(function (m) { mitraMap[m.id_mitra] = m.nama_mitra; });
    const rekap = {};
    readTableAsObjects_(ss, 'tb_jurnal_detail').forEach(function (d) {
      if (!inUnitScope(d) || !postedIds[d.id_jurnal] || !String(d.kode_akun).startsWith(prefix)) return;
      const key = d.id_mitra || 'UMUM_TANPA_MITRA';
      if (!rekap[key]) rekap[key] = { id_mitra: key, nama_mitra: mitraMap[key] || key, debit: 0, kredit: 0, saldo: 0 };
      rekap[key].debit += roundRupiah_(d.debit);
      rekap[key].kredit += roundRupiah_(d.kredit);
      rekap[key].saldo = j === 'PIUTANG' ? (rekap[key].debit - rekap[key].kredit) : (rekap[key].kredit - rekap[key].debit);
    });
    return { ok: true, items: Object.keys(rekap).map(function (k) { return rekap[k]; }) };
  }
  if (j === 'DEFERRAL') {
    return { ok: true, items: readTableAsObjects_(ss, 'tb_jadwal_deferral').filter(inUnitScope) };
  }
  if (j === 'AUDIT_TRAIL') {
    requireAuth_(token, auditTrailBaseRoles_());
    const f = filterOpt || {};
    const tglMulai = String(f.tgl_mulai || '').trim();
    const tglAkhir = String(f.tgl_akhir || '').trim();
    const kw = String(f.keyword || f.aksi || f.username || '').toLowerCase().trim();
    const exportAll = !!f.export_all;
    const offset = Math.max(0, parseInt(f.offset, 10) || 0);
    const limit = parseInt(f.limit, 10) || 300;

    let allRows = readTableAsObjects_(ss, 'tb_audit_trail').reverse();
    allRows = allRows.filter(function (r) {
      const tsDate = String(r.timestamp_wib || '').substring(0, 10);
      if (tglMulai && tsDate < tglMulai) return false;
      if (tglAkhir && tsDate > tglAkhir) return false;
      if (kw) {
        const hay = (String(r.aksi) + ' ' + String(r.username) + ' ' + String(r.role) + ' ' +
          String(r.id_referensi) + ' ' + String(r.ringkasan_perubahan)).toLowerCase();
        if (hay.indexOf(kw) === -1) return false;
      }
      return true;
    });

    const totalMatched = allRows.length;
    const items = exportAll ? allRows : allRows.slice(offset, offset + limit);
    return { ok: true, total_matched: totalMatched, exported_all: exportAll, items: items };
  }
  throw new Error('Jenis Buku Pembantu tidak dikenali: ' + jenisBp);
}

/**
 * Generator Data Poster 1-Halaman Papan Pengumuman Fisik (Kepmendesa PDT 578/2026 Bab III.C.1)
 */
function getRingkasanPublikasiPapan(token) {
  const session = requireAuth_(token, ['BPKP_DEV', 'PENASIHAT', 'PENGAWAS', 'DIREKTUR', 'BENDAHARA', 'SEKRETARIS']);
  const ss = getTenantDb_(session);
  const prof = getFullBumdesProfile(token);
  const lap = getLaporanKeuanganLengkap(token, {});
  const tarifs = readTableAsObjects_(ss, 'tb_golongan_tarif').filter(function (t) { return t.status_aktif === 'AKTIF'; });

  return {
    ok: true,
    identitas: {
      nama_bumdes: prof.tab1_identitas.nama_bumdes,
      desa: prof.tab1_identitas.nama_desa,
      kecamatan: prof.tab1_identitas.nama_kecamatan,
      kabupaten: prof.tab1_identitas.nama_kab_kota,
      no_ahu: prof.tab1_identitas.no_sertifikat_ahu,
      tagline: prof.tab5_publikasi.tagline_bumdes || 'Motor Penggerak Ekonomi Desa',
      kontak_wa: prof.tab5_publikasi.no_telp_wa_resmi || '',
      alamat: prof.tab1_identitas.alamat_kedudukan || ''
    },
    struktur_pengurus_aktif: prof.tab2_pengurus_sdm
      .filter(function (p) { return p.status_aktif === 'AKTIF'; })
      .map(function (p) {
        return {
          nama_lengkap: p.nama_lengkap,
          jabatan: p.jabatan,
          tgl_mulai_jabatan: p.tgl_mulai_jabatan,
          tgl_akhir_jabatan: p.tgl_akhir_jabatan,
          periode_ke: p.periode_ke
        };
      }),
    daftar_unit_dan_tarif: {
      unit_usaha: prof.tab4_unit_usaha
        .filter(function (u) { return u.status_aktif === 'AKTIF'; })
        .map(function (u) {
          return { kode_unit: u.kode_unit, nama_unit: u.nama_unit, sektor_akuntansi: u.sektor_akuntansi };
        }),
      tarif_layanan_rutin: tarifs.map(function (t) {
        return {
          kelompok_pelanggan: t.kelompok_pelanggan,
          nama_paket: t.nama_paket,
          spesifikasi_layanan: t.spesifikasi_layanan,
          metode_hitung: t.metode_hitung,
          tarif_dasar_atau_flat: t.tarif_dasar_atau_flat,
          biaya_beban_tetap: t.biaya_beban_tetap,
          status_aktif: t.status_aktif
        };
      })
    },
    ringkasan_keuangan: {
      periode: lap.periode,
      total_aset: lap.neraca.aset.total_aset,
      total_kewajiban: lap.neraca.kewajiban.total_kewajiban,
      total_ekuitas: lap.neraca.ekuitas.total_ekuitas,
      total_pendapatan: lap.laba_rugi.total_pendapatan,
      laba_bersih_sebelum_bagi_hasil: lap.laba_rugi.laba_sebelum_bagi_hasil,
      kontribusi_pades: lap.laba_rugi.bagi_hasil_desa_info,
      saldo_kas_akhir: lap.neraca.aset.kas + lap.neraca.aset.setara_kas
    }
  };
}

/**
 * ============================================================================
 * 4. CHECKLIST PRA-TUTUP BUKU (R4), TUTUP BUKU TAHUNAN, & REKONSILIASI
 * ============================================================================
 */

function getPreCloseChecklist(token) {
  const session = requireAuth_(token, ['DIREKTUR', 'BENDAHARA', 'PENGAWAS', 'BPKP_DEV']);
  const ss = getTenantDb_(session);
  return buildPreCloseChecklistInternal_(ss, session);
}

function buildPreCloseChecklistInternal_(ss, sessionOpt) {
  const policy = getActivePolicy_(ss, sessionOpt);
  const tahun = parseInt(policy.tahun_buku, 10);
  const decYm = tahun + '-12';
  const items = [];

  // 1. Jurnal Pending / Draft (HARD)
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const pendingCount = headers.filter(function (h) { return !['POSTED', 'REJECTED', 'RETURNED'].includes(String(h.status_posting).toUpperCase()); }).length;
  items.push({
    key: 'pending_journals',
    severity: 'HARD',
    passed: pendingCount === 0,
    title: 'Tidak Ada Jurnal DRAFT / PENDING_APPROVAL',
    detail: pendingCount === 0
      ? 'Seluruh jurnal telah disetujui (POSTED).'
      : ('Masih ada ' + pendingCount + ' jurnal yang masih perlu diselesaikan di Riwayat Jurnal.')
  });

  // 2 & 3. Neraca Balance & Eliminasi RK Nol (HARD)
  const lap = buildLaporanKeuanganLengkapFromSs_(ss, sessionOpt, {});
  items.push({
    key: 'neraca_balanced',
    severity: 'HARD',
    passed: !!lap.neraca.is_balanced,
    title: 'Laporan Posisi Keuangan (Neraca) Balance',
    detail: lap.neraca.is_balanced
      ? 'Total Aset sama dengan Total Kewajiban & Ekuitas (Selisih Rp0).'
      : ('Neraca tidak balance sebesar Rp' + lap.neraca.selisih_neraca.toLocaleString('id-ID') + '.')
  });
  items.push({
    key: 'rk_eliminated',
    severity: 'HARD',
    passed: !!lap.konsolidasi_rk.is_eliminated_zero,
    title: 'Eliminasi Rekening Koran (RK) Pusat <-> Unit = Rp0',
    detail: lap.konsolidasi_rk.is_eliminated_zero
      ? 'Saldo RK Pusat dan RK Unit sudah klop Rp0.'
      : ('Masih terdapat selisih RK sebesar Rp' + lap.konsolidasi_rk.selisih_eliminasi.toLocaleString('id-ID') + '.')
  });

  // 4. Penyusutan Aset Tetap s.d. Desember (WARN)
  const asets = readTableAsObjects_(ss, 'tb_aset_tetap').filter(function (a) {
    if (String(a.status_kepemilikan) !== 'MILIK_BUMDES' || String(a.status_aset) !== 'AKTIF') return false;
    if (String(a.status_konstruksi) !== 'SIAP_PAKAI_AKTIF' || String(a.kategori_aset) === 'TANAH') return false;
    const sisa = toNum_(a.harga_perolehan) - toNum_(a.akum_penyusutan);
    const bulanSiap = String(a.tgl_siap_pakai || a.tgl_perolehan || '').substring(0, 7);
    return sisa > 0 && bulanSiap && bulanSiap < decYm;
  });
  const depLogs = readTableAsObjects_(ss, 'tb_log_penyusutan');
  const decDoneSet = {};
  depLogs.forEach(function (l) {
    if (String(l.periode_bulan) === decYm) decDoneSet[l.id_aset] = true;
  });
  const missingDepAsets = asets.filter(function (a) { return !decDoneSet[a.id_aset]; });
  items.push({
    key: 'depreciation_december',
    severity: 'WARN',
    passed: missingDepAsets.length === 0,
    title: 'Penyusutan Aset Tetap s.d. Desember ' + tahun,
    detail: missingDepAsets.length === 0
      ? (asets.length > 0 ? 'Seluruh ' + asets.length + ' aset aktif telah disusutkan s.d. ' + decYm + '.' : 'Tidak ada aset yang perlu disusutkan.')
      : (missingDepAsets.length + ' aset tetap aktif belum dicatat penyusutan bulan ' + decYm + ' (' + missingDepAsets.slice(0, 3).map(function (a) { return a.nama_aset; }).join(', ') + ').')
  });

  // 5. Amortisasi Deferral s.d. Desember (WARN)
  const pendingDeferrals = readTableAsObjects_(ss, 'tb_jadwal_deferral').filter(function (d) {
    if (String(d.status_deferral) !== 'AKTIF') return false;
    if (roundRupiah_(d.sisa_belum_diakui) <= 0) return false;
    const mulaiYm = String(d.tgl_mulai_manfaat || '').substring(0, 7);
    if (!mulaiYm || mulaiYm > decYm) return false;
    return String(d.periode_terakhir_diakui || '') < decYm;
  });
  items.push({
    key: 'deferral_through_december',
    severity: 'WARN',
    passed: pendingDeferrals.length === 0,
    title: 'Amortisasi Beban/Pendapatan Dimuka s.d. Desember ' + tahun,
    detail: pendingDeferrals.length === 0
      ? 'Seluruh jadwal deferral periode tahun ini telah diakui.'
      : (pendingDeferrals.length + ' jadwal deferral masih belum diakui s.d. ' + decYm + '.')
  });

  // 6. Penyisihan Piutang Tak Tertagih (WARN)
  const piutangBruto = lap.neraca.aset.piutang_bruto;
  const penyisihanSaldo = Math.abs(lap.neraca.aset.penyisihan_piutang);
  const provOk = (piutangBruto <= 0) || (penyisihanSaldo > 0);
  items.push({
    key: 'receivable_provision_checked',
    severity: 'WARN',
    passed: provOk,
    title: 'Penilaian Penyisihan Piutang Tak Tertagih',
    detail: provOk
      ? (piutangBruto <= 0 ? 'Saldo piutang bruto Rp0.' : 'Penyisihan piutang aktif tercatat sebesar Rp' + penyisihanSaldo.toLocaleString('id-ID') + '.')
      : ('Terdapat saldo piutang bruto Rp' + piutangBruto.toLocaleString('id-ID') + ' tetapi penyisihan piutang masih Rp0.')
  });

  // 7. Rekonsiliasi Sub-Ledger vs Buku Besar (WARN)
  const recon = getSubledgerGlReconciliationInternal_(ss);
  const reconOk = recon.persediaan.is_reconciled && recon.aset_tetap_bruto.is_reconciled;
  items.push({
    key: 'subledger_reconciled',
    severity: 'WARN',
    passed: reconOk,
    title: 'Rekonsiliasi Sub-Ledger Persediaan & Aset vs Buku Besar',
    detail: reconOk
      ? 'Saldo kartu stok dan daftar register aset cocok 100% dengan Buku Besar.'
      : ('Terdapat selisih rekonsiliasi (Persediaan: Rp' + recon.persediaan.selisih.toLocaleString('id-ID') +
         ', Aset: Rp' + recon.aset_tetap_bruto.selisih.toLocaleString('id-ID') + ').')
  });

  const canCloseHard = items.filter(function (i) { return i.severity === 'HARD'; }).every(function (i) { return i.passed; });
  const hasWarnings = items.some(function (i) { return i.severity === 'WARN' && !i.passed; });

  return {
    ok: true,
    tahun_buku: tahun,
    can_close_hard: canCloseHard,
    has_warnings: hasWarnings,
    items: items
  };
}

function runTutupBukuTahunan(token, payload) {
  const session = requireAuth_(token, ['DIREKTUR']);
  const ss = getTenantDb_(session);
  const policy = getActivePolicy_(ss, session);
  const tahunLama = parseInt(policy.tahun_buku, 10);
  const tahunBaru = tahunLama + 1;

  if (String(policy.status_kunci_periode).toUpperCase() === 'TRUE') {
    throw new Error('Tahun buku ' + tahunLama + ' sudah pernah ditutup dan dikunci.');
  }

  // 1. Pra-Validasi 3 Syarat Ketat
  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const pending = headers.filter(function (h) { return !['POSTED', 'REJECTED', 'RETURNED'].includes(String(h.status_posting).toUpperCase()); });
  if (pending.length > 0) {
    throw new Error('Masih terdapat ' + pending.length + ' jurnal berstatus DRAFT/PENDING_APPROVAL. Selesaikan terlebih dahulu.');
  }

  const lap = buildLaporanKeuanganLengkapFromSs_(ss, session, {});
  if (!lap.neraca.is_balanced) {
    throw new Error('Neraca TIDAK BALANCE (selisih Rp' + lap.neraca.selisih_neraca + '). Perbaiki sebelum Tutup Buku.');
  }
  if (!lap.konsolidasi_rk.is_eliminated_zero) {
    throw new Error('Eliminasi RK Pusat <-> RK Unit belum nol (selisih Rp' + lap.konsolidasi_rk.selisih_eliminasi + ').');
  }

  // 2. Buat Jurnal Penutup 31 Desember (Menutup Golongan 4, 5, 6, 7 & 3.2.xx ke 3.3.01.01)
  const tbRes = getTrialBalanceAndLedger(token, { tgl_mulai: policy.tgl_mulai_buku, tgl_akhir: policy.tgl_akhir_buku });
  const closingLines = [];
  let netNominal = 0; // Kredit minus Debit (Laba positif)

  tbRes.trial_balance.forEach(function (acc) {
    const codeStr = String(acc.kode_akun);
    const g = codeStr[0];
    if (!['4', '5', '6', '7'].includes(g) && !codeStr.startsWith(COA_KEYS.PREFIX.BAGI_HASIL_ALL)) return;
    const netDrMinusCr = acc.total_debit - acc.total_kredit;
    if (netDrMinusCr === 0) return;
    if (netDrMinusCr > 0) {
      // Saldo debit -> tutup di Kredit
      closingLines.push({ kode_akun: codeStr, debit: 0, kredit: netDrMinusCr, catatan_baris: 'Penutupan akun ' + tahunLama });
      netNominal -= netDrMinusCr;
    } else {
      // Saldo kredit -> tutup di Debit
      closingLines.push({ kode_akun: codeStr, debit: Math.abs(netDrMinusCr), kredit: 0, catatan_baris: 'Penutupan akun ' + tahunLama });
      netNominal += Math.abs(netDrMinusCr);
    }
  });

  if (closingLines.length > 0) {
    if (netNominal !== 0) {
      closingLines.push({
        kode_akun: COA_KEYS.SALDO_LABA_TIDAK_DICADANGKAN,
        debit: netNominal < 0 ? Math.abs(netNominal) : 0,
        kredit: netNominal > 0 ? netNominal : 0,
        catatan_baris: 'Pemindahan Laba/Rugi Bersih Setelah Bagi Hasil Tahun ' + tahunLama + ' via ' + COA_KEYS.IKHTISAR_LABA_RUGI
      });
    }
    postJournalCore_(ss, session, {
      _posting_policy_context: { transaction_type: 'YEAR_END_CLOSE' },
      tgl_transaksi: policy.tgl_akhir_buku,
      kode_unit: 'PST',
      jenis_jurnal: 'PENUTUP',
      keterangan_umum: 'Jurnal Penutup Akhir Tahun Buku ' + tahunLama,
      _internal_allow_control_account: true,
      _skip_retroactive_warning: true,
      lines: closingLines
    });
  }

  // 3. Kunci tahun buku lama
  updateRowByKey_(ss, 'tb_kebijakan_bumdes', 'tahun_buku', tahunLama, {
    status_kunci_periode: 'TRUE',
    soft_close_sd_bulan: tahunLama + '-12',
    updated_at: nowWibIso_()
  });

  // 4. Buka baris kebijakan Tahun Buku N+1 jika diminta carry-forward pada DB yang sama
  if (payload && payload.buka_tahun_berikutnya) {
    appendObjectRow_(ss, 'tb_kebijakan_bumdes', Object.assign({}, policy, {
      tahun_buku: tahunBaru,
      tgl_mulai_buku: tahunBaru + '-01-01',
      tgl_akhir_buku: tahunBaru + '-12-31',
      status_kunci_periode: 'FALSE',
      soft_close_sd_bulan: '',
      updated_at: nowWibIso_()
    }));
  }

  const ackTag = (payload && payload.acknowledged_warnings) ? ' [ACK_CHECKLIST_PRA_TUTUP]' : '';
  appendAuditTrail_(ss, session, 'TUTUP_BUKU_TAHUNAN', String(tahunLama),
    'Tutup buku ' + tahunLama + ' selesai. Laba/Rugi dipindahkan: Rp' + netNominal + ackTag);

  return {
    ok: true,
    tahun_ditutup: tahunLama,
    laba_rugi_ditutup: netNominal,
    tahun_berikutnya_dibuka: !!(payload && payload.buka_tahun_berikutnya)
  };
}

function getSubledgerGlReconciliationSummary(token) {
  const session = requireAuth_(token, ['BPKP_DEV', 'PENASIHAT', 'PENGAWAS', 'DIREKTUR', 'BENDAHARA', 'SEKRETARIS']);
  const ss = getTenantDb_(session);
  return getSubledgerGlReconciliationInternal_(ss);
}

function getSubledgerGlReconciliationInternal_(ss) {
  const postedIds = getPostedJournalIdSet_(ss);
  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');

  function glSaldo(prefixes, drNormal) {
    let tot = 0;
    details.forEach(function (d) {
      if (!postedIds[d.id_jurnal]) return;
      const c = String(d.kode_akun || '');
      if (prefixes.some(function (p) { return c.startsWith(p); })) {
        tot += drNormal ? (toNum_(d.debit) - toNum_(d.kredit)) : (toNum_(d.kredit) - toNum_(d.debit));
      }
    });
    return roundRupiah_(tot);
  }

  // 1. Persediaan (1.1.05.xx) vs Master Item Persediaan
  const items = readTableAsObjects_(ss, 'tb_item_persediaan');
  let subPersediaan = 0;
  items.forEach(function (it) {
    subPersediaan += roundRupiah_(toNum_(it.stok_akhir) * toNum_(it.hpp_rata_rata));
  });
  const glPersediaan = glSaldo([COA_KEYS.PREFIX.PERSEDIAAN], true);

  // 2. Aset Tetap Milik BUMDesa (1.3.01-1.3.06) vs tb_aset_tetap
  const asets = readTableAsObjects_(ss, 'tb_aset_tetap').filter(function (a) {
    return String(a.status_kepemilikan) === 'MILIK_BUMDES' && String(a.status_aset) === 'AKTIF';
  });
  let subAsetBruto = 0;
  asets.forEach(function (a) { subAsetBruto += roundRupiah_(a.harga_perolehan); });
  const glAsetBruto = glSaldo([
    COA_KEYS.PREFIX.TANAH,
    COA_KEYS.PREFIX.KENDARAAN,
    COA_KEYS.PREFIX.PERALATAN,
    COA_KEYS.PREFIX.MEBELER,
    COA_KEYS.PREFIX.BANGUNAN,
    COA_KEYS.PREFIX.KDP
  ], true);

  return {
    ok: true,
    persediaan: {
      subledger: subPersediaan,
      buku_besar: glPersediaan,
      selisih: subPersediaan - glPersediaan,
      is_reconciled: subPersediaan === glPersediaan
    },
    aset_tetap_bruto: {
      subledger: subAsetBruto,
      buku_besar: glAsetBruto,
      selisih: subAsetBruto - glAsetBruto,
      is_reconciled: subAsetBruto === glAsetBruto
    }
  };
}

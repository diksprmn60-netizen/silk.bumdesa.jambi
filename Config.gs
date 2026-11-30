/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : Config.gs (Konstanta Kode Akun COA Terpusat & Parameter Global)
 * Standar : Kepmendesa PDTT 136/2022, PP 11/2021, UU 3/2024, Kepmendesa 578/2026
 * ============================================================================
 */

const COA_KEYS = {
  // Kas & Bank
  KAS_TUNAI: '1.1.01.01',
  KAS_BANK: '1.1.01.02',
  KAS_KOLEKTOR: '1.1.01.97',

  // Piutang & Penyisihan Piutang
  PIUTANG_USAHA: '1.1.03.01',
  PIUTANG_SPP_LKD: '1.1.03.04',
  PIUTANG_UEP_LKD: '1.1.03.05',
  PIUTANG_PAM: '1.1.03.06',
  PIUTANG_WIFI: '1.1.03.07',
  PIUTANG_LKD_LAIN: '1.1.03.99',
  PENYISIHAN_USAHA: '1.1.04.01',
  PENYISIHAN_SPP_LKD: '1.1.04.04',
  PENYISIHAN_UEP_LKD: '1.1.04.05',
  PENYISIHAN_PAM: '1.1.04.06',
  PENYISIHAN_WIFI: '1.1.04.07',

  // Persediaan, Perlengkapan, Dimuka, Agen, & RK
  PERSEDIAAN_DAGANG: '1.1.05.01',
  PERSEDIAAN_BAHAN_BAKU: '1.1.05.02',
  PERSEDIAAN_WIP: '1.1.05.03',
  PERSEDIAAN_BARANG_JADI: '1.1.05.04',
  PERLENGKAPAN_ATK: '1.1.06.01',
  SEWA_DIBAYAR_DIMUKA: '1.1.07.01',
  DEPOSIT_AGEN: '1.1.98.01',
  RK_UNIT_DEFAULT: '1.1.99.01',

  // Aset Tetap, KDP, Akumulasi Penyusutan, & Takberwujud
  ASET_TANAH: '1.3.01.01',
  ASET_KENDARAAN: '1.3.02.01',
  ASET_PERALATAN: '1.3.03.01',
  ASET_MEBELER: '1.3.04.01',
  ASET_BANGUNAN: '1.3.05.01',
  ASET_KDP: '1.3.06.01',
  AKUM_KENDARAAN: '1.3.07.01',
  AKUM_PERALATAN: '1.3.07.02',
  AKUM_MEBELER: '1.3.07.03',
  AKUM_BANGUNAN: '1.3.07.04',
  ASET_TETAP_LAIN: '1.3.99.99',
  AKUM_INTANGIBLE: '1.4.02.01',

  // Kewajiban & Titipan
  UTANG_USAHA: '2.1.01.01',
  TITIPAN_DEPOSIT_PLG: '2.1.05.02',
  PENDAPATAN_DIMUKA: '2.1.05.03',
  TITIPAN_AGEN: '2.1.05.06',

  // Ekuitas, Saldo Laba, RK Pusat, & Ikhtisar Penutup
  SALDO_LABA_TIDAK_DICADANGKAN: '3.3.01.01',
  SALDO_LABA_DICADANGKAN: '3.3.01.02',
  SALDO_LABA_LAIN: '3.3.01.03',
  RK_KANTOR_PUSAT: '3.8.01.01',
  IKHTISAR_LABA_RUGI: '3.9.01.01',

  // Pendapatan Usaha & Lainnya
  PEND_AIR_PAM: '4.1.02.01',
  PEND_JASA_LISTRIK: '4.1.05.01',
  PEND_JASA_LAIN: '4.1.05.99',
  PEND_JASA_SPP: '4.1.08.02',
  PEND_JASA_UEP: '4.1.08.03',
  PEND_JASA_LKD_LAIN: '4.1.08.04',
  PEND_DENDA_SPP: '4.1.08.05',
  PEND_DENDA_UEP: '4.1.08.06',
  PEND_DENDA_LKD_LAIN: '4.1.08.99',
  PEND_WIFI: '4.1.12.01',
  PEND_PASANG_BARU: '4.1.12.02',
  PEND_DAGANG: '4.2.01.01',
  RETUR_DAGANG: '4.2.01.98',
  DISKON_DAGANG: '4.2.01.99',
  PEND_BARANG_JADI: '4.3.01.01',
  DISKON_BARANG_JADI: '4.3.01.04',
  RETUR_BARANG_JADI: '4.3.01.05',
  PEND_DENDA_LAIN: '7.1.03.01',

  // HPP & Beban
  HPP_DAGANG: '5.1.01.01',
  HPP_BARANG_JADI: '5.2.01.01',
  BEBAN_ATK: '6.1.02.01',
  BEBAN_LISTRIK: '6.1.04.01',
  BEBAN_PENYISIHAN_PIUTANG: '6.1.07.01',
  BEBAN_SUSUT_KENDARAAN: '6.1.07.02',
  BEBAN_SUSUT_PERALATAN: '6.1.07.03',
  BEBAN_SUSUT_MEBELER: '6.1.07.04',
  BEBAN_SUSUT_BANGUNAN: '6.1.07.05',
  BEBAN_AMORTISASI_INTANGIBLE: '6.1.07.06',
  BEBAN_OP_LAIN: '6.1.99.99',

  // Prefix Agregasi Laporan & Validasi
  PREFIX: {
    KAS: '1.1.01.',
    SETARA_KAS: '1.1.02.',
    PIUTANG: '1.1.03.',
    PENYISIHAN: '1.1.04.',
    PERSEDIAAN: '1.1.05.',
    PERLENGKAPAN: '1.1.06.',
    DIMUKA: '1.1.07.',
    ASET_LANCAR_LAIN: '1.1.98.',
    RK_UNIT: '1.1.99.',
    INVESTASI: '1.2.',
    TANAH: '1.3.01.',
    KENDARAAN: '1.3.02.',
    PERALATAN: '1.3.03.',
    MEBELER: '1.3.04.',
    BANGUNAN: '1.3.05.',
    KDP: '1.3.06.',
    AKUM_SUSUT: '1.3.07.',
    ASET_TETAP_LAIN: '1.3.99.',
    INTANGIBLE: '1.4.',
    ASET_LAIN: '1.9.',
    UTANG_USAHA: '2.1.01.',
    UTANG_PAJAK: '2.1.02.',
    UTANG_GAJI: '2.1.03.',
    UTANG_UTILITAS: '2.1.04.',
    UTANG_PIHAK3_JP: '2.1.05.',
    UTANG_JP_LAIN: '2.1.99.',
    UTANG_BANK: '2.2.01.',
    UTANG_PIHAK3_JPJ: '2.2.02.',
    UTANG_JPJ_LAIN: '2.2.99.',
    UTANG_JP: '2.1.',
    UTANG_JPJ: '2.2.',
    MODAL_DESA: '3.1.01.',
    MODAL_MASY: '3.1.02.',
    MODAL_MASY_LAIN: '3.1.03.',
    BAGI_HASIL_DESA: '3.2.01.',
    BAGI_HASIL_MASY: '3.2.02.',
    BAGI_HASIL_LAIN: '3.2.03.',
    BAGI_HASIL_ALL: '3.2.',
    SALDO_LABA: '3.3.',
    DONASI: '3.4.',
    RK_PUSAT: '3.8.01.',
    PEND_JASA: '4.1.',
    PEND_DAGANG: '4.2.',
    PEND_JADI: '4.3.',
    HPP_DAGANG: '5.1.',
    HPP_JADI_1: '5.2.',
    HPP_JADI_2: '5.3.',
    BEBAN_ADUM: '6.1.',
    BEBAN_OPS: '6.2.',
    BEBAN_PEMASARAN: '6.3.',
    PEND_LAIN: '7.1.',
    BEBAN_LAIN: '7.2.',
    BEBAN_PAJAK: '7.3.'
  }
};

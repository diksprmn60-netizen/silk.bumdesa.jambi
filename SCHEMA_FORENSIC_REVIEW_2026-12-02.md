# SILK BUMDesa — Forensic Schema Review
**Tanggal pemeriksaan:** 2026-12-02  
**Branch tujuan dokumentasi:** `feature/ui-redesign-v3`  
**Sumber:** dua workbook yang diunggah dalam percakapan ini:
- `00_MASTER_BUMDES_DB.xlsx`
- `DB_1572082006_BUM_Desa_Bukit_Hijau_Sungai_Ning_2026.xlsx`

## 1. Batas pemeriksaan
Pemeriksaan dilakukan secara read-only pada salinan XLSX yang diunggah. Ini bukan pemeriksaan langsung terhadap Google Sheets aktif, bukan pengujian Apps Script runtime, dan bukan bukti bahwa workbook identik dengan kondisi produksi saat ini. Nilai sensitif tidak direproduksi dalam dokumen ini.

## 2. Inventarisasi
### Master Database
| Tabel | Baris data |
|---|---:|
| `tb_wilayah_jambi` | 1.414 |
| `tb_coa_standar` | 347 |
| `tb_registry_bumdes` | 1 |
| `tb_users` | 6 |
| **Total** | **1.768** |

Master memiliki 4 tabel. `tb_users` memuat kolom salt dan password hash; jangan menyalin nilai autentikasi ke laporan, fixture, issue, atau log pengujian.

### Database tenant
Workbook memiliki 25 tabel dan 1.166 baris data terisi. Tabel berisi data antara lain:
- Profil, kebijakan, SDM, unit usaha, kemitraan, dan publikasi.
- COA aktif, mitra, item persediaan, aset tetap, tarif, pelanggan, dan tagihan.
- Jurnal header/detail, mutasi persediaan, penyusutan, deferral, dan audit trail.

Jumlah di atas adalah hitungan baris terisi pada workbook, bukan jumlah record yang dikonfirmasi di Google Sheets live.

## 3. Konsistensi registry dan profil tenant
Pemeriksaan kecocokan antara satu record `tb_registry_bumdes` dan `tb_profil_bumdes` menunjukkan:
- `id_bumdes` cocok.
- `kode_desa` cocok dan kode desa ditemukan pada `tb_wilayah_jambi`.
- Nama BUMDes cocok.
- Jenis entitas cocok.
- Tahun buku aktif pada registry cocok dengan tahun pada `tb_kebijakan_bumdes`.

Hasil ini mendukung hubungan registry-to-tenant untuk workbook yang diperiksa. Tetap perlu menguji resolver tenant dan isolasi akses pada Apps Script runtime.

## 4. Rekonsiliasi COA
- Master `tb_coa_standar`: 347 kode akun unik.
- Tenant `tb_coa_aktif`: 319 kode akun unik.
- Seluruh 319 kode tenant ditemukan di Master.
- Tidak ditemukan kode akun tenant yang tidak dikenal Master.
- Ada 28 akun Master yang tidak muncul pada tenant; seluruh 28 akun tersebut memiliki `berlaku_bumdes = TIDAK`. Ini konsisten dengan penyaringan COA berdasarkan cakupan BUMDes, bukan indikasi langsung kehilangan data.
- Empat akun ekuitas memiliki perbedaan `nama_akun` antara Master dan tenant. Kode akun dan atribut klasifikasi yang dibandingkan tetap cocok.

Perbedaan label yang perlu ditinjau:
| Kode akun | Nama di Master | Nama di tenant |
|---|---|---|
| 3.1.01.01 | Penyertaan Modal Desa (atau Desa A) | Penyertaan Modal Desa |
| 3.1.02.01 | Penyertaan Modal Masyarakat (atau Desa A) | Penyertaan Modal Masyarakat |
| 3.2.01.01 | Bagi Hasil Penyertaan Modal Desa (atau Desa A) | Bagi Hasil Penyertaan Modal Desa |
| 3.2.02.01 | Bagi Hasil Penyertaan Modal Masyarakat (atau Desa A) | Bagi Hasil Penyertaan Modal Masyarakat |

Master memiliki 13 kolom, sedangkan tenant COA memiliki 10 kolom. Kolom cakupan entitas dan catatan koreksi berada pada Master, bukan tenant. Perlakukan Master sebagai sumber kebijakan COA; jangan mengasumsikan seluruh kolom Master harus disalin ke tabel tenant.

**Rekomendasi:** pertahankan keputusan COA=review. Jangan melakukan overwrite nama akun tenant secara massal sebelum dipastikan apakah perbedaan label merupakan koreksi terminologi yang disengaja atau drift data. Kunci relasi dan migrasi berdasarkan `kode_akun`, bukan `nama_akun`.

## 4A. Kompatibilitas COA dengan Budget Engine

Pemeriksaan terhadap nilai aktual `golongan`, `sub_tipe`, dan `kategori_lak_default` menemukan bahwa kelompok COA menggunakan label bernomor, bukan enum pendek. Karena itu, pemeriksaan yang hanya mencari string `PENDAPATAN`, `BEBAN`, atau `ASET` secara persis tidak kompatibel dengan data aktual.

Normalisasi yang diterapkan pada `PlanningEngine.gs`:
- `1 - Aset` → ASET; `2 - Kewajiban` → KEWAJIBAN; `3 - Ekuitas` → EKUITAS.
- `4 - Pendapatan Usaha` → PENDAPATAN; `5 - Harga Pokok Produksi & Penjualan` → HPP; `6 - Beban-Beban Usaha` → BEBAN.
- `7 - Pendapatan & Beban Lain-lain` tidak dipetakan secara tunggal. `PENDAPATAN_LAIN` menjadi pendapatan; `BEBAN_LAIN` dan `BEBAN_PAJAK` menjadi beban.
- `ARUS_KAS` mengenali prefiks aktual `OP_`, `INV_`, dan `DAN_`; `NON_KAS` serta `INTERNAL_KAS_BANK` tidak dianggap klasifikasi arus kas.
- `MODAL_KERJA` dibatasi pada aset lancar dan kewajiban jangka pendek; aset tetap, penyisihan piutang, utang jangka panjang, dan ekuitas ditolak.

Hasil evaluasi predicate terhadap workbook yang diunggah (hanya akun aktif, detail, level 4):

| Kategori validasi | Master | Tenant |
|---|---:|---:|
| Pendapatan | 42 | 42 |
| Beban/HPP | 73 | 73 |
| Investasi | 13 | 13 |
| Modal kerja | 51 | 51 |
| Arus kas | 159 | 159 |

Kategori-kategori tersebut dapat tumpang tindih secara semantik. Khusus `ARUS_KAS`, akun yang sama dapat menjadi referensi klasifikasi LAK tanpa membuatnya dijumlahkan ke total pendapatan/beban/investasi/modal kerja. Total arus kas tetap terpisah dan non-additive sesuai keputusan Stage 2.

Validasi silang ini merupakan evaluasi aturan terhadap snapshot XLSX, bukan bukti eksekusi Apps Script terhadap Google Sheets live. Master dan tenant yang diunggah memiliki jumlah akun aktif-detail-level 4 yang sama pada hasil pemeriksaan ini.

## 5. Integritas jurnal dan relasi
Workbook tenant menunjukkan:
- 185 record `tb_jurnal_header` dan 375 record `tb_jurnal_detail`.
- Status header: 183 `POSTED`, 2 `PENDING_APPROVAL`.
- Tidak ditemukan ID jurnal header atau ID detail duplikat.
- Tidak ditemukan detail yang merujuk ke jurnal header yang tidak ada.
- Setiap header memiliki detail.
- Untuk seluruh 185 jurnal, jumlah debit dan kredit detail seimbang, dan cocok dengan total debit/kredit pada header.
- Semua kode akun pada detail jurnal ditemukan pada COA tenant.
- Referensi `kode_unit` yang terisi pada tabel yang diuji cocok dengan unit yang terdaftar.
- Nilai `dibuat_oleh` dan `disetujui_oleh` pada jurnal menggunakan username; jangan mengasumsikan nilainya adalah `user_id`.
- Periode tanggal transaksi jurnal yang ditemukan adalah tahun buku 2025.

Pemeriksaan keseimbangan ini adalah validasi aritmetika workbook, bukan audit substantif atas bukti transaksi, otorisasi, cut-off, atau validitas posting.

## 6. Kesiapan modul Planning Stage 2
Workbook tenant yang diperiksa belum memiliki tabel khusus Planning Stage 2, termasuk tabel untuk:
- Rencana/periode dan versi rencana.
- Baris anggaran dan pemetaan COA per kategori.
- KPI actual beserta identitas event sumber, versi, koreksi, dan reversal.
- Workflow submission/review dengan jejak keputusan yang terstruktur.
- Bukti pengesahan eksternal dan relasinya dengan versi rencana.

Nama tabel aktual perlu diselaraskan dengan implementasi branch sebelum migrasi. Jangan menganggap tabel-tabel tersebut sudah ada hanya karena rancangan atau kode aplikasi sudah menyebutkannya.

Sumber transaksi yang tersedia secara skema mencakup jurnal, tagihan, pembayaran pelanggan, mutasi persediaan, aset, dan log penyusutan. Namun beberapa tabel sumber belum memiliki baris data pada workbook ini. Ketiadaan data pada snapshot ini bukan bukti bahwa fitur tidak pernah digunakan di tenant lain.

## 7. Risiko dan tindakan yang direkomendasikan
| Prioritas | Temuan/risiko | Tindakan |
|---|---|---|
| P0 | Workbook berisi data sensitif, termasuk kolom autentikasi di Master serta data identitas/keuangan di tenant | Batasi akses; jangan commit workbook atau data mentah ke repository |
| P1 | Planning Stage 2 belum memiliki tabel tenant pada snapshot | Siapkan migrasi idempoten, versioned, dan dry-run; buat hanya melalui provisioning path resmi |
| P1 | Identitas pengguna jurnal berbasis username | Dokumentasikan kontrak identitas; jangan mengubahnya menjadi user_id tanpa migrasi kompatibilitas |
| P1 | COA memiliki 4 perbedaan label | Review dan putuskan sumber label kanonis; jangan update berdasarkan nama |
| P1 | Audit trail hanya menyediakan ringkasan perubahan pada skema yang terlihat | Pastikan event workflow menyimpan actor, action, entity/version, timestamp, before/after atau payload perubahan, correlation/idempotency key |
| P1 | Workbook tidak membuktikan isolasi tenant atau authorization server-side | Uji direct endpoint dengan lima akun sintetis setelah sandbox tersedia |
| P2 | Beberapa tabel transaksi operasional kosong pada snapshot | Uji sumber KPI dengan fixture sintetis untuk pembayaran, mutasi stok, penyusutan, dan koreksi/reversal |

## 8. Dampak terhadap keputusan Stage 2
Keputusan yang sudah ditetapkan tetap berlaku:
- `BENDAHARA=create_review`: bendahara dapat membuat dan meninjau rencana milik pihak lain; tidak boleh meninjau rencana sendiri.
- `ARUS_KAS=separate`: arus kas dipisahkan dan tidak dijumlahkan ke total pendapatan, beban, investasi, atau modal kerja.
- `PENGESAHAN=external`: keputusan formal berada pada forum/pihak berwenang di luar SILK; aplikasi hanya merekam bukti dan statusnya.

Pemeriksaan workbook tidak mengubah keputusan tersebut.

## 9. Batas dan gerbang berikutnya
Sebelum migrasi sandbox:
1. Verifikasi bahwa file Master dan tenant yang diunggah adalah salinan terkini yang disetujui untuk dijadikan acuan.
2. Pastikan ID spreadsheet sandbox berbeda dari Master Database produksi.
3. Provisioning skema tenant dilakukan melalui jalur resmi dan diuji idempotensinya.
4. Jalankan test COA terhadap data COA aktual, khususnya kategori investasi, modal kerja, dan arus kas.
5. Jalankan test Apps Script runtime, direct endpoint authorization, concurrency, failure recovery, dan browser E2E.
6. Simpan fixture dan bukti uji sintetis saja; jangan gunakan kredensial atau data personal produksi.

**Status:** schema review workbook selesai; live sandbox, runtime test, dan acceptance test belum dilakukan. Tidak ada merge atau deployment yang dilakukan sebagai bagian dari pemeriksaan ini.

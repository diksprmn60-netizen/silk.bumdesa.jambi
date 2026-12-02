# GUI Role Audit — SILK BUMDesa

Tanggal audit: 2026-12-02  
Branch kerja: `feature/ui-redesign-v3`  
Status: tahap 1 — role shell, navigasi, dashboard shortcuts, dan administrasi akun

## Tujuan dan batas audit

Audit ini memeriksa apakah setiap pengguna melihat antarmuka yang sesuai dengan peran dan ruang lingkup kerjanya. Pemeriksaan meliputi portal BPKP_DEV/SUPER_ADMIN, navigasi tenant, shortcut dashboard, dock HP, tab administrasi akun, asisten AI, serta konsistensi dengan guard server yang telah ada.

Penyembunyian elemen GUI bukan kontrol keamanan. Semua operasi dan pembacaan data tetap wajib divalidasi oleh endpoint server.

## Ringkasan temuan

| ID | Temuan | Risiko / dampak | Tindakan tahap 1 |
|---|---|---|---|
| GUI-01 | Navigasi tenant menggunakan aturan pengecualian (hide untuk beberapa role), bukan allowlist halaman per role. | Menu baru berpotensi otomatis tampil pada role yang belum dievaluasi. | Diganti dengan baseline allowlist dan pemeriksaan akses pada `navigateTenant()`. |
| GUI-02 | Pengguna non-Direktur dapat melihat tab **Akun Login** pada halaman Profil, sementara endpoint daftar akun membatasi akses kepada BPKP_DEV, SUPER_ADMIN, atau DIREKTUR. | Antarmuka menampilkan fungsi yang akan ditolak backend; membingungkan dan membuka permukaan interaksi yang tidak perlu. | Tab ditandai dan disembunyikan kecuali effective role DIREKTUR. Backend tetap menjadi otoritas. |
| GUI-03 | Tombol peluncur Asisten SILK berada di luar kontainer portal tenant. | Tombol tetap tampil di portal BPKP_DEV/SUPER_ADMIN walaupun layanan asisten memerlukan konteks tenant. | Peluncur disembunyikan di luar portal tenant. |
| GUI-04 | Navigasi desktop, dock cepat, dan navigasi HP memiliki aturan role yang terpisah. | Ketiganya dapat berkembang tidak konsisten saat role atau halaman baru ditambahkan. | Dock dan navigasi HP mulai menggunakan helper akses halaman yang sama. |
| GUI-05 | Judul kelompok sidebar dapat tampil tanpa halaman yang dapat diakses role terkait. | Navigasi terlihat kosong/berantakan untuk role terbatas. | Sidebar hanya menampilkan kelompok yang memiliki halaman yang terlihat. |
| GUI-06 | Halaman yang tidak ada di menu masih dapat dipanggil melalui fungsi navigasi frontend. | Pengguna dapat membuka tampilan yang seharusnya tidak tersedia, walau operasi server tetap ditolak. | `navigateTenant()` sekarang memeriksa allowlist dan mengarahkan kembali ke Dashboard. |
| GUI-07 | Tombol pemindahan draft AI ke Jurnal Umum tidak memeriksa akses transaksi pengguna. | Pengguna read-only dapat memicu pengisian formulir tersembunyi meskipun navigasi ke transaksi ditolak. | Tombol hanya ditampilkan untuk role dengan akses transaksi; fungsi pengisian juga memiliki guard frontend. |
| GUI-08 | Tab operasional di dalam halaman belum mengikuti perbedaan izin per endpoint (tarif, setoran kolektor, jurnal umum, retur, pencairan LKD, dan tutup buku). | Pengguna dapat melihat form/tombol yang backend akan tolak. | Tab/form khusus PETUGAS_UNIT disembunyikan dan `switchSubTab()` menolak akses tab tersebut; tombol tutup buku dibatasi DIREKTUR. |
| GUI-09 | Pengguna read-only tidak dapat mengakses repositori kepatuhan walaupun endpoint baca mengizinkan; tombol cabut dokumen juga tampil untuk BENDAHARA. | Pengawas/Penasihat kehilangan fungsi pengawasan; Bendahara melihat aksi yang tidak berwenang. | Kepatuhan ditampilkan read-only untuk Pengawas/Penasihat; revisi/tindak lanjut hanya untuk Direktur/Sekretaris/Bendahara dan pencabutan hanya untuk Direktur/Sekretaris. |

## Baseline visibilitas tahap 1

Baseline berikut adalah kebijakan presentasi GUI, bukan pengganti matriks kewenangan endpoint.

| Role / mode | Area GUI yang ditampilkan |
|---|---|
| BPKP_DEV | Portal Pengembang; dapat berpindah konteks tenant/role melalui fasilitas simulasi yang tersedia. |
| SUPER_ADMIN | Administrasi pengguna saja. Tidak menampilkan registrasi tenant, konfigurasi Drive/trigger, konfigurasi kewenangan, atau migrasi Master DB. |
| DIREKTUR | Baseline portal tenant lengkap; banner persetujuan dan tab administrasi akun tenant ditampilkan. |
| BENDAHARA | Baseline portal tenant saat ini; tindakan individual tetap mengikuti guard server. Perlu matriks kewenangan substantif yang disahkan sebelum mempersempit/menambah hak GUI. |
| SEKRETARIS | Dashboard, riwayat, laporan, kepatuhan, dan profil; halaman transaksi/operasional yang endpoint-nya tidak mengizinkan Sekretaris disembunyikan. |
| PENGAWAS | Dashboard, riwayat, laporan, dan repositori kepatuhan (read-only). |
| PENASIHAT | Dashboard, riwayat, laporan, dan repositori kepatuhan (read-only). |
| PETUGAS_UNIT | Dashboard, transaksi, dan modul operasional yang relevan; saldo awal, aset, akrual/tutup buku, impor, kepatuhan, dan profil/administrasi disembunyikan. Pembatasan unit tetap diperiksa server. |

Catatan: BPKP_DEV yang sedang melakukan simulasi role tenant mengikuti effective role untuk tampilan tenant. Identitas asli tetap BPKP_DEV di server.

## Perubahan kode tahap 1

- `AppAuth.js.html`
  - Menambahkan `getTenantUiAccess_()` dan `canAccessTenantPage_()`.
  - Membatasi tab transaksi/retur/tarif/kolektor/pencairan LKD untuk PETUGAS_UNIT dan tombol tutup buku tahunan untuk DIREKTUR.
  - Menyusun sidebar tenant berbasis allowlist role dan feature flag.
  - Menambahkan guard frontend pada `navigateTenant()`.
  - Menyembunyikan tab Akun Login selain untuk effective role DIREKTUR.
  - Menyembunyikan Asisten SILK di portal non-tenant.
  - Menyamakan akses item dock cepat dengan allowlist halaman.
- `AppPwa.js.html`
  - Navigasi bawah HP memakai helper akses halaman yang sama.
  - Antrean offline tidak ditampilkan pada role read-only.
- `AppAssistant.js.html`
  - Pemindahan draft AI ke Jurnal Umum hanya tersedia bagi role dengan akses transaksi; fungsi handler memeriksa izin lagi sebelum mengisi formulir.
- `AppCompliance.js.html`
  - Repositori kepatuhan dapat dibaca Pengawas/Penasihat, tetapi aksi revisi/tindak lanjut hanya muncul untuk Direktur/Sekretaris/Bendahara dan pencabutan hanya untuk Direktur/Sekretaris.
- `Index.html`
  - Menandai tab Akun Login, retur, tarif, setoran kolektor, transfer RK, pencairan LKD, tutup buku, dan area edit kepatuhan untuk kontrol visibilitas role.
  - Menandai shortcut dashboard untuk pengelolaan akses lanjutan.
- `AppTxDagang.js.html`
  - Menggunakan izin transaksi efektif untuk menampilkan shortcut dashboard; role tanpa akses transaksi tidak melihat kartu aksi harian.

## Batasan yang masih terbuka — jangan dianggap selesai

1. **Kebijakan kewenangan dinamis belum menjadi sumber konfigurasi GUI.** Konfigurasi BPKP_DEV saat ini bekerja pada kelompok endpoint, sedangkan GUI bekerja pada baseline halaman. Satu halaman dapat memuat beberapa operasi dengan role yang berbeda. Tahap berikutnya perlu memetakan *read / create / update / approve / export* per fitur, lalu menyajikan izin efektif dari server ke GUI.
2. **BENDAHARA masih menggunakan baseline portal tenant yang luas.** Untuk SEKRETARIS, halaman transaksi/operasional telah disembunyikan berdasarkan role guard endpoint; tab profil 1–5 masih memerlukan verifikasi terhadap guard backend yang mengelola profil.
3. **Tab internal selain Akun Login belum diaudit satu per satu.** Perlu inventarisasi setiap tab, tombol, form, aksi ekspor, approval, pembatalan, dan koreksi di semua halaman.
4. **Isolasi unit untuk PETUGAS_UNIT harus diuji pada setiap widget/tabel/aksi UI.** Guard server telah ditambahkan pada sejumlah endpoint, tetapi tahap audit GUI harus membuktikan tidak ada komponen yang memuat data lintas unit.
5. **Aksesibilitas ikon dan konsistensi ikon visual belum direfaktor.** GUI masih memakai campuran emoji dan simbol teks. Belum dibuat aset ikon raster; langkah yang lebih tepat adalah sistem ikon SVG monokrom yang dapat diakses (label/tooltip, ukuran konsisten, dan source SVG di repo) setelah matriks fitur per role disepakati.
6. Belum dilakukan uji runtime pada deployment/sandbox Google Apps Script. Pemeriksaan JavaScript statis bukan bukti bahwa navigasi dan interaksi berhasil di browser.

## Checklist uji penerimaan manual

- [ ] BPKP_DEV: hanya portal pengembang; seluruh fasilitas pengembang hanya muncul untuk identitas kanonis.
- [ ] BPKP_DEV: ganti konteks tenant dan setiap effective role; menu, tab, dock, dan bottom navigation berubah konsisten.
- [ ] SUPER_ADMIN: hanya dapat membuat/mengelola akun; tidak ada menu konfigurasi sistem, migrasi, atau asisten tenant.
- [ ] DIREKTUR: dapat melihat banner persetujuan dan tab Akun Login.
- [ ] BENDAHARA: tab Akun Login dan tombol Tutup Buku Tahunan tidak tampil.
- [ ] SEKRETARIS: menu transaksi/operasional tidak tampil; area profil dan kepatuhan diuji terhadap guard backend.
- [ ] PENGAWAS dan PENASIHAT: dashboard, riwayat, laporan, dan repositori kepatuhan read-only; tidak ada shortcut transaksi atau antrean offline.
- [ ] PETUGAS_UNIT: halaman operasional sesuai feature flag; data dan aksi hanya pada unit yang ditugaskan.
- [ ] Semua role: coba panggil `navigateTenant()` ke halaman yang tidak diizinkan; harus ditolak oleh frontend.
- [ ] Semua role: uji layar 360px, 390px, tablet, desktop, keyboard-only, dan reduced-motion.
- [ ] Uji endpoint langsung untuk memastikan backend tetap menolak permintaan tanpa hak walaupun UI dimanipulasi.

## Validasi yang telah dilakukan

- JavaScript statis untuk `AppAuth.js.html`, `AppPwa.js.html`, dan modul frontend utama diperiksa dengan parser JavaScript; lolos pada pemeriksaan tahap ini.
- Belum menjalankan Apps Script, belum menguji browser/runtime, belum mengubah spreadsheet/Drive produksi.
- Tidak ada merge atau deploy.

# GUI Role Audit — SILK BUMDesa

Tanggal audit: 2026-12-02  
Branch kerja: `feature/ui-redesign-v3`  
Status: tahap 2 — role shell, manifest izin efektif, tab/subtab, dan data minimization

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
| GUI-10 | Tagihan/pelunasan utang dan transfer RK menggunakan permission transaksi kas umum. | PETUGAS_UNIT dapat melihat tindakan yang endpoint-nya hanya mengizinkan Direktur/Bendahara. | Ditambahkan `transaction.payable.write` dan `transaction.internal_transfer.write`; tab utang dan panel transfer RK mengikuti manifest terpisah. |
| GUI-11 | Subtab Profil terlihat meskipun form di dalamnya memiliki permission berbeda. | Sekretaris dapat membuka tab Kebijakan yang endpoint-nya hanya mengizinkan Direktur/Bendahara. | Setiap tab Profil diberi permission sendiri dan `switchSubTab()` memvalidasi permission tab. |
| GUI-12 | PETUGAS_UNIT diizinkan memanggil `saveMitra`, meskipun tidak memiliki halaman Profil; bootstrap juga mengirim kontak/alamat/batas kredit seluruh mitra. | Ketidakkonsistenan otorisasi dan paparan data mitra lintas unit. | `saveMitra` dibatasi Direktur/Bendahara; Petugas hanya menerima ID, nama, dan peran mitra aktif untuk dropdown transaksi.

## Baseline visibilitas tahap 1

Baseline berikut adalah kebijakan presentasi GUI, bukan pengganti matriks kewenangan endpoint.

| Role / mode | Area GUI yang ditampilkan |
|---|---|
| BPKP_DEV | Portal Pengembang; dapat berpindah konteks tenant/role melalui fasilitas simulasi yang tersedia. |
| SUPER_ADMIN | Administrasi pengguna saja. Tidak menampilkan registrasi tenant, konfigurasi Drive/trigger, konfigurasi kewenangan, atau migrasi Master DB. |
| DIREKTUR | Baseline portal tenant lengkap; banner persetujuan dan tab administrasi akun tenant ditampilkan. |
| BENDAHARA | Baseline portal tenant saat ini; tindakan individual tetap mengikuti guard server. Perlu matriks kewenangan substantif yang disahkan sebelum mempersempit/menambah hak GUI. |
| SEKRETARIS | Dashboard, riwayat, laporan, kepatuhan, dan profil; halaman transaksi/operasional yang endpoint-nya tidak mengizinkan Sekretaris disembunyikan. |
| PENGAWAS | Dashboard, riwayat, laporan, billing, manufaktur, LKD, aset, dan repositori kepatuhan (read-only). |
| PENASIHAT | Dashboard, riwayat, laporan, billing, LKD, dan repositori kepatuhan (read-only). |
| PETUGAS_UNIT | Dashboard, transaksi, dagang, billing, manufaktur, LKD, aset (read-only), riwayat, laporan, kepatuhan (read-only), dan import sesuai hak endpoint. Unit dan item dibatasi pada unit yang ditugaskan. |

Catatan: BPKP_DEV yang sedang melakukan simulasi role tenant mengikuti effective role untuk tampilan tenant. Identitas asli tetap BPKP_DEV di server.

## Perubahan kode tahap 1–2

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

## Implementasi tahap 2 — manifest izin efektif

- Backend menambahkan `buildTenantUiPermissionManifest_()` pada `AuthorizationEngine.gs`; manifest memetakan halaman dan aksi GUI ke role set guard endpoint dan menyelesaikan kebijakan aktif melalui `getConfiguredRolesForGuard_()`.
- `getInitialDashboardData()` menyertakan `ui_permissions` pada bootstrap tenant. Manifest berisi role efektif, hak halaman, hak aksi, waktu pembentukan, dan cakupan unit pengguna.
- Katalog kebijakan BPKP_DEV diperluas agar role set yang digunakan manifest dapat dipilih dan dikonfigurasi.
- Frontend `getTenantUiAccess_()`, `canAccessUiPermission_()`, navigasi halaman, subtab, dan elemen bertanda `data-ui-permission` menggunakan manifest server. Guard endpoint tetap wajib dan tidak digantikan.
- Form transaksi, retur, pelanggan/tarif, batch produksi, pencairan LKD, aset, penyesuaian akuntansi, dokumen kepatuhan, profil, SDM, kebijakan, unit, mitra, publikasi, dan tutup buku diberi kunci permission.
- Tombol revisi/pencabutan dokumen kepatuhan dan banner persetujuan memakai izin manifest, bukan daftar role hardcode.
- Bootstrap untuk PETUGAS_UNIT membatasi daftar unit aktif dan item persediaan pada unit yang ditugaskan serta tidak mengirim daftar pengurus. Endpoint `getFullBumdesProfile()` menolak pembacaan profil penuh oleh PETUGAS_UNIT.
- Ditambahkan regression test `00_Tenant_UI_Permission_Manifest_Coverage` untuk memastikan seluruh role set permission tersedia dalam katalog dan beberapa batas akses utama tidak melebar.

## Implementasi tahap 2 — manifest izin efektif

- Manifest backend `ui_permissions` memetakan 14 halaman dan 29 aksi ke role set guard endpoint, dengan kebijakan aktif diselesaikan melalui `getConfiguredRolesForGuard_()`.
- Manifest disertakan dalam bootstrap `getInitialDashboardData()`; policy rows dibaca sekali saat manifest dibentuk.
- Katalog kebijakan BPKP_DEV memuat seluruh role set yang digunakan manifest.
- Navigasi, tab, form, tombol dinamis, dan beberapa handler menggunakan permission manifest; backend tetap memvalidasi setiap endpoint.
- Kontrol billing meter/pembayaran, batch produksi, angsuran LKD, kapitalisasi aset, approval/koreksi jurnal, dan operasi snapshot import diselaraskan dengan permission.
- PETUGAS_UNIT menerima bootstrap unit/item sesuai unit assignment dan tidak menerima daftar pengurus. Pembacaan profil penuh ditolak untuk role ini.
- Data blok tarif pada workspace billing dibatasi pada tarif yang terlihat dalam unit scope.
- Tombol dan handler dinamis untuk pembayaran, batch produksi, angsuran LKD, kapitalisasi KDP, keputusan/koreksi jurnal, import/rollback, dokumen kepatuhan, akrual, dan tutup buku memakai permission manifest.
- Data personal pada endpoint poster publikasi dipangkas: nomor kontak dan atribut personal pengurus tidak lagi dikirim; hanya identitas publik yang relevan ditampilkan.
- Regression test `00_Tenant_UI_Permission_Manifest_Coverage` memastikan seluruh role set manifest tersedia dalam katalog. Tes helper berhasil dijalankan dalam harness statis lokal; belum dijalankan di Apps Script.
- Detail kunci permission, default role set, dan gap tercatat dalam `UI_PERMISSION_MANIFEST.md`.

- `AuthorizationEngine.gs`, `Index.html`, `AppAuth.js.html`, `Code.gs`, dan `TestSuite.gs` diperbarui pada tahap 2 untuk permission utang/transfer RK, subtab Profil, dan minimisasi data mitra.

## Batasan yang masih terbuka — jangan dianggap selesai

1. **Manifest tahap 2 baru mencakup halaman dan subset aksi utama, belum seluruh operasi di setiap halaman.** Seluruh tombol dinamis, ekspor, pembatalan, koreksi, persetujuan, dan operasi sekunder masih perlu dipetakan satu per satu ke guard endpoint.
2. **Mitra memiliki mismatch kewenangan.** Endpoint `saveMitra` mengizinkan PETUGAS_UNIT, tetapi form Mitra berada di halaman Profil yang tidak dapat diakses PETUGAS_UNIT. Perlu keputusan apakah hak endpoint dipersempit atau disediakan workflow khusus yang dibatasi unit; jangan membuka seluruh Profil.
3. **Tab internal selain Akun Login belum diaudit satu per satu.** Perlu inventarisasi setiap tab, tombol, form, aksi ekspor, approval, pembatalan, dan koreksi di semua halaman.
4. **Isolasi unit untuk PETUGAS_UNIT belum terbukti penuh.** Bootstrap unit/item dan beberapa endpoint baca sudah dibatasi, tetapi `getPrivateEvidenceBase64()` belum membuktikan relasi file ke unit sehingga bukti unit lain dalam folder tenant berpotensi dibaca bila ID diketahui. Daftar `mitra` tenant-wide juga masih dikirim dalam bootstrap karena skema mitra belum memiliki `kode_unit`. Keduanya harus ditutup sebelum menyatakan isolasi unit tuntas.
5. **Aksesibilitas ikon dan konsistensi ikon visual belum direfaktor.** GUI masih memakai campuran emoji dan simbol teks. Belum dibuat aset ikon raster; langkah yang lebih tepat adalah sistem ikon SVG monokrom yang dapat diakses (label/tooltip, ukuran konsisten, dan source SVG di repo) setelah matriks fitur per role disepakati.
6. Belum dilakukan uji runtime pada deployment/sandbox Google Apps Script. Pemeriksaan JavaScript statis bukan bukti bahwa navigasi dan interaksi berhasil di browser.

## Checklist uji penerimaan manual

- [ ] BPKP_DEV: hanya portal pengembang; seluruh fasilitas pengembang hanya muncul untuk identitas kanonis.
- [ ] BPKP_DEV: ganti konteks tenant dan setiap effective role; menu, tab, dock, dan bottom navigation berubah konsisten.
- [ ] SUPER_ADMIN: hanya dapat membuat/mengelola akun; tidak ada menu konfigurasi sistem, migrasi, atau asisten tenant.
- [ ] DIREKTUR: dapat melihat banner persetujuan dan tab Akun Login.
- [ ] BENDAHARA: tab Akun Login dan tombol Tutup Buku Tahunan tidak tampil.
- [ ] SEKRETARIS: menu transaksi/operasional tidak tampil; area profil dan kepatuhan diuji terhadap guard backend.
- [ ] PENGAWAS: dashboard, riwayat, laporan, billing, manufaktur, LKD, aset, dan kepatuhan read-only; semua tombol tulis tidak tampil.
- [ ] PENASIHAT: dashboard, riwayat, laporan, billing, LKD, dan kepatuhan read-only; semua tombol tulis tidak tampil.
- [ ] PETUGAS_UNIT: halaman operasional sesuai feature flag; data dan aksi hanya pada unit yang ditugaskan; aset read-only; tidak ada pencairan LKD, jurnal umum, retur, tarif, setoran kolektor, atau rollback snapshot.
- [ ] PETUGAS_UNIT: bukti dukung tidak dapat dibaca lintas unit dan data mitra tidak melebihi kebutuhan workflow.
- [ ] Semua role: coba panggil `navigateTenant()` ke halaman yang tidak diizinkan; harus ditolak oleh frontend.
- [ ] BPKP_DEV: ubah satu kebijakan role set di sandbox, login ulang, dan pastikan manifest serta menu berubah sesuai konfigurasi baru.
- [ ] PETUGAS_UNIT: pastikan tab Tagihan & Utang dan panel Transfer RK tidak terlihat, tetapi Pindah Kas/Bank tetap tersedia.
- [ ] SEKRETARIS: pastikan tab Kebijakan tersembunyi, sedangkan Identitas, Pengurus, Unit, dan Publikasi sesuai izin aktif.
- [ ] PETUGAS_UNIT: pastikan unit dan item bootstrap hanya berisi unit yang ditugaskan; coba akses data unit lain melalui endpoint.
- [ ] Semua role: uji layar 360px, 390px, tablet, desktop, keyboard-only, dan reduced-motion.
- [ ] Uji endpoint langsung untuk memastikan backend tetap menolak permintaan tanpa hak walaupun UI dimanipulasi.

## Validasi yang telah dilakukan

- JavaScript statis untuk `AppAuth.js.html`, `AppPwa.js.html`, dan modul frontend utama diperiksa dengan parser JavaScript; lolos pada pemeriksaan tahap ini.
- Belum menjalankan Apps Script, belum menguji browser/runtime, belum mengubah spreadsheet/Drive produksi.
- Tidak ada merge atau deploy.

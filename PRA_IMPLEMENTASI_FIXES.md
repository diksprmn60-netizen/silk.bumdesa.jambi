# Catatan Perbaikan Pra-Implementasi SILK BUMDesa

Tanggal: 1 Desember 2026  
Branch: `feature/ui-redesign-v3`  
Status: perubahan pada branch kerja; belum merge ke `main`, belum deploy.

## 1. Perbaikan yang diterapkan

### A. Hierarki identitas dan administrasi akun
- BPKP_DEV diperlakukan sebagai identitas pengembang tunggal, bukan role tenant yang dapat dibuat melalui UI.
- Login BPKP_DEV ditolak jika ditemukan lebih dari satu akun dengan role tersebut, atau identitas tidak cocok dengan seed `USR-BPKP-001` dan username `APP_CONFIG.DEFAULT_BPKP_USER`.
- Seluruh endpoint administrasi akun menggunakan guard khusus: BPKP_DEV masuk sebagai pengembang; Super Admin/Direktur masuk melalui guard role tenant.
- Super Admin tidak dapat membuat BPKP_DEV atau Super Admin lain, mengubah akun BPKP_DEV/Super Admin lain, maupun mengubah konfigurasi kewenangan.
- Hanya BPKP_DEV yang dapat membuat atau menetapkan role SUPER_ADMIN.
- Daftar pengguna dan pencarian unit untuk portal BPKP_DEV tidak lagi bergantung pada role simulasi tenant.
- Portal dibedakan secara visual: Portal Pengembang SILK dan Portal Super Admin.

### B. Konfigurasi kewenangan BPKP_DEV
- Ditambahkan `AuthorizationEngine.gs` dan tabel master `tb_authority_policy`.
- BPKP_DEV memperoleh panel khusus untuk mengelola daftar role yang diizinkan pada kelompok guard/endpoint yang memiliki role set sama.
- Setiap kebijakan mensyaratkan referensi dokumen dasar, nama kebijakan, alasan, dan masa berlaku opsional.
- Setiap perubahan membuat versi baru; baris versi sebelumnya tidak ditimpa.
- Guard server membaca kebijakan aktif. Kebijakan nonaktif mengembalikan guard ke default kode. Kegagalan membaca kebijakan aktif ditolak (fail closed).
- Role BPKP_DEV tidak dapat dimasukkan sebagai role tenant dalam konfigurasi.
- Ditambahkan tabel `tb_authorization_audit`, API baca audit khusus BPKP_DEV, dan tampilan riwayat perubahan pada portal pengembang.

### C. Pembatasan cakupan unit
- Trial balance dan buku besar menyaring detail berdasarkan unit yang diizinkan.
- Laporan keuangan membatasi Petugas Unit ke satu unit; permintaan laporan konsolidasi ditolak untuk Petugas dengan beberapa unit sampai memilih unit tertentu.
- Buku pembantu persediaan, mutasi, aset tetap, log penyusutan, piutang, utang, dan deferral menerapkan filter cakupan unit.
- Workspace billing, daftar batch produksi, dan pinjaman LKD menyaring data berdasarkan unit.
- Ringkasan publikasi seluruh entitas dan rekonsiliasi GL tidak lagi tersedia bagi PETUGAS_UNIT.

### D. Pengujian regresi
- Ditambahkan smoke test untuk policy key dan resolusi cakupan unit.
- Pemeriksaan sintaks JavaScript berhasil untuk: `Auth.gs`, `AuthorizationEngine.gs`, `ReportEngine.gs`, `Setup.gs`, `TestSuite.gs`, `UiReadHelpers.gs`, `AppAuth.js.html`, dan `AppSuperAdmin.js.html`.

## 2. Batasan yang belum boleh dianggap selesai

1. **Identitas pengembang perlu diverifikasi sebelum deploy.** Implementasi mengunci akun BPKP_DEV ke ID seed `USR-BPKP-001` dan username konfigurasi `bpkp_dev`. Jika akun aktual pengembang berbeda, perlu migrasi identitas terkontrol sebelum aktivasi; jangan mengubah data produksi secara manual tanpa backup.
2. **Konfigurasi dinamis saat ini berbasis kelompok role-set guard.** Belum mencakup seluruh model kebijakan granular per endpoint, action, scope data, nilai ambang, atau delegasi kewenangan. Kelompok yang dapat dipilih melalui UI berasal dari katalog yang disediakan; guard lain yang tidak masuk katalog masih menggunakan default kode.
3. **Referensi dokumen dasar masih berupa referensi teks.** Sistem mewajibkan nomor/referensi dokumen, tetapi belum memverifikasi keterkaitannya dengan file legal tertentu atau pasal dalam repository dokumen.
4. **Audit otorisasi bersifat append-only pada jalur aplikasi, bukan immutable secara kriptografis.** Pemilik spreadsheet/administrator Google Drive yang memiliki hak edit masih dapat mengubah sheet secara langsung. Proteksi sheet, arsip eksternal, hash-chain, dan retensi independen belum diterapkan.
5. **Endpoint inventory belum selesai secara menyeluruh.** Perbaikan cakupan unit mencakup endpoint yang teridentifikasi pada tahap pra-implementasi dan tidak boleh dianggap sebagai bukti bahwa seluruh endpoint publik telah bebas dari IDOR/unit-scope gap.
6. **Belum dibangun alur snapshot LPJ, review Pengawas/Penasihat, paket Musdes, tindak lanjut temuan, dan mesin rasio.** Komponen tersebut tetap menjadi tahap implementasi berikutnya sesuai rancangan hybrid.
7. **Belum ada validasi runtime terhadap data tenant nyata.** Eliminasi transaksi antar-unit, pemetaan COA, saldo awal, klasifikasi arus kas, aging piutang/utang, dan rekonsiliasi laporan tetap membutuhkan uji data.

## 3. Uji yang masih wajib sebelum merge/deploy

- Jalankan `runPreBetaSmokeTests` pada Apps Script sandbox.
- Uji login BPKP_DEV aktual dan pastikan hanya satu identitas aktif.
- Uji bahwa Super Admin gagal mengakses API konfigurasi kewenangan dan gagal membuat/promosi BPKP_DEV atau SUPER_ADMIN.
- Uji bahwa BPKP_DEV dapat mengubah kebijakan, membuat versi baru, dan melihat jejak audit.
- Uji akses langsung endpoint menggunakan token Petugas Unit terhadap unit lain, termasuk filter kosong, ALL, dan multi-unit.
- Uji bahwa kebijakan aktif benar-benar mengubah hasil otorisasi, kebijakan nonaktif kembali ke default, dan kebijakan malformed ditolak.
- Rekonsiliasi laporan per unit dan konsolidasi pada tenant uji.
- Backup Master DB dan seluruh tenant sebelum migrasi/aktivasi.

## 4. Status perubahan
Perubahan disimpan di branch `feature/ui-redesign-v3`. Tidak ada merge, deployment, atau perubahan langsung pada database produksi yang dilakukan dalam pekerjaan ini.

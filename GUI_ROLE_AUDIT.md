# GUI Role Audit — SILK BUMDesa

Tanggal: 2026-12-02  
Branch: `feature/ui-redesign-v3`  
Status: tahap 4 (rekonsiliasi aksi sensitif) sebagian selesai secara statis; audit ekspor/unduh non-audit-trail dan uji runtime masih berlanjut.

## Tujuan

Memastikan GUI tenant, portal pengembang, navigasi, tab, formulir, tombol dinamis, dan data bootstrap mengikuti izin efektif pengguna. Penyembunyian GUI bukan kontrol keamanan: seluruh operasi dan pembacaan data tetap wajib divalidasi oleh endpoint server.

## Ringkasan temuan dan tindakan

| ID | Temuan | Tindakan |
|---|---|---|
| GUI-01 | Navigasi halaman tidak menggunakan allowlist efektif. | Sidebar, dock, bottom navigation, dan `navigateTenant()` menggunakan manifest halaman dari backend. |
| GUI-02 | Tab Akun Login terlihat untuk role yang tidak memiliki hak administrasi tenant. | Tab hanya tampil bila `profile.users.manage` diizinkan. |
| GUI-03 | Peluncur Asisten SILK tampil pada portal non-tenant. | Peluncur disembunyikan di portal BPKP_DEV/SUPER_ADMIN; pemindahan draft jurnal juga memeriksa permission. |
| GUI-04 | Tab dan form dalam halaman tidak konsisten dengan role endpoint. | Permission manifest diterapkan ke tab, form, tombol, dan handler dinamis yang sudah dipetakan. |
| GUI-05 | Pengawas/Penasihat tidak memperoleh repositori kepatuhan read-only; aksi pencabutan terlihat bagi Bendahara. | Repositori kepatuhan tersedia untuk role pembaca; revisi/tindak lanjut dan pencabutan dipisahkan menurut action permission. |
| GUI-06 | Tab Tagihan & Utang dan panel Transfer RK mewarisi izin transaksi kas umum. | Ditambahkan `transaction.payable.write` dan `transaction.internal_transfer.write`, keduanya default hanya DIREKTUR/BENDAHARA. |
| GUI-07 | Subtab Profil terlihat meskipun form di dalamnya memiliki permission berbeda. | Tab Identitas, SDM, Kebijakan, Unit, Publikasi, dan Akun Login masing-masing memeriksa permission. |
| GUI-08 | PETUGAS_UNIT dapat mengelola master mitra tenant-wide walaupun tidak memiliki halaman Profil; bootstrap juga mengirim data kontak/kredit. | `saveMitra` dibatasi DIREKTUR/BENDAHARA; PETUGAS_UNIT hanya menerima ID, nama, dan peran mitra aktif untuk dropdown transaksi. |
| GUI-09 | Pembacaan bukti hanya memeriksa folder tenant, belum relasi record/unit. | Petugas yang mengetahui ID file dapat mencoba membaca bukti unit lain dalam folder tenant yang sama. | `getPrivateEvidenceBase64()` kini mensyaratkan file direferensikan jurnal dan seluruh jurnal yang memakai file itu berada dalam unit assignment Petugas. Dokumen legal tenant-wide tanpa unit ditolak untuk Petugas (fail closed). |
| GUI-10 | Keputusan jurnal memakai role set ganda dan hard-coded effective role, sehingga perubahan kebijakan BPKP_DEV tidak sepenuhnya berlaku. | `decidePendingJournal_()` memeriksa `DIREKTUR` lagi setelah `requireAuth_()`, sedangkan wrapper approval memakai role set berbeda. | Manifest dan endpoint kini memakai `journalDecisionBaseRoles_()` yang sama; wrapper tidak lagi menambahkan guard redundan dan hard-coded role check dihapus. |
| GUI-11 | Pembuatan versi tarif baru memiliki tingkat risiko lebih tinggi daripada edit tarif biasa, tetapi belum memiliki action key tersendiri. | Endpoint `createVersiTarifBaru()` hanya menerima DIREKTUR, sedangkan UI manifest hanya mendefinisikan `billing.tariff.write` untuk DIREKTUR/BENDAHARA. | Ditambahkan `billing.tariff.version.create` dengan role set bersama `tariffVersionBaseRoles_()`. Belum ditemukan tombol/form versi tarif pada GUI saat ini, sehingga action ini belum dipetakan ke kontrol visual. |
| GUI-12 | Tombol Audit Trail dan Export CSV Lengkap terlihat untuk role yang endpoint-nya tolak. | `getBukuPembantu('AUDIT_TRAIL')` hanya mengizinkan BPKP_DEV, DIREKTUR, PENGAWAS, PENASIHAT, tetapi kedua tombol sebelumnya hanya mengikuti visibilitas halaman Laporan. | Ditambahkan `audit.trail.read`; tombol, handler frontend, manifest, dan endpoint kini memakai role set bersama `auditTrailBaseRoles_()`. |

## Baseline halaman dari manifest

Manifest saat ini mendefinisikan 14 halaman dan 33 aksi. Hak efektif dihitung backend dengan `getConfiguredRolesForGuard_()`, sehingga perubahan kebijakan BPKP_DEV akan tercermin pada bootstrap tenant berikutnya.

| Role efektif | Halaman default |
|---|---|
| BPKP_DEV | Portal Pengembang saat tidak berada dalam konteks tenant; saat simulasi tenant mengikuti effective role yang dipilih. |
| SUPER_ADMIN | Portal administrasi pengguna saja; tidak memperoleh portal tenant. |
| DIREKTUR | Seluruh halaman tenant yang diaktifkan feature flag. |
| BENDAHARA | Workspace tenant keuangan/operasional sesuai manifest; tidak mendapat administrasi akun dan tutup buku tahunan. |
| SEKRETARIS | Dashboard, Riwayat, Laporan, Kepatuhan, Profil; subtab Profil mengikuti action permission masing-masing. |
| PENGAWAS | Dashboard, Billing, Manufaktur, Aset, Riwayat, Laporan, Kepatuhan; aksi tulis hanya bila secara eksplisit diizinkan. |
| PENASIHAT | Dashboard, Billing, LKD, Riwayat, Laporan, Kepatuhan; read-only kecuali kebijakan endpoint yang sah mengatur lain. |
| PETUGAS_UNIT | Dashboard, Transaksi, Dagang, Billing, Manufaktur, LKD, Aset, Riwayat, Laporan, Kepatuhan, Import; data unit mengikuti assignment. |

Catatan:
- Halaman tidak otomatis memberikan semua tindakan di dalamnya.
- Feature flag sektor usaha dapat menyembunyikan halaman walaupun permission role mengizinkan.
- BPKP_DEV tetap identitas pengembang tunggal. Dalam konteks tenant, manifest dihitung terhadap effective role simulasi.
- SUPER_ADMIN hanya untuk administrasi akun; konfigurasi kewenangan, migrasi Master DB, konfigurasi Drive, dan trigger tetap BPKP_DEV.

## Perubahan kode tahap 1–2

- `AuthorizationEngine.gs`: backend membangun manifest `ui_permissions` dari role set endpoint dan kebijakan aktif di Master DB.
- `Code.gs`: bootstrap menyertakan manifest; data mitra PETUGAS_UNIT dipangkas menjadi identitas minimum untuk dropdown transaksi; pengelolaan master mitra tidak lagi mengizinkan PETUGAS_UNIT.
- `AppAuth.js.html`: helper manifest untuk halaman/aksi/subtab; navigasi desktop, dock, bottom navigation, dan tombol tab mengikuti hak efektif.
- `Index.html`: permission diterapkan pada formulir, tab transaksi, transfer RK, tab Profil, billing, LKD, aset, akrual, import, dan kepatuhan.
- `AppBillingOps.js.html`, `AppImport.js.html`, `AppCompliance.js.html`, `AppAssistant.js.html`: tombol/handler dinamis memeriksa permission sebelum menjalankan aksi atau mengisi form.
- `Auth.gs`: pembacaan bukti oleh PETUGAS_UNIT memerlukan referensi pada `tb_jurnal_header` dan validasi `kode_unit` terhadap assignment; file yang tidak terikat record/unit ditolak.
- `TestSuite.gs`: regression test coverage role set dan isolasi bukti unit, ditambah batas default untuk utang, transfer RK, master mitra, jurnal, dan aset.
- `UI_PERMISSION_MANIFEST.md`: katalog permission dan gap audit.

## Validasi tahap ini

- Regression helper `testTenantUiPermissionRoleSetCoverage_()` sebelumnya berhasil dijalankan dalam harness JavaScript lokal: **14 halaman, 31 aksi**. Setelah tahap 4, ditambahkan satu action key tarif dan assertion keselarasan role set approval; test terbaru belum dijalankan di Apps Script.
- Semua `data-ui-permission` yang ditemukan di `Index.html` cocok dengan definisi manifest.
- Semua referensi `canAccessUiPermission_()` yang diperiksa memiliki definisi permission.
- Pemeriksaan sintaks statis sebelumnya lulus untuk 10 modul frontend/backend yang diubah.
- Belum menjalankan Google Apps Script runtime, browser end-to-end, atau pengujian akun nyata.
- Tidak ada perubahan Master Database/Drive produksi, merge, atau deployment.

## Batasan yang masih terbuka

1. **Audit CRUD endpoint belum selesai.** Aksi keputusan jurnal, koreksi jurnal, pencabutan dokumen, rollback import, tutup buku, dan akses Audit Trail telah ditelusuri; ekspor, unduh, hapus, pembatalan, serta aksi sekunder masih perlu rekonsiliasi menyeluruh.
2. **Lampiran tenant-wide untuk PETUGAS_UNIT:** file kepatuhan/legal tanpa relasi `kode_unit` sengaja tidak dapat dibuka oleh Petugas. Jika dibutuhkan, harus dibuat izin baca dokumen tata kelola yang terpisah dan eksplisit; jangan melemahkan pemeriksaan unit bukti transaksi.
3. **Mitra belum memiliki kode unit.** Petugas hanya menerima identitas minimum, tetapi pilihan mitra masih tenant-wide karena skema master tidak memiliki `kode_unit`. Jika mitra perlu dibatasi per unit, perlu desain relasi dan migrasi data tersendiri.
4. **Pembacaan unit:** seluruh widget dan endpoint perlu diuji pada skenario assignment ALL, satu unit, beberapa unit, unit nonaktif, dan assignment kosong/tidak valid.
5. **Perubahan kebijakan:** manifest di browser dapat stale sampai bootstrap/reload berikutnya. Endpoint tetap memeriksa kebijakan aktif pada setiap permintaan; UI perlu mekanisme refresh agar perubahan segera tercermin.
6. **Konsistensi UI:** beberapa panel dapat tetap menampilkan judul/kartu meskipun form di dalamnya disembunyikan. Perlu audit layout read-only vs write-workspace agar tidak menghasilkan kartu kosong.
7. **Aksesibilitas visual:** ikon masih campuran emoji/simbol. Tahap ikon SVG monokrom, label aksesibel, fokus keyboard, kontras, dan ukuran konsisten belum dilakukan.
8. **Uji runtime:** perlu pengujian layar 360px, 390px, tablet, desktop, keyboard-only, reduced-motion, serta pemanggilan endpoint langsung dengan akun tiap role.

## Checklist penerimaan berikutnya

- [ ] BPKP_DEV: ubah satu role set kebijakan di sandbox; reload tenant dan verifikasi menu, tab, tombol, serta endpoint berubah konsisten.
- [ ] Verifikasi approval/reject/return jurnal memakai role set `transaction.approve` yang sama pada manifest dan endpoint.
- [ ] Verifikasi `createVersiTarifBaru` hanya muncul/berhasil untuk role yang diizinkan oleh `billing.tariff.version.create`.
- [ ] SUPER_ADMIN: hanya administrasi pengguna; tidak ada portal developer atau tenant.
- [ ] DIREKTUR: approval jurnal, koreksi, administrasi akun, dan tutup buku sesuai hak.
- [ ] BENDAHARA: tidak ada administrasi akun dan tutup buku; utang/transfer RK sesuai kebijakan.
- [ ] SEKRETARIS: tab Kebijakan tidak tampil secara default; Identitas, SDM, Unit, Publikasi, dan Kepatuhan mengikuti permission.
- [ ] PENGAWAS/PENASIHAT: data baca tersedia; semua aksi tulis tersembunyi dan endpoint menolak.
- [ ] PETUGAS_UNIT: Tagihan & Utang dan Transfer RK tidak tampil; Pindah Kas/Bank tetap tersedia.
- [ ] PETUGAS_UNIT: master mitra tidak dapat diubah dan bootstrap tidak memuat kontak/alamat/batas kredit.
- [ ] PETUGAS_UNIT: data dan bukti jurnal unit lain tidak dapat dibaca melalui UI maupun pemanggilan endpoint langsung; lampiran legal tenant-wide tetap ditolak kecuali kebijakan khusus dibuat.
- [ ] Uji unit scope ALL, satu unit, multi-unit, unit nonaktif, dan scope invalid.
- [ ] Uji seluruh halaman dan interaksi pada mobile, tablet, desktop, keyboard-only, dan reduced-motion.

# Runbook Migrasi Master Database SILK BUMDesa

## Ruang lingkup

Modul `MasterDbMigration.gs` menyediakan migrasi aditif struktur Master DB dan sinkronisasi data referensi. Semua endpoint mutasi dan review COA dilindungi `requireBpkpDeveloper_(token)`; Super Admin tidak dapat menjalankannya.

## Kebijakan data

1. **Schema:** sheet baru dibuat; kolom yang belum ada ditambahkan di sisi kanan. Kolom dan data lama tidak dihapus, dipindahkan, atau ditimpa. Header duplikat memblokir migrasi.
2. **Wilayah:** upsert berdasarkan `kode_desa`. Record baru ditambahkan; record berubah diperbarui; record sama dilewati. Record yang tidak ada pada CSV tidak dihapus.
3. **COA:** akun baru ditambahkan berdasarkan `kode_akun`; akun existing yang berubah masuk `tb_master_data_change_review` berstatus `PENDING`. Perubahan existing hanya diterapkan setelah persetujuan BPKP_DEV dengan catatan review wajib.
4. **Backup:** sebelum penerapan, spreadsheet Master DB disalin ke folder backup. Jika backup gagal, proses berhenti sebelum perubahan skema/data.
5. **Audit:** keberhasilan/kegagalan migrasi dan keputusan review dicatat ke `tb_authorization_audit`; setiap penerapan berhasil juga dicatat di `tb_schema_migrations`.

## Cara menjalankan

1. Pastikan CSV referensi terbaru berada di Root Folder Drive dengan nama yang dikenali:
   - `tb_wilayah_jambi_desa.csv`
   - `tb_coa_standar_FINAL.csv` atau `tb_coa_standar.csv`
2. Login dengan akun BPKP_DEV tunggal `USR-BPKP-001 / bpkp_dev`.
3. Buka **Portal Pengembang SILK → Pemeliharaan Master DB**.
4. Klik **Periksa / Refresh Preview**. Tinjau tabel/kolom yang akan dibuat, ringkasan upsert wilayah, perubahan COA, dan error validasi.
5. Isi alasan pelaksanaan, lalu klik **Backup dan Terapkan Migrasi**. Konfirmasi dialog.
6. Setelah sukses, simpan informasi backup dan periksa antrean **Review Perubahan COA**.
7. Untuk setiap usulan COA, bandingkan data saat ini dan usulan. Pilih Setujui atau Tolak, dan isi catatan review.
8. Verifikasi hasil langsung pada Master DB dan tabel audit.

## Endpoint server

- `previewMasterDbMigration(token)`: hanya membaca dan menyusun preview.
- `applyMasterDbMigration(token, reason)`: backup, migrasi aditif, upsert wilayah, penambahan COA baru, antrean review COA existing, audit.
- `getMasterDataChangeReviews(token, status)`: membaca antrean review.
- `reviewMasterCoaChange(token, requestId, decision, note)`: menyetujui/menolak perubahan COA dengan pemeriksaan stale-data.

## Pengamanan setup ulang

`runInitialSetup_()` adalah helper internal dan tidak dapat dipanggil dari browser. Wizard pra-login hanya menerima `previewDriveFolderSetup()` dan `submitSystemSetup()` setelah `SETUP_PASSCODE` diverifikasi. Sebelum setup awal, administrator teknis wajib mengatur `SETUP_PASSCODE` melalui Project Settings → Script Properties. Tidak ada fallback ke kesamaan email Active User/Effective User karena perilaku itu bergantung pada mode deployment. Fungsi maintenance dan trigger juga menggunakan nama internal berakhiran `_` agar tidak dapat dipanggil langsung oleh klien.\n\nSetup ulang tidak mengimpor ulang CSV apabila tabel referensi telah berisi data; pada Master DB yang telah memiliki pengguna, impor CSV selalu dilewati. Gunakan workflow migrasi di atas untuk pembaruan terkontrol. Jangan menghapus atau mengganti spreadsheet Master DB secara manual.

## Batasan dan kontrol sebelum produksi

- Proses Google Sheets bukan transaksi database ACID. Backup dibuat sebelum perubahan, tetapi kegagalan di tengah penerapan memerlukan pemulihan manual dari backup setelah investigasi.
- Backup migrasi tidak otomatis dihapus/dirotasi oleh workflow ini.
- CSV harus memiliki header kolom sesuai schema yang diwajibkan; preview memblokir kolom wajib yang hilang dan key duplikat.
- Validasi ini belum menggantikan uji runtime pada Apps Script, uji hak akses akun nyata, dan rekonsiliasi data terhadap sumber resmi.
- Jangan merge atau deploy sebelum runtime smoke test, uji pada salinan Master DB, dan verifikasi manual backup/restore selesai.

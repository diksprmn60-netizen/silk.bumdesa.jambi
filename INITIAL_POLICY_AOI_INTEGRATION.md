# Integrasi Initial Policy Assessment ke Modul Kepatuhan & AOI

**Branch:** `feature/ui-redesign-v3`  
**Status:** Keputusan desain disetujui; spesifikasi integrasi  
**Prinsip:** Tidak membuat menu/modul AOI baru. AOI menjadi register tindak lanjut terpadu di dalam modul **Kepatuhan & Area of Improvement** yang sudah ada.

## 1. Temuan kondisi saat ini

- `ComplianceEngine.gs` sudah membangun AOI dari kekurangan dokumen legal/tata kelola melalui `buildDokumenAoiSummary_()`.
- `AppCompliance.js.html` dan halaman `page-kepatuhan` di `Index.html` sudah menampilkan matriks AOI serta repositori dokumen berversi.
- AOI saat ini pada dasarnya merupakan hasil kalkulasi dari status dokumen. Belum ada register AOI umum yang menyimpan pemilik tindakan, akar sebab, rencana aksi, validasi bukti, keputusan menerima risiko, dan histori status secara append-only.
- `InitialPolicyCatalog.gs` menyediakan 28 rekomendasi kebijakan dalam domain akuntansi, pengadaan, kewenangan, kas/bank, dan pelaporan, tetapi belum terhubung ke UI, penyimpanan, atau siklus AOI.

**Implikasi:** jangan membangun AOI kedua. Perluas modul kepatuhan yang ada agar dokumen legal, asesmen kebijakan, dan temuan lain menggunakan satu register AOI.

## 2. Struktur pengalaman pengguna terpadu

Satu halaman **Kepatuhan & AOI** dengan empat area:

1. **Ringkasan** — KPI dokumen, status asesmen kebijakan, AOI terbuka, AOI lewat target, AOI menunggu validasi.
2. **Asesmen kebijakan awal** — daftar rekomendasi SILK per domain; pengguna mencatat kondisi: `AVAILABLE`, `NOT_AVAILABLE`, `NOT_DECIDED`, `NO_DOCUMENT`, `CONFLICTING_RULE`, `NOT_IMPLEMENTED`, atau `NEEDS_LEGAL_REVIEW`; mengisi dasar/bukti dan keputusan sementara/aktual.
3. **Register AOI terpadu** — seluruh gap dokumen dan gap kebijakan dalam satu tabel, dapat difilter menurut sumber, domain, risiko, PIC, status dan tenggat.
4. **Repositori dan laporan keputusan** — dokumen legal/kebijakan berversi, laporan cetak asesmen, tanda tangan telaah, dan lampiran keputusan Musdes/Musdesus.

Tidak ada menu AOI terpisah. Tombol tindak lanjut pada asesmen kebijakan membuka atau memperbarui item di register AOI yang sama.

## 3. Model data yang dituju

### `tb_policy_assessment` — snapshot asesmen per kebijakan

Kolom minimum:
- `assessment_id`, `catalog_version`, `policy_key`, `domain_key`
- `assessment_status`, `current_practice`, `decision_value`
- `legal_basis`, `document_ref_id`, `evidence_ref`
- `assessed_by`, `assessed_at`, `reviewed_by`, `reviewed_at`
- `linked_aoi_id`, `version_no`, `created_at`, `updated_at`

Satu baris aktif per `policy_key`; perubahan penting membuat histori versi, tidak menimpa keputusan lama tanpa jejak.

### `tb_aoi_register` — register tunggal

Kolom minimum:
- Identitas: `aoi_id`, `source_type` (LEGAL_DOCUMENT / POLICY_ASSESSMENT / OTHER), `source_key`, `source_ref_id`
- Temuan: `title`, `gap_description`, `risk_rating`, `root_cause`
- Tindakan: `recommended_action`, `management_action`, `responsible_role`, `responsible_user`, `target_date`
- Bukti: `evidence_required`, `evidence_ref`, `closure_evidence_ref`
- Status: `status`, `linked_decision_id`, `accepted_risk_reason`, `accepted_by`
- Audit: `opened_at`, `opened_by`, `updated_at`, `updated_by`, `closed_at`, `closed_by`

Unique logical key: `source_type + source_key` untuk mencegah AOI duplikat dari refresh asesmen.

### `tb_aoi_history` — histori append-only

Kolom minimum: `history_id`, `aoi_id`, `event_type`, `from_status`, `to_status`, `changed_fields_json`, `reason`, `evidence_ref`, `actor_user_id`, `actor_role`, `created_at`, `correlation_id`.

Semua perubahan status, PIC, target, tindakan, keputusan menerima risiko, dan validasi dicatat. Tidak ada hard delete.

## 4. Siklus AOI dan kontrol penutupan

`OPEN → ACTION_PLANNED → IN_PROGRESS → PENDING_VALIDATION → CLOSED`

Cabang: `OPEN/ACTION_PLANNED/IN_PROGRESS → ACCEPTED_RISK` hanya jika alasan tertulis, penilaian risiko residual, pejabat penerima risiko yang berwenang, masa berlaku, dan bukti keputusan tersedia.

- `CLOSED` hanya oleh reviewer/validator independen dari PIC, setelah bukti implementasi diperiksa.
- Keputusan Musdes/Musdesus dapat menjadi `linked_decision_id` dan bukti persetujuan kebijakan, tetapi tidak otomatis menutup AOI.
- AOI `NEEDS_LEGAL_REVIEW` tidak dapat ditutup hanya dengan memilih rekomendasi SILK; harus ada hasil telaah yang terdokumentasi.
- AOI risiko CRITICAL/HIGH memerlukan eskalasi dan kontrol sementara; ketiadaan kebijakan bukan izin untuk transaksi tanpa kontrol.
- AOI dari dokumen wajib dapat disinkronkan ke register berdasarkan `source_type=LEGAL_DOCUMENT`. Ringkasan lama tetap dipakai sebagai sumber deteksi sampai migrasi/sinkronisasi teruji.

## 5. Hak akses

- DIREKTUR/SEKRETARIS/BENDAHARA: input asesmen dan rencana aksi sesuai pembagian tugas tenant.
- PIC: memperbarui progres dan mengunggah bukti untuk AOI yang ditugaskan.
- PENGAWAS/PENASIHAT: read/review sesuai mandat; dapat memberi catatan, bukan otomatis mengubah keputusan operasional.
- Validator: role terpisah dari PIC; validasi penutupan sesuai kebijakan tenant.
- BPKP_DEV: konfigurasi katalog/platform dan dukungan teknis; bukan approver kebijakan tenant atau penerima risiko tenant.
- SUPER_ADMIN: tidak mendapat hak keputusan kebijakan atau AOI hanya karena tugas administrasi akun.

UI permission manifest hanya presentasi. Setiap endpoint wajib menjalankan `requireAuth_()`, otorisasi aksi dan scope tenant di server.

## 6. Alur persetujuan kebijakan dan laporan

1. BUM Desa mengisi asesmen kondisi aktual dan mengunggah referensi.
2. Sistem membuat/memperbarui AOI untuk status yang belum terselesaikan.
3. Pelaksana Operasional dan Bendahara menyusun rekomendasi/rencana; Pengawas dan Penasihat memberi telaah.
4. Item yang secara hukum/AD-ART menjadi kewenangan Musdes/Musdesus dimasukkan ke daftar keputusan forum. Tidak semua kebijakan operasional otomatis dibawa ke Musdes.
5. Hasil forum direkam per item: setuju, setuju dengan perubahan, ditolak, atau ditunda; simpan nomor BA, tanggal, peserta/kuorum, lampiran, dan masa berlaku.
6. SILK mengaktifkan versi kebijakan setelah verifikasi dasar kewenangan dan bukti keputusan oleh pihak berwenang.
7. AOI baru ditutup setelah implementasi dan bukti operasional divalidasi.

Laporan cetak menggabungkan ringkasan asesmen, matriks kebijakan, daftar keputusan, threshold, register AOI, telaah dan tanda tangan. Tanda tangan telaah tidak menggantikan keputusan organ berwenang.

## 7. Tahapan implementasi aman

1. Tambahkan schema registry/migration additive untuk tiga tabel baru; jangan mengubah/menghapus tabel lama.
2. Buat service asesmen dan AOI yang idempotent; gunakan LockService dan pemeriksaan duplikasi.
3. Sinkronkan hasil deteksi dokumen yang sudah ada ke register AOI; pertahankan `tb_dokumen_legal` sebagai histori dokumen.
4. Integrasikan katalog 28 kebijakan ke halaman `page-kepatuhan` dan satu register AOI.
5. Integrasikan laporan cetak dengan data tersimpan (hapus placeholder statis setelah renderer teruji).
6. Tambahkan audit trail, permission manifest, pengujian role matrix, duplikasi, transisi status, self-validation, dan failure/retry.
7. Uji pada tenant sandbox dan spreadsheet salinan; baru setelah hasil uji disetujui pertimbangkan aktivasi.

## 8. Kriteria penerimaan

- Satu halaman dan satu register AOI untuk dokumen, kebijakan, dan sumber lain.
- Refresh asesmen tidak menggandakan AOI.
- Setiap AOI memiliki sumber, risiko, akar sebab, tindakan, PIC, tenggat, bukti dan status.
- Tidak ada PIC yang dapat memvalidasi penutupan AOI miliknya sendiri.
- Keputusan forum dan bukti implementasi tersimpan terpisah.
- Tidak ada kebijakan rekomendasi yang otomatis dianggap telah disahkan.
- Perubahan historis tidak dihapus; jejak aktor/waktu/perubahan tersedia.
- Uji Apps Script dan sandbox lulus sebelum deployment.

## 9. Batas perubahan pada tahap ini

Spesifikasi ini tidak mengubah spreadsheet tenant, Master Database, hak akses produksi, trigger, atau deployment. Implementasi harus tetap berada di `feature/ui-redesign-v3` dan tidak di-merge/deploy tanpa persetujuan eksplisit.

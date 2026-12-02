# Rancangan Modul Perencanaan & Pengendalian Kinerja BUMDesa

Status: keputusan desain disetujui; fondasi backend tahap 1. Branch: `feature/ui-redesign-v3`.

## Keputusan tetap
- Model integrated: rencana strategis, rencana tahunan, program/sasaran, KPI, anggaran, realisasi, analisis deviasi, early warning, dan tindak lanjut.
- Horizon: rencana strategis 3–5 tahun; turunan rencana tahunan; monitoring bulanan.
- Scope: konsolidasi BUMDesa dan per unit usaha.
- Baseline yang disahkan immutable; revisi membuat versi baru dan menyimpan snapshot.
- Data transaksi keuangan aktual berasal dari SILK Accounting, tidak diketik ulang.
- BPKP_DEV mengelola konfigurasi teknis sistem; SUPER_ADMIN hanya administrasi akun.
- Stage 2: BENDAHARA=`create_review`; ARUS_KAS=`separate` (non-additive); PENGESAHAN=`external` (SILK hanya mencatat bukti keputusan forum/pihak berwenang).
- Tidak ada merge/deploy dan tidak ada perubahan Master DB produksi.

## Database tenant
Semua tabel berada di database tenant (Spreadsheet per BUMDesa), bukan Master DB:
1. `tb_plan_header`: header rencana strategis/tahunan, periode, scope, status, versi, dasar penetapan.
2. `tb_plan_objective`: sasaran/program strategis.
3. `tb_plan_kpi`: definisi indikator, baseline, target, satuan, arah kinerja, sumber data.
4. `tb_plan_budget`: header anggaran tahunan per unit/konsolidasi dan versi.
5. `tb_plan_budget_line`: rincian anggaran per bulan, COA, jenis pendapatan/biaya/investasi/kas.
6. `tb_plan_kpi_actual`: realisasi indikator operasional per bulan; transaksi finansial bukan sumber manual.
7. `tb_plan_ews_rule`: ambang batas per indikator/unit.
8. `tb_plan_ews_alert`: alert yang menyimpan nilai target/realisasi dan rule pemicu.
9. `tb_plan_action`: tindakan korektif, PIC, tenggat, bukti, verifikasi.
10. `tb_plan_version`: snapshot JSON baseline tiap versi.
11. `tb_plan_workflow_log`: jejak alur status dan aktor.

Schema tahap 1 dibuat secara lazy-additive saat endpoint perencanaan dipanggil. Sheet baru dibuat; kolom hilang ditambahkan di kanan; kolom/data lama tidak dihapus/ditimpa. Tidak ada operasi pada Master DB.

## Workflow
1. Draft strategis (3–5 tahun) → review substansi → pengesahan sesuai AD/ART, Perdes/Perkades, keputusan Musdes, dan delegasi yang berlaku.
2. Turunkan sasaran ke rencana tahunan dan KPI SMART; tetapkan baseline, target, satuan, arah, formula, sumber, PIC.
3. Susun anggaran per COA, unit, dan bulan; pisahkan anggaran laba-rugi, investasi, modal kerja, dan arus kas.
4. Review sesuai matriks kewenangan tenant. Pengesahan formal berasal dari forum/pihak eksternal yang berwenang; SILK hanya merekam badan/forum, nomor keputusan/notulen, dan tanggal sebagai bukti. Baseline dikunci setelah bukti eksternal dicatat; perubahan menjadi versi baru dengan alasan dan approval baru.
5. Realisasi bulanan; KPI operasional boleh input terkontrol. Realisasi finansial ditarik dari jurnal POSTED, penjualan, pembelian, kas, dan persediaan SILK.
6. Analisis varians, tren, forecast; rule-based EWS; buat action plan; pemilik tindakan tidak memverifikasi sendiri bila segregation of duties diwajibkan.

## Status workflow yang direncanakan
`DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → ACTIVE → CLOSED`.
Penolakan: `RETURNED`; revisi setelah approval: versi baru, bukan edit baseline. Tahap 1 hanya membuat draft dan mencatat KPI aktual untuk rencana APPROVED; mekanisme pengesahan formal ditahan sampai matriks kewenangan dokumen tenant ditetapkan.

## Permission manifest (default; BPKP_DEV dapat mengubah role-set melalui policy resmi)
- Page `planning`: DIREKTUR, BENDAHARA, SEKRETARIS, PENGAWAS, PENASIHAT, PETUGAS_UNIT.
- `planning.plan.write`: DIREKTUR, SEKRETARIS, BENDAHARA (`create_review`); creator tidak dapat mereview rencananya sendiri.
- `planning.budget.write`: DIREKTUR, BENDAHARA.
- `planning.actual.write`: DIREKTUR, BENDAHARA, PETUGAS_UNIT (unit assignment wajib).
- `planning.review`: DIREKTUR, PENGAWAS, PENASIHAT, BENDAHARA; reviewer harus berbeda dari creator.
- `planning.action.write`: DIREKTUR, BENDAHARA, PETUGAS_UNIT (unit assignment wajib).
- SUPER_ADMIN tidak memperoleh akses tenant planning. BPKP_DEV hanya lewat simulasi role tenant.

## Integrasi
- COA: mapping baris anggaran ke `kode_akun`, validasi terhadap `tb_coa_aktif` dan konsistensi `golongan`/`sub_tipe`/`kategori_lak_default` dengan kategori anggaran. Implementasi harus menormalisasi golongan aktual bernomor (`1 - Aset` sampai `7 - Pendapatan & Beban Lain-lain`); kelompok 7 dibedakan dengan subtype pendapatan/beban; arus kas mengenali prefiks LAK `OP_`, `INV_`, `DAN_`; modal kerja hanya menerima aset lancar dan kewajiban jangka pendek. Jangan mengganti sumber data dengan asumsi enum singkat.
- Accounting: realisasi finansial dari `tb_jurnal_header` status POSTED + `tb_jurnal_detail`; agregasi berdasarkan akun, periode, kode_unit. Hindari double count jurnal antar modul.
- Dagang/billing/manufaktur/LKD: indikator operasional dari sumber modul yang authoritative.
- Cash/bank: forecast arus kas harus mempertimbangkan saldo awal, arus masuk/keluar terjadwal, dan kewajiban jatuh tempo. `ARUS_KAS` adalah tampilan terpisah dan non-additive, tidak dijumlahkan dengan pendapatan/beban/investasi/modal kerja.
- Evidence: simpan referensi bukti dan ikuti kontrol folder tenant/unit.
- AI: hanya penjelas/rekomendasi; tidak menetapkan status alert, tidak mengubah baseline, tidak menyetujui anggaran.

## Early warning tahap 1
KPI kumulatif dibanding target prorata bulan berjalan. Evaluasi V1 dibatasi pada rencana tahunan; KPI strategis multi-tahun dikecualikan sampai target tahunan diturunkan dan disimpan per tahun. Default HIGHER: WARNING di bawah 80%, DANGER di bawah 60%; LOWER: WARNING di atas 100%, DANGER di atas 120%. Rule V1 eksplisit, bukan model prediktif. Periode tanpa input realisasi menghasilkan status `NO_DATA`, bukan langsung dianggap kinerja nol. Ambang perlu dikalibrasi per jenis KPI sebelum produksi. Alert bersifat idempotent per plan/KPI/periode/rule.

## Tahapan implementasi
- Stage 1: schema tenant additive, draft plan + objective/KPI, input aktual KPI, EWS rule-based dasar, desain dan permission manifest.
- Stage 2 (implementasi awal): GUI role-based; form draft rencana; satu sasaran/KPI utama per rencana pada UI awal; editor anggaran per bulan/COA/unit; budget versioning; pengajuan; review dengan keputusan RETURNED/READY_FOR_RATIFICATION; pencatatan pengesahan eksternal dengan badan/forum, nomor dokumen, dan tanggal; baseline dan anggaran dikunci setelah status APPROVED.
- Stage 2 masih memiliki keterbatasan: editor GUI belum mendukung banyak sasaran/KPI dalam satu submission (API backend menerima array); revisi pasca-pengesahan belum tersedia; belum ada tabel alur multi-approval berdasarkan jenis dokumen; pengesahan dicatat sebagai bukti keputusan eksternal, bukan keputusan yang dibuat aplikasi.
- Role-set backend untuk seluruh endpoint Planning kini memakai `getConfiguredRolesForGuard_`, sehingga perubahan kebijakan BPKP_DEV berlaku di server, bukan hanya menyembunyikan tombol. SUPER_ADMIN tetap dikecualikan; BPKP_DEV harus masuk melalui simulasi role tenant.
- Stage 3: integrasi realisasi akuntansi/operasional otomatis, analisis varians dan forecast.
- Stage 3: integrasi realisasi akuntansi/operasional otomatis, analisis varians dan forecast.
- Stage 4: action plan + verifikasi, dashboard konsolidasi, laporan kinerja.
- Stage 5: AI business advisor grounded pada data, dokumen dasar, dan provenance.

## Keterbatasan dan acceptance
- GUI dan workflow budgeting tahap awal telah ditambahkan; belum ada multi-approval dinamis berbasis dokumen kewenangan, revisi rencana pasca-pengesahan, koreksi KPI berversi, auto-financial aggregation, predictive model, atau AI advisor.
- Tahap 1 belum dieksekusi pada Apps Script runtime; perlu sandbox test dan browser E2E.
- Uji wajib: additive schema/idempotency, duplicate monthly actual rejection, period bounds, unit scope (ALL/satu/beberapa), approved-plan requirement, EWS thresholds/idempotency, tenant isolation, audit fail-closed.


## Keputusan Stage 2 dan hardening (2 Desember 2026)

- BENDAHARA berwenang membuat rencana, menyusun anggaran, mengajukan, dan mereview rencana pihak lain. Pemeriksaan server melarang creator mereview rencananya sendiri.
- ARUS_KAS diperlakukan sebagai proyeksi kas terpisah. `total_arus_kas` tidak masuk ke agregat kategori lain; `total_anggaran` tetap kosong/deprecated sampai definisi akuntansi yang tidak mencampur dimensi tersedia.
- PENGESAHAN bersifat eksternal. SILK mencatat bukti keputusan (badan/forum, referensi keputusan/notulen, tanggal); status internal aplikasi tidak menggantikan pengesahan formal.
- Mutasi anggaran dan transisi submit/review/pencatatan bukti pengesahan diserialisasi dengan ScriptLock. Ini mengurangi race condition tetapi bukan transaksi ACID lintas Google Sheets.
- Validasi budget memeriksa kecocokan kategori terhadap sifat COA. Mapping konservatif harus diuji dengan COA aktual tenant pada sandbox sebelum diterima.

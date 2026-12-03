# Paket Kebijakan Rekomendasi Standar SILK BUM Desa

**Versi:** 1.0.0 — **Status:** Rekomendasi SILK, belum disahkan.

## Prinsip
1. Rekomendasi tidak menggantikan peraturan, AD/ART, Perdes, keputusan Musdes/Musdesus, kontrak, atau standar akuntansi.
2. Ketiadaan kebijakan bukan izin transaksi bebas. Gunakan kontrol sementara konservatif dan tahan transaksi berisiko tinggi sampai kewenangan jelas.
3. Tidak ada angka threshold nominal universal yang ditetapkan SILK. Nilai ditentukan BUM Desa berdasarkan AD/ART, skala usaha, anggaran, risiko dan keputusan organ berwenang.
4. Setiap kebijakan memiliki versi, tanggal efektif, pengusul, penelaah, dasar dokumen, keputusan forum, dan jejak perubahan.

## Rekomendasi standar

| Domain | Baseline rekomendasi | Mitigasi bila belum diputuskan |
|---|---|---|
| Kerangka akuntansi | Evaluasi kelayakan SAK EP berdasarkan kriteria entitas; jangan otomatis menganggap semua BUM Desa memenuhi | Tandai NEEDS_ACCOUNTING_FRAMEWORK_REVIEW; laporan tetap draft sampai diputuskan |
| Basis pengakuan | Akrual untuk laporan keuangan tujuan umum; arus kas disajikan terpisah | Jangan campur forecast arus kas dengan pendapatan/beban |
| Periode | Tahun kalender sebagai baseline, kecuali dasar sah menyatakan lain | Konfirmasi AD/ART dan histori tahun buku |
| Pendapatan | Berdasarkan substansi dan terpenuhinya kewajiban penyerahan barang/jasa; uang muka bukan otomatis pendapatan | Kontrak/termin yang tidak jelas masuk review |
| Persediaan | FIFO atau rata-rata tertimbang konsisten; perpetual bila layak; stock opname terjadwal | Kartu stok/metode tidak tersedia menjadi AOI |
| Aset tetap | Biaya perolehan; kapitalisasi berdasar definisi aset, masa manfaat dan materialitas | Jangan hardcode nominal kapitalisasi |
| Penyusutan | Garis lurus bila mewakili pola manfaat; umur manfaat per kelas aset | Aset tanpa umur manfaat masuk review |
| Piutang | Aging, bukti penagihan, evaluasi penurunan nilai, penghapusan dengan otorisasi | Penghapusan ditahan sampai persetujuan khusus |
| Pengadaan | Rencana/anggaran, pembandingan proporsional, pemisahan tugas, bukti lengkap | Pemasok tunggal/darurat perlu justifikasi dan review |
| Maker-checker | Tidak boleh self-approval; Bendahara review administrasi/anggaran sesuai mandat | Bila SDM terbatas gunakan review independen dan bukti kontrol kompensasi |
| Kas/bank | Setor penerimaan cepat, batas kas, rekonsiliasi bank minimal bulanan secara independen | Selisih belum selesai menjadi AOI |
| Pelaporan | Tutup buku bulanan; laporan semesteran/tahunan sesuai aturan; laporan tahunan ditelaah Penasihat dan Pengawas | Status tetap draft/under review sampai proses formal selesai |

## Kewenangan
Jangan mengirim semua keputusan ke Musdes. PP 11/2021 membagi kewenangan antara Musdes/Musdesus, pelaksana operasional, Penasihat dan Pengawas. Musdes/Musdesus merupakan pemegang kekuasaan tertinggi dan memiliki kewenangan tertentu menurut Pasal 16–17. Pelaksana operasional mengelola kegiatan dalam batas AD/ART dan keputusan forum. Penasihat dan Pengawas melakukan telaah/pengawasan serta persetujuan tertentu sesuai PP dan AD/ART.

Pemicu review khusus: penyertaan modal; pinjaman tertentu; kerja sama/investasi tertentu; program kerja yang memerlukan persetujuan forum; pembagian/penggunaan laba; penutupan unit; penutupan kerugian dengan aset; pihak berelasi; penghapusan aset/piutang material; dan transaksi di luar anggaran. Daftar ini adalah trigger untuk memeriksa dasar kewenangan, bukan klaim bahwa seluruhnya selalu harus diputus Musdes.

## Threshold
Tentukan rentang per kelas transaksi, dasar hitung (nilai transaksi/kontrak/agregat pemasok), pengusul, pemeriksa, approver, trigger nonnominal, dasar keputusan dan masa berlaku. Validasi rentang tidak overlap, tidak ada gap tidak disengaja, batas inklusif/eksklusif eksplisit, larangan memecah transaksi, dan maker berbeda dari approver.

## Laporan formal
Output laporan harus berisi identitas, periode, versi; ringkasan eksekutif; daftar dokumen dasar; matriks kondisi saat ini/rekomendasi/keputusan/bukti; matriks kewenangan; AOI; catatan pembatasan; tanda tangan Direktur/Pelaksana Operasional dan Bendahara; telaah/tanda tangan Pengawas dan Penasihat; serta lampiran keputusan Musdes/Musdesus (nomor berita acara, tanggal, keputusan per item, perubahan, masa berlaku, daftar hadir dan bukti).

Tanda tangan pengurus, Pengawas, dan Penasihat merupakan bukti penyusunan/telaah. Itu tidak menggantikan keputusan Musdes/Musdesus untuk hal yang menjadi kewenangannya.

## AOI (Area of Improvement)
AOI dipakai untuk setiap kebijakan yang tidak tersedia, belum diputuskan, tidak memiliki dokumen, bertentangan, belum diterapkan, atau perlu telaah hukum/akuntansi. Field minimum: aoi_id, policy_key, gap_description, risk_rating, root_cause, recommended_action, responsible_role, target_date, evidence_required, status, linked_decision_id, closure_evidence_id.

Siklus AOI: OPEN → ACTION_PLANNED → IN_PROGRESS → PENDING_VALIDATION → CLOSED atau ACCEPTED_RISK. AOI hanya ditutup setelah bukti implementasi diverifikasi; keputusan forum saja belum membuktikan kontrol telah berjalan.

## Sumber rujukan
- PP 11/2021: https://peraturan.bpk.go.id/Details/161841/pp-no-11-tahun-2021
- Permendesa PDTT 3/2021: https://peraturan.bpk.go.id/Details/199689/permendesa-pdtt-no-3-tahun-2021
- IAI — SAK Entitas Privat: https://web.iaiglobal.or.id/SAK-IAI/Tentang%20SAK%20Entitas%20Privat%20%28EP%29

Verifikasi kembali status perubahan peraturan nasional dan lokal sebelum katalog diaktifkan untuk produksi.
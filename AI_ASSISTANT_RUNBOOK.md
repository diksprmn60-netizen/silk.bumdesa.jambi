# Asisten Akuntansi SILK — konfigurasi & batasan MVP

## Mode
- TRANSAKSI: memahami transaksi, meminta klarifikasi, merekomendasikan COA, dan menyusun draft jurnal.
- KONSULTASI: menjawab pertanyaan akuntansi dan memberi simulasi/perhitungan.
- Keduanya menggunakan satu panel percakapan; pergantian mode menghapus konteks percakapan di browser.

## Konfigurasi provider
Atur di Apps Script > Project Settings > Script Properties:
- `SILK_AI_API_KEY` (wajib; rahasia, server-side)
- `SILK_AI_MODEL` (opsional; default `gpt-4o-mini`)
- `SILK_AI_BASE_URL` (opsional; default `https://api.openai.com/v1`)

Provider harus mendukung endpoint OpenAI-compatible `POST /chat/completions` dan `response_format: {type:"json_object"}`.
Jangan pernah menaruh API key di HTML, JavaScript browser, Spreadsheet, atau pesan percakapan.

## Batasan keamanan
- Backend memerlukan sesi SILK valid dan database tenant aktif.
- Prompt hanya memuat COA akun DETAIL aktif, kebijakan tahun buku ringkas, dan unit yang boleh diakses.
- Backend memvalidasi ulang setiap kode COA yang direkomendasikan terhadap COA tenant aktif.
- Draft jurnal tidak pernah diteruskan ke `postJournalCore_` dan tidak memiliki tombol posting.
- Perhitungan dalam `calculations` dihitung ulang oleh parser aritmetika server yang tidak menggunakan `eval`.
- Input percakapan dibatasi 2.000 karakter per pesan; paling banyak 10 pesan terakhir dikirim.
- Percakapan dikirim ke penyedia AI eksternal. Jangan masukkan data pribadi, kredensial, atau bukti transaksi yang memuat informasi sensitif.
- Respons AI bukan opini hukum atau persetujuan akuntansi. User tetap bertanggung jawab atas verifikasi dan pembukuan.

## Pengujian sandbox sebelum aktivasi
1. Tanpa `SILK_AI_API_KEY`, endpoint harus mengembalikan AI_NOT_CONFIGURED tanpa error atau perubahan data.
2. Sesi tidak valid harus ditolak; user tanpa tenant database harus ditolak.
3. Coba kedua mode; uji permintaan yang ambigu harus menghasilkan pertanyaan klarifikasi.
4. Coba akun palsu/nonaktif/akun HEADER: backend harus membuang rekomendasi tersebut.
5. Uji draft jurnal tidak balance: UI harus menandai tidak seimbang dan tidak ada posting.
6. Uji ekspresi hitung dengan +, -, *, /, kurung, pembagian nol, karakter asing, dan ekspresi terlalu panjang.
7. Pastikan tidak ada API key dalam source frontend, response browser, atau log.
8. Pastikan tidak ada baris jurnal, audit trail transaksi, atau Master Database yang berubah setelah percakapan.

## Keterbatasan MVP
- Belum melakukan autofill formulir transaksi.
- Belum menyimpan riwayat percakapan ke database.
- Belum mengindeks SOP/AD-ART/Perdes/Perkades atau dokumen kebijakan sebagai knowledge base; jawaban regulasi harus diperlakukan sebagai penjelasan umum kecuali sumber tenant diintegrasikan.
- Tidak ada posting jurnal, pembayaran, approval, atau tindakan mutasi data melalui bot.
- Perlu validasi kompatibilitas provider dan biaya penggunaan sebelum produksi.

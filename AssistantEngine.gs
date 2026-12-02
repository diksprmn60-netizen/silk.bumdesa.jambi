/**
 * SILK AI Assistant — server-side orchestration.
 * AI may interpret and recommend; only deterministic SILK engines may validate/post.
 * Required Script Properties: SILK_AI_API_KEY. Optional: SILK_AI_MODEL, SILK_AI_BASE_URL.
 */
function assistantGetConfig(token) {
  requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  return { ok: true, configured: !!PropertiesService.getScriptProperties().getProperty('SILK_AI_API_KEY') };
}

function assistantChat(token, payload) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const input = payload || {};
  const mode = String(input.mode || '').toUpperCase();
  if (!['TRANSAKSI', 'KONSULTASI'].includes(mode)) throw new Error('Mode asisten tidak valid.');
  const messages = Array.isArray(input.messages) ? input.messages.slice(-10) : [];
  if (!messages.length) throw new Error('Pesan percakapan belum tersedia.');
  const cleanMessages = messages.map(function (m) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m && m.content || '').trim();
    if (!content || content.length > 2000) throw new Error('Setiap pesan wajib 1–2.000 karakter.');
    return { role: role, content: content };
  });
  if (cleanMessages[cleanMessages.length - 1].role !== 'user') throw new Error('Pesan terakhir harus berasal dari pengguna.');

  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty('SILK_AI_API_KEY');
  if (!apiKey) return { ok: false, code: 'AI_NOT_CONFIGURED', message: 'Asisten AI belum dikonfigurasi. BPKP_DEV perlu mengisi SILK_AI_API_KEY pada Script Properties Apps Script.' };
  const model = props.getProperty('SILK_AI_MODEL') || 'gpt-4o-mini';
  const baseUrl = (props.getProperty('SILK_AI_BASE_URL') || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const coaRows = readTableAsObjects_(ss, 'tb_coa_aktif').filter(function (r) {
    return String(r.status_aktif || '').toUpperCase() === 'AKTIF' &&
      String(r.tipe_baris || '').toUpperCase() === 'DETAIL';
  }).slice(0, 350).map(function (r) {
    return { kode_akun: String(r.kode_akun), nama_akun: String(r.nama_akun), golongan: String(r.golongan || ''), sub_tipe: String(r.sub_tipe || ''), saldo_normal: String(r.saldo_normal || '') };
  });
  if (!coaRows.length) throw new Error('COA akun detail aktif tidak ditemukan pada tenant ini.');

  const policy = getActivePolicy_(ss, session);
  const units = readTableAsObjects_(ss, 'tb_unit_usaha').filter(function (u) {
    return String(u.status_aktif || '').toUpperCase() === 'AKTIF';
  }).filter(function (u) {
    try { assertUnitAccess_(session, u.kode_unit); return true; } catch (e) { return false; }
  }).map(function (u) { return { kode_unit: String(u.kode_unit), nama_unit: String(u.nama_unit), sektor: String(u.sektor_akuntansi || '') }; });

  const systemPrompt = [
    'Anda adalah Asisten Akuntansi SILK BUMDesa. Bahasa utama Indonesia. Jangan pernah mengarang kode akun, saldo, transaksi, kebijakan, dasar hukum, atau fakta.',
    'Konteks tenant dibatasi pada unit yang diberikan. Jangan meminta password, token, API key, NIK, atau data pribadi yang tidak relevan.',
    'Mode: ' + mode + '.',
    mode === 'TRANSAKSI'
      ? 'Bantu memahami transaksi. Identifikasi tanggal, unit, tujuan, objek, nilai, metode pembayaran, pajak, bukti, dan kondisi relevan. Jika fakta yang mengubah perlakuan akuntansi belum jelas, ajukan pertanyaan klarifikasi dan jangan memaksakan jurnal. Rekomendasikan hanya kode akun dari COA yang disediakan. Jurnal hanya draft, tidak boleh posting.'
      : 'Jawab pertanyaan akuntansi dengan penjelasan dan simulasi. Bedakan prinsip umum, kebijakan tenant, dan asumsi. Bila konteks kurang, bertanya. Jangan membuat keputusan hukum final.',
    'Perhitungan: lakukan aritmetika dengan hati-hati. Bila membuat hitungan, sertakan ekspresi aritmetika dalam calculations[].expression. Server akan menghitung ulang ekspresi yang valid.',
    'Keluarkan HANYA JSON valid dengan struktur: {"reply":"string","needs_clarification":boolean,"questions":["string"],"recommendations":[{"kode_akun":"string","nama_akun":"string","reason":"string"}],"journal_draft":{"keterangan":"string","lines":[{"kode_akun":"string","debit":0,"kredit":0,"reason":"string"}]} atau null,"calculations":[{"label":"string","expression":"contoh 125000*3+50000","result":0}],"assumptions":["string"]}.',
    'Jika belum layak menyusun jurnal, journal_draft=null. Maksimum 3 rekomendasi akun dan 5 pertanyaan. Jangan menulis markdown di luar JSON.',
    'Kebijakan tahun buku aktif: ' + JSON.stringify({ tahun_buku: policy.tahun_buku, tanggal_mulai: policy.tgl_mulai_buku, tanggal_akhir: policy.tgl_akhir_buku, batas_kapitalisasi_aset: policy.batas_kapitalisasi_aset, metode_atk: policy.metode_atk || policy.perlakuan_atk || '' }),
    'Unit yang dapat diakses: ' + JSON.stringify(units),
    'COA aktif akun detail (satu-satunya sumber kode akun yang boleh direkomendasikan): ' + JSON.stringify(coaRows)
  ].join('\n');

  const requestBody = {
    model: model,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: systemPrompt }].concat(cleanMessages)
  };
  const response = UrlFetchApp.fetch(baseUrl + '/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + apiKey },
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  const raw = response.getContentText();
  if (status < 200 || status >= 300) {
    console.error('SILK AI provider error HTTP ' + status + '. Response body intentionally omitted.');
    throw new Error('Layanan AI tidak dapat memproses permintaan (HTTP ' + status + '). Periksa konfigurasi provider atau coba kembali.');
  }
  const envelope = JSON.parse(raw);
  const content = envelope && envelope.choices && envelope.choices[0] && envelope.choices[0].message
    ? envelope.choices[0].message.content : '';
  let result;
  try { result = JSON.parse(content); } catch (e) { throw new Error('Respons AI tidak sesuai format terstruktur. Silakan ulangi dengan kalimat lebih sederhana.'); }
  return assistantValidateResult_(result, coaRows);
}

function assistantValidateResult_(result, coaRows) {
  const coaMap = {};
  coaRows.forEach(function (r) { coaMap[r.kode_akun] = r; });
  const recommendations = (Array.isArray(result.recommendations) ? result.recommendations : []).slice(0, 3)
    .filter(function (r) { return !!coaMap[String(r.kode_akun || '')]; })
    .map(function (r) {
      const coa = coaMap[String(r.kode_akun)];
      return { kode_akun: coa.kode_akun, nama_akun: coa.nama_akun, reason: String(r.reason || '').substring(0, 500) };
    });
  let journalDraft = null;
  if (result.journal_draft && Array.isArray(result.journal_draft.lines)) {
    let invalidLineCount = 0;
    const lines = result.journal_draft.lines.slice(0, 12).map(function (ln) {
      const code = String(ln.kode_akun || '');
      const debitRaw = Number(ln.debit);
      const kreditRaw = Number(ln.kredit);
      if (!coaMap[code] || !isFinite(debitRaw) || !isFinite(kreditRaw)) { invalidLineCount++; return null; }
      const debit = Math.round(debitRaw);
      const kredit = Math.round(kreditRaw);
      if (debit < 0 || kredit < 0 || (debit > 0 && kredit > 0) || (debit === 0 && kredit === 0)) { invalidLineCount++; return null; }
      return { kode_akun: code, nama_akun: coaMap[code].nama_akun, debit: debit, kredit: kredit, reason: String(ln.reason || '').substring(0, 300) };
    }).filter(Boolean);
    if (lines.length >= 2) {
      const totalDebit = lines.reduce(function (s, x) { return s + x.debit; }, 0);
      const totalKredit = lines.reduce(function (s, x) { return s + x.kredit; }, 0);
      journalDraft = {
        keterangan: String(result.journal_draft.keterangan || '').substring(0, 500),
        lines: lines,
        total_debit: totalDebit,
        total_kredit: totalKredit,
        invalid_lines: invalidLineCount,
        balanced: invalidLineCount === 0 && totalDebit > 0 && totalDebit === totalKredit,
        status: 'DRAFT_ONLY_NOT_POSTED'
      };
    }
  }
  const calculations = (Array.isArray(result.calculations) ? result.calculations : []).slice(0, 8).map(function (c) {
    const expression = String(c.expression || '').trim();
    const value = assistantEvaluateExpression_(expression);
    return { label: String(c.label || 'Perhitungan').substring(0, 120), expression: expression, result: value };
  });
  return {
    ok: true,
    reply: String(result.reply || 'Saya belum dapat menyimpulkan. Mohon jelaskan kembali.').substring(0, 5000),
    needs_clarification: !!result.needs_clarification,
    questions: (Array.isArray(result.questions) ? result.questions : []).slice(0, 5).map(function (q) { return String(q).substring(0, 500); }),
    recommendations: recommendations,
    journal_draft: journalDraft,
    calculations: calculations,
    assumptions: (Array.isArray(result.assumptions) ? result.assumptions : []).slice(0, 5).map(function (a) { return String(a).substring(0, 500); })
  };
}

/** Safe arithmetic parser: supports + - * / and parentheses; no eval/Function. */
function assistantEvaluateExpression_(expression) {
  if (!expression || expression.length > 120 || !/^[0-9+\-*/().\s]+$/.test(expression)) {
    throw new Error('Ekspresi perhitungan AI tidak valid dan tidak dapat diverifikasi.');
  }
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+\-*/]/g) || [];
  if (tokens.join('') !== expression.replace(/\s+/g, '')) throw new Error('Format ekspresi perhitungan tidak valid.');
  let pos = 0;
  function factor() {
    const t = tokens[pos++];
    if (t === '+') return factor();
    if (t === '-') return -factor();
    if (t === '(') {
      const v = expr();
      if (tokens[pos++] !== ')') throw new Error('Kurung ekspresi tidak seimbang.');
      return v;
    }
    const n = Number(t);
    if (!isFinite(n)) throw new Error('Angka ekspresi tidak valid.');
    return n;
  }
  function term() {
    let v = factor();
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++], rhs = factor();
      if (op === '/' && rhs === 0) throw new Error('Pembagian dengan nol tidak diizinkan.');
      v = op === '*' ? v * rhs : v / rhs;
    }
    return v;
  }
  function expr() {
    let v = term();
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++], rhs = term();
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }
  const value = expr();
  if (pos !== tokens.length || !isFinite(value) || Math.abs(value) > 1e15) throw new Error('Ekspresi tidak dapat dihitung dengan aman.');
  return Math.round(value * 100) / 100;
}

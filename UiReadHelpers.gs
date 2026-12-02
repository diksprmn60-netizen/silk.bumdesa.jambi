/**
 * ============================================================================
 * SISTEM INFORMASI LAPORAN KEUANGAN BUMDesa / BUMDesma / BUMDesma LKD
 * Modul   : UiReadHelpers.gs (Endpoint Baca Terproteksi untuk Antarmuka Web App)
 * ============================================================================
 */

function getRecentJournals(token, filter) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const f = filter || {};
  const statusFilter = f.status_posting ? String(f.status_posting).toUpperCase() : 'ALL';
  const limit = parseInt(f.limit, 10) || 100;

  let headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT' && session.kode_unit_akses !== 'ALL') {
    const allowed = String(session.kode_unit_akses).split(',').map(function (s) { return s.trim().toUpperCase(); });
    headers = headers.filter(function (h) { return allowed.includes(String(h.kode_unit).toUpperCase()); });
  }
  if (statusFilter !== 'ALL') {
    headers = headers.filter(function (h) { return String(h.status_posting).toUpperCase() === statusFilter; });
  }

  const approvalSheet = ss.getSheetByName('tb_jurnal_approval_log');
  if (approvalSheet && approvalSheet.getLastRow() > 1) {
    const logs = readTableAsObjects_(ss, 'tb_jurnal_approval_log');
    const latestByJournal = {};
    logs.forEach(function (log) {
      const key = String(log.id_jurnal || '');
      if (!key) return;
      if (!latestByJournal[key] || String(log.waktu_wib) > String(latestByJournal[key].waktu_wib)) latestByJournal[key] = log;
    });
    headers.forEach(function (h) {
      const log = latestByJournal[String(h.id_jurnal || '')];
      if (log) {
        h.approval_action = log.aksi;
        h.approval_note = log.alasan;
        h.approval_actor = log.aktor_username;
        h.approval_at = log.waktu_wib;
      }
    });
  }
  headers.sort(function (a, b) {
    return String(b.created_at || b.tgl_transaksi).localeCompare(String(a.created_at || a.tgl_transaksi));
  });
  return { ok: true, items: headers.slice(0, limit) };
}

function getBillingWorkspaceData(token, kodeUnit) {
  const session = requireAuth_(token, ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  let unitCode = String(kodeUnit || '').toUpperCase().trim();
  const effectiveRole = getEffectiveRoleForSession_(session);
  const allowedUnits = effectiveRole === 'PETUGAS_UNIT'
    ? String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
    : [];
  if (unitCode) assertUnitAccess_(session, unitCode);
  if (effectiveRole === 'PETUGAS_UNIT' && !unitCode && !allowedUnits.includes('ALL') && allowedUnits.length === 1) unitCode = allowedUnits[0];
  const unitAllowed = function (row) {
    if (unitCode) return String(row.kode_unit || '').toUpperCase() === unitCode;
    if (effectiveRole === 'PETUGAS_UNIT' && !allowedUnits.includes('ALL')) return allowedUnits.includes(String(row.kode_unit || '').toUpperCase());
    return true;
  };

  const tarifs = readTableAsObjects_(ss, 'tb_golongan_tarif').filter(unitAllowed);
  const visibleTarifIds = {};
  tarifs.forEach(function (t) { visibleTarifIds[String(t.id_tarif)] = true; });
  const bloks = readTableAsObjects_(ss, 'tb_tarif_blok').filter(function (b) {
    return !!visibleTarifIds[String(b.id_tarif)];
  });
  const pelanggans = readTableAsObjects_(ss, 'tb_pelanggan').filter(function (p) {
    return unitAllowed(p);
  });
  const plgMap = {};
  pelanggans.forEach(function (p) { plgMap[p.id_pelanggan] = p; });

  const tagihans = readTableAsObjects_(ss, 'tb_tagihan_rutin').filter(function (tg) {
    return unitAllowed(tg) && String(tg.status_bayar) !== 'LUNAS';
  }).map(function (tg) {
    const p = plgMap[tg.id_pelanggan] || {};
    return Object.assign({}, tg, {
      nama_pelanggan: p.nama_pelanggan || '-',
      no_sambungan: p.no_sambungan || '-'
    });
  });

  const kolektorPending = readTableAsObjects_(ss, 'tb_pembayaran_pelanggan').filter(function (byr) {
    return unitAllowed(byr) && String(byr.status_setor) === 'DI_KOLEKTOR';
  }).map(function (byr) {
    const p = plgMap[byr.id_pelanggan] || {};
    return Object.assign({}, byr, {
      nama_pelanggan: p.nama_pelanggan || '-',
      no_sambungan: p.no_sambungan || '-'
    });
  });

  return {
    ok: true,
    tarifs: tarifs,
    tarif_bloks: bloks,
    pelanggans: pelanggans,
    tagihans_belum_lunas: tagihans,
    pembayaran_di_kolektor: kolektorPending
  };
}

function getBatchProduksiList(token) {
  const session = requireAuth_(token, ['DIREKTUR', 'PENGAWAS', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const allowedUnits = getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT'
    ? String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
    : ['ALL'];
  const items = readTableAsObjects_(ss, 'tb_batch_produksi').filter(function (x) {
    return allowedUnits.includes('ALL') || allowedUnits.includes(String(x.kode_unit || '').toUpperCase());
  });
  items.sort(function (a, b) { return String(b.tgl_mulai).localeCompare(String(a.tgl_mulai)); });
  return { ok: true, items: items };
}

function getPinjamanLkdList(token) {
  const session = requireAuth_(token, ['DIREKTUR', 'PENGAWAS', 'PENASIHAT', 'BENDAHARA', 'PETUGAS_UNIT']);
  const ss = getTenantDb_(session);
  const mitraMap = {};
  readTableAsObjects_(ss, 'tb_mitra').forEach(function (m) { mitraMap[m.id_mitra] = m.nama_mitra; });
  const allowedUnits = getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT'
    ? String(session.kode_unit_akses || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)
    : ['ALL'];
  const items = readTableAsObjects_(ss, 'tb_pinjaman_lkd')
    .filter(function (p) { return allowedUnits.includes('ALL') || allowedUnits.includes(String(p.kode_unit || '').toUpperCase()); })
    .map(function (p) {
      return Object.assign({}, p, { nama_mitra_kelompok: mitraMap[p.id_mitra_kelompok] || p.id_mitra_kelompok });
    });
  return { ok: true, items: items };
}

function getBumdesUnitsForAdmin(token, idBumdes) {
  const session = requireUserAdministration_(token);
  let targetDbId = session.db_file_id;
  if (String(session.role || '').toUpperCase() === 'BPKP_DEV' || getEffectiveRoleForSession_(session) === 'SUPER_ADMIN') {
    const reg = getBumdesRegistryById_(getMasterDb_(), String(idBumdes || ''));
    if (!reg || String(reg.status_aktif || '').toUpperCase() !== 'AKTIF' || !reg.db_file_id) {
      return { ok: true, units: [] };
    }
    targetDbId = reg.db_file_id;
  }
  if (!targetDbId) return { ok: true, units: [] };
  const units = readTableAsObjects_(SpreadsheetApp.openById(targetDbId), 'tb_unit_usaha')
    .filter(function (u) { return String(u.status_aktif).toUpperCase() === 'AKTIF'; })
    .map(function (u) { return { kode_unit: u.kode_unit, nama_unit: u.nama_unit, sektor_akuntansi: u.sektor_akuntansi }; });
  return { ok: true, units: units };
}

function listUsersForScope(token) {
  const session = requireUserAdministration_(token);
  const effectiveRole = getEffectiveRoleForSession_(session);
  const isDeveloper = String(session.role || '').toUpperCase() === 'BPKP_DEV';
  if (!isDeveloper && !['SUPER_ADMIN', 'DIREKTUR'].includes(effectiveRole)) {
    throw new Error('FORBIDDEN: Hanya BPKP_DEV, SUPER_ADMIN, atau DIREKTUR yang dapat melihat daftar akun.');
  }
  const masterSs = getMasterDb_();
  let users = readTableAsObjects_(masterSs, 'tb_users');
  if (!isDeveloper && effectiveRole === 'DIREKTUR') {
    users = users.filter(function (u) { return String(u.id_bumdes) === String(session.id_bumdes); });
  }
  if (effectiveRole === 'SUPER_ADMIN' && !isDeveloper) {
    users = users.filter(function (u) {
      return !['BPKP_DEV', 'SUPER_ADMIN'].includes(String(u.role || '').toUpperCase());
    });
  }
  // Jangan pernah kirim salt_hex atau password_hash ke browser!
  const safeUsers = users.map(function (u) {
    return {
      user_id: u.user_id,
      username: u.username,
      nama_lengkap: u.nama_lengkap,
      role: u.role,
      kode_desa: u.kode_desa,
      id_bumdes: u.id_bumdes,
      kode_unit_akses: u.kode_unit_akses,
      status_aktif: u.status_aktif,
      last_login: u.last_login
    };
  });
  return { ok: true, items: safeUsers };
}
function getSessionProfile(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  return {
    ok: true,
    profile: {
      user_id: session.user_id,
      username: session.username,
      nama_lengkap: session.nama_lengkap,
      role: session.role,
      effective_role: session.effective_role || session.role,
      kode_desa: session.kode_desa,
      id_bumdes: session.id_bumdes,
      kode_unit_akses: session.kode_unit_akses,
      jenis_entitas: session.jenis_entitas,
      nama_bumdes: session.nama_bumdes,
      wajib_ganti_password: !!session.wajib_ganti_password
    }
  };
}

function getDashboardAnalytics(token) {
  const session = requireAuth_(token, SECURITY_CONFIG.VALID_ROLES);
  const ss = getTenantDb_(session);
  const policy = getActivePolicy_(ss, session);
  const tglMulai = String(policy.tgl_mulai_buku || (policy.tahun_buku + '-01-01'));
  const tglAkhir = String(policy.tgl_akhir_buku || (policy.tahun_buku + '-12-31'));
  const yrStr = String(policy.tahun_buku || tglMulai.substring(0, 4));

  const units = readTableAsObjects_(ss, 'tb_unit_usaha');
  const unitNameMap = {};
  units.forEach(function (u) { unitNameMap[String(u.kode_unit).toUpperCase()] = u.nama_unit; });

  const headers = readTableAsObjects_(ss, 'tb_jurnal_header');
  const headerMap = {};
  headers.forEach(function (h) {
    if (String(h.status_posting).toUpperCase() === 'POSTED') headerMap[h.id_jurnal] = h;
  });

  const details = readTableAsObjects_(ss, 'tb_jurnal_detail');

  let totalPendapatan = 0;
  let totalBeban = 0;
  let kasBank = 0;
  let piutangAktif = 0;
  let utangAktif = 0;

  const monthlyMap = {};
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  for (let m = 1; m <= 12; m++) {
    const mm = ('0' + m).slice(-2);
    monthlyMap[yrStr + '-' + mm] = { ym: yrStr + '-' + mm, label: monthNames[m - 1], pendapatan: 0, beban: 0, laba: 0 };
  }

  const unitMap = {};

  details.forEach(function (d) {
    const h = headerMap[d.id_jurnal];
    if (!h) return;
    const tgl = String(d.tgl_transaksi || '');
    if (tgl > tglAkhir) return;

    const code = String(d.kode_akun || '');
    const dr = roundRupiah_(d.debit);
    const cr = roundRupiah_(d.kredit);
    const u = String(d.kode_unit || 'PST').toUpperCase();
    const isPenutup = String(h.jenis_jurnal).toUpperCase() === 'PENUTUP';

    if (code.startsWith('1.1.01.') || code.startsWith('1.1.02.')) kasBank += (dr - cr);
    if (code.startsWith('1.1.03.')) piutangAktif += (dr - cr);
    if (code.startsWith('1.1.04.')) piutangAktif += (dr - cr); // kontra piutang
    if (code.startsWith('2.1.') || code.startsWith('2.2.')) utangAktif += (cr - dr);

    if (!isPenutup && tgl >= tglMulai) {
      const ym = tgl.substring(0, 7);
      if (!unitMap[u]) unitMap[u] = { kode_unit: u, nama_unit: unitNameMap[u] || u, pendapatan: 0, beban: 0, laba: 0 };

      if (code.startsWith('4.') || code.startsWith('7.1.')) {
        const val = cr - dr;
        totalPendapatan += val;
        if (monthlyMap[ym]) monthlyMap[ym].pendapatan += val;
        unitMap[u].pendapatan += val;
      } else if (code.startsWith('5.') || code.startsWith('6.') || code.startsWith('7.2.') || code.startsWith('7.3.')) {
        const val = dr - cr;
        totalBeban += val;
        if (monthlyMap[ym]) monthlyMap[ym].beban += val;
        unitMap[u].beban += val;
      }
    }
  });

  const labaBersih = totalPendapatan - totalBeban;
  const marginPct = totalPendapatan > 0 ? Number(((labaBersih / totalPendapatan) * 100).toFixed(1)) : 0;

  const monthly = Object.keys(monthlyMap).sort().map(function (k) {
    const it = monthlyMap[k];
    it.laba = it.pendapatan - it.beban;
    return it;
  });

  const byUnit = Object.keys(unitMap).map(function (u) {
    const it = unitMap[u];
    it.laba = it.pendapatan - it.beban;
    return it;
  }).sort(function (a, b) { return b.laba - a.laba; });

  // 15 transaksi terbaru (untuk tabel dashboard)
  let recent = headers.slice();
  if (getEffectiveRoleForSession_(session) === 'PETUGAS_UNIT' && session.kode_unit_akses !== 'ALL') {
    const allowed = String(session.kode_unit_akses).split(',').map(function (s) { return s.trim().toUpperCase(); });
    recent = recent.filter(function (h) { return allowed.includes(String(h.kode_unit).toUpperCase()); });
  }
  recent.sort(function (a, b) {
    return String(b.created_at || b.tgl_transaksi).localeCompare(String(a.created_at || a.tgl_transaksi));
  });

  return {
    ok: true,
    tahun_buku: yrStr,
    kpi: {
      total_pendapatan: roundRupiah_(totalPendapatan),
      total_beban: roundRupiah_(totalBeban),
      laba_bersih: roundRupiah_(labaBersih),
      margin_profit_pct: marginPct,
      kas_dan_bank: roundRupiah_(kasBank),
      piutang_aktif: roundRupiah_(piutangAktif),
      utang_aktif: roundRupiah_(utangAktif)
    },
    monthly: monthly,
    by_unit: byUnit,
    recent_tx: recent.slice(0, 25)
  };
}

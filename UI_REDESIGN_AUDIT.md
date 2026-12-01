# SILK BUMDesa UI Redesign v3 — Audit & Implementation Notes

## Scope
- Repository: diksprmn60-netizen/silk.bumdesa.jambi
- Base branch: main
- Working branch: feature/ui-redesign-v3
- Approach: balanced redesign
- Audit type: static source inspection; no deployed GAS/browser session was available during this pass.

## Baseline architecture observed
- `Index.html`: application shell, dashboard markup, tenant pages, forms, script includes.
- `Style.css.html`: current design tokens, shell, components, mobile layout, tables and print rules.
- `AppAuth.js.html`: authentication/session UI, tenant/super-admin sidebar construction, navigation, page routing and dashboard analytics loading.
- `AppTxDagang.js.html`: tenant dashboard rendering and transaction-related frontend logic.
- Other frontend modules: `AppCore.js.html`, `AppSuperAdmin.js.html`, `AppBillingOps.js.html`, `AppReportsProf.js.html`, `AppImport.js.html`, `AppCompliance.js.html`, `AppPwa.js.html`, `Help.js.html`.
- GAS server modules include `Code.gs`, `Auth.gs`, `AccountingEngine.gs`, `BillingEngine.gs`, `ReportEngine.gs`, `ComplianceEngine.gs`, `ImportEngine.gs`, and `UiReadHelpers.gs`.

## Static audit findings
1. Topbar mixed page identity, network/offline state, PWA installation, theme, Easy Mode, help and refresh actions in one row.
2. Dashboard renders financial KPI cards plus operational KPI cards, alerts/onboarding and quick actions; information hierarchy can be clearer.
3. Transaction forms have multiple fields and advanced accounting options in one visual flow.
4. Tenant sidebar already uses role/feature-flag-aware item visibility, but group labels can better communicate work domains.
5. Existing mobile rules collapse all 2/3/4-column grids to one column at 900px; this wastes tablet width. Tables intentionally use horizontal overflow and should retain access to full ledger data.
6. Existing Easy Mode/Professional Mode, dark mode, PWA, offline queue, mobile bottom navigation, approval flow and print/report features are established capabilities and should be preserved.

## Implemented on this branch
- Added `StyleRedesign.css.html` as a presentation-only override layer after `Style.css.html`.
- Updated topbar secondary actions into a disclosure menu while preserving existing IDs and onclick handlers.
- Updated tenant sidebar group labels only; page IDs, role/feature visibility logic and navigation routes remain unchanged.
- Applied a compact treatment to secondary dashboard KPI cards.
- Improved spacing, cards, form control touch targets, table scrolling, tablet/mobile breakpoints, focus visibility, reduced-motion handling and print behavior.

## Backend / integration invariants
Do not change these as part of the UI-only work without a separately reviewed requirement:
- Google Apps Script server function names and callServer action strings.
- Request argument order, payload shape and response shape.
- Authentication, session/token lifecycle and BPKP context switching.
- Effective-role and feature-flag visibility rules; server authorization remains authoritative.
- Journal posting, account mapping, debit/credit validation, fiscal-year restrictions, approval and audit-trail behavior.
- Spreadsheet schemas, Drive storage layout, evidence upload flow and report calculations.

## Static checks performed
- All HTML template include names resolve to files in the branch tree.
- No duplicate HTML IDs were found in Index.html.
- All 32 unique form submit handlers referenced by Index.html have matching frontend function declarations.
- Redesign stylesheet braces are balanced and responsive breakpoints are present.
- Original stylesheet loads before redesign stylesheet; frontend JS includes load after both.
- GAS server file Code.gs matches main byte-for-byte at the time of this check; no server-side files were modified in the branch diff.
- Dashboard analytics server call and role visibility logic remain present.

## Remaining implementation work
1. Browser visual QA at desktop, tablet and narrow mobile widths; verify topbar disclosure menu, sidebar drawer, bottom navigation and modal sizing.
2. Redesign transaction forms with progressive disclosure while preserving all existing input IDs, required attributes, change handlers and submit handlers. Do not introduce multi-step submission or intermediate persistence unless reviewed.
3. Refine dashboard alert prioritization and chart/ledger hierarchy without removing compliance, opening balance or approval notices.
4. Audit every dynamic tenant and Super Admin navigation route against role and feature flags.
5. Execute GAS integration tests for transaction posting, approval, evidence upload, report generation, PWA/offline queue and print.
6. Run the existing TestSuite.gs and a controlled end-to-end test against a non-production BUMDesa dataset before merge/deployment.

## Release gate
No merge to `main` until browser QA and GAS end-to-end checks are complete and the owner reviews the resulting UI.


## Dashboard + transaction package (implementation pass 2)
- Added dashboard intro and semantic section headings for financial summary, business analysis and recent activity.
- Preserved existing dashboard alert containers, opening-balance notice, director approval banner, onboarding, KPI mount points, chart mount points, transaction table ID and filter IDs.
- Added a transaction workspace intro and a horizontally scrollable tab strip.
- Added a shared `tx-form` presentation class to the eight core cash / accrual / transfer / agency / general-journal forms. Existing form IDs, submit handler names, field IDs, required attributes, change handlers, select options and payload construction were not intentionally modified.
- Dashboard analytics loader and renderer remain byte-for-byte unchanged from main.
- `AppTxDagang.js.html` remains byte-for-byte unchanged from main.
- All 32 unique form submit handlers referenced in Index.html were checked against declarations across the frontend modules; no missing handlers were found.
- Compared Index.html DOM ID sets, form ID sets and submit-handler sets against main: no IDs or form submit handlers were removed or added.
- Static verification only. No live browser rendering or GAS integration run has been performed.

## Next verification gates
- Validate all eight core transaction forms at desktop, tablet and mobile widths, including conditional prepaid fields, evidence upload controls, and dynamic journal lines.
- Exercise the eight transaction flows against a dedicated test tenant, verify duplicate-submit protection/offline queue behavior, and reconcile resulting journals and audit trails.
- Confirm dashboard chart and recent-transaction rendering with empty, zero-value, and high-volume datasets.


## Perbaikan Alur Persetujuan Jurnal dan Simulasi Role BPKP Dev

Tanggal: 2026-12-01

### Perubahan
- Riwayat jurnal untuk role efektif DIREKTUR menampilkan aksi **Setujui**, **Tolak**, dan **Kembalikan** hanya pada status \`PENDING_APPROVAL\`.
- Penolakan dan pengembalian mewajibkan alasan minimal 5 karakter; alasan, aktor, role simulasi, status sebelum/sesudah, dan waktu WIB dicatat pada sheet append-only \`tb_jurnal_approval_log\`, serta event dicatat di \`tb_audit_trail\`.
- Backend mengunci proses keputusan, membaca ulang status jurnal, dan hanya menerima keputusan jika status masih \`PENDING_APPROVAL\`. Jurnal yang sudah \`POSTED\` tidak dapat ditolak atau dikembalikan melalui endpoint ini.
- Status \`REJECTED\` dan \`RETURNED\` tidak diposting. Jurnal yang dikembalikan harus diperbaiki dan diajukan kembali sebagai transaksi pengganti; antarmuka edit-in-place/resubmit untuk jurnal lama belum disediakan.
- Role BPKP Dev diselaraskan antara frontend dan backend melalui role efektif. Mode \`ALL\` pada tenant dipetakan ke DIREKTUR, bukan wildcard yang melewati seluruh pemeriksaan role backend.
- Simulasi \`PETUGAS_UNIT\` BPKP Dev dapat memilih satu atau lebih unit akses aktif; validasi unit dilakukan server-side.
- Pemeriksaan role efektif diterapkan pada otorisasi endpoint, pembatasan riwayat jurnal/dashboard, manajemen akun, bukti dukung, impor, dan status posting jurnal.

### Pengujian yang dilakukan
- Pemeriksaan sintaks JavaScript pada file \`.gs\` dan modul \`.js.html\` yang diubah.
- Pemeriksaan statis bahwa endpoint keputusan, tombol frontend, validasi alasan, validasi status pending, log keputusan, serta role efektif terhubung.
- TestSuite ditambah smoke test pemetaan role BPKP Dev dan struktur sheet log keputusan.

### Batasan verifikasi
- Smoke test Google Apps Script belum dijalankan pada runtime GAS.
- Belum dilakukan pengujian integrasi terhadap spreadsheet tenant riil, browser visual QA, atau deployment Web App.
- Perubahan berada di branch pengembangan; belum digabung ke \`main\` dan belum di-deploy.

# MIGRATION MAP — DEXTRA v1 (berjalan) → DEXTRA v2 (target)

Dokumen ini memetakan komponen yang **ada hari ini** ke target, dengan cara
migrasi, risiko, dan cara memverifikasinya. Tidak ada baris yang ditulis tanpa
memeriksa berkasnya lebih dulu.

Status per 3 November 2026. Commit acuan: `2f3daf2` + pekerjaan v2 di atasnya.

## 0. Ringkasan status

| Domain | v1 (berjalan) | v2 (target) | Status migrasi |
|---|---|---|---|
| Frontend | `apps/dashboard` (statis) | `apps/web` (Next.js) + dashboard statis | **Berjalan berdampingan dengan peran jelas:** dashboard statis = produk perusahaan di `/dashboard/`; web = landing/live-demo di `/` (topologi kanonik: `AGENTS.md` §2) |
| Backend API | `apps/mcp-server` (JSON-RPC) | FastAPI REST (`/api/v1`; jumlah router kanonik di `AGENTS.md` §2) | **Produksi** — handler MCP berjalan di belakang gateway FastAPI (Explorer + audit) |
| Persistensi | `data/*.json` (historis) | PostgreSQL + SQLAlchemy | **Skema + migrasi ada**; store JSON retired, bukan jalur kedua |
| Governance | `packages/policy-engine` (mandate-engine historis, retired `9b983da`) | `backend/dextra/governance` | **Setara fungsional**, parity test sebagian. |
| Executor | `packages/executor` (historis, retired `9b983da`) | `backend/dextra/modules/execution` | **Outbox simulation** di Python; tidak ada executor TS lagi |
| Audit | `packages/store` → `audit.jsonl` | tabel `audit_events` + hash chain | **Berbeda model**: file vs tabel. v2 punya hash chain. |
| Orchestration | WorkBuddy (markdown) | LangGraph | **Belum dimulai.** |
| Worker | — | `apps/worker` | **Ada**, pemeliharaan (expiry + stuck). Bukan antrean. |

## 1. Frontend

| Aspek | Isi |
|---|---|
| Implementasi existing | `apps/dashboard/` (statis, produk perusahaan di `/dashboard/`) dan `apps/web/` (landing/live-demo) | |
| Path | `apps/web/app/` | |
| Perilaku sekarang | `apps/web` 41 `page.tsx`, data dari `/api/v1`, login sesi + CSRF; dashboard statis memakai probe sesi backend yang sama, fixture demo berlabel bila tanpa sesi | |
| Perilaku target | Sama — capai (peran per permukaan di `AGENTS.md` §2) | |
| Strategi | Satu origin, dua permukaan dengan peran berbeda (`AGENTS.md` §2): dashboard perusahaan + landing/live-demo web; backend dan sesi sama |
| Dependensi | `packages/design-system` (token), `packages/api-client`; `packages/ui` **retired** (commit `0e33fd2`) | |
| Risiko | Peran permukaan tertukar di dokumentasi; mitigasi: topologi kanonik tunggal di `AGENTS.md` §2 |
| Verifikasi | `cd apps/web && pnpm run build`; halaman menampilkan data API nyata; tanpa API menampilkan "tidak tersedia", bukan data contoh; e2e web via `pnpm run test:e2e` | |

Yang sudah dikerjakan: `packages/design-system`, `packages/api-client`
sekarang memegang sumber kanonik, dan dashboard memakainya lewat salinan yang
diverifikasi (`scripts/verify-packages.mjs`). `packages/ui` sudah **retired**
(commit `0e33fd2`) dan tidak lagi memegang sumber kanonik apa pun.

## 2. Backend API

| Aspek | Isi |
|---|---|
| Implementasi existing | `apps/mcp-server/src/{server,auth,handlers}.ts`, JSON-RPC di `127.0.0.1:8765` |
| Perilaku sekarang | 19 tool, otorisasi berbasis scope token, allowlist diturunkan dari kontrak |
| Perilaku target | FastAPI `/api/v1`, REST + SSE, Pydantic, dependency injection |
| Strategi | Endpoint REST ditulis per domain; gateway lama tetap melayani dashboard sampai `apps/web` lengkap |
| Dependensi | `packages/contracts/src/authorization.ts` (sumber kebenaran capability) |
| Risiko | Tidak ada dua UI paralel. Mitigasi: `tests/security/test_authorization_parity.py` membandingkan keduanya dan gagal bila menyimpang. |
| Verifikasi | pytest (`tests/integration/test_migrations.py` lulus di SQLite pada sesi ini); paritas tool→capability identik dengan TS |

Endpoint v2 yang sudah ada: `/overview`, `/agents`, `/work-packages`, `/tasks`,
`/executions`, `/approvals`, `/mandates`, `/policies`, `/audit-events`,
`/permissions`, `/users` (terkunci), `/health`, `/meta`.

## 3. Persistensi

| Aspek | Isi |
|---|---|
| Implementasi existing | `packages/store/src/json-file.ts`, `data/{plans,mandates,approvals,executions}.json`, `data/audit.jsonl` |
| Perilaku sekarang | Baca/tulis seluruh berkas; tidak ada transaksi; tidak ada constraint |
| Perilaku target | PostgreSQL, SQLAlchemy 2.x, Alembic, constraint di level database |
| Strategi | Skema ditulis dari domain, bukan dari bentuk JSON. Migrasi data dibuat **setelah** parity test. |
| Dependensi | `database/migrations`, `database/seeds` |
| Risiko | Bentuk data lama tidak punya kolom yang diwajibkan skema baru (`params_hash`, `nonce`, `idempotency_key`). Sebagian data lama **tidak akan bisa** dimigrasikan tanpa mengarang nilai. |
| Verifikasi | `alembic upgrade head` membuat skema sesuai hitungan kanonik `AGENTS.md` §2; seed idempoten; PostgreSQL belum diverifikasi ulang di sesi ini |

Data lama yang tidak bisa dimigrasikan tanpa mengarang: mandat lama tidak punya
`params_hash` maupun `nonce`, jadi tidak bisa dijadikan mandate v2 yang sah.
Rencana: mandat lama diarsipkan sebagai `legacy_mandate` (read-only), bukan
dipalsukan agar tampak sah.

## 4. Governance

| Aspek | Isi |
|---|---|
| Implementasi existing | `packages/policy-engine/src/rules.ts`; `packages/mandate-engine/src/validate.ts` historis (retired `9b983da`), implementasi sekarang di `backend/dextra/governance` |
| Perilaku sekarang | Reason code: `RECIPIENT_NOT_ALLOWED`, `AMBIGUOUS_RECIPIENT`, `OUTSIDE_OFFICE_HOURS`, `HOLIDAY_CONFLICT`, `FRIDAY_PRAYER_CONFLICT`, `BULK_EGRESS_SUSPECTED`, `INJECTION_QUARANTINED` |
| Perilaku target | `backend/dextra/governance/policy.py` (murni) + `mandate.py` (siklus) |
| Strategi | Port fungsi murni, pertahankan reason code identik, lalu uji determinisme |
| Dependensi | Tidak ada (fungsi murni, tanpa I/O) |
| Risiko | Perbedaan urutan evaluasi mengubah keputusan. Mitigasi: tes "deny mengalahkan review" dan tes determinisme. |
| Verifikasi | 8 tes unit policy; 6 tes siklus mandate (termasuk PARAMS_CHANGED dan REVOKED) |

## 5. Audit

| Aspek | Isi |
|---|---|
| Implementasi existing | `data/audit.jsonl`, ditulis `packages/store` |
| Perilaku sekarang | Append ke berkas, tanpa integritas |
| Perilaku target | Tabel `audit_events`, `seq` unik, `prev_hash`/`entry_hash`, izin DB append-only |
| Strategi | Tulis baru di v2; data lama diimpor sebagai rentetan awal dengan `prev_hash` kosong dan ditandai `imported: true` |
| Risiko | Mengimpor JSONL lama berarti hash-nya tidak bisa diverifikasi terhadap kejadian aslinya. Harus dinyatakan sebagai batas kepercayaan. |
| Verifikasi | `GET /api/v1/audit-events/verify` mengembalikan `{"ok": true, "checked": n}`; tes menyunting baris dan memastikan verifikasi gagal |

## 6. Executor

| Aspek | Isi |
|---|---|
| Implementasi existing | `packages/executor/src/*.ts` historis (retired `9b983da`); implementasi sekarang `backend/dextra/modules/execution` (outbox simulation) |
| Perilaku sekarang | Eksekusi dengan idempotensi; adapter mock |
| Perilaku target | `modules/execution/service.py` |
| Strategi | Port urutan: validasi mandate → cek idempotensi → jalankan → audit |
| Risiko | Urutan yang salah membuka celah. Sudah terjadi saat pengembangan: idempotensi diperiksa setelah validasi, sehingga permintaan ulang ditolak "expired" alih-alih mengembalikan hasil; dan kunci tanpa hash parameter membuat perubahan parameter lolos. Keduanya ditemukan oleh tes, bukan oleh pembacaan kode. |
| Verifikasi | 10 tes integrasi alur tata kelola |

## 7. Orchestration (WorkBuddy → LangGraph)

| Aspek | Isi |
|---|---|
| Implementasi existing | `workbuddy/agents/*.md` (4 spesialis), `workbuddy/mcp.json`, `workbuddy/skills/` |
| Perilaku sekarang | WorkBuddy Desktop sebagai klien orkestrasi; definisi agen berupa prosa |
| Perilaku target | LangGraph dengan checkpoint PostgreSQL |
| Strategi | **Belum dimulai.** Registri agen v2 diisi dari seed (4 spesialis), bukan hasil parsing Markdown — mem-parse prosa berarti mengarang field. |
| Risiko | Tinggi: LangGraph butuh state machine nyata, bukan sekadar definisi peran. |
| Verifikasi | Belum ada. |

## 8. Urutan yang disarankan

1. Selesaikan `apps/web` untuk semua rute — **SELESAI** (41 `page.tsx`, data nyata; verifikasi dengan `cd apps/web && pnpm run build && pnpm run test:e2e`).
2. Pindahkan approval/mandate/execution ke `/api/v1` — **SELESAI** (langsung pakai `/api/v1`, tidak lewat adapter).
3. Parity test `policy-engine` TS vs Python (reason code + keputusan) — belum.
4. PostgreSQL berjalan + migrasi data yang bisa dimigrasikan; arsipkan sisanya — belum.
5. Baru pertimbangkan LangGraph — belum.

Setiap langkah harus lulus tes sebelum langkah berikutnya dimulai.

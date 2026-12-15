# Monorepo Map — aktual vs target (post-cutover)

Dokumen ini memetakan struktur repo **yang benar-benar ada** setelah cutover frontend ke `apps/web`.
Tujuannya mencegah dua kesalahan: mengira fitur sudah ada karena tertulis di target, dan
membuat folder kosong supaya struktur "terlihat" sesuai spesifikasi.

Diperiksa pada: 6 November 2026. Angka di dokumen ini dihitung dari kode, bukan disalin dari dokumen lain.

## 0. Mana yang benar-benar berjalan (jawaban singkat)

Status resmi: **satu origin** — `apps/web` = landing/live-demo di `/`, `apps/dashboard` statis = produk perusahaan di `/dashboard/`, FastAPI di `/api/v1` (topologi kanonik di `AGENTS.md` §2). Handler MCP di belakang gateway FastAPI. Hitungan router/tabel/migrasi mengikuti `AGENTS.md` §2 dan tidak disalin di sini.

**PRODUCTION:**
- `apps/web` (Next.js 16) → `backend/dextra` (FastAPI `/api/v1`; jumlah router kanonik di `AGENTS.md` §2) + `apps/mcp-server` (handler MCP di belakang gateway FastAPI, untuk Explorer/audit).
- Login sesi (`/auth/login`, cookie httpOnly + CSRF) + mode demo (Bearer token env) bila tidak ada sesi.
- State disimpan di PostgreSQL/SQLite via Alembic; store `data/*.json` retired (bukan jalur persistensi kedua).

**Referensi / fondasi:**
- `backend/dextra/**` (FastAPI) + `database/` (Alembic; PostgreSQL **belum diverifikasi ulang di sesi ini**) + `tests/` (pytest). Jumlah-jumlah kanonik: `AGENTS.md` §2.
- `apps/worker` (pemeliharaan berkala — expire mandate + rekap eksekusi macet; **bukan queue**).
- `apps/telegram-adapter` (post-MVP).

Yang **belum terbukti**: Docker, LangGraph. (Store `data/*.json` retired; tidak ada migrasi data dari sana.)

---

## 1. Ringkasan

| Area | Status | Catatan |
|---|---|---|
| TypeScript monorepo (pnpm workspaces) | ADA | `pnpm-workspace.yaml` → `["packages/*", "apps/*"]` (termasuk `apps/mcp-server`). `apps/web` ikut workspace: symlink berfungsi di NTFS drive `D:`. |
| Domain packages | ADA | contracts, policy-engine, plan, design-system, api-client, skill-registry, alerts, audit-export, **office-agent** (historis retired: `mandate-engine`, `executor`, `replay` — commit `9b983da`; `ui`, `workflow` — retired, commit `0e33fd2`) |
| MCP gateway | ADA | `apps/mcp-server`, JSON-RPC di `127.0.0.1:8765`, 19 tool |
| Dashboard statis | **ADA** | Produk perusahaan di `/dashboard/`; peran kanonik di `AGENTS.md` §2. |
| Next.js + design-system | ADA | `apps/web` Next.js 16 (41 `page.tsx`), styling token `packages/design-system`. |
| FastAPI + Pydantic | ADA | `backend/dextra` + `apps/api` di `/api/v1` (jumlah router kanonik di `AGENTS.md` §2). |
| PostgreSQL + SQLAlchemy + Alembic | **SEBAGIAN** | Skema + migrasi Alembic ada (hitungan kanonik di `AGENTS.md` §2); PostgreSQL **belum diverifikasi ulang di sesi ini** |
| LangGraph | **BELUM** | Orkestrasi dipegang WorkBuddy, bukan LangGraph |
| Worker | **ADA** | `apps/worker` — expire mandate + rekap eksekusi macet |
| Tests Python | **ADA** | `tests/` pytest (unit, integration, security); PostgreSQL-only dilewati bila `DEXTRA_TEST_DATABASE_URL` tidak diset |

**Kesimpulan:** satu backend (`backend/dextra` + handler MCP di belakangnya), dua permukaan dengan peran jelas di satu origin (`AGENTS.md` §2).

---

## 2. Struktur aktual

```text
dextra/
├── apps/
│   ├── api/                entrypoint ASGI -> backend/dextra/main.py
│   ├── web/                Next.js 16 (landing/live-demo di /): login sesi, Copilot, Explorer
│   ├── dashboard/          dashboard statis perusahaan di /dashboard/
│   ├── worker/             worker pemeliharaan
│   ├── mcp-server/         gateway JSON-RPC + auth + origin policy
│   └── telegram-adapter/   channel adapter (post-MVP)
├── backend/dextra/         FastAPI: core, database, models, repositories,
│                           governance, mcp, modules, main.py
├── database/               migrations (Alembic) + seeds
├── tests/                  pytest: unit, integration, security
├── infra/docker/           compose + Dockerfile.api + Dockerfile.web + init SQL audit
├── packages/
│   ├── contracts/          skema Plan, Mandate, Approval, Audit, Execution, Risk
│   ├── policy-engine/      rules, risk, time window, validator
│   ├── plan/               builder, hash, validate
│   ├── alerts/             deteksi, retry, dedup notifikasi (transport palsu)
│   ├── skill-registry/     validasi manifest skill (metadata; belum tersambung)
│   ├── workflow/           **Retired** (commit `0e33fd2`); workflow engine di `backend/dextra/workflow/`
│   ├── ui/                 **Retired** (commit `0e33fd2`)
│   ├── design-system/      token warna/ruang/radius (kanonik; disalin ke apps/web)
│   ├── api-client/         bridge JSON-RPC (kanonik)
│   └── office-agent/       Office Agent: rencana rute kantor
├── workbuddy/              agents/, knowledge/, mcp.json, connector-meta.json
├── docs/                   PRD + audit + verifikasi
├── scripts/                dev-api.sh, dev-web.sh, migrate.sh, test-all.sh,
│                           sync-packages.mjs, verify-packages.mjs
├── pnpm-lock.yaml          lockfile pnpm workspaces
├── pyproject.toml          metadata Python (pytest, ruff) — bukan build backend
├── pnpm-workspace.yaml     deklarasi workspace; package manager nyata adalah pnpm
├── tsconfig.base.json      basis TypeScript untuk semua workspace
└── package.json            skrip typecheck/test/demo (dijalankan lewat pnpm)
```

---

## 3. Target §11 → aktual

| Target | Aktual | Verdict |
|---|---|---|
| `apps/web` (Next.js) | `apps/web` (Next.js 16, 41 `page.tsx`) | **ADA** — landing/live-demo; verifikasi `cd apps/web && pnpm run build` |
| `apps/api` (FastAPI) | `apps/api` → `backend/dextra/main.py` | **ADA** — `/api/v1`, Pydantic (production; jumlah router kanonik di `AGENTS.md` §2) |
| `apps/worker` | `apps/worker` | **ADA** — expire mandate + rekap eksekusi macet |
| `packages/ui` | **Retired** (commit `0e33fd2`) | **Retired** — tidak lagi ada di repo; komponen UI hidup di `apps/web`/`apps/dashboard` |
| `packages/design-system` | `packages/design-system` (token CSS + `tokens.json`) → disalin ke `apps/web` | **SESUAI** — 86 token, satu kontrak, light + dark |
| `packages/api-client` | `packages/api-client` (kanonik) | **SESUAI** — satu bridge JSON-RPC |
| `packages/contracts` | `packages/contracts` | **SESUAI** |
| `backend/dextra/modules/*` | `backend/dextra/modules/` | **SESUAI** — satu router per modul di `main.py` (jumlah kanonik di `AGENTS.md` §2) |
| `backend/dextra/governance` | `backend/dextra/governance/` + `policy-engine` (TS) | **SETARA** — berbagi kontrak; mandate-engine TS retired (`9b983da`) |
| `backend/dextra/mcp` | `backend/dextra/mcp/` + `apps/mcp-server` | **SETARA** — registry Python dibandingkan ke `authorization.ts` oleh `tests/security/test_authorization_parity.py` |
| `database/migrations` | `database/migrations/` (Alembic; hitungan kanonik di `AGENTS.md` §2) + `database/seeds/seed.py` | **ADA** — PostgreSQL **belum diverifikasi ulang di sesi ini** |
| `tests/` (pytest) | `tests/` pytest **dan** `packages/*/tests`, `apps/mcp-server/tests` (node:test) | **ADA** — dua runner, keduanya dijalankan `scripts/test-all.mjs` |
| `infra/docker` | `infra/docker/` — compose, Dockerfile.api, Dockerfile.web, init SQL | **ADA** — belum pernah di-build; Docker tidak tersedia di mesin ini |
| `pnpm-workspace.yaml` + Turborepo + uv (§11.3) | `pnpm-workspace.yaml` (deklarasi) + pnpm + pip | **BERBEDA** — package manager yang benar-benar dipakai sekarang pnpm; belum ada Turborepo; Python memakai pip, bukan uv |
| `pyproject.toml` | `pyproject.toml` | **ADA** — metadata pytest/ruff, bukan build backend |

Satu hal yang tetap **tidak** dikerjakan: tidak ada folder kosong yang dibuat hanya agar
struktur "terlihat" sesuai spesifikasi. Setiap direktori di atas punya isi yang bisa dijalankan
atau diuji.

---

## 4. Rute apps/web → modul backend

`apps/web` memiliki 41 `page.tsx` (terverifikasi dengan `find apps/web -name page.tsx | wc -l`); halaman memanggil backend nyata (`/api/v1` atau gateway MCP di belakangnya). Contoh rute:

`/`, `/account`, `/access`, `/admin`, `/agents`, `/analytics`, `/approvals`, `/assistant`, `/audit`, `/board`, `/data-management`, `/executions`, `/explorer`, `/login`, `/mandates`, `/office-agent`, `/office-agent/[planId]`, `/policies`, `/security`, `/skills`, `/skills/[slug]`, `/tokens`, `/work-packages`, `/workflows`, `/workflows/runs`, `/_not-found`.

Verifikasi: `cd apps/web && pnpm run build && pnpm run test:e2e` (Playwright; backend:8001 adalah port khusus konfigurasi e2e di `apps/web/playwright.config.ts`, bukan backend dev lokal :8000; MCP:8765).

---

## 5. Satu jalur, bukan dua

Topologi kanonik satu origin (`AGENTS.md` §2): dashboard statis adalah produk perusahaan di `/dashboard/`, `apps/web` adalah landing/live-demo di `/`, dan handler MCP berjalan di belakang gateway FastAPI yang sama. Bukan dua jalur produk yang bersaing.

Yang masih **belum** benar, dan tidak disembunyikan:

| Belum | Akibatnya |
|---|---|
| PostgreSQL **belum diverifikasi ulang di sesi ini** | Skema + migrasi Alembic ada (hitungan kanonik di `AGENTS.md` §2); klaim verifikasi PG lama tidak dipertahankan tanpa bukti sesi ini; PG di CI dilewati bila `DEXTRA_TEST_DATABASE_URL` tidak diset. |
| Docker belum tersedia | `infra/docker/*` belum pernah di-build. Berkasnya ada, tapi belum dieksekusi. |
| Store `data/*.json` retired | Persistensi hanya database backend; tidak ada jalur impor dari state JSON lama. |
| LangGraph belum dipakai | Orkestrasi masih dipegang WorkBuddy. |

---

## 6. Cara memverifikasi dokumen ini

```bash
# struktur & paket
ls apps packages
node -e "console.log(require('./package.json').workspaces.join(', '))"

# 19 tool MCP yang diklaim
grep -o "case '[a-z_]*'" apps/mcp-server/src/handlers.ts | sort -u | wc -l

# 41 page.tsx Next.js + typecheck
cd apps/web && pnpm run build && pnpm run typecheck

# regresi per-rute (butuh backend e2e :8001 — khusus konfigurasi Playwright, bukan backend dev :8000 — + MCP:8765)
cd apps/web && pnpm run test:e2e

# salinan package tidak menyimpang dari sumber kanonik (gagal = exit 1)
node scripts/verify-packages.mjs

# tes migrasi (SQLite terverifikasi sesi ini; PostgreSQL-only dilewati bila DEX…)
python -m pytest tests/integration/test_migrations.py -q --tb=short
pnpm run lint   # typecheck + node --check seluruh JS

# keadaan runtime tidak ikut ter-commit (harus mengembalikan sebuah baris ignore)
git check-ignore -v data/audit.checkpoint.json data/*.lock
```

Kalau salah satu perintah di atas hasilnya berbeda dari tabel di dokumen ini, dokumen ini
yang salah dan harus diperbarui — bukan sebaliknya.

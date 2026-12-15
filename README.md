# DEXTRA — Governed Enterprise AI Workforce & Customer Operations Platform

**Specialized AI workers. Human-defined authority. Accountable execution.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![MCP](https://img.shields.io/badge/MCP-gateway-6E56CF?style=flat-square)](https://modelcontextprotocol.io)
[![Deployment](https://img.shields.io/badge/deployment-one--origin-2ea44f?style=flat-square)](#menjalankan)

Tencent Cloud Hackathon Indonesia 2026 — Challenge B: The Office Agent

> An office agent that acts only on human-approved mandates. The single authoritative deployment is this DEXTRA repository: landing at `/`, the company dashboard at `/dashboard/`, and the API at `/api/v1` behind one gateway (see [Menjalankan](#menjalankan)). The former Office Agent demo deployment is retired as a reference.

## Daftar isi

- [Prinsip](#prinsip)
- [Visi & Konsep Produk](#visi--konsep-produk)
- [Struktur](#struktur)
- [Stack produksi](#stack-produksi-a6-a9--ditetapkan-tanpa-refactor-besar)
- [Menjalankan](#menjalankan)
- [Model otorisasi](#model-otorisasi)
- [Status per rute](#status-per-rute)
- [Tes](#tes)
- [Batas Kepercayaan](#batas-kepercayaan)
- [Keamanan & Eksposur](#keamanan--eksposur-klaim-yang-jujur)
- [Batasan yang diketahui](#batasan-yang-diketahui-belum-dikerjakan)
- [Dokumen rujukan](#dokumen-rujukan)

## Prinsip

> Baca boleh otomatis, tulis harus lewat mandat.

## Visi & Konsep Produk

DEXTRA adalah platform asisten operasional dan manajemen pekerjaan berbasis Artificial Intelligence (AI) yang dirancang untuk membantu individu maupun organisasi menjalankan aktivitas kantor, mengelola komunikasi, mengatur pekerjaan, dan mengoordinasikan tenaga kerja AI dalam satu ekosistem terintegrasi.

DEXTRA bukan sekadar chatbot yang hanya menjawab pertanyaan atau kumpulan AI tools. DEXTRA merupakan platform operasional yang memungkinkan AI memahami instruksi, membantu merencanakan pekerjaan, mengakses kemampuan sistem, mengoordinasikan AI worker, serta menjalankan tindakan nyata sesuai izin dan kewenangan pengguna.

Status kemampuan di bagian ini, supaya visi tidak dibaca sebagai klaim selesai:

| Kemampuan | Status sekarang |
|---|---|
| Intake bahasa alami | **Terimplementasi (deterministik):** backend `POST /office-agent/intake` + formulir `NlIntakeForm` di `apps/web`; bukan LLM |
| Planner TS (`packages/office-agent`) | **Library saja:** intake→decompose→clarify→policy sebagai library, bukan service runtime |
| Execution | **Terimplementasi sebagai simulasi outbox:** adapter menulis berkas `.eml`/`.ics`/`.task.json`; bukan pengiriman eksternal nyata |
| WhatsApp / Telegram | **Saluran terbatas:** adapter Telegram post-MVP, WhatsApp belum terimplementasi (lihat `docs/CHANNEL-SETUP.md`) |
| Approval, mandate, audit | **Terimplementasi server-side** di FastAPI (lihat topologi kanonik di `AGENTS.md` §2) |

DEXTRA menghubungkan tiga hal utama:

1. **Manusia:** pengguna, karyawan, administrator, dan pihak yang memiliki kewenangan.
2. **AI Workforce:** kumpulan AI worker dengan spesialisasi dan tanggung jawab berbeda.
3. **Sistem Operasional:** dashboard, database, workflow, komunikasi, kalender, dokumen, dan berbagai layanan yang terhubung.

Tujuan utamanya adalah membuat pekerjaan kantor lebih mudah, terorganisasi, efisien, dan dapat dipertanggungjawabkan tanpa menghilangkan kendali manusia.

### Cara Kerja DEXTRA

DEXTRA dapat menerima instruksi dari berbagai saluran:

- Dashboard Web DEXTRA.
- WhatsApp yang terhubung.
- Telegram yang terhubung.
- AI Assistant internal.

Pengguna cukup menyampaikan kebutuhan menggunakan bahasa alami, tanpa harus memahami struktur teknis atau mengetahui menu dashboard yang harus dibuka.

Contoh instruksi:

- "Buatkan jadwal meeting besok pukul 10."
- "Tolong periksa pekerjaan yang belum selesai."
- "Ringkas percakapan Telegram grup proyek hari ini."
- "Buatkan laporan aktivitas mingguan."
- "Tolong susun agenda rapat untuk tim."
- "Teruskan hasil laporan ini ke manajer melalui WhatsApp."
- "Buatkan task untuk tim administrasi dengan deadline Jumat."
- "Periksa email dan pesan yang membutuhkan tindak lanjut."

DEXTRA memahami maksud instruksi, mengidentifikasi konteks dan informasi yang dibutuhkan, menentukan kemampuan atau AI worker yang sesuai, memeriksa kewenangan pengguna, kemudian menyiapkan langkah untuk menyelesaikan pekerjaan. Jika informasi belum lengkap, DEXTRA akan bertanya terlebih dahulu. Jika tindakan membutuhkan persetujuan, DEXTRA akan menampilkan ringkasan tindakan dan meminta konfirmasi sebelum menjalankannya.

### AI Assistant sebagai Pusat Interaksi

AI Assistant merupakan pusat interaksi utama DEXTRA. Melalui percakapan, pengguna dapat meminta bantuan untuk berbagai pekerjaan kantor:

- **Administrasi dan dokumen:** membuat surat, laporan, dokumen, draft email, mengelola data administratif, pengarsipan, ringkasan dokumen, laporan operasional.
- **Jadwal dan kegiatan:** jadwal harian/mingguan, agenda meeting, ketersediaan waktu kalender, pengaturan ulang jadwal, undangan dan pengingat, pantau tenggat waktu.
- **Koordinasi pekerjaan:** Work Package, Task, tugas kepada AI worker, pantau perkembangan, identifikasi pekerjaan tertunda, laporan progres.
- **Komunikasi:** balas pesan, komunikasi profesional, rangkuman percakapan, identifikasi pesan penting, tindak lanjut, teruskan hasil kerja.
- **Analisis dan pelaporan:** analisis data pekerjaan, ringkasan aktivitas, bandingkan perkembangan, susun laporan, informasi melalui dashboard.

### Integrasi WhatsApp dan Telegram

WhatsApp dan Telegram bukan sekadar tempat mengirim perintah kepada chatbot. Keduanya adalah saluran komunikasi yang terhubung dengan dashboard dan AI Workforce:

- **Menerima pesan:** DEXTRA dapat menerima pesan dari akun, bot, grup, atau percakapan yang sudah dihubungkan dan diotorisasi. Pesan diidentifikasi pengirimnya, dikelompokkan, dipahami maksudnya, dirangkum, dan dikaitkan dengan proyek atau pekerjaan.
- **Monitoring percakapan:** melihat pesan masuk, menemukan pesan yang membutuhkan respons, merangkum percakapan grup, mengidentifikasi permintaan meeting, menemukan pembaruan pekerjaan, mengidentifikasi masalah atau keluhan, mendeteksi tindak lanjut yang belum dilakukan. Akses hanya pada sumber komunikasi yang telah dihubungkan dan diizinkan.
- **Mengubah percakapan menjadi pekerjaan:** pesan WhatsApp/Telegram dapat diterima, dikenali sebagai permintaan, mengidentifikasi proyek, menyusun ringkasan kebutuhan, menawarkan pembuatan Task, meminta konfirmasi, membuat Task setelah otorisasi, menampilkan di dashboard, memantau proses, dan menawarkan pengiriman hasil.
- **Integrasi dua arah:** WhatsApp/Telegram → DEXTRA → AI Processing → Task/Work Package/Dashboard, dan sebaliknya Dashboard → DEXTRA → WhatsApp/Telegram.

### Dashboard sebagai Pusat Kendali

Dashboard DEXTRA merupakan pusat pengelolaan dan monitoring seluruh aktivitas. Chat dan dashboard saling terhubung. Pengguna dapat memulai pekerjaan dari percakapan, lalu memantau hasilnya melalui dashboard. Sebaliknya, pengguna dapat melihat informasi dari dashboard dan meminta AI melakukan tindakan lanjutan.

Dashboard menyediakan kemampuan untuk melihat kondisi operasional, mengelola AI workforce, mengelola pekerjaan dan penugasan, memantau execution, meninjau approval, mengelola policy dan mandate, melihat aktivitas keamanan, mengelola pengguna dan akses, mengelola workflow, melihat audit dan laporan, dan memantau integrasi komunikasi. Perubahan melalui AI Assistant harus tercermin pada dashboard apabila tindakan berhasil disimpan.

### AI Workforce — Banyak AI dengan Spesialisasi Berbeda

DEXTRA memiliki konsep AI Workforce, yaitu kumpulan AI worker yang memiliki spesialisasi dan tanggung jawab berbeda. Contohnya:

- **Executive Assistant:** koordinasi eksekutif, agenda, komunikasi, dan administrasi.
- **Administrative Officer:** dokumen, data, pengarsipan, dan pekerjaan administrasi.
- **Workforce Dispatcher:** distribusi pekerjaan, penugasan, dan pemantauan workforce.
- **Adversarial Reviewer:** memeriksa rencana, mengevaluasi risiko, dan meninjau kepatuhan.
- **Research Assistant:** pencarian dan analisis informasi.
- **Document Assistant:** pengolahan dokumen dan laporan.
- **Operations Assistant:** koordinasi kegiatan operasional.

Pengguna tidak harus memilih AI worker secara manual untuk setiap permintaan. DEXTRA dapat membantu menentukan worker yang sesuai berdasarkan kebutuhan, kemampuan, konteks, dan izin yang tersedia. Setiap AI worker tetap memiliki identitas, tanggung jawab, spesialisasi, serta batas kewenangan.

### Sistem Role dan Hak Akses

Setiap pengguna memiliki identitas, role, permission, dan cakupan akses. Sistem menyesuaikan kemampuan AI berdasarkan identitas pengguna yang sedang aktif. AI tidak boleh memberikan akses tambahan hanya karena pengguna memintanya melalui percakapan. Jika pengguna tidak memiliki izin, DEXTRA harus menjelaskan bahwa tindakan tersebut tidak dapat dilakukan. Backend adalah otoritas utama untuk memvalidasi identitas, permission, dan kewenangan.

### Human Approval — Manusia Tetap Memegang Kendali

Sebelum tindakan tertentu dijalankan, AI harus memeriksa apakah tindakan tersebut memerlukan konfirmasi atau approval. Terdapat empat kategori tindakan:

1. **Diizinkan langsung:** tindakan berisiko rendah yang sudah diperbolehkan.
2. **Memerlukan konfirmasi:** tindakan yang membutuhkan persetujuan pengguna sebelum dilanjutkan.
3. **Memerlukan approval khusus:** tindakan yang harus disetujui oleh pihak berwenang.
4. **Dilarang:** tindakan yang tidak dapat dilakukan berdasarkan policy.

DEXTRA harus memberikan informasi yang jelas mengenai apa yang akan dilakukan, data yang akan digunakan, pihak yang akan menerima informasi, dampak tindakan, status persetujuan, dan hasil setelah tindakan selesai.

### Work Package dan Task Management

Pekerjaan kompleks dapat dibagi menjadi Work Package dan Task. Setiap pekerjaan dapat memiliki penanggung jawab, AI worker terkait, status, prioritas, tenggat waktu, riwayat aktivitas, dan hasil pekerjaan. Pengguna dapat memantau seluruh proses melalui dashboard, daftar tugas, maupun papan Kanban.

### Governance, Policy, Mandate, dan Audit

**Policy** menentukan aturan dan batas tindakan. **Approval** memastikan tindakan tertentu mendapatkan persetujuan yang sesuai. **Mandate** memberikan kewenangan spesifik dan terbatas kepada AI worker. **Execution** menjalankan tindakan berdasarkan rencana dan kewenangan yang valid. **Audit** mencatat aktivitas agar tindakan dapat ditelusuri.

### Security Center

DEXTRA menyediakan pusat pemantauan keamanan untuk membantu organisasi mengawasi aktivitas dan akses sistem: security overview, security events, session viewer, monitoring identitas dan akses, riwayat aktivitas keamanan, pengelolaan token dan service identities, pengawasan kewenangan dan mandate.

### Integrasi Layanan Eksternal

Selain WhatsApp dan Telegram, DEXTRA dapat diperluas dengan integrasi kalender, email, penyimpanan dokumen, layanan pengelolaan file, sistem manajemen proyek, platform komunikasi tim, dan layanan notifikasi. Ketersediaan tindakan bergantung pada konektor, izin, dan kemampuan layanan yang benar-benar terhubung.

### Contoh Penggunaan DEXTRA dalam Satu Hari Kerja

Pengguna memulai hari dengan mengirim pesan WhatsApp: "Selamat pagi, cek agenda hari ini dan pekerjaan yang belum selesai." DEXTRA membaca agenda dari kalender, memeriksa task, menemukan pekerjaan yang belum selesai, menyusun ringkasan prioritas, dan menampilkan hasil melalui WhatsApp dan dashboard.

Kemudian ada pesan dari klien: "Kami ingin meeting untuk membahas perkembangan proyek." DEXTRA mengenali permintaan meeting, menyusun informasi kebutuhan, memeriksa jadwal yang tersedia, mengusulkan waktu, meminta konfirmasi, menjadwalkan meeting setelah persetujuan, dan mengirim undangan melalui layanan yang terhubung.

Pengguna meminta: "Tolong siapkan laporan perkembangan proyek sebelum meeting." DEXTRA membuat rencana pekerjaan, mengidentifikasi data yang dibutuhkan, menugaskan AI worker yang sesuai, memproses informasi, menyiapkan draft laporan, meminta pemeriksaan atau approval apabila diperlukan, dan menampilkan hasil di dashboard.

Pada akhir hari, pengguna meminta: "Buatkan ringkasan semua aktivitas hari ini dan daftar pekerjaan untuk besok." DEXTRA menyusun ringkasan berdasarkan data aktivitas yang benar-benar tersedia, bukan informasi yang dibuat-buat.

### Pengalaman Pengguna yang Diharapkan

DEXTRA harus terasa seperti asisten kerja yang nyaman digunakan, bukan sistem enterprise yang rumit. Pengguna seharusnya bisa langsung berbicara dengan AI menggunakan bahasa alami, dapat menggunakan WhatsApp, Telegram, maupun dashboard, tidak harus memahami istilah teknis, tidak perlu membuka banyak menu untuk pekerjaan sederhana, mendapatkan penjelasan ketika AI membutuhkan informasi tambahan, mengetahui apa yang sedang dikerjakan AI, mendapatkan konfirmasi sebelum tindakan yang memerlukannya, dapat menyetujui atau menolak tindakan, melihat hasil pekerjaan secara langsung, memantau seluruh aktivitas melalui dashboard, dan mendapatkan informasi yang jujur ketika suatu kemampuan belum tersedia.

Istilah internal seperti MCP, API, policy engine, mandate, dan executor tidak perlu dibebankan kepada pengguna sehari-hari. DEXTRA harus sederhana dalam penggunaan, tetapi kuat dalam kemampuan dan kontrol di belakangnya.

### Gambaran Akhir Produk

DEXTRA adalah satu ekosistem kerja yang menghubungkan manusia dan organisasi, AI Assistant, AI Workforce, dashboard operasional, WhatsApp dan Telegram, kalender dan meeting, email dan komunikasi, dokumen dan administrasi, Work Package dan Task, governance dan approval, execution dan audit, dan layanan eksternal lainnya. Pengguna dapat memulai pekerjaan dari mana saja, baik melalui chat, WhatsApp, Telegram, maupun dashboard.

**Inti dari DEXTRA adalah menghadirkan asisten operasional digital yang tidak hanya bisa diajak bicara, tetapi juga mampu membantu mengelola komunikasi, mengatur pekerjaan kantor, mengoordinasikan AI workforce, dan menjalankan aktivitas organisasi secara terkontrol serta dapat dipertanggungjawabkan.**

DEXTRA bukan sekadar chatbot. DEXTRA adalah pusat koordinasi antara manusia, AI, komunikasi, dan operasional organisasi.

## Struktur

Topologi kanonik (satu origin: landing web di `/`, dashboard perusahaan statis di `/dashboard/`, API di `/api/v1`, handler MCP di belakang gateway FastAPI) dan hitungan kanonik router/tabel/migrasi ada di [`AGENTS.md` §2](AGENTS.md). Dokumen ini tidak menyalin angka itu.

```
dextra/
├── apps/
│   ├── web/                # Landing + permukaan live-demo (Next.js 16, 41 page.tsx),
│   │                       # terhubung FastAPI /api/v1, login sesi nyata, Explorer via MCP gateway
│   ├── dashboard/          # Produk perusahaan: dashboard statis di /dashboard/ (tanpa build)
│   ├── api/                # Entrypoint ASGI -> backend/dextra/main.py
│   ├── worker/             # Pemeliharaan: expire mandate, rekap eksekusi macet
│   ├── mcp-server/         # Handler MCP di belakang gateway FastAPI (127.0.0.1:8765)
│   └── telegram-adapter/   # Channel adapter (post-MVP)
├── backend/
│   └── dextra/             # FastAPI: core, database, models, repositories,
│                           # governance, mcp, modules, main.py (jumlah router: AGENTS.md §2)
├── packages/
│   ├── contracts/          # Skema Plan, Mandate, ActionResult + kontrak otorisasi
│   ├── policy-engine/      # Aturan deterministik + reason code (v1)
│   ├── plan/               # Penyusunan rencana + hash parameter
│   ├── alerts/             # Deteksi, retry, dedup notifikasi (transport palsu)
│   ├── audit-export/       # Ekspor audit JSONL + verifier independen
│   ├── skill-registry/     # Validasi manifest skill (metadata, belum tersambung)
│   ├── workflow/           # Registry definisi workflow + catatan run
│   ├── ui/                 # Komponen UI — sumber kanonik
│   ├── design-system/      # tokens.json + dashboard.css — sumber kanonik
│   ├── api-client/         # Klien JSON-RPC — sumber kanonik
│   └── office-agent/       # Office Agent TS planner (library, bukan runtime)
├── database/
│   ├── migrations/         # Alembic (jumlah revisi/head/tabel: AGENTS.md §2)
│   └── seeds/              # Seed idempoten: 4 spesialis, role, policy
├── tests/                  # pytest: unit, integration, security
├── infra/docker/           # compose + Dockerfile api/web + init SQL audit
├── scripts/                # sync/verify paket, dev-api, dev-web, migrate, test-all
├── workbuddy/              # Manifest agen, skills, knowledge, mcp.json
└── docs/                   # PRD, audit, model otorisasi, skema DB, peta migrasi
```

Catatan historis: paket TS `mandate-engine`, `executor`, dan `replay` pensiun di commit `9b983da` dan tidak lagi ada di struktur ini. Eksekusi sekarang hanya gateway Python (adapter outbox, simulasi).

## Stack produksi (A6-A9 — ditetapkan tanpa refactor besar)

| Jalur | Status | Bukti |
| --- | --- | --- |
| **v2 Python + apps/web** (`backend/dextra` FastAPI `/api/v1` + Next.js 16) | **PRODUCTION** — landing dan permukaan live-demo; halaman terhubung backend nyata; login sesi + CSRF; Explorer via MCP gateway | `cd apps/web && pnpm run build` · `cd apps/web && pnpm run test:e2e` (regression Playwright) |
| **Dashboard statis + MCP** (`apps/dashboard` + `apps/mcp-server`) | **PRODUK PERUSAHAAN** — dashboard statis di `/dashboard/`; handler MCP berjalan di belakang gateway FastAPI (Explorer, audit) | `pnpm run dev:mcp` (untuk Explorer & mode demo), `apps/dashboard/README.md` |

Jumlah router, tabel, dan revisi migrasi adalah hitungan kanonik di [`AGENTS.md` §2](AGENTS.md); dokumen ini sengaja tidak menyalinnya supaya tidak ada angka yang saling bertentangan. PostgreSQL: **belum diverifikasi ulang di sesi ini** — tidak ada klaim "PG 16.2 terverifikasi" atau "206 tes lulus di PostgreSQL" tanpa bukti sesi ini.

### Modul non-prod eksplisit (jangan dianggap produksi)

- `apps/telegram-adapter/` — TODO/post-MVP: channel adapter belum lengkap (1 file `index.ts`).
- `apps/worker/` — bukan queue (bukan antrean job): hanya pemeliharaan berkala (expire mandate, rekap eksekusi macet).
- Execution adalah simulasi outbox: `backend/dextra/modules/execution/service.py`
  adapter `provider:'outbox'` menulis berkas lokal — tidak memanggil sistem eksternal; UI wajib melabelinya simulasi.
- `apps/dashboard` rute demo di `sources.js` (7): `/account`, `/access`, `/tokens`,
  `/data-management`, `/service-identities`, `/skills`, `/workflow` —
  fixture berlabel DEMO bila probe sesi backend gagal; bila sesi valid, dashboard membaca backend FastAPI yang sama.
- Google OAuth (`/api/v1/auth/google*`) — dicabut eksplisit, 503 jujur (A15),
  sampai sesi bisa diterbitkan dengan validasi state/exp/email_verified.

## Menjalankan

Butuh **Node.js >= 20** (dipakai untuk `--experimental-strip-types`, jadi tanpa langkah build).
Instalasi dependensi sekali di root (paket manajer aktif: **pnpm**; lokasi kerja: `D:\dextra`):

```bash
pnpm install
```

**1. Database — PostgreSQL adalah target, SQLite untuk pengembangan**

```bash
export DATABASE_URL=sqlite+pysqlite:///./data/dextra-v2.db
python -m alembic -c database/alembic.ini upgrade head
python database/seeds/seed.py
```

**2. API — FastAPI** (`http://127.0.0.1:8000/docs`)

```bash
./scripts/dev-api.sh
```

**3. MCP gateway** — dipakai Explorer di web (`http://127.0.0.1:8765`)

```bash
pnpm run dev:mcp
```

**4. Frontend — apps/web** (`http://127.0.0.1:3000`)

```bash
./scripts/dev-web.sh        # DEXTRA_API_URL / DEXTRA_API_TOKEN dari environment
```

Produksi (web): `cd apps/web && pnpm run build && pnpm run start`. Dashboard perusahaan disajikan statis di `/dashboard/` tanpa build (lihat `apps/dashboard/README.md`). Peta rute ada di `docs/MIGRATION_MAP.md`.

`apps/web` ikut pnpm workspace root, jadi dependensinya dipasang bersama di root lewat `pnpm install` di atas.

Catatan jujur: PostgreSQL belum berjalan di mesin pengembangan (tidak terpasang,
Docker tidak tersedia), sehingga migrasi dan tes dijalankan di SQLite. Perilaku
khas PostgreSQL belum terbukti. Lihat `docs/REPOSITORY_AUDIT.md`.

## Model otorisasi

Wewenang ditentukan server, bukan persona di UI. Rantainya:

```
token → scope → capability → tool → (governance) → mandate → eksekusi
```

| Scope | Boleh |
| --- | --- |
| `agent` | Baca, susun rencana, validasi rencana |
| `ops` | Semua di atas, plus approve, terbitkan/cabut mandat, eksekusi, baca audit log |

Token diatur lewat environment, dibaca **saat panggilan** (bukan saat modul dimuat), sehingga
rotasi tidak butuh restart:

| Variabel | Default dev |
| --- | --- |
| `DEXTRA_AGENT_TOKEN` | `agent-dev-token` |
| `DEXTRA_OPS_TOKEN` | `ops-dev-token` |

Satu sumber kebenaran: `packages/contracts/src/authorization.ts`. Allowlist tool diturunkan
dari kontrak itu (`toolsForScope()`), tidak pernah ditulis tangan, dan otorisasi diperiksa
dua kali — di `handleRpc` dan sekali lagi di `handleTool`.

Beberapa capability ada di kosakata tapi tidak diberikan ke scope mana pun (`manage_users`,
`manage_integrations`, `edit_policy`). Dashboard menampilkannya sebagai **"belum tersedia"**,
bukan **"ditolak"** — karena memang belum ada keputusan yang dibuat.

Detail lengkap: `docs/IDENTITY_AUTHORIZATION_MODEL.md`.

## Status per rute

`sources.js` adalah kontrak rute → tool → modul, dan statusnya jujur per rute:

| Status | Jumlah | Arti |
| --- | --- | --- |
| `live` | 18 | Bisa menampilkan data server nyata |
| `partial` | 3 | Sebagian data nyata, sisanya demo (tidak ada endpoint daftar/agregat) |
| `demo` | 7 | Halaman demo berlabel DEMO bila probe sesi backend gagal |
| `none` | 3 | Bukan rute data (login, error) |

Total 31 rute di `sources.js`. Halaman `/integrations` menampilkan tabel ini supaya klaim "terhubung"
bisa diperiksa sendiri. Angka ini dihitung dari deklarasi `state:` di `sources.js`, bukan dari ingatan.

## Tes

```bash
pnpm test          # seluruh workspace, terisolasi per paket
pnpm run test:inproc  # semua tes dalam satu proses
pnpm run test:http    # verifikasi batas HTTP (origin policy, token, tools/list)
pnpm run lint          # typecheck semua workspace + node --check seluruh JS
pnpm run test:e2e      # e2e web: Playwright untuk apps/web (butuh apps/web + backend)
pnpm run test:e2e:dashboard  # e2e dashboard statis via Chrome headless + CDP
```

Jumlah tes tidak ditulis di sini karena cepat basi; jalankan perintahnya dan laporkan hasil sesi itu apa adanya.

E2E dashboard (`pnpm run test:e2e:dashboard`, `apps/dashboard/tests/e2e/run.mjs`): butuh Chrome/Chromium
terpasang; tanpa Chrome ia mencetak `LEWATI` dan exit 0. Set `DEXTRA_CHROME` untuk
path eksplisit. Ia menjalankan MCP server sendiri di direktori data sementara,
port 8765/8899/9333 — hentikan proses lain di port itu dulu. Lihat header run.mjs.

## Batas Kepercayaan

AI menyusun rencana. Manusia menyetujui. Executor memvalidasi mandat secara independen.
Tidak ada jalur dari agen ke executor.

## Keamanan & Eksposur (klaim yang jujur)

- **Local-Only Service Exposure**: MCP server listen di `127.0.0.1`, tidak terbuka ke jaringan.
- **Sesi manusia = cookie + CSRF, bukan token di browser**: jalur REST/FastAPI memakai cookie sesi httpOnly
  dan token CSRF (`backend/dextra/core/security.py`, middleware CSRF); sesi dipulihkan server-side lewat
  `GET /auth/session`. Tidak ada token manusia yang disimpan di `sessionStorage`/`localStorage` untuk jalur REST.
  Pengecualian jujur: jembatan MCP lama di dashboard menyimpan bearer token MCP ops di `sessionStorage` saja
  (hilang saat tab ditutup, tidak pernah `localStorage`; lihat `apps/dashboard/assets/js/api-client.js`).
- **Scoped Execution Authorization**: pemisahan scope `agent` vs `ops` dan capability per-principal ditegakkan di server,
  bukan di prompt. Sesi manusia terikat ke principal server-side; roster principal lama (`data/principals.json`) sudah pensiun.
- **Resource scope lewat kolom owner**: mandat mencatat `owner_principal_id` dan `approver_id`. Eksekusi oleh principal eksplisit
  hanya boleh oleh pemilik mandat; pencabutan hanya oleh pemilik atau issuer (approver). Baris lama tanpa pemilik
  (`owner_principal_id` NULL) diperlakukan tenant+capability saja untuk eksekusi dan dicocokkan ke approver untuk pencabutan.
- **Origin/Host policy**: hanya origin loopback yang diizinkan, tanpa wildcard CORS,
  dengan kontrol DNS-rebinding. Request tanpa `Origin` (klien non-browser) tetap bisa
  melakukan `initialize`, tapi tidak mendapat keuntungan otorisasi apa pun.
- **Bukan "anti-eksfiltrasi absolut"**: respons error tidak membocorkan data sensitif, tapi
  pemegang token `ops` tetap bisa membaca seluruh workspace.

## Batasan yang diketahui (belum dikerjakan)

Ini didokumentasikan, bukan disembunyikan:

- **Identitas per pengguna server-side.** Sesi manusia terikat ke principal di server, dan `create_plan`
  merekam `requester_id`/`assignee_id` dari principal itu (bukan dari klien). Roster lama `data/principals.json` sudah pensiun.
  Sesi manusia bisa dicabut server-side; token gateway bearer (setup lokal) rotasinya masih manual lewat environment variable.
- **Resource scope ada lewat kolom owner, dengan pengecualian baris lama.** Mandat mencatat `owner_principal_id`;
  eksekusi oleh principal eksplisit hanya oleh pemilik, pencabutan hanya oleh pemilik/issuer. Baris lama tanpa pemilik
  ditangani lewat jalur tenant+capability (eksekusi) dan kecocokan approver (pencabutan), bukan akses global tanpa tenant.
- **Halaman admin belum berotoritas.** `/users`, `/permissions`, `/integrations` terkunci
  karena capability-nya belum punya backend.
- **Workforce registry & specialist** masih demo: belum ada sumber data server, dan tidak
  dibangun dari prosa Markdown.
- **Status produksi:** FastAPI + `apps/web` (landing/live-demo) dan dashboard statis perusahaan (`/dashboard/`) adalah jalur berjalan;
  store JSON `data/*.json` sudah pensiun (bukan "belum dimigrasi" lagi) — lihat `docs/MIGRATION_MAP.md`.

## Dokumen rujukan

| Dokumen | Isi |
| --- | --- |
| `docs/PRD.md` | PRD v2.0.0 — spesifikasi produk lengkap (dokumen target) |
| `docs/IDENTITY_AUTHORIZATION_MODEL.md` | Model identitas & otorisasi yang berlaku hari ini |
| `docs/AUTHORIZATION_AUDIT.md` | Temuan audit otorisasi, akar masalah, status perbaikan |
| `design/AUDIT-EXPORT.md` | Format ekspor audit, apa yang diperiksa verifier, dan batasnya |
| `docs/AUTHORIZATION_TEST_MATRIX.md` | Kasus uji otorisasi: mana yang teruji, mana yang belum |
| `docs/CROSS_MODULE_CONSISTENCY.md` | Konsistensi Board ↔ Work Package ↔ Execution History |
| `docs/MONOREPO-MAP.md` | Struktur aktual vs target arsitektur |
| `docs/REPOSITORY_AUDIT.md` | Audit kondisi aktual, penyimpangan, dan bug yang ditemukan |
| `docs/MIGRATION_MAP.md` | Peta v1 → v2 per domain: strategi, risiko, verifikasi |
| `docs/DATABASE_SCHEMA.md` | Skema database (jumlah tabel/revisi kanonik di `AGENTS.md` §2; PG belum diverifikasi ulang sesi ini), index, batas transaksi, yang belum ada |

## Author

**Faras Fadhil Firdaus**

- GitHub: [@frzz969](https://github.com/frzz969)
- Portfolio: https://frzz969.github.io/portofolio-faraz/
- Email: [farasfirdaus564@gmail.com](mailto:farasfirdaus564@gmail.com)

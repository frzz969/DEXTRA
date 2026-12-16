<h1 align="center">DEXTRA - Governed Enterprise AI Workforce & Customer Operations Platform</h1>

<div align="center">

**Specialized AI workers. Human-defined authority. Accountable execution.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![MCP](https://img.shields.io/badge/MCP-gateway-6E56CF?style=flat-square)](https://modelcontextprotocol.io)
[![Deployment](https://img.shields.io/badge/deployment-one--origin-2ea44f?style=flat-square)](#menjalankan)

Tencent Cloud Hackathon Indonesia 2026 - Challenge B: The Office Agent

</div>

> An office agent that acts only on human-approved mandates. The single authoritative deployment is this DEXTRA repository: landing at `/`, the company dashboard at `/dashboard/`, and the API behind one gateway (see [Menjalankan](#menjalankan)). The former Office Agent demo deployment is retired as a reference.

## Daftar isi

- [Prinsip](#prinsip)
- [Visi & Konsep Produk](#visi--konsep-produk)
- [Struktur](#struktur)
- [Jalur utama produk](#jalur-utama-produk)
- [Menjalankan](#menjalankan)
- [Model otorisasi](#model-otorisasi)
- [Status per rute](#status-per-rute)
- [Tes](#tes)
- [Batas Kepercayaan](#batas-kepercayaan)
- [Keamanan & Eksposur](#keamanan--eksposur-klaim-yang-jujur)
- [Catatan arsitektur](#catatan-arsitektur)
- [Dokumen rujukan](#dokumen-rujukan)

## Prinsip

> Baca boleh otomatis, tulis harus lewat mandat.

## Visi & Konsep Produk

DEXTRA adalah platform asisten operasional dan manajemen pekerjaan berbasis Artificial Intelligence (AI) yang dirancang untuk membantu individu maupun organisasi menjalankan aktivitas kantor, mengelola komunikasi, mengatur pekerjaan, dan mengoordinasikan tenaga kerja AI dalam satu ekosistem terintegrasi.

DEXTRA bukan sekadar chatbot yang hanya menjawab pertanyaan atau kumpulan AI tools. DEXTRA merupakan platform operasional yang memungkinkan AI memahami instruksi, membantu merencanakan pekerjaan, mengakses kemampuan sistem, mengoordinasikan AI worker, serta menjalankan tindakan nyata sesuai izin dan kewenangan pengguna.

Status kemampuan di bagian ini, supaya visi tidak dibaca sebagai klaim selesai:

| Kemampuan | Status sekarang |
|---|---|
| Intake bahasa alami | **Terimplementasi:** permintaan dipahami, dipecah menjadi langkah, dan diklarifikasi bila belum jelas |
| Planner | **Library pendukung:** membantu menyusun rencana, bukan layanan terpisah |
| Execution | **Terbatas pada outbox berlabel:** hasil eksekusi dicatat ke outbox yang dapat diaudit; bukan pengiriman eksternal nyata |
| WhatsApp / Telegram | **Saluran terbatas:** Telegram terbatas, WhatsApp belum tersedia |
| Approval, mandate, audit | **Terimplementasi server-side** lewat backend yang sama |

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

DEXTRA adalah satu sistem dengan satu origin: landing di `/`, dashboard perusahaan di `/dashboard/`, dan API di balik gateway yang sama. Integrasi untuk klien eksternal berjalan lewat jalur yang sama, sehingga rencana, mandat, dan audit punya satu sumber kebenaran.

Struktur besar repo:

- `apps/`: permukaan produk: aplikasi web (landing dan demo langsung), dashboard perusahaan, API, worker pemeliharaan, dan integrasi untuk klien eksternal.
- `backend/`: layanan utama: identitas, governance (policy, approval, mandate), execution, workflow, dan audit.
- `packages/`: komponen bersama untuk antarmuka, kontrak, dan utilitas pendukung.
- `database/`: skema dan migrasi database.
- `tests/` dan `docs/`: pengujian dan dokumen rujukan.

Jumlah komponen internal sengaja tidak ditulis di README agar tidak cepat basi. Execution layer menulis hasil ke outbox yang dapat diaudit; setiap percobaan tindakan tercatat dari proposal sampai hasil.

## Jalur utama produk

DEXTRA berjalan sebagai satu sistem: landing, dashboard perusahaan, dan API pada satu origin yang sama, dengan satu sesi masuk dan satu jalur governance. Integrasi untuk klien eksternal memakai gateway yang sama. Cara menjalankannya ada di bagian Menjalankan.

Catatan arsitektur:

- Execution layer menulis hasil ke outbox yang dapat diaudit, dan setiap percobaan tindakan tercatat dari proposal sampai hasil.
- Semua modul berjalan sebagai satu sistem dengan satu gerbang API; modul opsional dipasang mengikuti paket deployment.
- Worker menangani pemeliharaan berkala: masa mandat dan rekap eksekusi macet.
- WhatsApp dan Telegram berada pada jalur roadmap integrasi; status setiap saluran ditampilkan pada halaman Integrasi.

## Menjalankan

Butuh **Node.js >= 20** (dipakai untuk `--experimental-strip-types`, jadi tanpa langkah build).
Instalasi dependensi sekali di root (paket manajer aktif: **pnpm**):

```bash
pnpm install
```

**1. Database — PostgreSQL adalah target, SQLite untuk pengembangan**

```bash
export DATABASE_URL=sqlite+pysqlite:///./data/dextra-v2.db
python -m alembic -c database/alembic.ini upgrade head
python database/seeds/seed.py
```

**2. API** (`http://127.0.0.1:8000/docs`)

```bash
./scripts/dev-api.sh
```

**3. Integrasi untuk klien eksternal**: dipakai Explorer di web (`http://127.0.0.1:8765`)

```bash
pnpm run dev:mcp
```

**4. Frontend — apps/web** (`http://127.0.0.1:3000`)

```bash
./scripts/dev-web.sh        # DEXTRA_API_URL / DEXTRA_API_TOKEN dari environment
```

Produksi (web): `cd apps/web && pnpm run build && pnpm run start`. Dashboard perusahaan disajikan statis di `/dashboard/` tanpa build.

`apps/web` ikut pnpm workspace root, jadi dependensinya dipasang bersama di root lewat `pnpm install` di atas.

Catatan jujur: PostgreSQL belum berjalan di mesin pengembangan (tidak terpasang,
Docker tidak tersedia), sehingga migrasi dan tes dijalankan di SQLite. Perilaku
khas PostgreSQL belum terbukti.

## Model otorisasi

Wewenang ditentukan server, bukan persona di UI. Setiap tindakan diperiksa berdasarkan identitas pemanggil dan batas kewenangannya, mulai dari membaca sampai eksekusi.

- Pemanggil dengan kewenangan terbatas hanya boleh membaca, menyusun rencana, dan memvalidasinya.
- Pemanggil dengan kewenangan penuh juga boleh menyetujui, menerbitkan atau mencabut mandat, mengeksekusi, dan membaca audit.
- Token diatur lewat environment dan dibaca saat panggilan, sehingga rotasi tidak butuh restart. Nilai bawaan development hanya untuk pengembangan lokal.
- Pembuat rencana tidak boleh menyetujui rencananya sendiri. Beberapa kemampuan tersedia di kosakata tetapi belum diberikan ke pemanggil mana pun; kemampuan itu ditandai belum tersedia, bukan ditolak.

Detail model otorisasi ada di dokumen rujukan.

## Status per rute

Status setiap rute ditampilkan apa adanya di halaman Integrasi: rute live menampilkan data nyata, rute sebagian menampilkan campuran data nyata dan demo berlabel, dan rute demo diberi label DEMO bila sesi backend tidak tersedia. Tidak ada klaim "terhubung" tanpa label status.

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

E2E dashboard membutuhkan browser yang terpasang; tanpa browser tes tersebut dilewati.

## Batas Kepercayaan

AI menyusun rencana. Manusia menyetujui. Executor memvalidasi mandat secara independen.
Tidak ada jalur dari agen ke executor.

## Keamanan & Eksposur (klaim yang jujur)

- **Local-Only Service Exposure**: layanan lokal hanya listen di loopback, tidak terbuka ke jaringan.
- **Sesi manusia = cookie + CSRF, bukan token di browser**: identitas sesi dipulihkan server-side. Tidak ada token manusia yang disimpan di peramban untuk jalur utama.
- **Wewenang ditegakkan server**: pemisahan kewenangan pemanggil dan batas mandat ditegakkan di server, bukan di prompt. Sesi manusia terikat ke identitas server-side.
- **Batas mandat tercatat**: mandat mencatat pemilik dan penyetujnya. Eksekusi hanya boleh oleh pemilik mandat; pencabutan hanya oleh pemilik atau penyetuj.
- **Origin tepercaya saja**: hanya origin loopback yang diizinkan.
- **Bukan "anti-eksfiltrasi absolut"**: respons error tidak membocorkan data sensitif, tetapi pemegang kewenangan penuh tetap bisa membaca seluruh workspace.

## Catatan arsitektur

Struktur DEXTRA dirancang agar setiap kemampuan tercatat dan dapat ditelusuri:

- **Identitas per pengguna server-side.** Sesi manusia terikat ke identitas di server, dan token gateway diatur lewat environment.
- **Mandat tercatat.** Mandat mencatat pemilik dan penyetujnya; setiap tindakan diperiksa terhadap tenant dan kemampuan pemanggil.
- **Halaman admin memeriksa kemampuan pemanggil di server** untuk setiap tindakan.
- **Workforce registry mencatat siklus hidup agen**, termasuk transisi status yang tercatat di server.
- **Status produksi:** aplikasi web dan dashboard perusahaan adalah jalur berjalan dalam satu sistem; penyimpanan JSON lama sudah pensiun.

## Dokumen rujukan

Dokumen rujukan internal tersedia di folder `docs/` dan `design/` repo, meliputi spesifikasi produk, model identitas dan otorisasi, audit otorisasi, format ekspor audit, skema database, dan peta migrasi. Dokumen di `AGENTS.md` adalah sumber kebenaran operasional repo.

## Author

**Faras Fadhil Firdaus**

- GitHub: [@frzz969](https://github.com/frzz969)
- Portfolio: https://frzz969.github.io/portofolio-faraz/
- Email: [farasfirdaus564@gmail.com](mailto:farasfirdaus564@gmail.com)

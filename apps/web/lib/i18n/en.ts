/* Kamus Inggris.
 *
 * KUNCI = teks sumber apa adanya di dalam kode. Nilai = terjemahan Inggris.
 * Kunci dipakai, bukan nama semantik seperti "nav.workPackages", karena UI ini
 * sudah berbahasa Indonesia sejak awal: dengan kunci teks sumber, versi
 * Indonesia tidak perlu ditulis ulang (lookup gagal = teks asli tampil), dan
 * setiap string yang belum dimigrasikan tetap terbaca, bukan kosong.
 *
 * Konsekuensinya: satu teks Indonesia yang butuh dua terjemahan berbeda di
 * konteks berbeda tidak bisa dibedakan. Bila itu terjadi, ubah teks sumbernya
 * di komponen (beri konteks), bukan menambah mekanisme baru di sini.
 *
 * Istilah domain TIDAK diterjemahkan dan karena itu tidak muncul di berkas ini:
 * Mandate, Approval, Work Package, Office Agent, Worker, Audit Trail, Skill,
 * Execution, Policy, Token. Yang diterjemahkan hanya kalimat penjelas dan label
 * navigasi yang memang bukan istilah produk. */
export const en = {
  /* ---------- Shell: navigasi ---------- */
  "Ruang Kerja": "Workspace",
  Pekerjaan: "Work",
  Persetujuan: "Approvals",
  "Tim AI": "AI Team",
  Overview: "Overview",
  "AI Assistant": "AI Assistant",
  "Office Agent": "Office Agent",
  "Paket Kerja": "Work Packages",
  "Papan Tugas": "Task Board",
  "Riwayat Eksekusi": "Execution History",
  "Kotak Persetujuan": "Approval Inbox",
  Mandat: "Mandates",
  "Jejak Audit": "Audit Trail",
  Workforce: "Workforce",
  "Berjalan lokal": "Running locally",
  "Sistem berjalan di komputer ini. Sesi Anda tersimpan aman di peramban.":
    "This system runs on your own machine. Your session stays in this browser.",

  /* ---------- Shell: identitas & menu akun ---------- */
  "Pengguna DEXTRA": "DEXTRA user",
  "Anggota tim": "Team member",
  "Menu akun": "Account menu",
  Akun: "Account",
  "Akun & Keamanan": "Account & Security",
  "Ganti password": "Change password",
  "Profil & preferensi": "Profile & preferences",
  "Ganti tema": "Switch theme",
  Keluar: "Sign out",
  "Keluar…": "Signing out…",

  /* ---------- Shell: tabsbar ---------- */
  "Halaman terbuka": "Open pages",
  "Tutup tab": "Close tab",
  "Ciutkan sidebar": "Collapse sidebar",
  "Perluas sidebar": "Expand sidebar",

  /* ---------- Topbar ---------- */
  Beranda: "Home",
  Analitik: "Analytics",
  "Penjelajah Data": "Data Explorer",
  "Daftar Keahlian": "Skill Registry",
  "Alur Kerja": "Workflows",
  "Permintaan Saya": "My Requests",
  "Pekerjaan Saya": "My Work",
  "Tinjau & Validasi": "Review & Validate",
  Integrasi: "Integrations",
  "Identitas Layanan": "Service Identities",
  Pengaturan: "Settings",
  "Kunci Akses": "API Tokens",
  "Kelola Akses": "Access Management",
  Kebijakan: "Policies",
  "Pusat Keamanan": "Security Center",
  "Kelola Data": "Data Management",
  Pemantauan: "Monitoring",
  Admin: "Admin",
  Dashboard: "Dashboard",
  "Cari halaman atau aksi": "Search pages or actions",
  "Buka pencarian cepat": "Open quick search",
  "Buka menu": "Open menu",
  "Tutup menu": "Close menu",
  Notifikasi: "Notifications",
  "Belum ada notifikasi": "No notifications yet",
  "Tandai semua dibaca": "Mark all as read",

  /* ---------- Topbar: status & kontrol ---------- */
  "Buka navigasi": "Open navigation",
  "Sistem siap": "All systems ready",
  "Sistem belum siap": "System not ready",
  "Semua bagian sistem berjalan normal": "Every part of the system is running normally",
  "Sebagian sistem belum siap": "Some parts of the system are not ready",
  "Buka Copilot": "Open Copilot",
  "Copilot (Ctrl+J)": "Copilot (Ctrl+J)",
  "Buka pencarian cepat (Ctrl+K)": "Open quick search (Ctrl+K)",
  "Pencarian cepat (Ctrl+K)": "Quick search (Ctrl+K)",
  "Cari halaman…": "Search pages…",
  "Ganti ke mode terang": "Switch to light mode",
  "Ganti ke mode gelap": "Switch to dark mode",
  "Mode gelap aktif": "Dark mode is on",
  "Mode terang aktif": "Light mode is on",
  "Tema gelap aktif": "Dark theme is on",
  "Tema terang aktif": "Light theme is on",

  /* ---------- Bahasa ---------- */
  Bahasa: "Language",
  "Ganti bahasa": "Change language",
  "Pilih bahasa": "Choose a language",

  /* ---------- Login ---------- */
  "Selamat datang kembali": "Welcome back",
  "Masuk untuk melanjutkan ke workspace.": "Sign in to continue to your workspace.",
  "Kembali ke beranda": "Back to home",
  "Kendali penuh atas tenaga kerja AI Anda.": "Full control over your AI workforce.",
  "Empat worker spesialis, wewenang yang Anda tetapkan sendiri, dan setiap tindakan tulis yang tercatat.":
    "Four specialist workers, authority you define yourself, and every write action on the record.",
  "Mandat eksplisit sebelum eksekusi": "Explicit mandates before execution",
  "Audit append-only yang bisa ditelusuri": "Append-only audit you can trace",
  "Tidak ada jalur langsung agen ke executor": "No direct path from agent to executor",
  "Instans lokal · 127.0.0.1 · Asia/Jakarta": "Local instance · 127.0.0.1 · Asia/Jakarta",
  "Akun demo": "Demo account",
  "Akses dicatat pada audit trail tenant. Tidak ada reset kata sandi mandiri di aplikasi ini.":
    "Access is recorded in the tenant audit trail. There is no self-service password reset in this app.",
  "Kosongkan untuk memakai tenant default Anda.": "Leave empty to use your default tenant.",
  "(opsional)": "(optional)",
  "nama@perusahaan.co.id": "name@company.com",
  "Akun ini mengharuskan": "This account requires",
  "Lupa kata sandi? Hubungi administrator tenant Anda":
    "Forgot your password? Contact your tenant administrator",
  Masuk: "Sign in",
  "Masuk…": "Signing in…",
  "Masukkan kata sandi": "Enter your password",
  "Kode authenticator": "Authenticator code",
  "Memverifikasi…": "Verifying…",
  "Verifikasi & masuk": "Verify & sign in",
  "Masukkan kode 6 digit dari aplikasi authenticator Anda.":
    "Enter the 6-digit code from your authenticator app.",
  "Email atau password salah.": "Incorrect email or password.",

  /* ---------- Landing: navigasi & header ---------- */
  "DEXTRA, beranda": "DEXTRA, home",
  Tentang: "About",
  "Cara Kerja": "How It Works",
  "Kontrol & Audit": "Controls & Audit",
  "Buka Dashboard": "Open Dashboard",
  "Masuk ke Akun": "Sign in to your account",

  /* ---------- Landing: hero ---------- */
  "Prinsip Inti:": "Core Principle:",
  "Baca boleh otomatis, tulis harus lewat mandat.":
    "Reads may be automated; writes must pass through a mandate.",
  Temui: "Meet",
  "platform AI workforce terotorisasi yang mengoordinasikan empat spesialis independen, merapikan operasional kantor, dan menjaga setiap aksi kritis tetap di bawah mandat otoritas manusia.":
    "an authorized AI workforce platform that coordinates four independent specialists, tidies up office operations, and keeps every critical action under a human authority mandate.",
  "Pelajari Alur Mandat": "See the Mandate Flow",
  "4 Spesialis AI": "4 AI Specialists",
  "Validator kebijakan deterministik (non-LLM)": "Deterministic policy validator (non-LLM)",
  "Jejak audit permanen": "Permanent audit trail",

  /* ---------- Landing: mockup ---------- */
  "Validator: deterministik": "Validator: deterministic",
  "Mode demo": "Demo mode",
  Rencana: "Plans",
  Spesialis: "Specialists",
  "Ringkasan operasional hari ini": "Today's operational summary",
  "Sesi aktif": "Active session",
  "Menunggu persetujuan": "Awaiting approval",
  "Tindakan bermandat": "Mandated actions",
  "Rapat koordinasi · 13 Nov 10.00": "Coordination meeting · 13 Nov, 10:00",
  "Menunggu Anda": "Waiting for you",
  "Notulen rapat operasional": "Operational meeting notes",
  "Mandat terbit": "Mandate issued",
  "Follow-up Keuangan · 13 Nov 13.15": "Finance follow-up · 13 Nov, 13:15",
  "Rencana ditahan": "Plan on hold",
  "Eksekusi berhenti sampai Anda menandatangani. Tidak ada jalur pintas.":
    "Execution stops until you sign. There is no shortcut.",
  "Setiap tindakan berhenti di persetujuan manusia": "Every action stops at human approval",

  /* ---------- Landing: tata kelola ---------- */
  "AI Workforce. Human Authority. Complete Accountability.":
    "AI Workforce. Human Authority. Complete Accountability.",
  "DEXTRA menutup risiko eksekusi liar dari model yang tidak deterministik. Setiap inisiatif operasional dibatasi tiga fondasi yang sama di semua halaman.":
    "DEXTRA closes off the risk of runaway execution by non-deterministic models. Every operational initiative is bounded by the same three foundations on every page.",
  "Bukan bot serba bisa. DEXTRA membagi beban kerja ke empat spesialis dengan batasan kemampuan dan konteks yang berbeda-beda.":
    "Not a do-everything bot. DEXTRA splits the workload across four specialists with different capability and context boundaries.",
  "Peran fungsional terisolasi dan terukur": "Isolated, measurable functional roles",
  "Sintesis berbasis bukti, bukan asumsi": "Evidence-based synthesis, not assumptions",
  "Batas wewenang yang tidak bisa dilanggar. Membaca boleh otonom; mengubah status, memodifikasi data, atau mengirim keluar wajib otorisasi manusia.":
    "Authority boundaries that cannot be crossed. Reads may be autonomous; changing status, modifying data, or sending anything out requires human authorization.",
  "Persetujuan manusia sebelum eksekusi": "Human approval before execution",
  "Mandat bertanda tangan untuk tiap tindakan": "A signed mandate for every action",
  "Setiap rencana menghasilkan jejak audit permanen: siapa menyusun, apa yang diperiksa, dan siapa yang menyetujui.":
    "Every plan produces a permanent audit trail: who drafted it, what was checked, and who approved it.",
  "Jejak audit untuk setiap tindakan": "An audit trail for every action",
  "Perbandingan rencana sebelum dijalankan": "Plan comparison before anything runs",

  /* ---------- Landing: spesialis ---------- */
  "Meet the Specialized Workers Behind Your Operations.":
    "Meet the Specialized Workers Behind Your Operations.",
  "DEXTRA dirancang dengan tepat empat spesialis. Tidak ada bot generik: setiap agen punya peran fungsional dan kapabilitas yang saling memeriksa.":
    "DEXTRA is built around exactly four specialists. There is no generic bot: each agent has a functional role and capabilities that check one another.",
  Kapabilitas: "Capabilities",
  "Membagi pekerjaan ke spesialis dan memantau kemajuannya.":
    "Splits work across specialists and tracks progress.",
  "Menyusun rencana kerja dan ringkasan untuk manusia.":
    "Drafts work plans and summaries for humans.",
  "Menyiapkan dokumen dan korespondensi sesuai mandat.":
    "Prepares documents and correspondence under mandate.",
  "Mencari cacat rencana sebelum diajukan untuk persetujuan.":
    "Looks for flaws in a plan before it goes up for approval.",
  "Arsitektur Kunci: Policy Validator BUKAN AI Worker":
    "Key Architecture: the Policy Validator Is NOT an AI Worker",
  "Policy Validator adalah mesin aturan yang": "The Policy Validator is a rules engine that",
  "tidak memakai LLM": "does not use an LLM",
  "Ia memeriksa izin, kebijakan, dan kelayakan tindakan sebelum instruksi mencapai sistem produksi, sehingga hasilnya bisa diulang dan tidak bergantung pada tebakan model.":
    "It checks permissions, policies, and whether an action is admissible before the instruction reaches a production system, so results are repeatable and never depend on a model's guess.",
  "non-LLM · hasil dapat diulang": "non-LLM · repeatable results",

  /* ---------- Landing: alur kerja ---------- */
  "From Human Request to Governed Execution.": "From Human Request to Governed Execution.",
  "Setiap tahap terlihat. Tidak ada kotak hitam, dan tidak ada eksekusi tanpa verifikasi izin serta tinjauan manusia.":
    "Every stage is visible. No black boxes, and no execution without permission checks and human review.",
  Langkah: "Step",
  Kunci: "Key",
  "Anda mengajukan tugas operasional lewat AI Assistant atau formulir Office Agent.":
    "You submit an operational task through the AI Assistant or the Office Agent form.",
  "Workforce Dispatcher memahami maksud permintaan dan memilih spesialis yang sesuai.":
    "The Workforce Dispatcher works out the intent and picks the right specialist.",
  "Executive Assistant menyusun rincian rencana dan tindakan yang akan dijalankan.":
    "The Executive Assistant drafts the plan details and the actions to be taken.",
  "Adversarial Reviewer menandai risiko, dan validator kebijakan memeriksa batas mandat.":
    "The Adversarial Reviewer flags risks, and the policy validator checks mandate boundaries.",
  "Anda memeriksa rencana dan tindakannya, lalu memutuskan setuju atau tolak. Langkah ini tidak bisa dilewati.":
    "You review the plan and its actions, then approve or reject. This step cannot be skipped.",
  "Mandat terbit dari persetujuan Anda, dan eksekusi tercatat di jejak audit.":
    "The mandate is issued from your approval, and execution is recorded in the audit trail.",
  "Fondasi Utama Filosofi Keamanan DEXTRA": "The Core of DEXTRA's Security Philosophy",
  "Lihat Dashboard": "View Dashboard",

  /* ---------- Landing: pusat kendali ---------- */
  "Everything Under Your Control.": "Everything Under Your Control.",
  "Enam instrumen kendali utama untuk kepatuhan, mitigasi risiko, dan audit, semuanya ada di dalam aplikasi yang sama.":
    "Six core control instruments for compliance, risk mitigation, and audit, all inside the same application.",
  "Antrean persetujuan berjenjang: rencana dan tindakannya ditampilkan berdampingan sebelum Anda menandatangani.":
    "A tiered approval queue: the plan and its actions sit side by side before you sign.",
  "Perbandingan konfigurasi antara dasar yang berlaku dan usulan perubahan, sebelum perubahan itu diterapkan.":
    "A configuration comparison between the current baseline and a proposed change, before that change is applied.",
  "Papan tugas dengan tahap yang jelas, sehingga posisi setiap pekerjaan terlihat tanpa perlu bertanya.":
    "A task board with clear stages, so the position of every piece of work is visible without asking.",
  "Mandat menetapkan apa yang boleh dilakukan, untuk berapa lama, dan atas dasar persetujuan siapa.":
    "A mandate sets what may be done, for how long, and on whose approval.",
  "Percakapan dengan empat spesialis sesuai perannya, dan setiap jawaban berhenti di persetujuan Anda.":
    "Conversations with the four specialists in their own roles, and every answer stops at your approval.",
  "Catatan eksekusi permanen dengan hash per rencana, sehingga isi yang disetujui tidak bisa diubah diam-diam.":
    "Permanent execution records with a per-plan hash, so approved content cannot be changed behind your back.",

  /* ---------- Landing: integrasi ---------- */
  "One Workforce. Multiple Ways to Collaborate.": "One Workforce. Multiple Ways to Collaborate.",
  "DEXTRA menjadi pusat orkestrasi antara operator manusia, dashboard operasional, AI worker, dan antarmuka eksternal.":
    "DEXTRA is the orchestration point between human operators, the operational dashboard, AI workers, and external interfaces.",
  Tersedia: "Available",
  "Aplikasi Next.js 16 dan React 19 dengan mode terang dan gelap, navigasi berjenjang, serta manajemen paket kerja.":
    "A Next.js 16 and React 19 app with light and dark modes, tiered navigation, and work package management.",
  "Konsol bahasa alami untuk meminta draf, memecah tugas, dan menilai risiko sebelum diajukan.":
    "A natural-language console for requesting drafts, breaking down tasks, and assessing risk before submission.",
  "Gateway Model Context Protocol untuk menghubungkan alat dan sumber data dengan batas izin yang jelas.":
    "A Model Context Protocol gateway that connects tools and data sources with explicit permission boundaries.",
  "Model dipilih lewat konfigurasi server, bukan di browser. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri.":
    "The model is chosen through server configuration, not the browser. It can be OpenAI, DeepSeek, Qwen, or your own endpoint.",
  "Notifikasi dan otorisasi lewat WhatsApp Business API. Belum dirilis; jangan diandalkan untuk demo.":
    "Notifications and authorization through the WhatsApp Business API. Not released yet; do not rely on it for a demo.",
  "Umpan telemetri untuk pengawas saat rencana tertahan atau mandat dibekukan. Masih tahap pengembangan.":
    "A telemetry feed for supervisors when a plan is stuck or a mandate is frozen. Still in development.",

  /* ---------- Landing: dampak ---------- */
  "Make Your Operations More Organized, Visible, and Accountable.":
    "Make Your Operations More Organized, Visible, and Accountable.",
  "Tanpa klaim angka yang tidak bisa dibuktikan. Yang berubah adalah cara kerja: koordinasi tercatat, posisi pekerjaan terlihat, dan keputusan punya jejak.":
    "No unprovable numbers. What changes is the way work happens: coordination is recorded, work positions are visible, and decisions leave a trail.",
  "Reduced Manual Coordination": "Reduced Manual Coordination",
  "Tidak perlu bolak-balik menanyakan status. Koordinasi antar-spesialis tercatat di satu alur.":
    "No more back-and-forth status checks. Coordination between specialists is recorded in a single flow.",
  "Clear Operational Visibility": "Clear Operational Visibility",
  "Posisi setiap pekerjaan terlihat: sedang disusun, sedang ditinjau, atau menunggu persetujuan Anda.":
    "The position of every piece of work is visible: being drafted, under review, or waiting for your approval.",
  "Controlled AI Execution": "Controlled AI Execution",
  "Aksi keluar tidak bergantung pada tebakan model. Validator memeriksa batas, manusia memegang keputusan.":
    "Outbound actions never depend on a model's guess. The validator checks boundaries, the human holds the decision.",
  "Traceable Decisions": "Traceable Decisions",
  "Setiap persetujuan mencatat siapa yang memberi wewenang dan atas dasar rencana yang mana.":
    "Every approval records who granted authority and on the basis of which plan.",
  "Centralized Governance": "Centralized Governance",
  "Satu tempat untuk mengatur mandat, peran, dan batas tindakan di seluruh workforce.":
    "One place to govern mandates, roles, and action boundaries across the whole workforce.",
  "Coba sendiri": "Try it yourself",
  "Lihat alurnya dari ujung ke ujung": "See the flow end to end",
  "Buka Office Agent, pilih satu worker, dan ikuti rencananya sampai persetujuan.":
    "Open Office Agent, pick a worker, and follow its plan through to approval.",
  "Buka Office Agent": "Open Office Agent",

  /* ---------- Landing: penutup & footer ---------- */
  "Ready to Transform Operations": "Ready to Transform Operations",
  "Ready to Build a More Governed": "Ready to Build a More Governed",
  "AI Workforce?": "AI Workforce?",
  "Temukan bagaimana DEXTRA menyatukan pekerja AI spesialis dan wewenang manusia dalam satu ruang kerja operasional.":
    "See how DEXTRA brings specialist AI workers and human authority together in one operational workspace.",
  "Explore DEXTRA Dashboard": "Explore DEXTRA Dashboard",
  "Tanpa data contoh yang dikarang": "No invented sample data",
  "Setiap tindakan lewat mandat": "Every action goes through a mandate",
  "Prinsip:": "Principle:",
  "Hak cipta dilindungi.": "All rights reserved.",
  "Tata kelola": "Governance",
  "Alur kerja": "Workflow",
  "Platform & Docs": "Platform & Docs",
  "Operations Overview": "Operations Overview",
  "Audit Ledger": "Audit Ledger",
  "Approval Inbox": "Approval Inbox",
  "Task Board": "Task Board",
  "Work Packages": "Work Packages",
  /* ---------- Landing & shell: string baru (0ae49ae, 584bb58, d457e7a) ---------- */
  "mengirim permintaan ke empat peran worker, memeriksa rencana lewat policy engine, lalu meminta keputusan Anda. Baca boleh otomatis. Tulis harus lewat mandat, dan eksekusi saat ini berhenti di outbox sebagai batas simulasi yang diberi label.": "sends a request to the four worker roles, checks the plan through the policy engine, then asks for your decision. Reads may be automatic. Writes must go through a mandate, and execution currently stops at the outbox as a labeled simulation boundary.",
  "Masuk ke DEXTRA": "Sign in to DEXTRA",
  "Lihat alur mandat": "See the mandate flow",
  "Empat peran worker, satu model AI": "Four worker roles, one AI model",
  "Approval Inbox DEXTRA: daftar rencana yang menunggu keputusan, lengkap dengan tindakan dan hash rencananya": "DEXTRA Approval Inbox: the list of plans awaiting a decision, complete with their actions and plan hashes",
  "Approval Inbox di DEXTRA, ditangkap saat uji end-to-end dengan rencana contoh. ID seperti pln_e2e dan alamat example.test adalah data uji. ": "The DEXTRA Approval Inbox, captured during an end-to-end test with a sample plan. IDs such as pln_e2e and the example.test address are test data. ",
  "Buka Approval Inbox": "Open Approval Inbox",
  "DEXTRA memakai empat peran worker dengan instruksi berbeda pada model AI yang sama. Perannya saling memeriksa: koordinator menunjuk pekerja, reviewer internal mencari cacat rencana.": "DEXTRA uses four worker roles with different instructions on the same AI model. The roles check each other: the coordinator assigns workers, and the internal reviewer looks for flaws in the plan.",
  "Policy engine bukan AI worker": "The policy engine is not an AI worker",
  "Ia memeriksa izin, kebijakan, dan kelayakan tindakan sebelum mandat dipakai. Hasilnya dapat diulang dan tidak bergantung pada tebakan model.": "It checks permissions, policy, and whether the action is eligible before a mandate is used. Its results are repeatable and do not depend on a model's guess.",
  "Buka operations overview": "Open the operations overview",
  "Instrumen kendali berikut ada di aplikasi yang sama, di balik satu sesi masuk.": "The control instruments below are in the same application, behind one sign-in session.",
  "Dashboard, konsol asisten, dan MCP server masuk ke backend yang sama. Dua saluran di bawah masih roadmap dan diberi label roadmap.": "The dashboard, the assistant console, and the MCP server all go to the same backend. The two channels below are still roadmap items and are labeled as roadmap.",
  "Dashboard perusahaan dalam paket deployment yang sama": "A company dashboard in the same deployment package",
  "Dashboard statis DEXTRA ikut dalam paket deployment yang sama dengan landing page ini. Saat dipasang di server perusahaan, dashboard melayani mode live yang terhubung ke API perusahaan pada origin yang sama, bukan mode demo.": "The static DEXTRA dashboard ships in the same deployment package as this landing page. When installed on a company server, the dashboard serves live mode connected to the company API on the same origin, not demo mode.",
  "Satu origin": "One origin",
  "Landing di /, dashboard statis di /dashboard/, dan API di /api/v1. Tiga path itu satu paket deployment, bukan tiga situs terpisah.": "The landing page at /, the static dashboard at /dashboard/, and the API at /api/v1. Those three paths are one deployment package, not three separate sites.",
  "Mode live mengikuti API perusahaan": "Live mode follows the company API",
  "Dashboard membaca data dari API perusahaan yang sama dengan landing. Tanpa sesi atau token yang sah, dashboard menyatakan mode demo di layar dan tidak menampilkan data perusahaan.": "The dashboard reads its data from the same company API as the landing page. Without a valid session or token, the dashboard states demo mode on screen and shows no company data.",
  "Batas mandat tetap berlaku": "Mandate boundaries still apply",
  "Baca boleh otomatis. Tulis dan kirim keluar tetap harus lewat mandat dari persetujuan manusia, sama seperti di aplikasi web.": "Reads may be automatic. Writes and outbound sends still require a mandate from human approval, just as in the web application.",
  "Catatan jujur: dashboard termasuk dalam paket deployment perusahaan dan tidak live di situs demo ini. Tautan di bawah hanya berfungsi pada deployment satu origin yang memasang gateway /dashboard/.": "An honest note: the dashboard is included in the company deployment package and is not live on this demo site. The link below works only on a one-origin deployment that installs the /dashboard/ gateway.",
  "Buka dashboard perusahaan di /dashboard/": "Open the company dashboard at /dashboard/",
  "Approval Inbox DEXTRA: daftar rencana menunggu keputusan dengan hash rencana. Tangkapan layar yang sama dipakai kecil di seksi dashboard agar tidak menduplikasi gambar besar di hero.": "DEXTRA Approval Inbox: the list of plans awaiting a decision, with plan hashes. The same screenshot is used small in the dashboard section so the large hero image is not duplicated.",
  "Tangkapan layar Approval Inbox yang sama dengan hero, ditampilkan kecil sebagai bukti tampilan produk. ID rencana dan alamat contoh di dalamnya adalah data uji.": "The same Approval Inbox screenshot as in the hero, shown small as evidence of the product screen. The plan IDs and example addresses in it are test data.",
  "Tanpa klaim angka. Bagian ini hanya menyebut perubahan cara kerja yang bisa Anda periksa di aplikasi: status terlihat, keputusan tercatat, tindakan berisiko berhenti di persetujuan.": "No numerical claims. This section only names changes in how the work runs that you can check in the application: status is visible, decisions are recorded, and risky actions stop at approval.",
  "Masuk untuk membuka overview, atau buka Office Agent untuk menyusun rencana pertama Anda. Eksekusi saat ini menulis berkas outbox, bukan pengiriman eksternal nyata.": "Sign in to open the overview, or open Office Agent to draft your first plan. Execution currently writes outbox files, not real external sends.",
  "Masuk dan buka overview": "Sign in and open the overview",
  "Eksekusi saat ini: outbox, diberi label simulasi": "Current execution: outbox, labeled as simulation",
  "Tulis lewat mandat setelah persetujuan": "Writes go through a mandate after approval",
  "Batas wewenang dinyatakan sebagai mandat: tindakan, sumber daya, dan masa berlaku tertulis. Membaca boleh otomatis; tulis dan kirim keluar harus lewat mandat dari persetujuan manusia.": "Authority boundaries are stated as a mandate: the action, resources, and validity period in writing. Reads may be automatic; writes and outbound sends require a mandate from human approval.",
  "Setiap rencana tercatat di audit hash-chain: siapa menyusun, apa yang diperiksa kebijakan, dan siapa yang menyetujui.": "Every plan is recorded in the hash-chain audit: who drafted it, what policy checked, and who approved it.",
  "Adversarial Reviewer menandai risiko. Policy engine memeriksa kapabilitas, kebijakan, dan masa mandat di server.": "The Adversarial Reviewer flags risk. The policy engine checks capability, policy, and mandate validity on the server.",
  "Untuk tindakan berisiko atau yang tidak dapat dibalik, Anda memeriksa rencana yang tersimpan lalu menyetujui atau menolak. Persetujuan terikat pada hash rencana itu.": "For risky or irreversible actions, you review the stored plan, then approve or reject it. Approval is bound to that plan's hash.",
  "Mandat terbit dari persetujuan Anda. Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata. Percobaan dan hasilnya tercatat di audit.": "A mandate is issued from your approval. Current execution boundary: the gateway writes outbox files (.eml, .ics, .task.json). That is a clearly labeled simulation, not a real external send. Attempts and results are recorded in the audit.",
  "Rencana yang menunggu keputusan, dengan hash rencana dan parameter tindakan. Anda menyetujui untuk menerbitkan mandat, atau menolak.": "Plans awaiting a decision, with the plan hash and action parameters. You approve to issue a mandate, or you reject.",
  "Policy engine di backend memeriksa kapabilitas token, aturan kebijakan, dan masa mandat sebelum eksekusi. Hasilnya deterministik, bukan tebakan model.": "The policy engine in the backend checks token capability, policy rules, and mandate validity before execution. Its results are deterministic, not a model's guess.",
  "Work package dan tugas di satu papan. Perpindahan status memanggil endpoint tasks, dan backend menolak transisi yang tidak diizinkan.": "Work packages and tasks on one board. Status changes call the tasks endpoint, and the backend rejects transitions that are not allowed.",
  "Percakapan dengan empat peran worker (satu model AI, instruksi berbeda). Tindakan berside-effect tetap harus lewat persetujuan dan mandat.": "Conversation with the four worker roles (one AI model, different instructions). Actions with side effects still require approval and a mandate.",
  "Catatan audit hash-chain. Hash rencana yang disetujui ikut tersimpan, jadi perubahan isi setelah persetujuan terlihat.": "The hash-chain audit record. The approved plan's hash is stored with it, so changes to the content after approval are visible.",
  "Aplikasi web yang terhubung ke backend DEXTRA: overview, approval, mandat, audit, dan workforce dalam satu sesi masuk.": "The web application connected to the DEXTRA backend: overview, approvals, mandates, audit, and workforce in one sign-in session.",
  "MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai.": "The MCP server is registered with a principal identity and scope filtering. Moving MCP handlers behind the FastAPI gateway is still follow-up work, so do not treat it as done.",
  "Persetujuan manusia untuk tindakan berisiko": "Human approval for risky actions",
  "Mandat dengan batas tindakan dan masa berlaku": "Mandates with action boundaries and a validity period",
  "Hash rencana yang disetujui ikut tercatat": "The approved plan's hash is recorded too",
  "Penolakan kebijakan juga tercatat": "Policy rejections are recorded too",
  "Keahlian": "Skills",
  "Pantau & Sistem": "Monitor & System",
  "Keamanan": "Security",
  "Breadcrumb": "Breadcrumb",
  "AI workers draft the plan. ": "AI workers draft the plan. ",
  "Humans approve the action.": "Humans approve the action.",
  "Audit hash-chain": "Audit hash-chain",
  "Reads can be automatic. Writes need a mandate.": "Reads can be automatic. Writes need a mandate.",
  "Four worker roles, one shared model": "Four worker roles, one shared model",
  "Request to audit, step by step": "Request to audit, step by step",
  "The control screens in DEXTRA": "The control screens in DEXTRA",
  "Connected surfaces": "Connected surfaces",
  "Where the work enters and where it is checked": "Where the work enters and where it is checked",
  "Company dashboard": "Company dashboard",
  "What changes day to day": "What changes day to day",
  "Status and decisions you can point to": "Status and decisions you can point to",
  "Put the next action through approval first. ": "Put the next action through approval first. ",
  "Then check the audit trail.": "Then check the audit trail.",
  "Policy and capability checks": "Policy and capability checks",
  Peran: "Role",
  Model: "Model",
  Saluran: "Channel",
  Status: "Status",
  Keterangan: "Notes",
  "Satu model AI, instruksi berbeda per peran": "One AI model, different instructions per role",
  /* ---------- Landing redesign 10 section ---------- */
  "Governed Enterprise AI Workforce": "Governed Enterprise AI Workforce",
  "Specialized AI workers. ": "Specialized AI workers. ",
  "Human-defined authority. ": "Human-defined authority. ",
  "Accountable execution.": "Accountable execution.",
  "Intelligence should be capable. ": "Intelligence should be capable. ",
  "Authority should be controlled.": "Authority should be controlled.",
  "Give AI the ability to work. ": "Give AI the ability to work. ",
  "Keep humans in control.": "Keep humans in control.",
  "Explore Platform": "Explore Platform",
  "View Architecture": "View Architecture",
  "Document Analysis": "Document Analysis",
  "Operational Planning": "Operational Planning",
  "Research Workflow": "Research Workflow",
  "Controlled Actions": "Controlled Actions",
  "AI Proposal": "AI Proposal",
  "Policy Validation": "Policy Validation",
  "Human Approval": "Human Approval",
  "Authorized Action": "Authorized Action",
  "Audit Record": "Audit Record",
  "Policy Validator": "Policy Validator",
  "Web UI": "Web UI",
  "Orchestration": "Orchestration",
  "Execution (outbox simulasi)": "Execution (simulation outbox)",
  "Execution gateway": "Execution gateway",
  "Request": "Request",
  "Understand": "Understand",
  "Plan": "Plan",
  "Validate": "Validate",
  "Approve": "Approve",
  "Execute": "Execute",
  "Buka Workspace": "Open Workspace",
  "Filosofi": "Philosophy",
  "Tata Kelola": "Governance",
  "Showcase": "Showcase",
  "AI yang tidak terkendali": "Uncontrolled AI",
  "AI yang diatur DEXTRA": "Governed AI in DEXTRA",
  "Model yang sama bisa membaca, menyusun rencana, dan mengusulkan tindakan dalam satu tarikan napas. Tanpa batas tertulis, usulan itu mudah berubah menjadi aksi keluar yang tidak pernah disetujui siapa pun.": "The same model can read, draft a plan, and propose an action in one breath. Without written boundaries, that proposal can easily become an outbound action nobody approved.",
  "Kemampuan membaca dan menyusun rencana tetap otomatis. Yang berubah adalah otoritas: setiap tindakan keluar berhenti di policy validator, lalu di persetujuan manusia, sebelum mandat terbit.": "Reading and drafting plans stays automatic. What changes is authority: every outbound action stops at the policy validator, then at human approval, before a mandate is issued.",
  "Contoh masuk": "Example in",
  "Contoh keluar": "Example out",
  "Contoh masuk: permintaan ringkasan rapat mingguan beserta agenda dan peserta.": "Example in: a request for a weekly meeting summary with agenda and attendees.",
  "Contoh keluar: permintaan tersimpan sebagai pekerjaan yang menunggu dipahami maksudnya.": "Example out: the request is stored as work waiting for its intent to be understood.",
  "Contoh masuk: teks permintaan dari tahap pertama.": "Example in: the request text from the first step.",
  "Contoh keluar: rincian langkah dan worker yang ditunjuk untuk tiap langkah.": "Example out: the step breakdown and the worker assigned to each step.",
  "Contoh masuk: rincian langkah dari koordinator.": "Example in: the step breakdown from the coordinator.",
  "Contoh keluar: draf rencana berisi tindakan, penerima, dan jadwal yang diusulkan untuk diperiksa manusia.": "Example out: a draft plan with proposed actions, recipients, and schedule for human review.",
  "Contoh masuk: draf rencana dari tahap sebelumnya.": "Example in: the draft plan from the previous step.",
  "Contoh keluar: temuan risiko dan hasil pemeriksaan policy. Rencana di luar batas ditolak di sini, sebelum persetujuan diminta.": "Example out: risk findings and the policy check result. Plans outside their boundaries are rejected here, before approval is requested.",
  "Contoh masuk: rencana tersimpan beserta hash-nya di Approval Inbox.": "Example in: the stored plan with its hash in the Approval Inbox.",
  "Contoh keluar: keputusan Anda yang terikat pada hash rencana tersebut.": "Example out: your decision, bound to that plan's hash.",
  "Contoh masuk: mandat aktif yang terikat pada rencana yang disetujui.": "Example in: an active mandate bound to the approved plan.",
  "Contoh keluar: berkas outbox (.eml, .ics, .task.json) sebagai simulasi berlabel, plus catatan audit.": "Example out: outbox files (.eml, .ics, .task.json) as a labeled simulation, plus an audit record.",
  "Disetujui: mandat terbit": "Approved: mandate issued",
  "Ditolak: tidak ada eksekusi": "Rejected: no execution",
  "Mandat terbit dari persetujuan Anda, dengan batas tindakan dan masa berlaku tertulis. Eksekusi hanya berjalan dalam batas itu.": "A mandate is issued from your approval, with written action boundaries and a validity period. Execution only runs inside those boundaries.",
  "Rencana tidak dijalankan. Penolakan ikut tercatat di audit, sama seperti penolakan kebijakan.": "The plan does not run. The rejection is recorded in the audit, just like policy rejections.",
  "Alur tata kelola": "Governance flow",
  "Contoh penolakan policy": "Example policy rejection",
  "Bila rencana mengusulkan tindakan di luar kapabilitas atau batas mandat, validator menolaknya di server sebelum persetujuan diminta. Penolakan itu tercatat di audit, bukan hilang diam-diam.": "When a plan proposes an action outside its capability or mandate boundaries, the validator rejects it on the server before approval is requested. That rejection is recorded in the audit, not silently dropped.",
  "Instrumen kendali berikut ada di aplikasi yang sama, di balik satu sesi masuk. Satu-satunya tangkapan layar yang ditampilkan di halaman ini adalah Approval Inbox di bawah; modul lain ditautkan langsung ke rutenya.": "The control instruments below are in the same application, behind one sign-in session. The only screenshot shown on this page is the Approval Inbox below; other modules link straight to their routes.",
  "Simulasi": "Simulation",
  "Lewat": "Via",
  "Administrative Officer merapikan dokumen dan menyeragamkan format menjadi draf. Draf diperiksa manusia sebelum dipakai, dan perubahan data apa pun tetap menunggu mandat.": "The Administrative Officer tidies documents and standardizes formatting into a draft. The draft is checked by a human before use, and any data change still waits for a mandate.",
  "Workforce Dispatcher memecah permintaan menjadi langkah, Executive Assistant menyusun agenda dan draf undangan. Rencana berhenti di persetujuan Anda sebelum mandat terbit.": "The Workforce Dispatcher breaks a request into steps; the Executive Assistant drafts the agenda and invitations. The plan stops at your approval before a mandate is issued.",
  "Lewat AI Assistant Console Anda meminta draf, memecah tugas, dan menilai risiko. Ini alur kerja lewat konsol asisten, bukan worker peneliti khusus.": "Through the AI Assistant Console you request drafts, break down tasks, and assess risk. This is a workflow through the assistant console, not a dedicated research worker.",
  "Tindakan keluar hanya berjalan setelah mandat terbit, dan batas saat ini adalah berkas outbox yang dilabeli simulasi. Bukan pengiriman eksternal nyata.": "Outbound actions only run after a mandate is issued, and the current boundary is outbox files labeled as simulation. Not a real external send.",
  "Kelenturan yang tetap di dalam pagar": "Flexibility that stays inside the fence",
  "Komponen di bawah adalah jalur nyata pekerjaan di DEXTRA: dari antarmuka sampai audit. Batas sistem saat ini ditulis apa adanya di bawah diagram.": "The components below are the real path of work in DEXTRA: from interface to audit. Current system limits are stated plainly under the diagram.",
  "Landing dan aplikasi web, satu sesi masuk": "Landing page and web app, one sign-in session",
  "Formulir intake dan rencana di /office-agent": "Intake form and plans at /office-agent",
  "Workforce Dispatcher membagi langkah ke spesialis": "The Workforce Dispatcher assigns steps to specialists",
  "Mesin aturan deterministik, bukan AI worker": "A deterministic rules engine, not an AI worker",
  "Batas tindakan dan masa berlaku dari persetujuan manusia": "Action boundaries and validity from human approval",
  "Gateway menulis berkas outbox .eml, .ics, .task.json. Simulasi berlabel, bukan pengiriman nyata.": "The gateway writes outbox files .eml, .ics, .task.json. Labeled simulation, not a real send.",
  "Audit hash-chain mencatat rencana, keputusan, dan percobaan eksekusi": "The hash-chain audit records plans, decisions, and execution attempts",
  "Batasan sistem saat ini": "Current system limits",
  "Buka langsung": "Open directly",
  "Rute aplikasi": "App routes",
  "Pertanyaan yang sering diajukan": "Frequently asked questions",
  "Model AI apa yang dipakai DEXTRA?": "Which AI model does DEXTRA use?",
  "Satu model AI yang dipilih lewat konfigurasi server (OpenAI-compatible), dengan instruksi berbeda untuk tiap peran worker. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri. Kuncinya ada di server, bukan di browser.": "One AI model chosen through server configuration (OpenAI-compatible), with different instructions per worker role. It can be OpenAI, DeepSeek, Qwen, or your own endpoint. The key lives on the server, not in the browser.",
  "Apakah MCP sudah selesai?": "Is MCP finished?",
  "Apakah eksekusi mengirim email atau jadwal nyata?": "Does execution send real email or calendar events?",
  "Belum. Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata.": "Not yet. The current execution boundary: the gateway writes outbox files (.eml, .ics, .task.json). That is a clearly labeled simulation, not a real external send.",
  "Apakah DEXTRA production-ready?": "Is DEXTRA production-ready?",
  "Dashboard perusahaan termasuk dalam paket deployment perusahaan dan tidak live di situs demo ini. Pada deployment satu origin, dashboard melayani mode live yang terhubung ke API perusahaan; di demo ini, dashboard menyatakan mode demo.": "The company dashboard is included in the company deployment package and is not live on this demo site. On a one-origin deployment, the dashboard serves live mode connected to the company API; on this demo, it states demo mode.",
  "Bisakah worker bertindak tanpa persetujuan manusia?": "Can a worker act without human approval?",
  "Tidak untuk tindakan keluar. Baca boleh otomatis. Tulis harus lewat mandat, dan mandat hanya terbit dari persetujuan manusia atas rencana yang tersimpan beserta hash-nya.": "Not for outbound actions. Reads may be automatic. Writes must go through a mandate, and a mandate is only issued from human approval of the stored plan with its hash.",
  "Batas peran": "Role boundary",
  "Action type bawaan": "Default action type",
  "Jangan mengarang detail surat, jadwal, atau data; itu tugas worker lain.": "Do not invent letter, schedule, or data details; that is other workers' job.",
  "Bila ada informasi yang belum ada (mis. jam kosong atau alamat email), tulis bahwa itu perlu dikonfirmasi manusia, jangan dikarang.": "When information is missing (for example free slots or an email address), state that a human needs to confirm it; do not invent it.",
  "Jangan mengubah data apa pun; sebutkan perubahan yang diusulkan dan tunggu keputusan manusia.": "Do not change any data; state the proposed change and wait for a human decision.",
  "Jangan melunakkan temuan demi kenyamanan. Bila rencana sudah aman, katakan demikian beserta alasan yang bisa diperiksa.": "Do not soften findings for comfort. When a plan is safe, say so with reasons that can be checked.",
  "Koordinator": "Coordinator",
  "Sekretaris": "Secretary",
  "Staf Administrasi": "Administrative staff",
  "Auditor Internal": "Internal auditor",
  "Membaca permintaan, memecahnya, lalu menunjuk worker yang tepat.": "Reads a request, breaks it down, then assigns the right worker.",
  "Mengurus jadwal, rapat, agenda, dan draf komunikasi.": "Handles schedules, meetings, agendas, and communication drafts.",
  "Merapikan dokumen, mencatat permintaan, dan menyusun laporan.": "Tidies documents, records requests, and drafts reports.",
  "Mencari cacat, risiko, dan pelanggaran sebelum dijalankan.": "Looks for flaws, risks, and violations before anything runs.",
  "Memahami permintaan dan memecahnya menjadi langkah": "Understands the request and breaks it into steps",
  "Menunjuk worker yang sesuai untuk tiap langkah": "Assigns the right worker to each step",
  "Merangkum hasil dari beberapa worker": "Summarizes results from several workers",
  "Menyusun agenda rapat dan mencari jadwal kosong": "Drafts meeting agendas and looks for free slots",
  "Menyiapkan undangan dan draf email": "Prepares invitations and email drafts",
  "Merangkum hasil rapat untuk pimpinan": "Summarizes meeting results for leadership",
  "Merapikan dokumen dan menyeragamkan format": "Tidies documents and standardizes formatting",
  "Mencatat permintaan operasional": "Records operational requests",
  "Menyusun laporan dan memperbarui data sesuai izin": "Drafts reports and updates data within permission",
  "Memeriksa apakah penerima email benar": "Checks whether the email recipient is correct",
  "Menilai apakah isi dokumen sesuai permintaan": "Assesses whether document content matches the request",
  "Menandai risiko dan instruksi yang mencurigakan": "Flags risks and suspicious instructions",
  "Boleh membaca dan menganalisis": "May read and analyze",
  "Memahami informasi, dokumen, dan permintaan.": "Understands information, documents, and requests.",
  "Boleh menyiapkan pekerjaan": "May prepare work",
  "Membuat draf, rencana, dan rekomendasi.": "Creates drafts, plans, and recommendations.",
  "Tidak bebas bertindak keluar": "Not free to act outward",
  "Mengirim email, membuat jadwal, atau mengubah data harus lewat otorisasi dan mandat.": "Sending email, creating schedules, or changing data requires authorization and a mandate.",
  "Dapat dipertanggungjawabkan": "Accountable",
  "Ada pemeriksaan kebijakan dan catatan audit untuk setiap tindakan.": "Policy checks and an audit record exist for every action.",
  /* ---------- Landing redesign: pelengkap lama ---------- */
  "Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata. Percobaan dan hasilnya tercatat di audit.": "Current execution boundary: the gateway writes outbox files (.eml, .ics, .task.json). That is a clearly labeled simulation, not a real external send. Attempts and results are recorded in the audit.",
  "Deterministic Engine": "Deterministic Engine",
  "Read operations can be automated. Write operations require human-defined authority.": "Read operations can be automated. Write operations require human-defined authority.",
  "Roadmap": "Roadmap",
} as const satisfies Record<string, string>;

export type MessageKey = keyof typeof en;

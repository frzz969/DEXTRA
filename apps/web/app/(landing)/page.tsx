import Link from "next/link";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getT } from "@/lib/i18n/server";
import { WORKERS, WORKER_PRINCIPLES } from "@/lib/workers";
import { agentAvatar } from "@/lib/agents-media";
import { Reveal, Workflow, type WorkflowStep } from "./interactive";
import "./landing.css";

export const metadata = {
  title: "DEXTRA: governed AI workforce with human approval and audit",
  description:
    "DEXTRA routes every write through a human-approved mandate and records it in a hash-chain audit log. Execution currently writes outbox files (.eml, .ics, .task.json), a labeled simulation boundary, not real external sends."
};

const checkIcon = (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" />
  </svg>
);

/* Contoh alur bersifat ilustrasi, bukan kejadian nyata; persetujuan terikat hash rencana, penolakan tercatat. */
function workflowSteps(t: (s: string) => string): WorkflowStep[] {
  return [
    {
      key: "request",
      title: t("Request"),
      body: t("Anda mengajukan tugas operasional lewat AI Assistant atau formulir Office Agent."),
      exampleIn: t("Contoh masuk: permintaan ringkasan rapat mingguan beserta agenda dan peserta."),
      exampleOut: t("Contoh keluar: permintaan tersimpan sebagai pekerjaan yang menunggu dipahami maksudnya.")
    },
    {
      key: "understand",
      title: t("Understand"),
      body: t("Workforce Dispatcher memahami maksud permintaan dan memilih spesialis yang sesuai."),
      exampleIn: t("Contoh masuk: teks permintaan dari tahap pertama."),
      exampleOut: t("Contoh keluar: rincian langkah dan worker yang ditunjuk untuk tiap langkah.")
    },
    {
      key: "plan",
      title: t("Plan"),
      body: t("Executive Assistant menyusun rincian rencana dan tindakan yang akan dijalankan."),
      exampleIn: t("Contoh masuk: rincian langkah dari koordinator."),
      exampleOut: t("Contoh keluar: draf rencana berisi tindakan, penerima, dan jadwal yang diusulkan untuk diperiksa manusia.")
    },
    {
      key: "validate",
      title: t("Validate"),
      body: t("Adversarial Reviewer menandai risiko. Policy engine memeriksa kapabilitas, kebijakan, dan masa mandat di server."),
      exampleIn: t("Contoh masuk: draf rencana dari tahap sebelumnya."),
      exampleOut: t("Contoh keluar: temuan risiko dan hasil pemeriksaan policy. Rencana di luar batas ditolak di sini, sebelum persetujuan diminta.")
    },
    {
      key: "authorize",
      title: t("Approve"),
      body: t("Untuk tindakan berisiko atau yang tidak dapat dibalik, Anda memeriksa rencana yang tersimpan lalu menyetujui atau menolak. Persetujuan terikat pada hash rencana itu."),
      exampleIn: t("Contoh masuk: rencana tersimpan beserta hash-nya di Approval Inbox."),
      exampleOut: t("Contoh keluar: keputusan Anda yang terikat pada hash rencana tersebut."),
      approved: {
        label: t("Disetujui: mandat terbit"),
        body: t("Mandat terbit dari persetujuan Anda, dengan batas tindakan dan masa berlaku tertulis. Eksekusi hanya berjalan dalam batas itu.")
      },
      rejected: {
        label: t("Ditolak: tidak ada eksekusi"),
        body: t("Rencana tidak dijalankan. Penolakan ikut tercatat di audit, sama seperti penolakan kebijakan.")
      }
    },
    {
      key: "execute",
      title: t("Execute"),
      body: t("Mandat terbit dari persetujuan Anda. Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata. Percobaan dan hasilnya tercatat di audit."),
      exampleIn: t("Contoh masuk: mandat aktif yang terikat pada rencana yang disetujui."),
      exampleOut: t("Contoh keluar: berkas outbox (.eml, .ics, .task.json) sebagai simulasi berlabel, plus catatan audit.")
    }
  ];
}

/* Batas peran dari instruction lib/workers.ts; tidak ada field boundaries di data worker. */
const BOUNDARIES: Record<string, string> = {
  "workforce-dispatcher": "Jangan mengarang detail surat, jadwal, atau data; itu tugas worker lain.",
  "executive-assistant": "Bila ada informasi yang belum ada (mis. jam kosong atau alamat email), tulis bahwa itu perlu dikonfirmasi manusia, jangan dikarang.",
  "administrative-officer": "Jangan mengubah data apa pun; sebutkan perubahan yang diusulkan dan tunggu keputusan manusia.",
  "adversarial-reviewer": "Jangan melunakkan temuan demi kenyamanan. Bila rencana sudah aman, katakan demikian beserta alasan yang bisa diperiksa."
};

const GOV_PILLARS = [
  {
    title: "Policy",
    body: "Policy engine di backend memeriksa kapabilitas token, aturan kebijakan, dan masa mandat sebelum eksekusi. Hasilnya deterministik, bukan tebakan model.",
    note: "Policy engine bukan AI worker"
  },
  {
    title: "Mandate",
    body: "Batas wewenang dinyatakan sebagai mandat: tindakan, sumber daya, dan masa berlaku tertulis. Membaca boleh otomatis; tulis dan kirim keluar harus lewat mandat dari persetujuan manusia.",
    note: "Mandat dengan batas tindakan dan masa berlaku"
  },
  {
    title: "Approval",
    body: "Rencana yang menunggu keputusan, dengan hash rencana dan parameter tindakan. Anda menyetujui untuk menerbitkan mandat, atau menolak.",
    note: "Persetujuan manusia untuk tindakan berisiko"
  }
];

const GOV_CHAIN = ["AI Proposal", "Policy Validation", "Human Approval", "Authorized Action", "Audit Record"];

/* Showcase: hanya approval-inbox.png yang ada; modul lain tautan rute tanpa klaim screenshot. */
const SHOWCASE_LINKS = [
  { href: "/approvals", title: "Approval Inbox", body: "Rencana yang menunggu keputusan, dengan hash rencana dan parameter tindakan. Anda menyetujui untuk menerbitkan mandat, atau menolak." },
  { href: "/office-agent", title: "Office Agent", body: "Anda mengajukan tugas operasional lewat AI Assistant atau formulir Office Agent." },
  { href: "/board", title: "Task Board", body: "Work package dan tugas di satu papan. Perpindahan status memanggil endpoint tasks, dan backend menolak transisi yang tidak diizinkan." },
  { href: "/assistant", title: "AI Assistant Console", body: "Percakapan dengan empat peran worker (satu model AI, instruksi berbeda). Tindakan berside-effect tetap harus lewat persetujuan dan mandat." },
  { href: "/mandates", title: "Mandate & Boundary Limits", body: "Mandat menetapkan apa yang boleh dilakukan, untuk berapa lama, dan atas dasar persetujuan siapa." },
  { href: "/audit", title: "Audit Ledger", body: "Catatan audit hash-chain. Hash rencana yang disetujui ikut tersimpan, jadi perubahan isi setelah persetujuan terlihat." }
];

const USE_CASES = [
  {
    title: "Document Analysis",
    live: true,
    flow: "Administrative Officer merapikan dokumen dan menyeragamkan format menjadi draf. Draf diperiksa manusia sebelum dipakai, dan perubahan data apa pun tetap menunggu mandat.",
    worker: "Administrative Officer"
  },
  {
    title: "Operational Planning",
    live: true,
    flow: "Workforce Dispatcher memecah permintaan menjadi langkah, Executive Assistant menyusun agenda dan draf undangan. Rencana berhenti di persetujuan Anda sebelum mandat terbit.",
    worker: "Workforce Dispatcher"
  },
  {
    title: "Research Workflow",
    live: true,
    flow: "Lewat AI Assistant Console Anda meminta draf, memecah tugas, dan menilai risiko. Ini alur kerja lewat konsol asisten, bukan worker peneliti khusus.",
    worker: "AI Assistant Console"
  },
  {
    title: "Controlled Actions",
    live: false,
    flow: "Tindakan keluar hanya berjalan setelah mandat terbit, dan batas saat ini adalah berkas outbox yang dilabeli simulasi. Bukan pengiriman eksternal nyata.",
    worker: "Execution gateway"
  }
];

const ARCH_BOXES = [
  { title: "Web UI", body: "Landing dan aplikasi web, satu sesi masuk" },
  { title: "Office Agent", body: "Formulir intake dan rencana di /office-agent" },
  { title: "Orchestration", body: "Workforce Dispatcher membagi langkah ke spesialis" },
  { title: "Policy Validator", body: "Mesin aturan deterministik, bukan AI worker" },
  { title: "Mandate", body: "Batas tindakan dan masa berlaku dari persetujuan manusia" },
  { title: "Execution (outbox simulasi)", body: "Gateway menulis berkas outbox .eml, .ics, .task.json. Simulasi berlabel, bukan pengiriman nyata.", sim: true },
  { title: "Audit", body: "Audit hash-chain mencatat rencana, keputusan, dan percobaan eksekusi" }
];

const INTEGRATIONS = [
  { title: "Web Dashboard", live: true, body: "Aplikasi web yang terhubung ke backend DEXTRA: overview, approval, mandat, audit, dan workforce dalam satu sesi masuk." },
  { title: "AI Assistant Console", live: true, body: "Konsol bahasa alami untuk meminta draf, memecah tugas, dan menilai risiko sebelum diajukan." },
  { title: "MCP Server", live: true, body: "MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai." },
  { title: "AI Provider (OpenAI-compatible)", live: true, body: "Model dipilih lewat konfigurasi server, bukan di browser. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri." },
  { title: "WhatsApp Approval", live: false, body: "Notifikasi dan otorisasi lewat WhatsApp Business API. Belum dirilis; jangan diandalkan untuk demo." },
  { title: "Telegram Ops Stream", live: false, body: "Umpan telemetri untuk pengawas saat rencana tertahan atau mandat dibekukan. Masih tahap pengembangan." }
];

const NAV = [
  { href: "#philosophy", label: "Filosofi" },
  { href: "#workforce", label: "AI Workforce" },
  { href: "#workflow", label: "Cara Kerja" },
  { href: "#governance", label: "Tata Kelola" },
  { href: "#features", label: "Showcase" },
  { href: "#architecture", label: "Arsitektur" },
  { href: "#faq", label: "FAQ" }
];

const FOOTER_COLS = [
  {
    title: "Product",
    links: [
      { href: "/overview", label: "Operations Overview" },
      { href: "/approvals", label: "Approval Inbox" },
      { href: "/board", label: "Task Board" },
      { href: "/work-packages", label: "Work Packages" },
      { href: "/audit", label: "Audit Ledger" }
    ]
  },
  {
    title: "Workforce",
    links: [
      { href: "/office-agent", label: "Office Agent" },
      { href: "/assistant", label: "AI Assistant" },
      { href: "/agents", label: "Workforce" },
      { href: "/mandates", label: "Mandat" }
    ]
  },
  {
    title: "Platform & Docs",
    links: [
      { href: "/integrations", label: "Integrasi" },
      { href: "/login", label: "Masuk" }
    ]
  }
];

export default async function LandingPage() {
  const t = await getT();
  const [featuredWorker, ...restWorkers] = WORKERS;
  const faqs = [
    {
      q: t("Model AI apa yang dipakai DEXTRA?"),
      a: t("Satu model AI yang dipilih lewat konfigurasi server (OpenAI-compatible), dengan instruksi berbeda untuk tiap peran worker. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri. Kuncinya ada di server, bukan di browser.")
    },
    {
      q: t("Apakah MCP sudah selesai?"),
      a: t("MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai.")
    },
    {
      q: t("Apakah eksekusi mengirim email atau jadwal nyata?"),
      a: t("Belum. Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata.")
    },
    {
      q: t("Apakah DEXTRA production-ready?"),
      a: t("Dashboard perusahaan termasuk dalam paket deployment perusahaan dan tidak live di situs demo ini. Pada deployment satu origin, dashboard melayani mode live yang terhubung ke API perusahaan; di demo ini, dashboard menyatakan mode demo.")
    },
    {
      q: t("Bisakah worker bertindak tanpa persetujuan manusia?"),
      a: t("Tidak untuk tindakan keluar. Baca boleh otomatis. Tulis harus lewat mandat, dan mandat hanya terbit dari persetujuan manusia atas rencana yang tersimpan beserta hash-nya.")
    }
  ];

  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-header__inner">
          <Link className="lp-brand" href="/" aria-label={t("DEXTRA, beranda")}>
            <span className="lp-brand__mark" aria-hidden="true">D</span>
            <span className="lp-brand__text">
              <span className="lp-brand__name">DEXTRA</span>
              <span className="lp-brand__sub">Governed AI Workforce</span>
            </span>
          </Link>

          <nav className="lp-nav" aria-label="Navigasi utama">
            {NAV.map((item) => (
              <a key={item.href} href={item.href}>{t(item.label)}</a>
            ))}
          </nav>

          <div className="lp-header__actions">
            <LanguageSwitcher compact />
            <Link className="lp-btn lp-btn--primary" href="/login">
              <span>{t("Buka Workspace")}</span>
            </Link>
          </div>
        </div>
      </header>

      <section className="lp-hero" id="hero">
        <div className="lp-wrap">
          <div className="lp-hero__head">
            <p className="lp-eyebrow">{t("Governed Enterprise AI Workforce")}</p>
            <h1 className="lp-hero__title">
              {t("Specialized AI workers. ")}
              <span className="lp-hero__accent">{t("Human-defined authority. ")}</span>
              {t("Accountable execution.")}
            </h1>
            <p className="lp-hero__lead">
              {t(
                "DEXTRA mengirim permintaan ke empat peran worker, memeriksa rencana lewat policy engine, lalu meminta keputusan Anda. Baca boleh otomatis. Tulis harus lewat mandat, dan eksekusi saat ini berhenti di outbox sebagai batas simulasi yang diberi label."
              )}
            </p>

            <div className="lp-hero__cta">
              <a className="lp-btn lp-btn--primary" href="#governance">
                <span>{t("Explore Platform")}</span>
              </a>
              <a className="lp-btn lp-btn--secondary" href="#architecture">
                <span>{t("View Architecture")}</span>
              </a>
            </div>

            <ul className="lp-trust">
              <li>{checkIcon}<span>{t("Empat peran worker, satu model AI")}</span></li>
              <li>{checkIcon}<span>{t("Validator kebijakan deterministik (non-LLM)")}</span></li>
              <li>{checkIcon}<span>{t("Audit hash-chain")}</span></li>
            </ul>
          </div>

          <figure className="lp-shot">
            <img
              src="/landing/approval-inbox.png"
              width={1440}
              height={900}
              fetchPriority="high"
              alt={t("Approval Inbox DEXTRA: daftar rencana yang menunggu keputusan, lengkap dengan tindakan dan hash rencananya")}
            />
            <figcaption>
              {t("Approval Inbox di DEXTRA, ditangkap saat uji end-to-end dengan rencana contoh. ID seperti pln_e2e dan alamat example.test adalah data uji. ")}
              <Link href="/approvals">{t("Buka Approval Inbox")}</Link>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="lp-section" id="philosophy">
        <div className="lp-wrap">
          <Reveal>
            <div className="lp-phil">
              <div className="lp-phil__side lp-phil__side--dim">
                <h2>{t("AI yang tidak terkendali")}</h2>
                <p>
                  {t(
                    "Model yang sama bisa membaca, menyusun rencana, dan mengusulkan tindakan dalam satu tarikan napas. Tanpa batas tertulis, usulan itu mudah berubah menjadi aksi keluar yang tidak pernah disetujui siapa pun."
                  )}
                </p>
              </div>
              <div className="lp-phil__side">
                <h2>{t("AI yang diatur DEXTRA")}</h2>
                <p>
                  {t(
                    "Kemampuan membaca dan menyusun rencana tetap otomatis. Yang berubah adalah otoritas: setiap tindakan keluar berhenti di policy validator, lalu di persetujuan manusia, sebelum mandat terbit."
                  )}
                </p>
              </div>
            </div>
          </Reveal>

          <Reveal delay={80}>
            <p className="lp-phil__statement">
              {t("Intelligence should be capable. ")}
              <span>{t("Authority should be controlled.")}</span>
            </p>
          </Reveal>

          <ol className="lp-principles">
            {WORKER_PRINCIPLES.map((p, i) => (
              <li key={p.title} className="lp-principle">
                <span className="lp-principle__num" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{t(p.title)}</h3>
                  <p>{t(p.body)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-section lp-section--tint" id="workforce">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("Four worker roles, one shared model")}</h2>
            <p>
              {t(
                "DEXTRA memakai empat peran worker dengan instruksi berbeda pada model AI yang sama. Perannya saling memeriksa: koordinator menunjuk pekerja, reviewer internal mencari cacat rencana."
              )}
            </p>
          </div>

          <Reveal>
            <article className="lp-worker-featured">
              <div className="lp-worker-featured__media">
                {agentAvatar(featuredWorker.slug) ? (
                  <img src={agentAvatar(featuredWorker.slug)!} width={512} height={512} loading="lazy" alt="" />
                ) : null}
              </div>
              <div className="lp-worker-featured__body">
                <p className="lp-worker-featured__role">{t(featuredWorker.role)} · {featuredWorker.type}</p>
                <h3>{featuredWorker.name}</h3>
                <p className="lp-worker-featured__purpose">{t(featuredWorker.purpose)} {t(featuredWorker.summary)}</p>
                <ul className="lp-worker-featured__examples">
                  {featuredWorker.examples.map((ex) => <li key={ex}>{t(ex)}</li>)}
                </ul>
                <p className="lp-worker-featured__caps">
                  <span>{t("Kapabilitas")}: </span>
                  {featuredWorker.capabilities.map((c) => <code key={c}>{c}</code>)}
                </p>
                <p className="lp-caps-note">{t("Satu model AI, instruksi berbeda per peran")}. {t("Action type bawaan")}: <code>{featuredWorker.defaultActionType}</code></p>
                {BOUNDARIES[featuredWorker.slug] ? <p className="lp-boundary"><strong>{t("Batas peran")}: </strong>{t(BOUNDARIES[featuredWorker.slug])}</p> : null}
              </div>
            </article>
          </Reveal>

          <ul className="lp-worker-list">
            {restWorkers.map((w) => (
              <li key={w.slug} className="lp-worker-row">
                {agentAvatar(w.slug) ? (
                  <img className="lp-worker-row__img" src={agentAvatar(w.slug)!} width={512} height={512} loading="lazy" alt="" />
                ) : null}
                <div className="lp-worker-row__main">
                  <h3>{w.name}</h3>
                  <p className="lp-worker-row__role">{t(w.role)} · {w.type}</p>
                  <p>{t(w.purpose)}</p>
                  <ul className="lp-worker-row__examples">
                    {w.examples.map((ex) => <li key={ex}>{t(ex)}</li>)}
                  </ul>
                </div>
                <p className="lp-worker-row__caps">
                  {w.capabilities.map((c) => <code key={c}>{c}</code>)}
                  <span className="lp-caps-note">{t("Action type bawaan")}: <code>{w.defaultActionType}</code></span>
                  {BOUNDARIES[w.slug] ? <span className="lp-boundary"><strong>{t("Batas peran")}: </strong>{t(BOUNDARIES[w.slug])}</span> : null}
                </p>
              </li>
            ))}
          </ul>

          <div className="lp-policy">
            <div>
              <h3>
                {t("Policy engine bukan AI worker")}{" "}
                <span className="lp-policy__tag">{t("Deterministic Engine")}</span>
              </h3>
              <p>
                {t("Policy Validator adalah mesin aturan yang")} <strong>{t("tidak memakai LLM")}</strong>.{" "}
                {t("Ia memeriksa izin, kebijakan, dan kelayakan tindakan sebelum mandat dipakai. Hasilnya dapat diulang dan tidak bergantung pada tebakan model.")}
              </p>
            </div>
            <span className="lp-policy__code">{t("non-LLM · hasil dapat diulang")}</span>
          </div>
        </div>
      </section>

      <section className="lp-section" id="workflow">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("Request to audit, step by step")}</h2>
            <p>
              {t("Setiap tahap terlihat. Tidak ada kotak hitam, dan tidak ada eksekusi tanpa verifikasi izin serta tinjauan manusia.")}
            </p>
          </div>

          <Reveal>
            <Workflow
              steps={workflowSteps(t)}
              labels={{
                exampleIn: t("Contoh masuk"),
                exampleOut: t("Contoh keluar"),
                step: t("Langkah")
              }}
            />
          </Reveal>

          <div className="lp-callout">
            <div>
              <h3>{t("Fondasi Utama Filosofi Keamanan DEXTRA")}</h3>
              <p>&ldquo;{t("Read operations can be automated. Write operations require human-defined authority.")}&rdquo;</p>
            </div>
            <Link className="lp-btn lp-btn--secondary" href="/overview">{t("Buka operations overview")}</Link>
          </div>
        </div>
      </section>

      <section className="lp-section lp-section--tint" id="governance">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("Reads can be automatic. Writes need a mandate.")}</h2>
            <p>
              {t("DEXTRA menutup risiko eksekusi liar dari model yang tidak deterministik. Setiap inisiatif operasional dibatasi tiga fondasi yang sama di semua halaman.")}
            </p>
          </div>

          <ol className="lp-gov-cols">
            {GOV_PILLARS.map((p) => (
              <li key={p.title} className="lp-gov-col">
                <h3>{t(p.title)}</h3>
                <p>{t(p.body)}</p>
                <p className="lp-gov-col__note">{t(p.note)}</p>
              </li>
            ))}
          </ol>

          <Reveal>
            <ol className="lp-gov-chain" aria-label={t("Alur tata kelola")}>
              {GOV_CHAIN.map((node, i) => (
                <li key={node} className="lp-gov-node">
                  <span>{t(node)}</span>
                  {i < GOV_CHAIN.length - 1 ? <span className="lp-gov-arrow" aria-hidden="true">→</span> : null}
                </li>
              ))}
            </ol>
          </Reveal>

          <p className="lp-gov-reject">
            <strong>{t("Contoh penolakan policy")}: </strong>
            {t("Bila rencana mengusulkan tindakan di luar kapabilitas atau batas mandat, validator menolaknya di server sebelum persetujuan diminta. Penolakan itu tercatat di audit, bukan hilang diam-diam.")}
          </p>
        </div>
      </section>

      <section className="lp-section" id="features">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("The control screens in DEXTRA")}</h2>
            <p>
              {t("Instrumen kendali berikut ada di aplikasi yang sama, di balik satu sesi masuk. Satu-satunya tangkapan layar yang ditampilkan di halaman ini adalah Approval Inbox di bawah; modul lain ditautkan langsung ke rutenya.")}
            </p>
          </div>

          <figure className="lp-shot lp-shot--showcase">
            <img
              src="/landing/approval-inbox.png"
              width={1440}
              height={900}
              loading="lazy"
              alt={t("Approval Inbox DEXTRA: daftar rencana yang menunggu keputusan, lengkap dengan tindakan dan hash rencananya")}
            />
            <figcaption>
              {t("Approval Inbox di DEXTRA, ditangkap saat uji end-to-end dengan rencana contoh. ID seperti pln_e2e dan alamat example.test adalah data uji. ")}
              <Link href="/approvals">{t("Buka Approval Inbox")}</Link>
            </figcaption>
          </figure>

          <ul className="lp-show-links">
            {SHOWCASE_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="lp-show-link">
                  <h3>{t(link.title)}</h3>
                  <p>{t(link.body)}</p>
                  <span className="lp-show-link__route">{link.href}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="lp-section lp-section--tint" id="usecases">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("Status and decisions you can point to")}</h2>
            <p>
              {t("Tanpa klaim angka. Bagian ini hanya menyebut perubahan cara kerja yang bisa Anda periksa di aplikasi: status terlihat, keputusan tercatat, tindakan berisiko berhenti di persetujuan.")}
            </p>
          </div>

          <ul className="lp-usecases">
            {USE_CASES.map((u) => (
              <li key={u.title} className="lp-usecase">
                <div className="lp-usecase__head">
                  <h3>{t(u.title)}</h3>
                  <span className={`lp-status ${u.live ? "lp-status--live" : "lp-status--soon"}`}>
                    {u.live ? t("Tersedia") : t("Simulasi")}
                  </span>
                </div>
                <p className="lp-usecase__flow">{t(u.flow)}</p>
                <p className="lp-usecase__worker">{t("Lewat")}: {t(u.worker)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="lp-section" id="architecture">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("Kelenturan yang tetap di dalam pagar")}</h2>
            <p>{t("Komponen di bawah adalah jalur nyata pekerjaan di DEXTRA: dari antarmuka sampai audit. Batas sistem saat ini ditulis apa adanya di bawah diagram.")}</p>
          </div>

          <ol className="lp-arch-flow">
            {ARCH_BOXES.map((box) => (
              <li key={box.title} className={`lp-arch-box ${box.sim ? "lp-arch-box--sim" : ""}`}>
                <h3>{t(box.title)}</h3>
                <p>{t(box.body)}</p>
                {box.sim ? <span className="lp-status lp-status--soon">{t("Simulasi")}</span> : null}
              </li>
            ))}
          </ol>

          <div className="lp-limits">
            <div>
              <h3>{t("Batasan sistem saat ini")}</h3>
              <ul className="lp-limits__list">
                <li>{t("Eksekusi saat ini: outbox, diberi label simulasi")}. {t("Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata. Percobaan dan hasilnya tercatat di audit.")}</li>
                <li>{t("MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai.")}</li>
                <li>{t("Notifikasi dan otorisasi lewat WhatsApp Business API. Belum dirilis; jangan diandalkan untuk demo.")}</li>
                <li>{t("Umpan telemetri untuk pengawas saat rencana tertahan atau mandat dibekukan. Masih tahap pengembangan.")}</li>
              </ul>
            </div>
            <nav aria-label={t("Rute aplikasi")}>
              <h3>{t("Buka langsung")}</h3>
              <ul className="lp-limits__links">
                <li><Link href="/office-agent">{t("Buka Office Agent")}</Link></li>
                <li><Link href="/approvals">{t("Buka Approval Inbox")}</Link></li>
                <li><Link href="/audit">{t("Audit Ledger")}</Link></li>
                <li><Link href="/agents">{t("Workforce")}</Link></li>
                <li><Link href="/integrations">{t("Integrasi")}</Link></li>
              </ul>
            </nav>
          </div>

          {/* Integrasi (id dipertahankan untuk anchor nav lama) */}
          <div id="integrations" className="lp-integrations">
            <h3 className="lp-integrations__title">{t("Where the work enters and where it is checked")}</h3>
            <div className="table-wrap lp-tablewrap">
              <table className="table">
                <caption className="sr-only">{t("Connected surfaces")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("Saluran")}</th>
                    <th scope="col">{t("Status")}</th>
                    <th scope="col">{t("Keterangan")}</th>
                  </tr>
                </thead>
                <tbody>
                  {INTEGRATIONS.map((item) => (
                    <tr key={item.title}>
                      <th scope="row"><span className="cell-title">{item.title}</span></th>
                      <td>
                        <span className={`lp-status ${item.live ? "lp-status--live" : "lp-status--soon"}`}>
                          {item.live ? t("Tersedia") : t("Roadmap")}
                        </span>
                      </td>
                      <td>{t(item.body)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Dashboard perusahaan (id dipertahankan, copy jujur wajib hidup) */}
          <div id="dashboard" className="lp-dash-block">
            <h3 className="lp-integrations__title">{t("Dashboard perusahaan dalam paket deployment yang sama")}</h3>
            <p>
              {t("Dashboard statis DEXTRA ikut dalam paket deployment yang sama dengan landing page ini. Saat dipasang di server perusahaan, dashboard melayani mode live yang terhubung ke API perusahaan pada origin yang sama, bukan mode demo.")}
            </p>
            <p className="lp-dash__note">
              {t("Catatan jujur: dashboard termasuk dalam paket deployment perusahaan dan tidak live di situs demo ini. Tautan di bawah hanya berfungsi pada deployment satu origin yang memasang gateway /dashboard/.")}
            </p>
            <a className="lp-btn lp-btn--primary" href="/dashboard/">
              <span>{t("Buka dashboard perusahaan di /dashboard/")}</span>
            </a>
          </div>
        </div>
      </section>

      <section className="lp-section lp-section--tint" id="faq">
        <div className="lp-wrap lp-faq-wrap">
          <h2 className="lp-faq__title">{t("Pertanyaan yang sering diajukan")}</h2>
          {faqs.map((f) => (
            <details key={f.q} className="lp-faq-item">
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-final">
        <div className="lp-wrap lp-final__inner">
          <h2>
            {t("Give AI the ability to work. ")}
            <span>{t("Keep humans in control.")}</span>
          </h2>
          <p>
            {t("Masuk untuk membuka overview, atau buka Office Agent untuk menyusun rencana pertama Anda. Eksekusi saat ini menulis berkas outbox, bukan pengiriman eksternal nyata.")}
          </p>
          <div className="lp-final__cta">
            <Link className="lp-btn lp-btn--inverse" href="/login">
              <span>{t("Masuk dan buka overview")}</span>
            </Link>
            <a className="lp-btn lp-btn--secondary" href="#architecture">
              <span>{t("View Architecture")}</span>
            </a>
          </div>
          <p className="lp-final__trust">
            {t("Eksekusi saat ini: outbox, diberi label simulasi")}
            {" · "}
            {t("Tulis lewat mandat setelah persetujuan")}
            {" · "}
            {t("Audit hash-chain")}
          </p>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <div className="lp-footer__grid">
            <div className="lp-footer__brand">
              <div className="lp-footer__brand-row">
                <span className="lp-footer__mark" aria-hidden="true">D</span>
                <span className="lp-footer__name">DEXTRA</span>
              </div>
              <p>
                Governed Enterprise AI Workforce &amp; Operations Platform. Specialized AI workers.
                Human-defined authority. Accountable execution.
              </p>
              <p className="lp-footer__principle">
                {t("Prinsip:")} &ldquo;{t("Baca boleh otomatis, tulis harus lewat mandat.")}&rdquo;
              </p>
            </div>

            {FOOTER_COLS.map((column) => (
              <nav key={column.title} aria-label={t(column.title)}>
                <h3>{t(column.title)}</h3>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href}>{t(link.label)}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <div className="lp-footer__bottom">
            <p>© 2026 DEXTRA. {t("Hak cipta dilindungi.")}</p>
            <div className="lp-footer__links">
              <a href="#governance">{t("Tata kelola")}</a>
              <a href="#workflow">{t("Alur kerja")}</a>
              <a href="#integrations">{t("Integrasi")}</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

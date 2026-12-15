import Link from "next/link";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getT } from "@/lib/i18n/server";
import { WORKERS, WORKER_PRINCIPLES } from "@/lib/workers";
import { agentAvatar } from "@/lib/agents-media";
import { NavGroups, Reveal, ShowcaseTabs, Workflow, type ShowcasePanel, type WorkflowStep } from "./interactive";
import "./landing.css";

export const metadata = {
  title: "DEXTRA: governed AI workforce with human approval and audit",
  description:
    "DEXTRA routes every write through a human-approved mandate and records it in a hash-chain audit log. Execution currently writes outbox files (.eml, .ics, .task.json), a labeled simulation boundary, not real external sends.",
  metadataBase: new URL("https://dextra-office-agent.vercel.app"),
  alternates: { canonical: "/" },
  twitter: {
    card: "summary_large_image",
    title: "DEXTRA: governed AI workforce with human approval and audit",
    description:
      "DEXTRA routes every write through a human-approved mandate and records it in a hash-chain audit log. Execution currently writes outbox files (.eml, .ics, .task.json), a labeled simulation boundary, not real external sends.",
    images: ["/landing/approval-inbox.png"]
  },
  openGraph: {
    url: "/",
    title: "DEXTRA: governed AI workforce with human approval and audit",
    description:
      "DEXTRA routes every write through a human-approved mandate and records it in a hash-chain audit log. Execution currently writes outbox files (.eml, .ics, .task.json), a labeled simulation boundary, not real external sends.",
    type: "website",
    images: [
      {
        url: "/landing/approval-inbox.png",
        width: 1440,
        height: 900,
        alt: "Approval Inbox DEXTRA: daftar rencana yang menunggu keputusan, lengkap dengan tindakan dan hash rencananya"
      }
    ]
  }
};

const GITHUB_HREF = "https://github.com/frzz969/DEXTRA";
const DOCS_HREF = "https://github.com/frzz969/DEXTRA#readme";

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
      title: t("Authorize"),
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
      title: t("Execute & Audit"),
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

/* Modul tanpa panel showcase di bawah tetap ditautkan langsung ke rutenya, tanpa klaim screenshot. */
const SHOWCASE_LINKS = [
  { href: "/board", title: "Task Board", body: "Work package dan tugas di satu papan. Perpindahan status memanggil endpoint tasks, dan backend menolak transisi yang tidak diizinkan." },
  { href: "/assistant", title: "AI Assistant Console", body: "Percakapan dengan empat peran worker (satu model AI, instruksi berbeda). Tindakan berside-effect tetap harus lewat persetujuan dan mandat." },
  { href: "/mandates", title: "Mandate & Boundary Limits", body: "Mandat menetapkan apa yang boleh dilakukan, untuk berapa lama, dan atas dasar persetujuan siapa." },
  { href: "/policies", title: "Policy Validator", body: "Policy Validator adalah mesin aturan yang tidak memakai LLM. Ia memeriksa izin, kebijakan, dan kelayakan tindakan sebelum mandat dipakai." }
];

const USE_CASES = [
  {
    title: "Document Analysis",
    live: true,
    flow: "Administrative Officer merapikan dokumen dan menyeragamkan format menjadi draf. Draf diperiksa manusia sebelum dipakai, dan perubahan data apa pun tetap menunggu mandat.",
    problem: "Dokumen masuk dengan format berbeda-beda dan perlu dirapikan sebelum bisa dipakai sebagai draf kerja.",
    humanControl: "Draf diperiksa manusia sebelum dipakai; perubahan data apa pun tetap menunggu mandat.",
    deliverable: "Draf dokumen dengan format yang diseragamkan, siap diperiksa manusia.",
    worker: "Administrative Officer"
  },
  {
    title: "Operational Planning",
    live: true,
    flow: "Workforce Dispatcher memecah permintaan menjadi langkah, Executive Assistant menyusun agenda dan draf undangan. Rencana berhenti di persetujuan Anda sebelum mandat terbit.",
    problem: "Permintaan operasional perlu dipecah menjadi langkah dan disusun menjadi agenda serta draf undangan.",
    humanControl: "Rencana berhenti di persetujuan Anda sebelum mandat terbit.",
    deliverable: "Rencana langkah beserta agenda dan draf undangan yang menunggu persetujuan.",
    worker: "Workforce Dispatcher"
  },
  {
    title: "Research Workflow",
    live: true,
    flow: "Lewat AI Assistant Console Anda meminta draf, memecah tugas, dan menilai risiko. Ini alur kerja lewat konsol asisten, bukan worker peneliti khusus.",
    problem: "Permintaan riset perlu diuraikan menjadi draf, pecahan tugas, dan penilaian risiko lewat satu konsol.",
    humanControl: "Anda menilai risiko di AI Assistant Console sebelum draf diajukan lebih lanjut.",
    deliverable: "Draf beserta pecahan tugas dan catatan risiko dari AI Assistant Console.",
    worker: "AI Assistant Console"
  },
  {
    title: "Controlled Actions",
    live: false,
    flow: "Tindakan keluar hanya berjalan setelah mandat terbit, dan batas saat ini adalah berkas outbox yang dilabeli simulasi. Bukan pengiriman eksternal nyata.",
    problem: "Tindakan keluar tidak boleh berjalan tanpa batas wewenang tertulis dan keputusan manusia.",
    humanControl: "Mandat terbit dari persetujuan manusia; di luar batas mandat tidak ada eksekusi.",
    deliverable: "Berkas outbox berlabel simulasi (.eml, .ics, .task.json) beserta catatan audit, bukan pengiriman eksternal nyata.",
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
  { title: "MCP Server", body: "MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai.", soon: true },
  { title: "Audit", body: "Audit hash-chain mencatat rencana, keputusan, dan percobaan eksekusi" }
];

const INTEGRATIONS = [
  { title: "Web Dashboard", live: true, body: "Aplikasi web yang terhubung ke backend DEXTRA: overview, approval, mandat, audit, dan workforce dalam satu sesi masuk." },
  { title: "AI Assistant Console", live: true, body: "Konsol bahasa alami untuk meminta draf, memecah tugas, dan menilai risiko sebelum diajukan." },
  { title: "MCP Server", live: false, body: "MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai." },
  { title: "AI Provider (OpenAI-compatible)", live: true, body: "Model dipilih lewat konfigurasi server, bukan di browser. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri." },
  { title: "WhatsApp Approval", live: false, body: "Notifikasi dan otorisasi lewat WhatsApp Business API. Belum dirilis; jangan diandalkan untuk demo." },
  { title: "Telegram Ops Stream", live: false, body: "Umpan telemetri untuk pengawas saat rencana tertahan atau mandat dibekukan. Masih tahap pengembangan." }
];

const NAV_GROUPS = [
  {
    label: "Product",
    links: [
      { href: "/office-agent", label: "Office Agent" },
      { href: "/agents", label: "AI Team" },
      { href: "/approvals", label: "Approval Inbox" }
    ]
  },
  {
    label: "Platform",
    links: [
      { href: "#governance", label: "Tata Kelola" },
      { href: "#workflow", label: "Cara Kerja" },
      { href: "/analytics", label: "Analytics" }
    ]
  },
  {
    label: "Solutions",
    links: [
      { href: "#usecases", label: "Use Cases" },
      { href: "#philosophy", label: "Filosofi" }
    ]
  },
  {
    label: "About",
    links: [
      { href: "#philosophy", label: "Tentang DEXTRA" },
      { href: GITHUB_HREF, label: "GitHub" }
    ]
  },
  {
    label: "Resources",
    links: [
      { href: "#architecture", label: "Arsitektur" },
      { href: "#faq", label: "FAQ" }
    ]
  }
];

/* Panel showcase memakai tangkapan layar asli dari uji end-to-end di apps/web/e2e/shots (disalin ke public/landing); Policy Validator tidak punya tangkapan layar sendiri. */
function showcasePanels(t: (s: string) => string): ShowcasePanel[] {
  const caption = t(
    "Tangkapan layar produk DEXTRA dari uji end-to-end dengan data contoh; data di dalamnya adalah data uji."
  );
  return [
    {
      key: "office-agent",
      title: "Office Agent",
      body: t("Anda mengajukan tugas operasional lewat AI Assistant atau formulir Office Agent."),
      advantage: t("Permintaan yang belum jelas berhenti untuk klarifikasi sebelum rencana disusun."),
      href: "/office-agent",
      cta: t("Buka Office Agent"),
      image: {
        src: "/landing/showcase-office-agent.webp",
        width: 1440,
        height: 1617,
        alt: t("Office Agent DEXTRA: rencana tugas operasional yang menunggu pemeriksaan"),
        caption
      }
    },
    {
      key: "ai-team",
      title: "AI Team",
      body: t("DEXTRA memakai empat peran worker dengan instruksi berbeda pada model AI yang sama. Perannya saling memeriksa: koordinator menunjuk pekerja, reviewer internal mencari cacat rencana."),
      advantage: t("Koordinator menunjuk spesialis yang sesuai untuk tiap langkah, bukan satu bot serba bisa."),
      href: "/agents",
      cta: t("Buka AI Team"),
      image: {
        src: "/landing/showcase-agents.webp",
        width: 1440,
        height: 900,
        alt: t("AI Team DEXTRA: daftar peran worker dan kapabilitasnya"),
        caption
      }
    },
    {
      key: "approval-inbox",
      title: "Approval Inbox",
      body: t("Rencana yang menunggu keputusan, dengan hash rencana dan parameter tindakan. Anda menyetujui untuk menerbitkan mandat, atau menolak."),
      advantage: t("Persetujuan terikat pada hash rencana yang tersimpan; perubahan isi setelah persetujuan terlihat."),
      href: "/approvals",
      cta: t("Buka Approval Inbox"),
      image: {
        src: "/landing/approval-inbox.webp",
        width: 1440,
        height: 900,
        alt: t("Approval Inbox DEXTRA: daftar rencana yang menunggu keputusan, lengkap dengan tindakan dan hash rencananya"),
        caption: t(
          "Approval Inbox di DEXTRA, ditangkap saat uji end-to-end dengan rencana contoh. ID seperti pln_e2e dan alamat example.test adalah data uji. "
        )
      }
    },
    {
      key: "overview",
      title: "Operations Overview",
      body: t("Aplikasi web yang terhubung ke backend DEXTRA: overview, approval, mandat, audit, dan workforce dalam satu sesi masuk."),
      advantage: t("Status pekerjaan dan keputusan terlihat dari satu sesi masuk yang sama."),
      href: "/overview",
      cta: t("Buka operations overview"),
      image: {
        src: "/landing/showcase-overview.webp",
        width: 1440,
        height: 1645,
        alt: t("Operations Overview DEXTRA: ringkasan status operasional dalam satu sesi masuk"),
        caption
      }
    },
    {
      key: "execution-monitor",
      title: "Execution Monitor",
      body: t("Percobaan eksekusi dan hasilnya tercatat di audit. Batas saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json) sebagai simulasi berlabel, bukan pengiriman eksternal nyata."),
      advantage: t("Setiap percobaan terlihat apa adanya, termasuk batas simulasi outbox, bukan diklaim sebagai pengiriman nyata."),
      href: "/executions",
      cta: t("Buka Execution Monitor"),
      image: {
        src: "/landing/showcase-executions.webp",
        width: 1440,
        height: 900,
        alt: t("Execution Monitor DEXTRA: daftar percobaan eksekusi dan hasilnya"),
        caption
      }
    },
    {
      key: "audit-ledger",
      title: "Audit Ledger",
      body: t("Catatan audit hash-chain. Hash rencana yang disetujui ikut tersimpan, jadi perubahan isi setelah persetujuan terlihat."),
      advantage: t("Penolakan kebijakan dan penolakan manusia ikut tercatat, bukan hilang diam-diam."),
      href: "/audit",
      cta: t("Audit Ledger"),
      image: {
        src: "/landing/showcase-audit.webp",
        width: 1440,
        height: 991,
        alt: t("Audit Ledger DEXTRA: catatan audit hash-chain"),
        caption
      }
    },
  ];
}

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
      { href: GITHUB_HREF, label: "GitHub" },
      { href: DOCS_HREF, label: "Documentation" },
      { href: "/login", label: "Masuk" }
    ]
  }
];

export default async function LandingPage() {
  const t = await getT();
  const [featuredWorker, ...restWorkers] = WORKERS;
  const faqs = [
    {
      q: t("Apa itu DEXTRA?"),
      a: t("DEXTRA adalah platform workforce AI perusahaan yang diatur: worker spesialis menyusun rencana, policy engine memeriksanya di server, manusia menyetujui atau menolak, lalu mandat terbit (lihat Governance).")
    },
    {
      q: t("Apa beda DEXTRA dari AI assistant biasa?"),
      a: t("Assistant biasa menjawab dan berhenti di teks. DEXTRA membawa rencana sampai ke keputusan: policy validation, persetujuan manusia atas rencana tersimpan beserta hash-nya, lalu mandat (lihat Governance).")
    },
    {
      q: t("Bisakah worker bertindak tanpa persetujuan manusia?"),
      a: t("Tidak untuk tindakan keluar. Tindakan keluar hanya berjalan lewat mandat dari persetujuan manusia atas rencana tersimpan (lihat Governance).")
    },
    {
      q: t("Apa itu mandat di DEXTRA?"),
      a: t("Mandat adalah batas wewenang tertulis yang terbit dari persetujuan manusia: tindakan apa yang boleh dilakukan, pada sumber daya apa, dan sampai kapan berlaku. Eksekusi di luar batas itu tidak berjalan.")
    },
    {
      q: t("Bagaimana human approval bekerja di DEXTRA?"),
      a: t("Rencana tersimpan masuk ke Approval Inbox dengan hash rencana dan parameter tindakan. Approver tidak boleh sama dengan pembuat rencana. Persetujuan menerbitkan mandat yang terikat pada hash itu; penolakan tidak menjalankan apa pun dan ikut tercatat di audit.")
    },
    {
      q: t("Model AI apa yang dipakai DEXTRA?"),
      a: t("Satu model AI yang dipilih lewat konfigurasi server (OpenAI-compatible), dengan instruksi berbeda untuk tiap peran worker. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri. Kuncinya ada di server, bukan di browser.")
    },
    {
      q: t("Apakah MCP sudah selesai?"),
      a: t("MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai.")
    },
    {
      q: t("Apakah DEXTRA production-ready?"),
      a: t("DEXTRA yang tampil di situs ini adalah demo. Eksekusi saat ini berhenti di outbox simulasi yang diberi label, bukan pengiriman nyata ke pihak luar. Dashboard perusahaan adalah paket deployment terpisah dan tidak live di situs demo ini.")
    }
  ];

  return (
    <div className="lp">
      <a className="lp-skip" href="#hero">{t("Lewati ke konten utama")}</a>
      <header className="lp-header">
        <div className="lp-header__inner">
          <Link className="lp-brand" href="/" aria-label={t("DEXTRA, beranda")}>
            <span className="lp-brand__mark" aria-hidden="true">D</span>
            <span className="lp-brand__text">
              <span className="lp-brand__name">DEXTRA</span>
              <span className="lp-brand__sub">Governed AI Workforce</span>
            </span>
          </Link>

          <NavGroups
            navLabel="Navigasi utama"
            groups={NAV_GROUPS.map((group) => ({
              label: t(group.label),
              links: group.links.map((link) => ({ href: link.href, label: t(link.label) }))
            }))}
          />

          <div className="lp-header__actions">
            <LanguageSwitcher compact />
            <Link className="lp-btn lp-btn--primary" href="/login">
              <span>{t("Buka Workspace")}</span>
            </Link>
          </div>
        </div>
      </header>

      <section className="lp-hero" id="hero">
        <div className="lp-wrap lp-hero__grid">
          <div className="lp-hero__head">
            <p className="lp-eyebrow">{t("Governed Enterprise AI Workforce")}</p>
            <h1 className="lp-hero__title">
              {t("Specialized AI workers. ")}
              <span className="lp-hero__accent">{t("Human-defined authority. ")}</span>
              {t("Accountable execution.")}
            </h1>
            <p className="lp-hero__lead">
              {t(
                "Build, coordinate, and govern AI-powered workforces without surrendering control over critical actions."
              )}
            </p>

            <div className="lp-hero__cta">
              <a className="lp-btn lp-btn--primary" href="#governance">
                <span>{t("Explore DEXTRA")}</span>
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

          <figure className="lp-shot lp-shot--hero">
            <img
              src="/landing/approval-inbox.webp"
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
                <ul className="lp-phil__list">
                  <li>{t("Batas kewenangan tidak jelas")}</li>
                  <li>{t("Tindakan eksternal tanpa tinjauan")}</li>
                  <li>{t("Keputusan sulit dilacak")}</li>
                </ul>
              </div>
              <div className="lp-phil__side">
                <h2>{t("AI yang diatur DEXTRA")}</h2>
                <p>
                  {t(
                    "Kemampuan membaca dan menyusun rencana tetap otomatis. Yang berubah adalah otoritas: setiap tindakan keluar berhenti di policy validator, lalu di persetujuan manusia, sebelum mandat terbit."
                  )}
                </p>
                <ul className="lp-phil__list">
                  <li>{t("Kewenangan eksplisit")}</li>
                  <li>{t("Validasi berbasis kebijakan")}</li>
                  <li>{t("Otorisasi dikendalikan manusia")}</li>
                  <li>{t("Operasi dapat dilacak")}</li>
                </ul>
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
                <p className="lp-worker-detail">
                  <Link href={`/agents/${featuredWorker.slug}`} aria-label={`${t("Lihat profil")} ${featuredWorker.name}`}>{t("Lihat profil")} {featuredWorker.name}</Link>
                </p>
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
                  <span className="lp-worker-detail">
                    <Link href={`/agents/${w.slug}`} aria-label={`${t("Lihat profil")} ${w.name}`}>{t("Lihat profil")} {w.name}</Link>
                  </span>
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
              <p>{t("Prinsip lengkapnya diringkas di bagian Governance di halaman ini.")}</p>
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

          <h3 className="lp-gov-scen__title">{t("Contoh keputusan di Approval Inbox")}</h3>
          <div className="lp-wf__verdicts lp-gov-scen">
            <div className="lp-wf__verdict lp-wf__verdict--ok">
              <strong>{t("Disetujui: mandat terbit")}</strong>
              <p>{t("Mandat terbit dari persetujuan Anda, dengan batas tindakan dan masa berlaku tertulis. Eksekusi hanya berjalan dalam batas itu, dan percobaannya tercatat di audit.")}</p>
            </div>
            <div className="lp-wf__verdict lp-wf__verdict--no">
              <strong>{t("Ditolak: tidak ada eksekusi")}</strong>
              <p>{t("Rencana tidak dijalankan. Penolakan ikut tercatat di audit, sama seperti penolakan kebijakan.")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section" id="features">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <h2>{t("The control screens in DEXTRA")}</h2>
            <p>
              {t("Instrumen kendali berikut ada di aplikasi yang sama, di balik satu sesi masuk. Pilih modul untuk melihat tangkapan layarnya dari uji end-to-end; modul tanpa tangkapan layar ditandai apa adanya dan tetap ditautkan ke rutenya.")}
            </p>
          </div>

          <ShowcaseTabs
            panels={showcasePanels(t)}
            labels={{ group: t("Modul DEXTRA"), advantage: t("Keunggulan") }}
          />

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
                <dl className="lp-usecase__fields">
                  <div><dt>{t("Masalah")}</dt><dd>{t(u.problem)}</dd></div>
                  <div><dt>{t("Titik kontrol manusia")}</dt><dd>{t(u.humanControl)}</dd></div>
                  <div><dt>{t("Hasil yang diharapkan")}</dt><dd>{t(u.deliverable)}</dd></div>
                </dl>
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
                <span className={`lp-status ${box.sim || box.soon ? "lp-status--soon" : "lp-status--live"}`}>{box.sim ? t("Simulasi") : box.soon ? t("Roadmap") : t("Tersedia")}</span>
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
                <li><a href={DOCS_HREF}>{t("Documentation")}</a></li>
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
              <span>{t("Buka dashboard perusahaan (paket deployment, tidak live di demo ini)")}</span>
            </a>
          </div>
        </div>
      </section>

      <section className="lp-section lp-section--tint lp-section--compact" id="faq">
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
              <span>{t("Buka Workspace")}</span>
            </Link>
            <a className="lp-btn lp-btn--secondary" href={DOCS_HREF}>
              <span>{t("Read Documentation")}</span>
            </a>
          </div>
          <p className="lp-final__trust">
            {t("Eksekusi saat ini: outbox, diberi label simulasi")}
            {" · "}
            {t("Prinsip mandat diringkas di Governance")}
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
                {t("Prinsip lengkapnya ada di bagian Governance.")}
              </p>
            </div>

            {FOOTER_COLS.map((column) => (
              <nav key={column.title} aria-label={t(column.title)}>
                <h3>{t(column.title)}</h3>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.href}>
                      {link.href.startsWith("http") ? (
                        <a href={link.href}>{t(link.label)}</a>
                      ) : (
                        <Link href={link.href}>{t(link.label)}</Link>
                      )}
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

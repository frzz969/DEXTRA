import Link from "next/link";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getT } from "@/lib/i18n/server";
import { WORKERS } from "@/lib/workers";
import "./landing.css";

export const metadata = {
  title: "DEXTRA: governed AI workforce with human approval and audit",
  description:
    "DEXTRA routes every write through a human-approved mandate and records it in a hash-chain audit log. Execution currently writes outbox files (.eml, .ics, .task.json), a labeled simulation boundary, not real external sends."
};

/* Satu ikon kecil untuk baris kepercayaan di hero. Halaman publik tidak
   menambah pustaka ikon: ikon digambar inline, seperlunya saja. */
const checkIcon = (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" />
  </svg>
);

/* Tiga pilar tata kelola. Isi dipertahankan dari narasi produk yang sudah
   jujur: tidak ada angka karangan, tidak ada warna per pilar. */
const PILLARS = [
  {
    title: "Specialized Intelligence",
    body: "Bukan bot serba bisa. DEXTRA membagi beban kerja ke empat spesialis dengan batasan kemampuan dan konteks yang berbeda-beda.",
    bullets: ["Peran fungsional terisolasi dan terukur", "Sintesis berbasis bukti, bukan asumsi"]
  },
  {
    title: "Human-Defined Authority",
    body: "Batas wewenang dinyatakan sebagai mandat: tindakan, sumber daya, dan masa berlaku tertulis. Membaca boleh otomatis; tulis dan kirim keluar harus lewat mandat dari persetujuan manusia.",
    bullets: ["Persetujuan manusia untuk tindakan berisiko", "Mandat dengan batas tindakan dan masa berlaku"]
  },
  {
    title: "Accountable Execution",
    body: "Setiap rencana tercatat di audit hash-chain: siapa menyusun, apa yang diperiksa kebijakan, dan siapa yang menyetujui.",
    bullets: ["Hash rencana yang disetujui ikut tercatat", "Penolakan kebijakan juga tercatat"]
  }
];

/* Enam langkah alur mandat, persis urutan produknya: dari permintaan sampai
   eksekusi yang berhenti di outbox sebagai simulasi berlabel. */
const STEPS = [
  { n: 1, key: "Request", body: "Anda mengajukan tugas operasional lewat AI Assistant atau formulir Office Agent." },
  { n: 2, key: "Understand", body: "Workforce Dispatcher memahami maksud permintaan dan memilih spesialis yang sesuai." },
  { n: 3, key: "Plan", body: "Executive Assistant menyusun rincian rencana dan tindakan yang akan dijalankan." },
  { n: 4, key: "Validate", body: "Adversarial Reviewer menandai risiko. Policy engine memeriksa kapabilitas, kebijakan, dan masa mandat di server." },
  { n: 5, key: "Approve", body: "Untuk tindakan berisiko atau yang tidak dapat dibalik, Anda memeriksa rencana yang tersimpan lalu menyetujui atau menolak. Persetujuan terikat pada hash rencana itu." },
  { n: 6, key: "Execute", body: "Mandat terbit dari persetujuan Anda. Batas eksekusi saat ini: gateway menulis berkas outbox (.eml, .ics, .task.json). Itu simulasi yang diberi label jelas, bukan pengiriman eksternal nyata. Percobaan dan hasilnya tercatat di audit." }
];

/* Instrumen kendali. Yang pertama ditampilkan lebar sebagai fitur utama;
   sisanya daftar asimetris. Isi sama dengan sebelumnya, tanpa kartu seragam. */
const FEATURES = [
  {
    title: "Approval Inbox",
    body: "Rencana yang menunggu keputusan, dengan hash rencana dan parameter tindakan. Anda menyetujui untuk menerbitkan mandat, atau menolak."
  },
  {
    title: "Policy and capability checks",
    body: "Policy engine di backend memeriksa kapabilitas token, aturan kebijakan, dan masa mandat sebelum eksekusi. Hasilnya deterministik, bukan tebakan model."
  },
  {
    title: "Task Board",
    body: "Work package dan tugas di satu papan. Perpindahan status memanggil endpoint tasks, dan backend menolak transisi yang tidak diizinkan."
  },
  {
    title: "Mandate & Boundary Limits",
    body: "Mandat menetapkan apa yang boleh dilakukan, untuk berapa lama, dan atas dasar persetujuan siapa."
  },
  {
    title: "AI Assistant Console",
    body: "Percakapan dengan empat peran worker (satu model AI, instruksi berbeda). Tindakan berside-effect tetap harus lewat persetujuan dan mandat."
  },
  {
    title: "Audit Ledger",
    body: "Catatan audit hash-chain. Hash rencana yang disetujui ikut tersimpan, jadi perubahan isi setelah persetujuan terlihat."
  }
];

/* Integrasi dengan status jujur. live=false berarti roadmap: labelnya
   mengatakan itu, bukan menyamarkannya sebagai sudah tersedia. */
const INTEGRATIONS = [
  {
    title: "Web Dashboard",
    live: true,
    body: "Aplikasi web yang terhubung ke backend DEXTRA: overview, approval, mandat, audit, dan workforce dalam satu sesi masuk."
  },
  {
    title: "AI Assistant Console",
    live: true,
    body: "Konsol bahasa alami untuk meminta draf, memecah tugas, dan menilai risiko sebelum diajukan."
  },
  {
    title: "MCP Server",
    live: true,
    body: "MCP server terdaftar dengan identitas principal dan filter scope. Perpindahan handler MCP ke gateway FastAPI masih pekerjaan lanjutan, jadi jangan anggap sudah selesai."
  },
  {
    title: "AI Provider (OpenAI-compatible)",
    live: true,
    body: "Model dipilih lewat konfigurasi server, bukan di browser. Bisa OpenAI, DeepSeek, Qwen, atau endpoint sendiri."
  },
  {
    title: "WhatsApp Approval",
    live: false,
    body: "Notifikasi dan otorisasi lewat WhatsApp Business API. Belum dirilis; jangan diandalkan untuk demo."
  },
  {
    title: "Telegram Ops Stream",
    live: false,
    body: "Umpan telemetri untuk pengawas saat rencana tertahan atau mandat dibekukan. Masih tahap pengembangan."
  }
];

/* Perubahan cara kerja sehari-hari. Tanpa klaim angka. */
const VALUES = [
  { n: "01", title: "Reduced Manual Coordination", body: "Tidak perlu bolak-balik menanyakan status. Koordinasi antar-spesialis tercatat di satu alur." },
  { n: "02", title: "Clear Operational Visibility", body: "Posisi setiap pekerjaan terlihat: sedang disusun, sedang ditinjau, atau menunggu persetujuan Anda." },
  { n: "03", title: "Controlled AI Execution", body: "Aksi keluar tidak bergantung pada tebakan model. Validator memeriksa batas, manusia memegang keputusan." },
  { n: "04", title: "Traceable Decisions", body: "Setiap persetujuan mencatat siapa yang memberi wewenang dan atas dasar rencana yang mana." },
  { n: "05", title: "Centralized Governance", body: "Satu tempat untuk mengatur mandat, peran, dan batas tindakan di seluruh workforce." }
];

const NAV = [
  { href: "#hero", label: "Beranda" },
  { href: "#governance", label: "Tentang" },
  { href: "#workforce", label: "AI Workforce" },
  { href: "#workflow", label: "Cara Kerja" },
  { href: "#features", label: "Kontrol & Audit" },
  { href: "#integrations", label: "Integrasi" },
  { href: "#dashboard", label: "Dashboard" }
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
  const [featured, ...restFeatures] = FEATURES;
  return (
    <div className="lp">
      {/* ======================= HEADER ======================= */}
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
            <Link className="lp-signin" href="/login">{t("Masuk")}</Link>
            <Link className="lp-btn lp-btn--primary" href="/overview">
              <span>{t("Buka Dashboard")}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* ======================= HERO ======================= */}
      <section className="lp-hero" id="hero">
        <div className="lp-wrap">
          <div className="lp-hero__head">
            <h1 className="lp-hero__title">
              {t("AI workers draft the plan. ")}
              <span className="lp-hero__accent">{t("Humans approve the action.")}</span>
            </h1>
            <p className="lp-hero__lead">
              {t("Temui")} <strong>DEXTRA</strong>,{" "}
              {t(
                "mengirim permintaan ke empat peran worker, memeriksa rencana lewat policy engine, lalu meminta keputusan Anda. Baca boleh otomatis. Tulis harus lewat mandat, dan eksekusi saat ini berhenti di outbox sebagai batas simulasi yang diberi label."
              )}
            </p>

            <div className="lp-hero__cta">
              <Link className="lp-btn lp-btn--primary" href="/login">
                <span>{t("Masuk ke DEXTRA")}</span>
              </Link>
              <a className="lp-btn lp-btn--secondary" href="#workflow">
                <span>{t("Lihat alur mandat")}</span>
              </a>
            </div>

            <ul className="lp-trust">
              <li>{checkIcon}<span>{t("Empat peran worker, satu model AI")}</span></li>
              <li>{checkIcon}<span>{t("Validator kebijakan deterministik (non-LLM)")}</span></li>
              <li>{checkIcon}<span>{t("Audit hash-chain")}</span></li>
            </ul>
          </div>

          {/* Tangkapan layar nyata dari aplikasi DEXTRA (Approval Inbox),
              diambil saat uji end-to-end. ID rencana dan alamat contoh di
              dalamnya adalah data uji, bukan data pengguna. */}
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

      {/* ==================== TATA KELOLA: SPLIT ==================== */}
      <section className="lp-section" id="governance">
        <div className="lp-wrap lp-split">
          <div className="lp-split__head">
            <span className="lp-kicker">{t("Governance Architecture")}</span>
            <h2>{t("Reads can be automatic. Writes need a mandate.")}</h2>
            <p>
              {t(
                "DEXTRA menutup risiko eksekusi liar dari model yang tidak deterministik. Setiap inisiatif operasional dibatasi tiga fondasi yang sama di semua halaman."
              )}
            </p>
          </div>

          <ol className="lp-rows">
            {PILLARS.map((pillar, index) => (
              <li className="lp-row" key={pillar.title}>
                <span className="lp-row__num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{t(pillar.title)}</h3>
                  <p>{t(pillar.body)}</p>
                  <ul className="lp-row__bullets">
                    {pillar.bullets.map((bullet) => <li key={bullet}>{t(bullet)}</li>)}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ==================== WORKERS: TABEL ==================== */}
      <section className="lp-section lp-section--tint" id="workforce">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("The 4 AI Specialists")}</span>
            <h2>{t("Four worker roles, one shared model")}</h2>
            <p>
              {t(
                "DEXTRA memakai empat peran worker dengan instruksi berbeda pada model AI yang sama. Perannya saling memeriksa: koordinator menunjuk pekerja, reviewer internal mencari cacat rencana."
              )}
            </p>
          </div>

          <div className="table-wrap lp-tablewrap">
            <table className="table">
              <caption className="sr-only">{t("Four worker roles, one shared model")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("Peran")}</th>
                  <th scope="col">{t("Pekerjaan")}</th>
                  <th scope="col">{t("Kapabilitas")}</th>
                  <th scope="col">{t("Model")}</th>
                </tr>
              </thead>
              <tbody>
                {WORKERS.map((worker) => (
                  <tr key={worker.slug}>
                    <td>
                      <span className="cell-title">{worker.name}</span>
                      <span className="cell-sub">{worker.role} · {worker.type}</span>
                    </td>
                    <td>{t(worker.purpose)}</td>
                    <td>
                      <span className="lp-caps">
                        {worker.capabilities.map((capability) => (
                          <code key={capability}>{capability}</code>
                        ))}
                      </span>
                    </td>
                    <td>{t("Satu model AI, instruksi berbeda per peran")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lp-policy">
            <div>
              <h3>
                {t("Policy engine bukan AI worker")}{" "}
                <span className="lp-policy__tag">{t("Deterministic Engine")}</span>
              </h3>
              <p>
                {t("Policy Validator adalah mesin aturan yang")} <strong>{t("tidak memakai LLM")}</strong>.{" "}
                {t(
                  "Ia memeriksa izin, kebijakan, dan kelayakan tindakan sebelum mandat dipakai. Hasilnya dapat diulang dan tidak bergantung pada tebakan model."
                )}
              </p>
            </div>
            <span className="lp-policy__code">{t("non-LLM · hasil dapat diulang")}</span>
          </div>
        </div>
      </section>

      {/* ==================== ALUR KERJA: TIMELINE ==================== */}
      <section className="lp-section" id="workflow">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("Operational Flow")}</span>
            <h2>{t("Request to audit, step by step")}</h2>
            <p>
              {t(
                "Setiap tahap terlihat. Tidak ada kotak hitam, dan tidak ada eksekusi tanpa verifikasi izin serta tinjauan manusia."
              )}
            </p>
          </div>

          <ol className="lp-steps">
            {STEPS.map((step) => {
              const key = step.n === 5;
              return (
                <li className="lp-step" key={step.key}>
                  <span className="lp-step__num" aria-hidden="true">{step.n}</span>
                  <h3>
                    {t(step.key)}
                    {key ? <span className="lp-step__tag">{t("Langkah")} {step.n} ({t("Kunci")})</span> : null}
                  </h3>
                  <p>{t(step.body)}</p>
                </li>
              );
            })}
          </ol>

          <div className="lp-callout">
            <div>
              <h3>{t("Fondasi Utama Filosofi Keamanan DEXTRA")}</h3>
              <p>&ldquo;{t("Read operations can be automated. Write operations require human-defined authority.")}&rdquo;</p>
            </div>
            <Link className="lp-btn lp-btn--secondary" href="/overview">{t("Buka operations overview")}</Link>
          </div>
        </div>
      </section>

      {/* ==================== FITUR: UNGGULAN + DAFTAR ==================== */}
      <section className="lp-section lp-section--tint" id="features">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("Enterprise Control Center")}</span>
            <h2>{t("The control screens in DEXTRA")}</h2>
            <p>
              {t(
                "Instrumen kendali berikut ada di aplikasi yang sama, di balik satu sesi masuk."
              )}
            </p>
          </div>

          <div className="lp-featured">
            <div>
              <h3>{t(featured.title)}</h3>
              <p>{t(featured.body)}</p>
            </div>
            <Link className="lp-btn lp-btn--primary" href="/approvals">{t("Buka Approval Inbox")}</Link>
          </div>

          <ul className="lp-featlist">
            {restFeatures.map((feature) => (
              <li key={feature.title}>
                <h3>{t(feature.title)}</h3>
                <p>{t(feature.body)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ==================== INTEGRASI: TABEL STATUS ==================== */}
      <section className="lp-section" id="integrations">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("Connected surfaces")}</span>
            <h2>{t("Where the work enters and where it is checked")}</h2>
            <p>
              {t(
                "Dashboard, konsol asisten, dan MCP server masuk ke backend yang sama. Dua saluran di bawah masih roadmap dan diberi label roadmap."
              )}
            </p>
          </div>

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
                    <td><span className="cell-title">{item.title}</span></td>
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
      </section>

      {/* ==================== DASHBOARD PERUSAHAAN ==================== */}
      {/* href="/dashboard/" valid hanya pada deployment satu origin sesuai
          infra/docker/nginx/default.conf (landing di /, dashboard statis di
          /dashboard/, API di /api/v1). Pada deployment demo yang hanya
          menjalankan landing Next.js, path tersebut belum ada rute yang
          melayaninya (FUTURE sampai gateway satu origin dipasang), karena
          itu kalimat jujur di seksi ini wajib tampil dan tidak boleh
          dihapus: dashboard termasuk dalam paket deployment perusahaan,
          bukan live di situs demo ini. */}
      <section className="lp-section lp-section--tint" id="dashboard">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("Company dashboard")}</span>
            <h2>{t("Dashboard perusahaan dalam paket deployment yang sama")}</h2>
            <p>
              {t(
                "Dashboard statis DEXTRA ikut dalam paket deployment yang sama dengan landing page ini. Saat dipasang di server perusahaan, dashboard melayani mode live yang terhubung ke API perusahaan pada origin yang sama, bukan mode demo."
              )}
            </p>
          </div>

          <div className="lp-dash">
            <div className="lp-dash__body">
              <ul className="lp-dash__points">
                <li>
                  <strong>{t("Satu origin")}</strong>
                  <span>{t("Landing di /, dashboard statis di /dashboard/, dan API di /api/v1. Tiga path itu satu paket deployment, bukan tiga situs terpisah.")}</span>
                </li>
                <li>
                  <strong>{t("Mode live mengikuti API perusahaan")}</strong>
                  <span>{t("Dashboard membaca data dari API perusahaan yang sama dengan landing. Tanpa sesi atau token yang sah, dashboard menyatakan mode demo di layar dan tidak menampilkan data perusahaan.")}</span>
                </li>
                <li>
                  <strong>{t("Batas mandat tetap berlaku")}</strong>
                  <span>{t("Baca boleh otomatis. Tulis dan kirim keluar tetap harus lewat mandat dari persetujuan manusia, sama seperti di aplikasi web.")}</span>
                </li>
              </ul>
              <p className="lp-dash__note">
                {t(
                  "Catatan jujur: dashboard termasuk dalam paket deployment perusahaan dan tidak live di situs demo ini. Tautan di bawah hanya berfungsi pada deployment satu origin yang memasang gateway /dashboard/."
                )}
              </p>
              {/* Elemen <a> biasa, bukan Next Link: /dashboard/ dilayani
                  gateway statis di luar router Next.js, bukan rute app. */}
              <a className="lp-btn lp-btn--primary lp-dash__cta" href="/dashboard/">
                <span>{t("Buka dashboard perusahaan di /dashboard/")}</span>
              </a>
            </div>
            <div className="lp-dash__shot">
              <img
                src="/landing/approval-inbox.png"
                width={1440}
                height={900}
                loading="lazy"
                alt={t("Approval Inbox DEXTRA: daftar rencana menunggu keputusan dengan hash rencana. Tangkapan layar yang sama dipakai kecil di seksi dashboard agar tidak menduplikasi gambar besar di hero.")}
              />
              <p>{t("Tangkapan layar Approval Inbox yang sama dengan hero, ditampilkan kecil sebagai bukti tampilan produk. ID rencana dan alamat contoh di dalamnya adalah data uji.")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== DAMPAK: BARIS ==================== */}
      <section className="lp-section">
        <div className="lp-wrap">
          <div className="lp-sec-head">
            <span className="lp-kicker">{t("What changes day to day")}</span>
            <h2>{t("Status and decisions you can point to")}</h2>
            <p>
              {t(
                "Tanpa klaim angka. Bagian ini hanya menyebut perubahan cara kerja yang bisa Anda periksa di aplikasi: status terlihat, keputusan tercatat, tindakan berisiko berhenti di persetujuan."
              )}
            </p>
          </div>

          <ol className="lp-rows">
            {VALUES.map((value) => (
              <li className="lp-row lp-row--compact" key={value.n}>
                <span className="lp-row__num" aria-hidden="true">{value.n}</span>
                <div className="lp-row__inline">
                  <h3>{t(value.title)}</h3>
                  <p>{t(value.body)}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="lp-values__cta">
            <strong>{t("Lihat alurnya dari ujung ke ujung")}</strong>{" "}
            {t("Buka Office Agent, pilih satu worker, dan ikuti rencananya sampai persetujuan.")}{" "}
            <Link href="/office-agent">{t("Buka Office Agent")}</Link>
          </p>
        </div>
      </section>

      {/* ==================== CTA AKHIR ==================== */}
      <section className="lp-final">
        <div className="lp-wrap lp-final__inner">
          <h2>
            {t("Put the next action through approval first. ")}
            <span>{t("Then check the audit trail.")}</span>
          </h2>
          <p>
            {t(
              "Masuk untuk membuka overview, atau buka Office Agent untuk menyusun rencana pertama Anda. Eksekusi saat ini menulis berkas outbox, bukan pengiriman eksternal nyata."
            )}
          </p>
          <Link className="lp-btn lp-btn--inverse" href="/login">
            <span>{t("Masuk dan buka overview")}</span>
          </Link>
          <p className="lp-final__trust">
            {t("Eksekusi saat ini: outbox, diberi label simulasi")}
            {" · "}
            {t("Tulis lewat mandat setelah persetujuan")}
            {" · "}
            {t("Audit hash-chain")}
          </p>
        </div>
      </section>

      {/* ==================== FOOTER ==================== */}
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

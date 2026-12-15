import Link from "next/link";

import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getT } from "@/lib/i18n/server";
import LoginForm from "./LoginForm";
import "./login.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sign in · DEXTRA"
};

/* Layar masuk bare: tanpa sidebar, topbar, atau footer pemasaran.
 *
 * Satu kartu di tengah latar netral token (--page). Tanpa panel gradien:
 * kolom brand lama murni dekoratif dan mengulang judul kolom form, jadi
 * cukup satu baris mark + nama produk di atas judul. Di bawah form ada
 * jalan langsung ke dashboard demo statis (/dashboard/). Data nyata pada
 * aplikasi web tetap wajib login lewat form ini. */
export default async function LoginPage() {
  const t = await getT();
  return (
    <div className="lg">
      <main className="lg-card">
        <div className="lg-card__head">
          <Link className="lg-back" href="/">
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            {t("Kembali ke beranda")}
          </Link>
          <LanguageSwitcher compact />
        </div>

        <div className="lg-brandline">
          <span className="lg-brandline__mark" aria-hidden="true">
            D
          </span>
          <span className="lg-brandline__name">
            <b>DEXTRA</b>
            <span>Governed AI Workforce</span>
          </span>
        </div>

        <h1 className="lg-title">{t("Selamat datang kembali")}</h1>
        <p className="lg-sub">
          {t(
            "Masuk untuk mengelola worker AI dengan wewenang yang Anda tetapkan. Setiap tindakan tercatat."
          )}
        </p>

        <div className="lg-form">
          <LoginForm />
        </div>

        <a className="lg-demo-link" href="/dashboard/?demo=1">
          <span className="lg-demo-link__label">
            <span className="material-symbols-outlined" aria-hidden="true">
              dashboard
            </span>
            {t("Lihat dashboard demo")}
          </span>
          <span className="lg-demo-link__badge">{t("Demo")}</span>
        </a>
        <p className="lg-demo-note">
          {t("Tanpa login, hanya tampilan contoh. Data nyata tetap perlu masuk.")}
        </p>

        {process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN === "1" && (
          <div className="lg-demo">
            <div className="lg-demo__head">
              <span className="material-symbols-outlined" aria-hidden="true">
                key
              </span>
              {t("Akun demo")}
            </div>
            <dl>
              <div>
                <dt>{t("Email")}</dt>
                <dd>
                  <code>budi.santoso@dextra.local</code>
                </dd>
              </div>
              <div>
                <dt>{t("Password")}</dt>
                <dd>
                  <code>E2E-DevOnly-Password-2026</code>
                </dd>
              </div>
            </dl>
          </div>
        )}

        <p className="lg-legal">
          {t(
            "Akses dicatat pada audit trail tenant. Tidak ada reset kata sandi mandiri di aplikasi ini."
          )}
        </p>

        <p className="lg-foot">
          <i aria-hidden="true" />
          {t("Instans lokal · 127.0.0.1 · Asia/Jakarta")}
        </p>
      </main>
    </div>
  );
}

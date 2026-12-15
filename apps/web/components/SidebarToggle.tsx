"use client";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

/* Tombol ciut sidebar (statis: sidebar-toggle + localStorage dextra_sidebar)
 * dan pemulih status tersimpan saat pertama dimuat. Label dan aria-expanded
 * mengikuti status supaya pengguna keyboard dan screen reader tahu tombol
 * ini sedang menciutkan atau memperluas rail. */
export default function SidebarToggle() {
  const t = useT();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("dextra_sidebar") === "collapsed" && window.innerWidth > 1080) {
        document.body.classList.add("is-collapsed");
        setCollapsed(true);
      }
    } catch { /* penyimpanan tidak tersedia */ }
  }, []);
  const label = collapsed ? t("Perluas sidebar") : t("Ciutkan sidebar");
  return (
    <button
      type="button"
      className="sidebar-toggle"
      aria-label={label}
      aria-expanded={!collapsed}
      aria-controls="app-sidebar"
      title={label}
      onClick={() => {
        const next = document.body.classList.toggle("is-collapsed");
        setCollapsed(next);
        try { localStorage.setItem("dextra_sidebar", next ? "collapsed" : "open"); } catch { /* abaikan */ }
      }}
    >
      <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
    </button>
  );
}

import type { Metadata } from "next";
import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";

/* Judul bawaan untuk segmen aplikasi. Halaman yang menetapkan title sendiri
 * tetap memakai judulnya lewat template di layout akar. */
export const metadata: Metadata = {
  title: "Workspace",
};

/* Semua halaman aplikasi memakai shell yang sama (sidebar, topbar, tabsbar).
 * Halaman publik di app/(public) tidak lewat sini. */
export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

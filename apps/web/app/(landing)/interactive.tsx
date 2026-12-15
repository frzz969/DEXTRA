"use client";

/* Interaksi landing: sepenuhnya progresif. Tanpa JS, workflow menampilkan
 * tahap pertama dan scroll-reveal tidak menyembunyikan apa pun (kelas
 * .lp-reveal hanya ditambahkan setelah mount, lihat landing.css). */

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export function Reveal({
  children,
  className = "",
  delay = 0
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`lp-reveal ${shown ? "lp-reveal--in" : ""} ${className}`}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}


export type NavGroupLink = { href: string; label: string };
export type NavGroup = { label: string; links: NavGroupLink[] };

/* Dropdown nav berbasis <details> native: perilaku buka/tutup dan keyboard
 * Tab/Enter/Space tetap bawaan browser. Lapisan ini hanya menambah tutup
 * lewat Escape (fokus kembali ke summary), klik di luar, dan satu grup
 * terbuka pada satu waktu. */
export function NavGroups({ groups, navLabel }: { groups: NavGroup[]; navLabel: string }) {
  const navRef = useRef<HTMLElement>(null);

  const closeAll = useCallback((except?: HTMLDetailsElement) => {
    navRef.current?.querySelectorAll<HTMLDetailsElement>("details.lp-navdd").forEach((d) => {
      if (d !== except) d.open = false;
    });
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = nav.querySelector<HTMLDetailsElement>("details.lp-navdd[open]");
      if (!open) return;
      open.open = false;
      open.querySelector<HTMLElement>("summary")?.focus();
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target;
      nav.querySelectorAll<HTMLDetailsElement>("details.lp-navdd[open]").forEach((d) => {
        if (target instanceof Node && !d.contains(target)) d.open = false;
      });
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <nav className="lp-nav" aria-label={navLabel} ref={navRef}>
      {groups.map((group) => (
        <details
          key={group.label}
          className="lp-navdd"
          onToggle={(e) => {
            const d = e.currentTarget;
            if (d.open) closeAll(d);
          }}
        >
          <summary className="lp-navdd__btn">{group.label}</summary>
          <div className="lp-navdd__menu">
            {group.links.map((link) => (
              <a key={link.href} href={link.href}>{link.label}</a>
            ))}
          </div>
        </details>
      ))}
    </nav>
  );
}

export type WorkflowStep = {
  key: string;
  title: string;
  body: string;
  exampleIn: string;
  exampleOut: string;
  approved?: { label: string; body: string };
  rejected?: { label: string; body: string };
};

/* Enam tahap sebagai tombol nyata (bukan tab ARIA: tidak ada auto-advance,
 * panel tunggal diganti isi). aria-current menandai tahap aktif; panel
 * diumumkan lewat aria-live polite lewat region yang sama. Keyboard:
 * tombol native, Tab + Enter/Space. */
export function Workflow({ steps, labels }: { steps: WorkflowStep[]; labels: { exampleIn: string; exampleOut: string; step: string } }) {
  const [active, setActive] = useState(0);
  const current = steps[active];

  if (!current) return null;

  return (
    <div className="lp-wf">
      <div className="lp-wf__rail" role="group" aria-label={labels.step}>
        {steps.map((s, i) => (
          <button
            key={s.key}
            type="button"
            className={`lp-wf__btn ${i === active ? "lp-wf__btn--on" : ""}`}
            aria-current={i === active ? "step" : undefined}
            onClick={() => setActive(i)}
          >
            <span className="lp-wf__num" aria-hidden="true">{i + 1}</span>
            <span>{s.title}</span>
          </button>
        ))}
      </div>

      <div className="lp-wf__panel" aria-live="polite">
        <h3>{current.title}</h3>
        <p className="lp-wf__body">{current.body}</p>
        <dl className="lp-wf__examples">
          <div>
            <dt>{labels.exampleIn}</dt>
            <dd>{current.exampleIn}</dd>
          </div>
          <div>
            <dt>{labels.exampleOut}</dt>
            <dd>{current.exampleOut}</dd>
          </div>
        </dl>
        {current.approved && current.rejected ? (
          <div className="lp-wf__verdicts">
            <div className="lp-wf__verdict lp-wf__verdict--ok">
              <strong>{current.approved.label}</strong>
              <p>{current.approved.body}</p>
            </div>
            <div className="lp-wf__verdict lp-wf__verdict--no">
              <strong>{current.rejected.label}</strong>
              <p>{current.rejected.body}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export type ShowcasePanel = {
  key: string;
  title: string;
  body: string;
  advantage: string;
  href: string;
  cta: string;
  image: { src: string; width: number; height: number; alt: string; caption: string } | null;
  noImageNote?: string;
};

/* Pola tabs APG dengan aktivasi otomatis: panah/Home/End memindahkan fokus
 * sekaligus memilih tab aktif (roving tabindex). Beda dari Workflow di
 * atas yang sengaja tetap tombol + aria-current. */
export function ShowcaseTabs({ panels, labels }: { panels: ShowcasePanel[]; labels: { group: string; advantage: string } }) {
  const [active, setActive] = useState(0);
  const current = panels[active];
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const select = useCallback((i: number, focus: boolean) => {
    const next = ((i % panels.length) + panels.length) % panels.length;
    setActive(next);
    if (focus) tabRefs.current[next]?.focus();
  }, [panels.length]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = panels.length - 1;
    if (e.key === "ArrowRight") { e.preventDefault(); select(active + 1, true); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); select(active - 1, true); }
    else if (e.key === "Home") { e.preventDefault(); select(0, true); }
    else if (e.key === "End") { e.preventDefault(); select(last, true); }
  };

  if (!current) return null;

  const tabId = `showcase-tab-${uid}-${current.key}`;
  const panelId = `showcase-panel-${uid}-${current.key}`;

  return (
    <div className="lp-show">
      <div className="lp-show__rail" role="tablist" aria-label={labels.group}>
        {panels.map((p, i) => (
          <button
            key={p.key}
            ref={(el) => { tabRefs.current[i] = el; }}
            type="button"
            role="tab"
            id={`showcase-tab-${uid}-${p.key}`}
            aria-selected={i === active}
            aria-controls={`showcase-panel-${uid}-${p.key}`}
            tabIndex={i === active ? 0 : -1}
            className={`lp-show__btn ${i === active ? "lp-show__btn--on" : ""}`}
            onClick={() => setActive(i)}
            onKeyDown={onKeyDown}
          >
            <span>{p.title}</span>
          </button>
        ))}
      </div>

      <div className="lp-show__panel" role="tabpanel" id={panelId} aria-labelledby={tabId} tabIndex={0}>
        {current.image ? (
          <figure className="lp-shot lp-shot--panel">
            <img
              src={current.image.src}
              width={current.image.width}
              height={current.image.height}
              loading="lazy"
              alt={current.image.alt}
            />
            <figcaption>{current.image.caption}</figcaption>
          </figure>
        ) : current.noImageNote ? (
          <p className="lp-show__noimg">{current.noImageNote}</p>
        ) : null}
        <h3>{current.title}</h3>
        <p className="lp-show__body">{current.body}</p>
        <p className="lp-show__adv">
          <strong>{labels.advantage}: </strong>
          {current.advantage}
        </p>
        <Link className="lp-btn lp-btn--secondary" href={current.href}>
          <span>{current.cta}</span>
        </Link>
      </div>
    </div>
  );
}

"use client";

/* Interaksi landing: sepenuhnya progresif. Tanpa JS, workflow menampilkan
 * tahap pertama dan scroll-reveal tidak menyembunyikan apa pun (kelas
 * .lp-reveal hanya ditambahkan setelah mount, lihat landing.css). */

import { useEffect, useRef, useState, type ReactNode } from "react";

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
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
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
 * panel tunggal diganti isi). aria-pressed menandai tahap aktif; panel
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
            aria-pressed={i === active}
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

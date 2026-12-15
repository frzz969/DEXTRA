import { apiGet, getOfficePlans, type OfficePlan, type PlanFinding } from "@/lib/api";
import { EmptyState, Unavailable } from "@/components/states";
import Link from "next/link";
import ChallengePanel from "./ChallengePanel";
import PlanActionButtons from "./PlanActionButtons";

export const metadata = { title: "Approval Inbox" };

export const dynamic = "force-dynamic";

type ApprovalItem = {
  id: string;
  plan_id: string;
  approver_id: string | null;
  decision: string;
  reason: string | null;
  decided_at: string | null;
  mandate_id: string | null;
};

type Plan = OfficePlan;

const DECISION_TONE: Record<string, string> = {
  approved: "badge--success",
  rejected: "badge--danger",
  revision: "badge--warning",
};

function fmtAt(at: string | null): string {
  if (!at) return "tidak tersedia";
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString("id-ID", { dateStyle: "short", timeStyle: "medium" });
}

function fmtParams(params?: Record<string, unknown>): string {
  if (!params || Object.keys(params).length === 0) return "tidak tersedia";
  return JSON.stringify(params);
}

function findingText(f: PlanFinding): string {
  return f.message ?? f.code ?? f.policy_slug ?? "tidak tersedia";
}

function findingTone(f: PlanFinding): string {
  const v = (f.decision ?? f.severity ?? "").toLowerCase();
  if (v === "deny" || v === "blocking") return "badge--danger";
  if (v === "review" || v === "warning") return "badge--warning";
  if (v === "allow") return "badge--success";
  return "badge--outline";
}

/** Plan yang masih butuh keputusan: belum rejected. */
function isPending(p: Plan): boolean {
  return !/reject|expired/i.test(p.status ?? "");
}

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams?: Promise<{ plan?: string }>;
}) {
  const [decisions, plans] = await Promise.all([
    apiGet<{ items: ApprovalItem[]; note?: string }>("/approvals"),
    getOfficePlans(),
  ]);
  const params = (await searchParams) ?? {};
  const focusPlan = (params.plan ?? "").trim();
  const pendingPlans = plans.ok ? plans.data.items.filter(isPending) : [];

  return (
    <div className="ws-main">
      <header className="page-head">
        <div className="page-head__text">
          <h1 className="ops-title">Approval Inbox</h1>
          <p className="ops-lead">Plan menunggu keputusan. Setujui untuk menerbitkan mandat; tolak untuk menghentikan.</p>
        </div>
        <div className="page-head__actions">
          {plans.ok ? <span className="ops-count" role="status">{pendingPlans.length} menunggu keputusan</span> : null}
          <Link className="btn" href="/review">Lihat Review &amp; Validation</Link>
        </div>
      </header>

      <h2 className="ops-section" style={{ margin: "var(--s-4) 0 var(--s-3)" }}>Antrean plan</h2>
      {!plans.ok ? (
        <Unavailable title="Antrean plan" error={plans.error} />
      ) : pendingPlans.length === 0 ? (
        <EmptyState icon="fact_check" title="Tidak ada plan menunggu keputusan." body="Plan baru dari Office Agent akan muncul di sini." />
      ) : (
        <div className="appr-layout">
          <nav className="appr-list card" aria-label="Daftar plan menunggu keputusan">
            <h3 className="appr-list__title">Daftar plan</h3>
            <ul className="appr-list__items">
              {pendingPlans.map((plan) => (
                <li key={plan.id}>
                  <a className="appr-list__link" href={`#plan-${plan.plan_id}`}>
                    <span className="mono truncate" title={plan.plan_id}>{plan.plan_id}</span>
                    <span className="badge badge--warning">{plan.status}</span>
                    <span className="field__hint">{plan.actions.length} aksi · {(plan.findings ?? []).length} temuan</span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="field__hint appr-list__hint">Pilih plan untuk membuka detailnya.</p>
          </nav>
          <div className="appr-detail">
        {pendingPlans.map((plan) => {
          const findings = plan.findings ?? [];
          const validationKeys = Object.keys(plan.validation ?? {});
          return (
          <section
            key={plan.id}
            id={`plan-${plan.plan_id}`}
            tabIndex={-1}
            className="card appr-detailcard"
            style={{ marginBottom: "var(--s-4)", borderColor: focusPlan === plan.plan_id ? "var(--brand-500)" : undefined }}
            aria-label={`Plan ${plan.plan_id}`}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <h3 style={{ margin: 0 }} className="mono">{plan.plan_id}</h3>
              <span className="badge badge--warning">{plan.status}</span>
            </div>
            <p className="field__hint" style={{ margin: "var(--s-2) 0" }}>
              Hash: <span className="mono">{plan.plan_hash ?? "tidak tersedia"}</span> · {plan.actions.length} aksi · Dibuat {fmtAt(plan.created_at ?? null)}
            </p>
            <div className="appr-valid">
              <h4 className="appr-valid__title">Hasil validasi policy</h4>
              {findings.length === 0 ? (
                <p className="field__hint" style={{ margin: "0 0 var(--s-2)" }}>Tidak ada temuan validasi dilaporkan.</p>
              ) : (
                <ul className="appr-valid__list">
                  {findings.map((finding, i) => (
                    <li key={i} className="appr-valid__item">
                      <span className={`badge ${findingTone(finding)}`}>{finding.decision ?? finding.severity ?? "temuan"}</span>
                      <span>{findingText(finding)}</span>
                      {finding.policy_slug ? <span className="mono field__hint">{finding.policy_slug}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="field__hint" style={{ margin: 0 }}>
                Validasi: {validationKeys.length === 0 ? "tidak dilaporkan" : `${validationKeys.length} kunci dilaporkan`} · Batas mandat: tidak dilaporkan pada data plan.
              </p>
            </div>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr><th>Aksi</th><th>Tipe</th><th>Params</th><th>Keputusan</th></tr>
                </thead>
                <tbody>
                  {plan.actions.map((action) => (
                    <tr key={action.action_id}>
                      <td className="mono">{action.action_id}</td>
                      <td>{action.action_type}</td>
                      <td className="truncate" style={{ maxWidth: 320 }} title={fmtParams(action.params)}>{fmtParams(action.params)}</td>
                      <td><PlanActionButtons planId={plan.plan_id} actionId={action.action_id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          );
        })}
          </div>
        </div>
      )}

      <h2 className="ops-section" style={{ margin: "var(--s-6) 0 var(--s-3)" }}>Riwayat keputusan</h2>
      {!decisions.ok ? (
        <Unavailable title="Riwayat keputusan" error={decisions.error} />
      ) : decisions.data.items.length === 0 ? (
        <EmptyState icon="receipt_long" title="Belum ada keputusan tercatat." />
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-wrap">
            <table className="table table--compact">
              <thead>
                <tr><th>Waktu</th><th>Keputusan</th><th>Plan ID</th><th>Approver</th><th>Alasan</th><th>Mandat</th></tr>
              </thead>
              <tbody>
                {decisions.data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="mono" style={{ whiteSpace: "nowrap" }}>{fmtAt(item.decided_at)}</td>
                    <td><span className={`badge ${DECISION_TONE[item.decision?.toLowerCase()] ?? "badge--outline"}`}>{item.decision}</span></td>
                    <td className="mono truncate" style={{ maxWidth: 160 }} title={item.plan_id}>{item.plan_id}</td>
                    <td className="truncate" style={{ maxWidth: 140 }} title={item.approver_id ?? ""}>{item.approver_id ?? "tidak tersedia"}</td>
                    <td className="truncate" style={{ maxWidth: 280 }} title={item.reason ?? ""}>{item.reason ?? "tidak tersedia"}</td>
                    <td className="mono truncate" style={{ maxWidth: 160 }} title={item.mandate_id ?? ""}>{item.mandate_id ?? "tidak tersedia"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {decisions.ok && decisions.data.note && (
        <p className="field__hint" style={{ marginTop: "var(--s-2)" }}>{decisions.data.note}</p>
      )}

      <h2 className="ops-section" style={{ margin: "var(--s-6) 0 var(--s-3)" }}>Challenge manual</h2>
      <ChallengePanel />
    </div>
  );
}

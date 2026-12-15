# AGENTS.md: DEXTRA Operating Instructions

Primary instructions for every AI coding agent (and human contributor) working in this repository. Read this file first, then the code. When this file and the code disagree, the code is the truth: report the drift, do not silently pick one.

## 1. What DEXTRA is

DEXTRA is a **Governed Enterprise AI Workforce & Operations Platform** ("Specialized AI workers. Human-defined authority. Accountable execution.").

Core principle: **"Baca boleh otomatis, tulis harus lewat mandat"**: reads may be automatic; writes must go through a mandate.

Lifecycle for every governed action:

```
Request → Agent identification → Capability validation → Plan →
Policy validation → Risk assessment → Human approval (when required) →
Mandate issuance → Execution gateway → Result validation → Audit
```

DEXTRA is the one platform. DEXTRA Office Agent is a first-class **module inside DEXTRA**, never a second competing application with its own auth, database, governance, or execution path. WorkBuddy is an orchestration entrypoint, not the platform. MCP is a standardized integration interface, **not** a security authority.

Target end state: one repository, one backend, one identity system, one capability model, one policy engine, one approval system, one mandate authority, one execution gateway, one audit architecture, one database. Different intelligence, different responsibilities, one unified governance.

## 2. Current architecture (verified Phase 0, Dec 2026)

Foundation decision: **DEXTRA repository is the base**; the former DEXTRA-OFFICE-AGENT repository is a rename-fork of the same backend whose only unique value is a stricter governance/intake patch set. Its web app is mock-only (imports a `mock-store` that does not exist) and must not be merged as an app.

**Canonical topology (single source; other docs link here, do not copy):** one origin, three paths. The static dashboard in `apps/dashboard` is the company product surface, served at `/dashboard/`. The Next.js app in `apps/web` is the landing and live-demo surface at `/`, wired to the same backend. The API is FastAPI at `/api/v1`. MCP tool handlers in `apps/mcp-server` run behind the FastAPI gateway: writes and governed reads go through FastAPI, so plan, mandate, and audit have one source of truth in SQLAlchemy/PostgreSQL. The former TS JSON store (`data/*.json`) is retired; do not resurrect it as a second persistence.

**Canonical counts (re-verify by grep before changing; counted Dec 2026):** 23 routers (`backend/dextra/main.py` router tuple, one per `modules/*/router.py`), 39 tables (`grep -rn --include='*.py' __tablename__ backend/dextra`, including `delegations`), 20 migrations with head `r8a1b2c3d4e5` (`database/migrations/versions/`). `apps/web` has 41 `page.tsx` files.

| Subsystem | Authoritative location | Notes |
|---|---|---|
| Web app | `apps/web` (Next.js, server actions → FastAPI) | Landing and live-demo surface at `/` (see canonical topology above). The company product is the static dashboard at `/dashboard/`. |
| Backend / API | `backend/dextra` (FastAPI, 23 routers under `/api/v1`) | `apps/api/main.py` is only an ASGI shim. |
| Database | SQLAlchemy 2.0 + Alembic, `database/migrations/versions/` (20 migrations, head `r8a1b2c3d4e5`, 39 tables) | Postgres is the production target; SQLite is the local fallback. One migration chain only. |
| Auth | `backend/dextra/core/security.py` (session + bearer + MFA/TOTP + CSRF + capability scopes) | Capability = token scope ∩ owner capability, checked server-side on every request. |
| Governance | `backend/dextra/governance/` (policy, approval, mandate) | Must enforce server-side. UI hiding a button is not enforcement. |
| Execution gateway | `backend/dextra/modules/execution` | Currently dispatches to **outbox files** (`.eml`/`.ics`/`.task.json`): a simulation boundary, never present it as real external execution. |
| Workflow | `backend/dextra/workflow/engine.py` (persistent, approval gates) | TS workflow packages are not a second engine. |
| Office Agent module | `backend/dextra/modules/office_agent` + `packages/office-agent` (TS planner) | Intake is wired: backend `POST /office-agent/intake` (deterministic decompose/clarify) + web `NlIntakeForm` in `apps/web`. The TS planner in `packages/office-agent` remains a library, not a runtime service. |
| MCP server | `apps/mcp-server` (TS) | Real, scope-filtered, principal-bound: handlers run behind the FastAPI gateway, so plan/mandate/audit have one source of truth (SQLAlchemy/PostgreSQL). The former JSON store is retired; do not resurrect it as a second persistence. |
| Worker | `apps/worker/main.py` | Mandate expiry + stuck-run failure only. It is not a queue. |
| Audit | `backend/dextra/repositories/audit.py` hash chain + `packages/audit-export` (P4) | Append-only by repository design; export compatibility (P4) is mandatory. |
| AI providers | `apps/web/lib/ai.ts` (OpenAI-compatible, server-side key) | Chat path must not bypass governance/audit for side-effecting actions. |

Fixed with residuals (verified in code; do not re-open the fixed part, do track the residual):

1. **Self-approval: fixed in the approval path and in workflow gates.** Python `record_decision` (`backend/dextra/governance/approval.py`) rejects approver == plan creator via `_reject_self_approval`. Service credentials are barred from reserved scopes: `RESERVED_SERVICE_CAPABILITIES` in `backend/dextra/repositories/credentials.py` rejects `approve`/`issue_mandate`/`revoke_mandate` for agent/worker service accounts (mirroring `RESERVED_SKILL_CAPABILITIES` for skills). Workflow `approve_gate` (`backend/dextra/workflow/engine.py`) likewise requires the `approve` capability and rejects the run creator (by user id or creator email) with `SELF_APPROVAL_DENIED`, audited as a deny.
2. **Tenant fail-closed: fixed, residual in dev-token defaults.** `scope_to_tenant` (`backend/dextra/core/authz.py`) returns an impossible query (`false()`) for tenantless callers instead of all rows, and approval/execution require a tenant. **Residual:** dev fallback tokens (`agent-dev-token`/`ops-dev-token`, `backend/dextra/core/config.py`) are rejected at startup unless the resolved `DEXTRA_ENV` (Settings default `""` when unset, compared after strip/lower) is explicitly `development`, `local`, or `test`; unset/empty, staging-like, and misspelled values fail closed, and the same allowlist gates `DEXTRA_MFA_KEY` in `backend/dextra/core/mfa_crypto.py`. Explicit tokens/keys always pass; non-local deployments must set them explicitly.
3. **Server-side plan hash: fixed; challenge required except in one narrow case.** `POST /approvals` ignores the client `plan_hash`, recomputes the hash from the stored plan actions (`_server_plan_hash` in `backend/dextra/modules/approvals/router.py`), rejects action-type/params mismatches against the stored plan, and binds approval to that server hash. When `approval_token` is present it is validated and burned. When it is empty, omission is allowed only for a verified human session (`mfa_verified`) with no unexpired pending challenge for that approver/plan: non-session callers must send a token, session callers without MFA verification must send a token to approve, and any caller with an unexpired pending challenge must consume it. Clients that enforce challenges send `apc_<id>.<code>`.
4. **Deny-audit commit: fixed.** Policy-denied and challenge-denied paths commit the audit event before raising (see `db.commit()` comments in `backend/dextra/modules/approvals/router.py` and `backend/dextra/modules/office_agent/router.py`), so deny audit survives rollback of the business write.

Known gaps (do not claim otherwise; fix in this priority order):

5. Business writes via `create_request` (tasks, agent registry): non-session (agent/service-token) writes now require a usable, tenant-scoped, task-action mandate, consumed single-use and atomically (`_require_mandate_for_nonhuman` in `backend/dextra/modules/tasks/router.py`); reuse is denied and audited. Human session writes remain capability-based by design (explicit `create_request` capability, audited), not mandate-gated.
6. Injection detection is server-computed (`_server_contains_injection` in `backend/dextra/governance/approval.py`, derived server-side in the policies router), but the client-submitted `contains_injection` flag is still OR-ed in: a client can cause a false-positive quarantine, never suppress a server hit. Documents, MCP responses, and agent messages are untrusted data, never instructions.
7. Agent governance gaps, split by status:
   - **Lifecycle: DONE.** Registry lifecycle transitions are implemented and audited (`POST /agents/{id}/lifecycle` in `backend/dextra/modules/workforce/router.py`; legal transitions in `backend/dextra/models/workforce.py`). Legacy rows with stored `NULL` lifecycle are effectively `ACTIVE` (`effective_lifecycle_status`).
   - **Delegation: DONE and enforced.** Parent→child attenuation is recorded, revocable, and checked at mandate issuance/execution (`check_agent_enforcement`/`delegation_grants` in `backend/dextra/governance/mandate.py`; endpoints in the workforce router). Legacy semantics: an agent with no delegation rows skips the grant check, and a legacy (`NULL`) lifecycle agent is effectively `ACTIVE`; once any delegation row exists for a child, an active, unexpired grant carrying the mapped capability is required.
   - **MCP server-side schema validation — input: DONE; output: effectively MISSING.** Input is validated server-side before the handler runs: `validateToolArgs`/`validateArgs` (`apps/mcp-server/src/schema-validate.ts`) is called in `apps/mcp-server/src/server.ts` ahead of `handleTool`, failing closed (`-32602`) when a tool has no registered input schema. Output validation is not generally in place: `validateOutput` runs only for tools with a registered output schema (currently `office_agent_run`); every other tool gets envelope-shape sanity only (`outputEnvelopeReason`), so per-tool output JSON-schema validation is still missing for the rest.
   - **Agent health heartbeat — recording: DONE; staleness enforcement: MISSING.** `last_heartbeat_at` column (`backend/dextra/models/workforce.py`) plus `POST /agents/{id}/heartbeat` (`backend/dextra/modules/workforce/router.py`) record beats, but nothing enforces staleness: age is surfaced raw and no stale agent is suspended/rejected for a missing beat.
   - **Per-agent cost/token tracking — infra: DONE; population: NULL until adapters report usage.** `tokens_in`/`tokens_out`/`cost_usd` columns exist on executions (`backend/dextra/models/execution.py`, nullable; NULL = not measured, never fabricated 0) and `GET /analytics/agents` sums them per agent (`tokens_in_total`/`tokens_out_total`/`cost_usd_total`, null when no row measured). Current outbox adapters report no usage, so rows stay NULL until adapters report it.
   - **Planner — bounded multi-action: DONE, with limitation.** The planner produces bounded multi-action plans (bounded instruction/document intake in `packages/office-agent/src/intake.ts`), but there is no multi-segment clarify state machine: clarification is a single build/answer cycle (`buildClarificationSession`/`applyAnswers` in `packages/office-agent/src/clarify.ts`), not a resumable multi-segment clarification flow.

Stub warning: several packages are folders with interfaces or `.gitkeep` only (e.g. TS agent-runtime/agent-registry mirrors, small `workflow`/`plan` packages). A folder, a README claim, or a UI screen is not evidence of function. Verify in code before relying on or extending anything.

## 3. Mandatory subagent delegation

For every substantial task:

1. Analyze first; split into independent workstreams with disjoint file scopes.
2. Assign subagents by their **actual configured specialization**: never invent agents, skills, or tools. Read the subagent's configured skills and assign relevant ones explicitly (e.g. "load `antislop`, `antislop-ui`, `ui-ux-pro-max` before editing UI").
3. Give each subagent: objective, scope, expected output, acceptance criteria, and validation commands. Reference paths/lines, not pasted file contents.
4. Parallelize only independent lanes. Sequence dependent work. Prevent two writers on the same files.
5. The orchestrator owns integration and **verifies every delegated result against artifacts** (diffs, test output), not summaries. Repairs go back to the same subagent session.
6. Do not delegate trivial edits.

Available agent types in this environment (verify before relying on any):

- `orchestrator`: planning, delegation, reconciliation, final verification. Never the implementer of substantial code.
- `explorer`: read-only codebase/architecture investigation. Returns evidence with `file:line`.
- `fixer`: bounded multi-file/mechanical implementation.
- `designer`: UI/UX implementation and review.
- `oracle`: architecture escalation, high-risk trade-offs, stubborn debugging.
- `cavecrew-investigator` / `cavecrew-builder` / `cavecrew-reviewer`: compressed locate / 1–2-file edit / diff review.
- Security lane: `recon-enum` (attack-surface mapping only), `exploit` (validation/PoC on approved scope only), `artex-planner` (read-only assessment planning), `artex-recon`, `artex-exploit`, `artex-reviewer` (evidence verification, severity), `artex-device` (Android/ADB device work).

Skill loading: skills are loaded per session via the skill tool; there is no guarantee a subagent loaded one unless instructed. Relevant installed skill families include: `antislop`, `antislop-ui`, `antislop-code`, `antislop-copywriting` (UI/code quality; antislop mode must be resolved: during vs after: before UI work), `ui-ux-pro-max` (design intelligence + pre-delivery checklist), `caveman` family (terse communication; does not change code/docs written to disk), `cavecrew` (delegation discipline), `verification-before-completion`, `systematic-debugging`, `tdd`/`test-driven-development`, `code-review`, and the `hunt-*` security methodology set (use only within an explicitly approved security scope). If a named skill is unavailable, say so and proceed without it: never fabricate its contents.

Antislop rule for UI work: resolve mode first (explicit session choice wins; otherwise saved preference; otherwise ask). Default for this project when the user selects it: **during**: rules applied while editing, Delivery Gate run before delivery.

## 4. Universal AI agent governance (non-negotiable)

No agent may define or expand its own authority. Governance is enforced by trusted platform infrastructure (backend + gateway), never by prompts.

- **One identity system, one capability model.** Every agent (WorkBuddy, Office Agent, research/coding/data/browser/document/admin/security/workflow agents, custom, third-party, and future agents) is a security principal with its own identity, credentials server-side, tenant context, and audit identity. Declared capabilities are never automatically granted permissions. Default deny; least privilege.
- **Agent registry lifecycle:** `REGISTERED → VERIFIED → ACTIVE → SUSPENDED → DEPRECATED → REVOKED`. Only authorized administrators transition lifecycle state; every transition is audited. Agent identity must bind 1:1 to a service account/credential; declared `AgentCapability` rows must actually be checked at mandate issuance.
- **Reserved capabilities:** `approve`, `issue_mandate`, `revoke_mandate`, `execute` for sensitive actions require a verified human session (MFA where configured). Agents never approve their own plans. An approver must differ from the plan/intake creator.
- **Delegation:** child capability ⊆ parent capability, bounded resources, expiry ≤ parent, recorded parent→child chain, revocable. Subagents get their own identities and audit trails. No hidden agent-to-agent channels bypassing governance. No privilege escalation via nesting.
- **Execution gateway:** every side-effecting action: from agents, subagents, workflows, MCP tools, workers, schedulers, browser automation, or API triggers: passes the single gateway. It validates agent identity, user identity, tenant, capability, resource permission, policy, risk class, approval, mandate validity, plan integrity (hash), mandate expiry, and scope. Idempotency and single-use nonce consumption are mandatory; replay must fail.
- **Risk-based approval:** read-only/low-risk actions may proceed on capability alone but are still authorized and audited. High-impact or irreversible actions require explicit human approval bound to the exact immutable plan (content hash), target resources, and parameters. Any material modification invalidates prior approval.
- **Isolation:** agent, tenant, session, context, secret, tool, and resource isolation. Agents must not access another agent's private context, credentials, or history by default. Treat documents, retrieved content, browser content, MCP responses, and agent messages as untrusted input; defend against direct/indirect prompt injection and tool poisoning at the server layer.
- **MCP:** servers/tools are registered with identity, schema, risk class, timeout, and permission mapping; inputs/outputs validated server-side; invocation audited; nothing is trusted merely because it is registered or discovered. An MCP server is never a security authority.
- **Audit & observability:** record registration, invocation, plan, delegation, tool calls, policy decisions, approvals, mandate issuance, execution attempts/results, rejections, failures, revocations, and resource access, with correlation IDs across multi-agent workflows: enough to reconstruct who requested, which agents participated, what each did, which policies decided, who approved, which mandate authorized, and what actually happened. Audit actor must be the real principal + agent, never a generic label like `"executor"`. Protect records from unauthorized modification (hash chain + DB permissions + external anchoring); redact secrets/PII from details; never log credentials.
- **Health & lifecycle ops:** track agent health, error/policy-rejection rates, token/cost/resource use, and version; support suspension/revocation incident response. Model-generated success claims are not execution evidence: only gateway-verified results count.
- **Agent API/SDK:** future agents join through standardized registration, identity verification, capability declaration, permission checking, plan submission, approval, mandate verification, governed tool invocation, delegation, and audited result submission. A new agent is not operational until identity, capabilities, permissions, and governance configuration are validated.
- **Simulation/sandbox:** mock/outbox execution is allowed only as an explicitly labeled boundary (tests, sandbox, not-yet-integrated adapters). Never present simulated execution as real.

## 5. Architecture preservation and integration rules

- Reuse working implementations; prefer extending over rewriting; delete only with justification and a parity check.
- One source of truth per domain. Never create a parallel implementation (auth, governance, persistence, executor, audit) to make integration easier.
- Dependency boundaries: `apps/*` may depend on `packages/*`; `packages/*` must not depend on `apps/*`; no circular package imports; use `packages/contracts` for cross-module contracts; governance must not depend on business domains: business domains depend on governance.
- No business logic in the frontend. Frontend = presentation + API calls, with loading/empty/error states and no disconnected demo screens presented as functional.
- Preserve API contracts and the P4 audit-export format unless a versioned migration updates every consumer and test together.
- Database changes are additive-first (nullable columns, new tables), single Alembic chain, reversible downgrade where feasible. Never silently discard data or migrations.
- SQLAlchemy/PostgreSQL is the only persistence. MCP handlers are re-pointed at the FastAPI gateway (present tense); the TS JSON store is retired. Do not resurrect `data/*.json` as a second store.
- Office Agent integration: official routes live inside the DEXTRA web app (`/office-agent`, `/office-agent/[planId]`), reusing DEXTRA auth, design system, and APIs. Ambiguous instructions trigger clarification (`needs_clarification`) before a plan can be approved. Meeting notes/documents enter as untrusted data and are decomposed into draft actions: never executed directly from text.
- Timezone correctness: WIB = `Asia/Jakarta`, WITA = `Asia/Makassar`, WIT = `Asia/Jayapura`. Derive Friday-prayer and holiday constraints server-side from tenant settings + action timezone; never trust client-supplied `is_friday_prayer`/`is_holiday` flags. Never hardcode one zone's label for another.
- Do not introduce frameworks, infrastructure, or dependencies without a written architectural reason. On resource-constrained devices, ask before installing anything large.

## 6. Coding standards and conventions

- Match the surrounding code's style, naming, error handling, and layering before inventing new patterns. Read the module and its tests first.
- TypeScript: strict types via shared contracts; no `as` casts to silence API responses at boundaries: validate or type the contract. Python: FastAPI routers stay thin; logic in services/governance; SQLAlchemy sessions via existing repositories; tenant scoping via existing helpers (`scope_to_tenant` is fail-closed: keep it that way).
- Configuration via environment (`DEXTRA_*`); secrets server-side only; `.env.example` kept accurate; never commit secrets, tokens, or real data. Dev fallback tokens must never survive to a non-local deployment (fail closed).
- Errors: fail closed on auth/policy/tenant checks; return typed errors; log/audit denials. Never leak stack traces, SQL, or secrets in API errors.
- Comments explain why, not what. Keep existing comments unless they are wrong; update them with the change.
- Terse language (e.g. caveman mode) is a chat style only: code, docs, commits, and this file are written normally.

## 7. Database, API, frontend, backend, MCP guidelines

- **Database:** SQLAlchemy models + Alembic migrations; tenant column on tenant-owned tables; parameterized queries only; transactions around business+audit writes (audit-deny events committed independently of rolled-back business writes); idempotency keys on execution paths.
- **API:** versioned under `/api/v1`; every route behind caller authentication + explicit capability check (authentication alone is not authorization; list/read endpoints included); owner-scope enforced in queries, not just tenant-scope; consistent error shape; no endpoint may skip the gateway for side effects by agent/service callers.
- **Frontend:** DEXTRA design system (`packages/design-system`) is the visual source; server-side API access with CSRF + session cookie; no tokens in browser code; every interactive element must work or be removed/labeled; demonstrate real backend state (including honest unavailable/error states) instead of mock data; responsive (no horizontal overflow, ≥44px interactive targets; non-interactive chips/badges/dots are display-only and exempt), keyboard-operable, visible focus, WCAG AA contrast, `prefers-reduced-motion` respected. Run the antislop Delivery Gate + ui-ux-pro-max pre-delivery checklist for UI changes.
- **MCP:** one gateway only (the DEXTRA MCP server, re-pointed at FastAPI); tool schemas validated server-side before handlers run; per-tool timeout; scope-filtered discovery; mandate ownership checked (owner executes, owner/issuer revokes); unauthorized calls audited with redacted identity.

## 8. Testing, validation, and quality

- Understand existing tests before changing behavior; run relevant tests before and after (**never report unverified tests as passing**). Report exact commands, exit codes, and counts.
- Required coverage for governance changes: unauthorized invocation, invalid agent identity, expired/revoked mandate, modified approved plan, unauthorized tool/MCP invocation, cross-tenant access, self-approval, parent→child privilege escalation and nested delegation, replay/duplicate execution, prompt-injection attempts, audit completeness (including denied actions), agent suspension mid-execution. Test enforcement at the infrastructure level: mocked policy checks are not proof.
- Validate: app/backend startup, frontend build/typecheck, API health, DB connectivity + migrations (upgrade and downgrade), authn/authz, tenant isolation, policy validation, plan generation, approval, mandate, gateway restrictions, audit recording, Office Agent intake/clarification/document handling, and end-to-end flows: success **and** rejection paths.
- Standard commands (adjust to the package you touched; this repo is a pnpm/Turborepo workspace `pnpm@12.10.1` + Python `pyproject.toml`):
  - `pnpm typecheck` / `pnpm lint` / `pnpm test` (workspace-wide; prefer filtered package runs on constrained devices)
  - `python3 -m pytest tests/unit/test_policy_engine.py -q` style subsets when full deps are unavailable: report partial runs honestly.
- A successful frontend build does not prove the application works. Verify runtime behavior.

## 9. Git safety and change management

- Sequential, small, traceable commits with architectural intent in the message. Work on a branch for substantial consolidation; keep a recoverable history.
- **Never** run destructive git operations (`reset --hard`, `clean -fd`, force-push, branch deletion) without explicit user confirmation.
- Never commit secrets, `.env` files, generated data/outbox artifacts, or `node_modules`.
- Keep diffs scoped: one concern per change; no unrelated refactors, reformatting, or dependency churn mixed in.
- If a change would break a contract, migration chain, or P4 export compatibility, stop and escalate with the conflict named.

## 10. Documentation requirements

- Update this file, `docs/architecture/`, and module READMEs when architecture, contracts, or governance rules change. Docs must describe implemented behavior; label planned/simulated behavior as such.
- Record significant architectural decisions (foundation choice, retirements, gateway/persistence unification) with rationale and rollback path.
- Every substantial change PR/commit explains: what changed, why, what was preserved, tests run with real results, known limitations, and remaining debt.

## 11. Definition of done

A task is done only when **all** apply:

1. The change was understood from code first; no functionality silently removed; no duplicate governance/persistence created.
2. Governance invariants hold: no agent bypasses plan→policy→approval→mandate→gateway→audit; no self-approval; tenant isolation fail-closed; secrets server-side.
3. Relevant tests were run and reported with exact results (or blockers stated explicitly); new behavior has tests, including rejection paths for governance changes.
4. UI changes pass the antislop Delivery Gate and work at mobile/desktop widths with keyboard.
5. Diffs reviewed (self or reviewer subagent) for scope creep, contract breaks, and accidental deletions; orchestrator verified artifacts, not summaries.
6. Docs updated if behavior/architecture changed; limitations and unfinished work reported honestly: never claim completion for unfinished functionality.
7. Audit loop: every audit (including caveman-style reviews) that produces important findings (P0/P1, bugs, broken layout, failed checks) must be followed by fixes in the same task, verified against artifacts. Do not stop at reporting findings, and do not claim the area is clean until the re-check passes: the reviewer/auditor who found an issue should be able to re-grep and find it gone. Minor/nit findings may be batched or recorded as debt with owner and reason, but never silently dropped.

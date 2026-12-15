# DEXTRA Dashboard

The DEXTRA operations dashboard: **Governed Enterprise AI Workforce & Operations Platform**.

> Specialized AI workers. Human-defined authority. Accountable execution.

This dashboard replaces the 14 standalone HTML files that used to live in this folder with a single
application shell, one design system, and a route-based information architecture.

## Deploy (company)

Static dashboard, no build step, no CDN, no dependencies. The browser talks to
the FastAPI backend (`backend/dextra`, routers under the API prefix) with the
httpOnly session cookie + CSRF token. There are no tokens in browser code or
storage.

### Recommended production topology: one origin, no CORS

Serve everything behind a single reverse proxy so the browser only ever talks
to one origin. Cookie and CSRF failures are the usual failure mode of
cross-origin static hosting; one origin avoids them by construction.

| Path on the public origin | Serves |
|---|---|
| `/` | Landing (Next.js app, `apps/web`) |
| `/dashboard/` | This static dashboard (`apps/dashboard/`) |
| `/api/v1/…` | FastAPI (`uvicorn dextra.main:app`) |

`apps/dashboard/config.js` ships with an empty `apiBase`, which resolves every
API path same-origin relative (see "Runtime configuration"). Only set
`apiBase` when the API really lives on another origin; then that origin must
be listed in the backend `DEXTRA_ALLOWED_ORIGINS` (explicit list, never a
wildcard - see `.env.example` and `backend/dextra/main.py`).

### Prerequisites

1. **Backend environment.** Python environment with the backend dependencies
   installed (see root `pyproject.toml`), plus environment variables from
   `.env.example` - at minimum `DATABASE_URL` and `DEXTRA_ENV=production`.
   PostgreSQL is the production target; SQLite is the local fallback
   (`.env.example`).
2. **Database migrated.** `python -m alembic -c database/alembic.ini upgrade head`
   from the repo root.
3. **Seed + first admin.** `python database/seeds/seed.py` creates the base
   data (including the `kenari` tenant). The first real admin user is created
   by the existing backend script `scripts/seed-admin.py` - run it after the
   seed. The script resolves the backend relative to its own location
   (`Path(__file__).parent.parent / "backend"`), so it works from any checkout
   location, and it is env-gated (`b21cdc3`): `DEXTRA_SEED_ADMIN_PASSWORD` is
   required from the environment and there is no default password in the repo
   (unset = the script exits with an error). `DEXTRA_SEED_ADMIN_EMAIL`
   overrides the default admin email `admin@dextra.local`. Do not invent a
   registration endpoint; there is none.
4. **Backend running.** `uvicorn dextra.main:app` from `backend/`, or the
   `apps/api/main.py` ASGI shim. Health check: `GET /health`.

### Runtime configuration (`config.js`)

`config.js` at the dashboard root is loaded first in `index.html` and sets
`window.DEXTRA_CONFIG`. Resolution order in
`assets/js/enterprise/api.js` (the single resolver for enterprise API calls):

1. `window.DEXTRA_CONFIG.apiBase` when non-empty (trailing slash and a
   trailing API prefix are stripped).
2. Empty = same-origin relative paths.

```js
window.DEXTRA_CONFIG = {
  // apiBase: 'https://api.example.co.id',
  apiBase: ''
};
```

Never put a secret in `config.js` - it is served to every browser.

### Serving examples

Local development only (single folder, API on another port - enterprise pages
fall back to labeled demo mode here, see "Honest limits"):

```bash
python3 -m http.server 8899 --directory apps/dashboard
# http://127.0.0.1:8899
```

One-origin reverse proxy (nginx sketch - adjust paths/certs upstream):

```nginx
server {
    listen 443 ssl;
    server_name dextra.example.co.id;

    location /api/v1/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /dashboard/ {
        alias /srv/dextra/apps/dashboard/;
        try_files $uri $uri/ /dashboard/index.html;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;  # landing (apps/web)
    }
}
```

### Verify live mode

1. Through the proxy, confirm `GET /health` answers.
2. Log in on `/dashboard/` with a real session (seeded admin). Without a
   session the probe fails and the UI shows demo mode - that is expected, not
   a deployment success.
3. Live = the probe (`GET` session, then permissions) succeeds: pages show
   live data and mutations are persisted server-side. Demo fixtures are only
   shown, labeled DEMO, when there is no valid session.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Everything DEMO, login fails | Backend down, proxy path wrong, or `apiBase` points elsewhere | Check `/health` through the public origin first; check `config.js` |
| 401 everywhere | No/expired session cookie | Log in again; confirm cookie domain matches the public origin (one-origin proxy) |
| 403 on writes only | CSRF token missing/stale, or capability denied | Reload to refresh the CSRF cookie; a real 403 after login means the capability check denied the caller - it is not a transport bug |
| CORS errors in console | Cross-origin `apiBase` whose origin is not allowlisted | Prefer one-origin deploy; otherwise add the exact dashboard origin to `DEXTRA_ALLOWED_ORIGINS` |
| Mixed-content / redirect loops | Proxy scheme/host headers | Set `X-Forwarded-Proto` and terminate TLS at the proxy |

### Honest limits

- Demo fixtures are a fallback for "not logged in / backend unreachable" and
  are labeled DEMO on screen. They are not company data and nothing in demo
  mode is recorded server-side.
- Config resolution above covers the enterprise bridge
  (`assets/js/enterprise/api.js`). Other bridges still call
  `D.api.rest(...)`, whose base is fixed where `core.js` creates the client;
  a cross-origin `apiBase` does not retarget them. The one-origin topology
  avoids the issue for the recommended deployment.
- `scripts/seed-admin.py` is env-gated (relative backend path, required
  `DEXTRA_SEED_ADMIN_PASSWORD`, no default password) - see Prerequisites.

### Local run (FastAPI topology)

There is no legacy MCP-only flow. Locally, the pieces are the FastAPI backend
(session probe decides live vs demo), the MCP handlers behind that gateway
(optional, for Explorer), and this static dashboard:

```bash
# terminal 1 - FastAPI backend on 127.0.0.1:8000 (after migrate + seed, see Prerequisites)
./scripts/dev-api.sh

# terminal 2 - MCP handlers behind the gateway (optional, for Explorer tools)
pnpm run dev:mcp

# terminal 3 - static dashboard on 127.0.0.1:8899
pnpm run dev:dashboard
# http://127.0.0.1:8899
```

Live = the backend session probe succeeds (`assets/js/enterprise/api.js`:
`GET /auth/session`, then permissions). Without a valid session, or when the
backend is unreachable, the dashboard runs in **demo mode** with labeled
fixtures and says so on every screen; nothing in demo mode is recorded
server-side. Persistence is the backend database (SQLAlchemy; PostgreSQL is
the production target, SQLite the local fallback). The former `data/*.json`
store is retired.


Useful query parameters:

| Parameter | Values | Purpose |
|---|---|---|
| `role` | `operations_manager` (default), `governance_lead`, `legal_reviewer`, `finance_approver`, `requester`, `auditor`, `org_admin` | Preview the dashboard as another role. Navigation, buttons and gated routes react to it. |
| `theme` | `light`, `dark` | Force a theme without touching stored preference. |
| `mandate` | any mandate id | Opens that mandate's drawer on `/mandates`, then clears itself from the URL. |

## How the references were used

| Layer | Source | Applied to |
|---|---|---|
| Visual foundation | Adminator | Shell composition, sidebar/topbar, card and table patterns, KPI blocks, chart presentation, light/dark token contract, responsive breakpoints |
| Functional depth | vue-element-admin | Permission-aware navigation, breadcrumbs + open-page tabs, command palette, table sort/filter/search/paginate, drawers and dialogs, multi-step review, validation and empty/error states |
| Product identity | DEXTRA | Terminology, modules, governance rules, mandate model, specialist roles, audit semantics |

Nothing from either repository's business domain was copied.

## Route map

**Workspace**: `/overview` · `/assistant` · `/requests` · `/my-work`
**Work management**: `/work-packages` · `/work-packages/:id` · `/board` · `/execution`
**Workforce**: `/workforce`
**Governance**: `/approvals` · `/review` · `/review/:id` · `/mandates` · `/audit` · `/policies`
**Administration**: `/permissions` · `/integrations` · `/settings`
**Bare**: `/login` · `/forbidden` · `/not-found`

## Legacy → new mapping

Every original page is still reachable. Nothing was dropped.

| Legacy file | New route | Note |
|---|---|---|
| `index.html` | `/overview` | Entry redirect |
| `overview.html` | `/overview` | Recomposed with real DEXTRA metrics |
| `buat-permintaan.html` | `/assistant` + "Buat permintaan" | Free-text request → structured plan |
| `permintaan-saya.html` | `/requests` | Scoped to the current user |
| `work-package.html` | `/work-packages`, `/work-packages/:id` | List + detail |
| `kotak-persetujuan.html` | `/approvals`, `/review/:id` | Inbox + decision surface |
| `tinjau.html` | `/review`, `/review/:id` | Queue + single review |
| `mandat.html` | `/mandates` | Mandate directory |
| `kebijakan.html` | `/policies` | Rule catalogue with reason codes |
| `audit.html` | `/audit` | Append-only record |
| `workforce.html` | `/workforce` | Specialist load |
| `direktori-workforce.html` | `/specialists` | Capability cards |
| `pengaturan.html` | `/settings` | Organisation configuration |
| `masuk.html` | `/login` | Split auth screen |

### New screens (no legacy equivalent)

These are expansions, not migrations: flagged so they are not mistaken for existing product surface:

- `/my-work`: work needing *this* user's attention, distinct from requests and approvals
- `/board`: kanban view over the same work packages
- `/execution`: execution records with mandate, adapter, result and duration
- `/users`, `/permissions`: role administration and the capability matrix
- `/integrations`: runtime and adapter connections, each labelled by real status

## Design system

Single token contract in `assets/css/dashboard.css`. Light and dark consume the same
variables; no page defines its own palette.

- **Brand** `--brand-600 #5b3fd6`, with `500/700/300/100/050` ramp
- **Status** success / warning / danger / info, each with a `600` and `100` step
- **Neutrals** `--page`, `--surface`, `--surface-2/3`, `--border`, `--text`, `--text-2`, `--muted`, `--faint`
- **Radius** `4 / 6 / 9 / 12 / 16 / full`
- **Elevation** four shadow steps, used by cards, menus, modals and drawers
- **Type** Plus Jakarta Sans (display) + Inter (body), Material Symbols for icons: all self-hosted in `assets/vendor/`

Components are built once in `assets/js/ui.js` (`card`, `kpi`, `table`, `badge`, `modal`,
`drawer`, `menu`, `toast`, `confirm`, `bars`, …) and reused by every view. A view never
hand-rolls a table or a dialog.

## Route ↔ backend contract

`sources.js` is the route contract for this dashboard. Every route declares its
domain, its gateway tool(s), the repo modules that support it, and a state.
Tool handlers run behind the FastAPI gateway (`apps/mcp-server` →
`backend/dextra`), so a `tool` name in `sources.js` resolves to the same
backend data the API serves; there is no separate JSON-store state behind it.

| State | Meaning |
|---|---|
| `live` | Renders real server data when the backend session probe succeeds |
| `partial` | Some data is real; the rest is demo because no list/aggregate surface exists |
| `demo` | Demo fixture only, labeled DEMO on screen (shown when there is no valid backend session) |
| `none` | Not a data route (login, forbidden, not-found) |

Current split across 31 routes in `sources.js`: **18 live · 3 partial · 7 demo · 3 non-data**
(counted from the `state:` declarations). Demo routes: `/account`, `/access`,
`/tokens`, `/data-management`, `/service-identities`, `/skills`, `/workflow`.
Live vs demo is decided at runtime by the probe in
`assets/js/enterprise/api.js` (`GET /auth/session`, then permissions), not by
whether a local MCP process happens to be up. Demo fixtures are in-memory
(`assets/js/enterprise/fixtures.js`), labeled DEMO, and never persisted.

Each route also declares its `intents`: what the Copilot may offer while the operator is
standing on that screen. The same rule applies: an intent may only name a tool that exists, a
compute that is implemented, and a route that is registered. `pnpm run test:dashboard` fails the
build if any of those stops being true, so a chip can never be dead.

`/integrations` renders this table in the UI, so the claim can be checked rather than trusted.
Adding a route means adding an entry there; adding a tool to the MCP-backed gateway means updating it.

## Copilot: one assistant, every route

The assistant is not a page you have to visit. It is a panel (`Ctrl/⌘ + J`, or the **Copilot**
button in the topbar) that stays mounted while you navigate, so a question asked on `/mandates`
is still there when you land on `/audit`. When the route changes, the suggestions change with
it: the conversation does not.

Two rules decide what it may do, and they are the product's rules:

1. **It answers with what the server said.** `tool` intents call the same gateway bridge the page
   uses (MCP handlers behind FastAPI). When the backend session probe is not live it refuses and says so; it never substitutes a plausible
   number. A governance product cannot ship an assistant that guesses.
2. **It never decides.** `submit_approval`, `issue_mandate`, `execute_action` and
   `revoke_mandate` are unreachable from the assistant. Those intents are `handoff`: they open
   the right screen and explain why the human has to press the button. `copilot.js` contains no
   call to any of them, and the contract test enforces that.

Intent kinds, as declared per route in `sources.js`:

| Kind | Behaviour |
|---|---|
| `answer` | Computed from the store the page already hydrated. No write. |
| `tool` | Calls one gateway tool (handler behind FastAPI). Refuses when the backend session probe is not live. |
| `go` | Navigates. |
| `handoff` | Deliberately does not act; explains why a human must. |

Free text is matched against the route's intents by keyword: not a language model: so the same
question gives the same answer twice. When nothing matches confidently, it says so and lists the
options instead of picking one. `susun rencana …` routes to the same planner the `/assistant`
page uses, which is why the two surfaces can never disagree.

## Data honesty

The dashboard never implies a backend call that did not happen.

- `D.store.mode` is `demo` unless the backend session probe (`assets/js/enterprise/api.js`: `GET /auth/session`, then permissions) succeeds.
- In demo mode a persistent banner states the data is example data and no real operation runs. Demo fixtures are labeled DEMO and are never written server-side.
- Every state-changing action shows a toast that names demo vs live explicitly.
- Metrics are derived from work packages and the audit log. No model performance metrics
  (accuracy, latency, utilisation) are invented: the backend does not expose them, so those
  columns are deliberately absent.
- Integration cards state `Terhubung`, `Mock adapter`, or `Direncanakan`: never a blanket "connected".

## Governance rules enforced in the UI

- Approving a work package issues a mandate; it does **not** execute. Execution is a separate,
  explicit step: open the mandate and run the action, which calls `execute_action` against a
  re-validated mandate.
- A policy-blocked package renders a disabled approve button **with the blocking findings and
  reason codes shown**, not a silent dead control.
- Rejection and revision require a written reason. The confirm dialog blocks submission until
  the field is filled, and the reason is written to the audit trail.
- Authority-changing actions (issue mandate, revoke mandate, change policy) always go through
  a confirmation dialog with the consequence spelled out.
- Permission-restricted navigation stays visible but locked, so users can see that a capability
  exists and why they cannot reach it.

## Structure

```
apps/dashboard/
  index.html               shell host
  assets/css/dashboard.css design system + all component styles
  assets/js/core.js        router, store, permissions, formatting, theme
  assets/js/sources.js     route ↔ gateway tool ↔ module contract (route states)
  assets/js/data.js        demo dataset (org, plans, mandates, policies, audit)
  assets/js/ui.js          component library
  assets/js/shell.js       sidebar, topbar, breadcrumbs, tabs, command palette
  assets/js/copilot.js     assistant engine: route context, intents, computes, planner
  assets/js/copilot-panel.js  the panel itself (mounted once, survives navigation)
  assets/js/views/*.js     one file per screen group
  assets/vendor/           self-hosted fonts and icon font
  tests/                   contract test: no intent may point at a missing tool/compute/route
```

## Known gaps

Honest list of what is **not** finished, so it is not read as working:

- **Persistence is the backend database.** The former `data/*.json` store is retired.
  Mutations go through FastAPI (MCP handlers behind the gateway included) into SQLAlchemy
  storage: PostgreSQL is the production target, SQLite the local fallback. PostgreSQL has
  not been re-verified in the current session; no claim is made for it here.
- **Ownership is only partly recorded.** `requester_id`/`assignee_id` are filled by the server
  from the authenticated session principal, so plans created before that binding have neither. Those
  routes say so on screen instead of guessing.
- **`/board` drag is deliberately local.** The column is governance state, and governance state is
  decided by the policy engine plus a human approval: not by dragging a card. Persisting a move
  would let the UI claim a plan was approved because someone dragged it. The banner says this.
- **`/assistant` composes with local rules, not a model.** Recipients come from `find_precedent`;
  the plan draft is deterministic. It does not decide anything.
- **`/integrations` cannot connect anything.** `manage_integrations` is not granted to any scope,
  so the page is gated and adapter status is descriptive only.
- **Settings preferences are browser-local.** Organisation rules come from the server; theme and
  display choices do not.
- **Human sessions are server-side; gateway bearer tokens still rotate manually.** Login
  sessions are issued, expired, and revocable by the backend. The local gateway bearer
  tokens used by setup scripts still rotate by changing an environment variable.

## Tests

```bash
pnpm run test:dashboard   # contract: no intent points at a missing tool/compute/route
pnpm run test:e2e:dashboard  # opens the real dashboard in Chrome, checks every route (root test:e2e is the web Playwright suite)
pnpm run test:all         # the full gate, including both of the above
```

`test:e2e:dashboard` needs a Chrome or Chromium install (`DEXTRA_CHROME` overrides the path). It starts the
MCP server and the static server itself if they are not already running, then fails on any runtime
exception, any console error, or any route that renders an empty `#view-root`. It prints `LEWATI`
and exits 0 when no browser is found, so CI without Chrome stays green: which is why it is not the
only check: `scripts/check-syntax.mjs` covers the parse layer without a browser.

- Excel/CSV export on `/requests` and `/execution` produces a client-side file from demo rows.
- Rich-text / Markdown / JSON editors from the vue-element-admin reference were **not** adopted -
  DEXTRA has no content-authoring workflow that would justify them.
- Mobile navigation is functional (drawer + scrim) but not gesture-driven.

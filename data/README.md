# data/ — planner CLI seed fixtures (not a runtime store)

The files kept in this directory are seed fixtures for the planner CLI in
`packages/office-agent` (`src/cli.ts`). The CLI reads them directly from the
filesystem (`readFile` on paths resolved from `<repo>/data`, overridable via
`--data-dir` / `--org-file` / `--contacts-file` / `--calendar-file` or
`DEXTRA_DATA_DIR`):

- `org.json` — organization context (org id, timezones, office hours, Friday
  prayer window, holidays) the planner validates time constraints against.
- `contacts.json` — contact directory entries the planner resolves recipients
  against.
- `calendar.json` — calendar events the planner considers when scheduling.
- `documents/notulen-rapat.md` — sample meeting-notes document passed to the
  CLI with `--doc` as untrusted input to decompose into a plan.

These files are **not** the runtime store. The CLI only prints the plan it
builds; it does not persist anything. Runtime state (tenants, plans, mandates,
audit, settings) lives in the database via the FastAPI backend
(SQLAlchemy/PostgreSQL); the former TS JSON store is retired and must not be
resurrected as a second persistence layer. Persist a CLI-produced plan through
the backend API (`POST /office-agent/intake`), not by writing these files back.

Earlier runtime-store artifacts (`precedents`/`principals` data files) have
been removed: they belonged to the retired JSON store, not to these fixtures.

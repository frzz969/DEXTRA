#!/usr/bin/env node
/**
 * Jalur CLI untuk satu vertical slice.
 *
 *   node --experimental-strip-types packages/office-agent/src/cli.ts \
 *     --principal usr_nadia --request "Tindak lanjuti notulen rapat" \
 *     --doc data/documents/notulen-rapat.md --assume-time 09:00
 *
 * Context files default to <repo>/data/{org,contacts,calendar}.json
 * (or $DEXTRA_DATA_DIR); override with --data-dir / --org-file /
 * --contacts-file / --calendar-file. The returned plan is printed,
 * not persisted; persist it via the backend API.
 *
 * Gunanya bukan demo: tanpa CLI, satu-satunya cara menguji alur ini adalah
 * lewat MCP yang belum terdaftar. Dengan CLI, alurnya bisa dijalankan hari ini
 * dan hasilnya diperiksa mata sendiri.
 */
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Org } from '../../contracts/src/index.ts';
import type { PlannerContext } from './types.ts';
import { runOfficeAgent } from './run.ts';

/** Repo root derived from this file: packages/office-agent/src -> repo. */
function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

function dataDir(flag: string | null): string {
  const configured = flag ?? (process.env.DEXTRA_DATA_DIR?.trim() ? process.env.DEXTRA_DATA_DIR : null);
  if (configured === null) return resolve(repoRoot(), 'data');
  return isAbsolute(configured) ? resolve(configured) : resolve(repoRoot(), configured);
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

/** CLI reads seed JSON files by path directly; no package dependency involved. */
async function loadContext(args: CliArgs): Promise<PlannerContext> {
  const dir = dataDir(args.dataDir);
  const orgRaw = await readJson(args.orgFile ?? resolve(dir, 'org.json'));
  if (typeof orgRaw !== 'object' || orgRaw === null) throw new Error('file org bukan objek JSON');
  const org = orgRaw as Record<string, unknown>;
  if (typeof org.org_id !== 'string' || !Array.isArray(org.timezones)) throw new Error('file org kurang org_id/timezones');
  const officeHours = (typeof org.office_hours === 'object' && org.office_hours !== null ? org.office_hours : {}) as Record<string, unknown>;
  const prayer = (typeof org.friday_prayer === 'object' && org.friday_prayer !== null ? org.friday_prayer : {}) as Record<string, unknown>;
  const orgValue: Org = {
    org_id: org.org_id as Org['org_id'],
    timezones: (org.timezones as unknown[]).filter((v): v is string => typeof v === 'string'),
    office_hours: { start: String(officeHours.start ?? '08:00'), end: String(officeHours.end ?? '17:00') },
    friday_prayer: { start: String(prayer.start ?? '11:30'), end: String(prayer.end ?? '13:00') },
    holidays: Array.isArray(org.holidays) ? (org.holidays as unknown[]).filter((v): v is string => typeof v === 'string') : [],
    approval_matrix_version: String(org.approval_matrix_version ?? '1.0'),
    contract_version: String(org.contract_version ?? '1.0.0'),
  };
  const contactsRaw = await readJson(args.contactsFile ?? resolve(dir, 'contacts.json'));
  if (!Array.isArray(contactsRaw)) throw new Error('file contacts bukan array JSON');
  const contacts = contactsRaw.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const c = entry as Record<string, unknown>;
    if (typeof c.contact_id !== 'string' || typeof c.display_name !== 'string') return [];
    return [{ contact_id: c.contact_id, display_name: c.display_name, masked_address: typeof c.masked_address === 'string' ? c.masked_address : '', department: typeof c.department === 'string' ? c.department : '' }];
  });
  const calendarRaw = await readJson(args.calendarFile ?? resolve(dir, 'calendar.json')).catch(() => ({ events: [] }));
  const events = Array.isArray(calendarRaw) ? calendarRaw : (calendarRaw as { events?: unknown }).events;
  const calendarEvents = Array.isArray(events)
    ? events.flatMap((entry) => {
        if (typeof entry !== 'object' || entry === null) return [];
        const e = entry as Record<string, unknown>;
        if (typeof e.event_id !== 'string' || typeof e.title !== 'string' || typeof e.start_at !== 'string' || typeof e.end_at !== 'string' || typeof e.timezone !== 'string') return [];
        return [{ event_id: e.event_id, title: e.title, start_at: e.start_at, end_at: e.end_at, timezone: e.timezone, attendees: Array.isArray(e.attendees) ? (e.attendees as unknown[]).filter((v): v is string => typeof v === 'string') : [] }];
      })
    : [];
  return { org: orgValue, contacts, calendarEvents };
}

interface CliArgs {
  dataDir: string | null;
  orgFile: string | null;
  contactsFile: string | null;
  calendarFile: string | null;
  principal: string | null;
  requestId: string;
  instruction: string;
  doc: string | null;
  assumeTime: string | null;
  duration: number | null;
  answers: Array<{ question_id: string; value: string }>;
  json: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    dataDir: null,
    orgFile: null,
    contactsFile: null,
    calendarFile: null,
    principal: null,
    requestId: `req_cli_${Date.now()}`,
    instruction: '',
    doc: null,
    assumeTime: null,
    duration: null,
    answers: [],
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const next = argv[index + 1];
    switch (flag) {
      case '--data-dir':
        args.dataDir = next ?? null;
        index += 1;
        break;
      case '--org-file':
        args.orgFile = next ?? null;
        index += 1;
        break;
      case '--contacts-file':
        args.contactsFile = next ?? null;
        index += 1;
        break;
      case '--calendar-file':
        args.calendarFile = next ?? null;
        index += 1;
        break;
      case '--principal':
        args.principal = next ?? null;
        index += 1;
        break;
      case '--request-id':
        args.requestId = next ?? args.requestId;
        index += 1;
        break;
      case '--request':
        args.instruction = next ?? '';
        index += 1;
        break;
      case '--doc':
        args.doc = next ?? null;
        index += 1;
        break;
      case '--assume-time':
        args.assumeTime = next ?? null;
        index += 1;
        break;
      case '--duration':
        args.duration = next === undefined ? null : Number(next);
        index += 1;
        break;
      case '--answer': {
        const pair = (next ?? '').split('=');
        if (pair.length === 2) args.answers.push({ question_id: pair[0] as string, value: pair[1] as string });
        index += 1;
        break;
      }
      case '--json':
        args.json = true;
        break;
      default:
        break;
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.principal === null) {
    console.error('--principal wajib: permintaan kantor harus bisa diatribusikan.');
    process.exitCode = 2;
    return;
  }

  const document =
    args.doc === null
      ? undefined
      : { filename: args.doc.split(/[\\/]/).pop() ?? 'dokumen.txt', content: await readFile(resolve(repoRoot(), args.doc), 'utf8') };

  const result = await runOfficeAgent(
    {
      request_id: args.requestId,
      instruction: args.instruction,
      requester_principal_id: args.principal,
      ...(document === undefined ? {} : { document }),
    },
    {
      context: await loadContext(args),
      ...(args.assumeTime === null ? {} : { assumptions: { time_of_day: args.assumeTime, ...(args.duration === null ? {} : { duration_minutes: args.duration }) } }),
      ...(args.answers.length === 0 ? {} : { answers: args.answers }),
    },
  );

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`status        : ${result.status}`);
  if (result.error) console.log(`error         : ${result.error.code} — ${result.error.message}`);
  console.log(`tujuan        : ${result.decomposition.goal}`);
  console.log(`keputusan     : ${result.decomposition.decisions.length}`);
  console.log(`action items  : ${result.decomposition.action_items.length}`);
  for (const item of result.decomposition.action_items) {
    console.log(`  - ${item.item_id} ${item.action_type} :: ${item.description}`);
  }
  if (result.assumptions.length > 0) {
    console.log('asumsi        :');
    for (const note of result.assumptions) console.log(`  - ${note}`);
  }
  if (result.session !== null) {
    console.log(`klarifikasi   : ${result.session.status} (${result.session.questions.length} pertanyaan)`);
    for (const question of result.session.questions) {
      const answered = result.session.answers.find((answer) => answer.question_id === question.question_id);
      console.log(`  - ${question.question_id}: ${question.prompt}`);
      for (const option of question.options) console.log(`      [${option.value}] ${option.label}${option.detail ? ` — ${option.detail}` : ''}`);
      if (answered) console.log(`      jawaban: ${answered.value} oleh ${answered.answered_by_principal_id}`);
    }
  }
  if (result.plan !== null) {
    console.log(`plan          : ${result.plan.plan_id} (${result.plan.status})`);
    console.log(`plan_hash     : ${result.plan.plan_hash}`);
    for (const action of result.plan.actions) {
      console.log(`  - ${action.action_id} ${action.action_type} → ${action.target.display_name} @ ${action.schedule.start_at} (${action.schedule.timezone})`);
    }
    console.log(`temuan plan   : ${result.plan.findings.map((finding) => `${finding.code}:${finding.severity}`).join(', ') || 'tidak ada'}`);
  }
  console.log(`validasi      : ${result.validation.verdict}`);
  for (const entry of result.validation.checks) console.log(`  - ${entry.id}: ${entry.status} — ${entry.detail}`);
  console.log(`audit         : ${result.audit_event_ids.join(', ') || 'tidak ada'}`);
}

await main();

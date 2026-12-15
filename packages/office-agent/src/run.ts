import type { Org, Plan } from '../../contracts/src/index.ts';

import { nextOfficeEventId, recordOfficeAudit } from './audit.ts';
import { buildOfficePlan } from './build.ts';
import { answerValue, applyAnswers, buildClarificationSession, openQuestions } from './clarify.ts';
import type { ContactByIdLookup, ContactLookup } from './resolve.ts';
import { applyRecipientAnswers, resolveRecipients } from './resolve.ts';
import { decompose } from './decompose.ts';
import { detectTimezoneHint, isValidTimezone } from './dates.ts';
import { normalizeDocument } from './document.ts';
import { OfficeAgentError } from './errors.ts';
import { acceptRequest } from './intake.ts';
import type { CalendarEventView } from './policy.ts';
import { loadSession, saveSession } from './state.ts';
import type {
  ClarificationAnswer,
  Decomposition,
  NormalizedDocument,
  OfficeAgentRunInput,
  OfficeAgentRunOptions,
  OfficeAgentRunResult,
  OfficeRequest,
  PlannerContact,
  PlannerContext,
  ValidationReport,
} from './types.ts';
import { validateOfficeOutput } from './validator.ts';

export interface OfficeAgentDeps {
  org: Org;
  calendar: ReadonlyArray<CalendarEventView> | null;
  knownContactIds: Iterable<string>;
  lookup: ContactLookup;
  lookupById: ContactByIdLookup;
  /** Optional caller persistence hook. When absent, run returns the plan and persists nothing. */
  insertPlan?: (plan: Plan) => Promise<{ created: boolean; existing: Plan | null }> | { created: boolean; existing: Plan | null };
  audit: (input: Parameters<typeof recordOfficeAudit>[0]) => Promise<string>;
  saveSession: (session: NonNullable<OfficeAgentRunResult['session']>) => Promise<void>;
  loadSession: (requestId: string) => Promise<NonNullable<OfficeAgentRunResult['session']> | null>;
  now: Date;
}

const EMPTY_DECOMPOSITION: Decomposition = {
  goal: '',
  decisions: [],
  action_items: [],
  unresolved: [],
  method: 'deterministic',
};

const EMPTY_VALIDATION: ValidationReport = { verdict: 'warn', checks: [] };

function emptyResult(error: { code: string; message: string }): OfficeAgentRunResult {
  return {
    status: 'failed',
    plan: null,
    decomposition: EMPTY_DECOMPOSITION,
    session: null,
    resolved_actions: [],
    policy_findings: [],
    validation: EMPTY_VALIDATION,
    audit_event_ids: [],
    assumptions: [],
    error,
  };
}

function sameRequestContent(a: Plan, b: Plan): boolean {
  if (a.intent !== b.intent) return false;
  if (a.actions.length !== b.actions.length) return false;
  return a.actions.every((action, index) => {
    const other = b.actions[index];
    if (other === undefined) return false;
    return (
      action.action_type === other.action_type &&
      action.target.contact_id === other.target.contact_id &&
      action.schedule.start_at === other.schedule.start_at &&
      action.content.body === other.content.body
    );
  });
}

function resolveTimeZone(request: OfficeRequest, document: NormalizedDocument | null, options: OfficeAgentRunOptions): string {
  const haystack = `${request.instruction} ${document?.blocks.map((block) => block.text).join(' ') ?? ''}`;
  const fromText = detectTimezoneHint(haystack);
  const candidate = fromText ?? options.assumptions?.timezone ?? null;

  if (candidate !== null) {
    if (!isValidTimezone(candidate)) {
      throw new OfficeAgentError('INVALID_TIMEZONE', `Zona waktu "${candidate}" tidak dikenali.`);
    }
    return candidate;
  }
  if (options.org.timezones.length === 1) return options.org.timezones[0] as string;
  throw new OfficeAgentError(
    'MISSING_REQUIRED_INFO',
    'Zona waktu tidak disebutkan dan organisasi memiliki lebih dari satu zona; klarifikasi diperlukan.',
  );
}

/**
 * Vertical slice Meeting to Action.
 *
 * Urutannya sengaja: intake → normalisasi → dekomposisi → klarifikasi → policy →
 * plan → validasi → audit. Event `plan_created` ditulis hanya setelah
 * validator menyatakan lulus (dan, bila caller menyuntikkan insertPlan,
 * setelah insert berhasil). Persistence adalah urusan caller via backend API.
 */
export async function runOfficeAgentWithDeps(
  input: OfficeAgentRunInput,
  options: OfficeAgentRunOptions,
  deps: OfficeAgentDeps,
): Promise<OfficeAgentRunResult> {
  const request = acceptRequest({
    request_id: input.request_id,
    org_id: options.org.org_id,
    requester_principal_id: input.requester_principal_id,
    instruction: input.instruction,
    ...(input.document === undefined ? {} : { document: input.document }),
    ...(input.received_at === undefined ? {} : { received_at: input.received_at }),
  });

  const document = request.document === null ? null : normalizeDocument(request.document);
  const timeZone = resolveTimeZone(request, document, options);
  const decomposition = decompose({ request, document, now: deps.now, timeZone });

  const assumptions: string[] = [];
  const anyItemWithoutTime = decomposition.action_items.some((item) => item.schedule_hint.time === null);
  if (options.assumptions?.time_of_day !== undefined && anyItemWithoutTime) {
    assumptions.push(`Jam default ${options.assumptions.time_of_day} dipakai untuk action yang tidak menyebut jam.`);
  }
  if (options.assumptions?.duration_minutes !== undefined) {
    assumptions.push(`Durasi ${options.assumptions.duration_minutes} menit dipakai untuk acara kalender.`);
  }
  if (detectTimezoneHint(request.instruction) === null) {
    assumptions.push(`Zona waktu ${timeZone} dipakai dari konfigurasi organisasi.`);
  }

  let recipients = await resolveRecipients(decomposition.action_items, deps.lookup);

  let session = await deps.loadSession(request.request_id);
  if (session === null) {
    session = buildClarificationSession({
      request,
      document,
      items: decomposition.action_items,
      recipients,
      assumptions: options.assumptions ?? {},
      timeZone,
      now: deps.now,
    });
  }

  const answers: ClarificationAnswer[] | ReadonlyArray<{ question_id: string; value: string }> =
    options.answers !== undefined && options.answers.length > 0 ? options.answers : [];
  if (session !== null && answers.length > 0) {
    session = applyAnswers(session, answers, request.requester_principal_id, deps.now);
    await deps.saveSession(session);
  }

  /*
   * Jawaban diterapkan pada SETIAP panggilan, bukan hanya panggilan yang
   * membawa jawaban baru. Sesi tersimpan bisa sudah terjawab dari panggilan
   * sebelumnya, dan resolusi penerima dihitung ulang dari nol setiap kali —
   * tanpa langkah ini, permintaan yang sudah dijawab akan tetap terlihat ambigu
   * pada panggilan berikutnya. Validasi ulang setelah klarifikasi terjadi di
   * sini: plan dibangun dari resolusi yang sudah memakai jawaban.
   */
  if (session !== null) {
    recipients = await applyRecipientAnswers(
      recipients,
      decomposition.action_items,
      (itemId) => answerValue(session, `clq_${itemId}_recipient`),
      deps.lookup,
      deps.lookupById,
    );
  }

  const auditIds: string[] = [];

  if (session !== null && openQuestions(session).length > 0) {
    await deps.saveSession(session);
    /*
     * Belum ada plan, jadi tidak ada `plan_created`. Yang dicatat adalah
     * fakta yang benar-benar terjadi: permintaan berhenti menunggu klarifikasi.
     * Kontrak audit tidak punya tipe `clarification_requested`, jadi bentuknya
     * `plan_blocked` dengan `detail.stage`. Menambah tipe baru berarti
     * mengubah shared core yang sedang disentuh P4 — dicatat sebagai kebutuhan
     * integrasi, bukan dikerjakan diam-diam.
     */
    auditIds.push(
      await deps.audit({
        type: 'plan_blocked',
        actor: 'agent',
        at: deps.now.toISOString(),
        plan_id: `plan_${request.request_id.replace(/^req_/, '')}`,
        reason_code: 'AMBIGUOUS_RECIPIENT',
        detail: {
          stage: 'clarification_requested',
          request_id: request.request_id,
          requester: request.requester_principal_id,
          questions: String(openQuestions(session).length),
          document_id: document?.document_id ?? '',
        },
      }),
    );

    return {
      status: 'needs_clarification',
      plan: null,
      decomposition,
      session,
      resolved_actions: [],
      policy_findings: [],
      validation: validateOfficeOutput({
        request,
        document,
        decomposition,
        session,
        plan: null,
        resolved: [],
        policy_findings: [],
      }),
      audit_event_ids: auditIds,
      assumptions,
      error: null,
    };
  }

  const build = buildOfficePlan({
    request,
    document,
    decomposition,
    recipients,
    session,
    org: options.org,
    calendar: deps.calendar,
    knownContactIds: deps.knownContactIds,
    assumptions: options.assumptions ?? {},
    timeZone,
    now: deps.now,
  });

  const validation = validateOfficeOutput({
    request,
    document,
    decomposition,
    session,
    plan: build.plan,
    resolved: build.resolved,
    policy_findings: build.policy_findings,
  });

  if (build.plan === null) {
    auditIds.push(
      await deps.audit({
        type: 'plan_blocked',
        actor: 'agent',
        at: deps.now.toISOString(),
        plan_id: `plan_${request.request_id.replace(/^req_/, '')}`,
        reason_code: 'INVALID_PLAN',
        detail: {
          stage: 'construction',
          request_id: request.request_id,
          reason: build.blocked_reason ?? 'unknown',
        },
      }),
    );
    return {
      status: 'blocked',
      plan: null,
      decomposition,
      session,
      resolved_actions: build.resolved,
      policy_findings: build.policy_findings,
      validation,
      audit_event_ids: auditIds,
      assumptions,
      error: { code: 'MISSING_REQUIRED_INFO', message: build.blocked_reason ?? 'Plan belum dapat dibentuk.' },
    };
  }

  if (validation.verdict === 'fail') {
    /*
     * Validator gagal berarti plan TIDAK diteruskan sebagai siap-persist. Ini bukan kehati-hatian
     * berlebihan: plan yang tersimpan akan bisa disetujui, dan persetujuan atas
     * plan yang tidak setia kepada permintaan adalah persis kegagalan yang
     * ingin dicegah.
     */
    auditIds.push(
      await deps.audit({
        type: 'plan_blocked',
        actor: 'agent',
        at: deps.now.toISOString(),
        plan_id: build.plan.plan_id,
        plan_hash: build.plan.plan_hash,
        reason_code: 'INVALID_PLAN',
        detail: {
          stage: 'validation',
          request_id: request.request_id,
          failed_checks: validation.checks.filter((entry) => entry.status === 'fail').map((entry) => entry.id).join(','),
        },
      }),
    );
    return {
      status: 'blocked',
      plan: build.plan,
      decomposition,
      session,
      resolved_actions: build.resolved,
      policy_findings: build.policy_findings,
      validation,
      audit_event_ids: auditIds,
      assumptions,
      error: { code: 'INVALID_PLAN', message: 'Validasi independen menolak plan ini.' },
    };
  }

  const inserted = deps.insertPlan === undefined ? { created: true, existing: null } : await deps.insertPlan(build.plan);
  if (!inserted.created) {
    if (inserted.existing !== null && sameRequestContent(inserted.existing, build.plan)) {
      return {
        status: inserted.existing.status === 'BLOCKED' ? 'blocked' : 'plan_ready',
        plan: inserted.existing,
        decomposition,
        session,
        resolved_actions: build.resolved,
        policy_findings: build.policy_findings,
        validation,
        audit_event_ids: [],
        assumptions,
        error: null,
      };
    }
    throw new OfficeAgentError(
      'PLAN_ALREADY_EXISTS',
      `Plan untuk ${request.request_id} sudah ada dengan isi berbeda; plan lama tidak ditimpa.`,
      { request_id: request.request_id },
    );
  }

  auditIds.push(
    await deps.audit({
      type: 'plan_created',
      actor: 'agent',
      at: deps.now.toISOString(),
      plan_id: build.plan.plan_id,
      plan_hash: build.plan.plan_hash,
      detail: {
        request_id: request.request_id,
        status: build.plan.status,
        actions: String(build.plan.actions.length),
        requester: request.requester_principal_id,
        document_id: document?.document_id ?? '',
        decomposition: decomposition.method,
      },
    }),
  );

  const blocked = build.plan.status === 'BLOCKED';
  auditIds.push(
    await deps.audit({
      type: blocked ? 'plan_blocked' : 'plan_validated',
      actor: 'agent',
      at: deps.now.toISOString(),
      plan_id: build.plan.plan_id,
      plan_hash: build.plan.plan_hash,
      ...(blocked ? { reason_code: 'POLICY_NOT_FOUND' as const } : {}),
      detail: {
        stage: 'policy',
        request_id: request.request_id,
        findings: build.plan.findings.map((finding) => finding.code).join(',') || 'none',
        validation: validation.verdict,
      },
    }),
  );

  return {
    status: blocked ? 'blocked' : 'plan_ready',
    plan: build.plan,
    decomposition,
    session,
    resolved_actions: build.resolved,
    policy_findings: build.policy_findings,
    validation,
    audit_event_ids: auditIds,
    assumptions,
    error: null,
  };
}

/**
 * Default entry point. Pure planner: context comes from the caller
 * (`options.context`, or legacy `org`/`calendar` fields with no contacts).
 * Nothing is persisted here; the caller persists the returned plan via the
 * backend API. No contact directory is read unless supplied in context.
 */
const FALLBACK_ORG: Org = {
  org_id: 'org_unknown' as Org['org_id'],
  timezones: ['Asia/Jakarta'],
  office_hours: { start: '08:00', end: '17:00' },
  friday_prayer: { start: '11:30', end: '13:00' },
  holidays: [],
  approval_matrix_version: '1.0',
  contract_version: '1.0.0',
};

function normalizeHint(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** In-memory contact lookup over caller-supplied context; same enumeration guard as before. */
export function lookupContacts(contacts: ReadonlyArray<PlannerContact>, hint: string, limit?: number): PlannerContact[] {
  const needle = normalizeHint(hint);
  if (needle.length < 3) return [];
  const cap = Math.min(Math.max(limit === undefined ? 5 : Math.trunc(limit), 1), 5);
  return contacts
    .filter((c) => normalizeHint(c.display_name).includes(needle) || normalizeHint(c.department).includes(needle))
    .sort((a, b) => (a.contact_id < b.contact_id ? -1 : a.contact_id > b.contact_id ? 1 : 0))
    .slice(0, cap)
    .map((c) => ({ contact_id: c.contact_id, display_name: c.display_name, masked_address: c.masked_address, department: c.department }));
}

export function contextFromOptions(options?: Partial<OfficeAgentRunOptions>): PlannerContext {
  const org = options?.context?.org ?? options?.org ?? FALLBACK_ORG;
  return {
    org,
    contacts: options?.context?.contacts ?? [],
    calendarEvents: options?.context?.calendarEvents ?? options?.calendar ?? [],
  };
}

export async function runOfficeAgent(
  input: OfficeAgentRunInput,
  options?: Partial<OfficeAgentRunOptions>,
): Promise<OfficeAgentRunResult> {
  try {
    const context = contextFromOptions(options);
    const calendar = context.calendarEvents;
    const now = options?.now ?? new Date();
    return await runOfficeAgentWithDeps(
      input,
      {
        org: context.org,
        calendar,
        now,
        ...(options?.assumptions === undefined ? {} : { assumptions: options.assumptions }),
        ...(options?.answers === undefined ? {} : { answers: options.answers }),
      },
      {
        org: context.org,
        calendar,
        knownContactIds: context.contacts.map((c) => c.contact_id),
        lookup: async (hint, limit) => lookupContacts(context.contacts, hint, limit),
        lookupById: async (contactId) => {
          const found = context.contacts.find((c) => c.contact_id === contactId);
          return found === undefined ? null : { contact_id: found.contact_id, display_name: found.display_name, masked_address: found.masked_address, department: found.department };
        },
        audit: (auditInput) => recordOfficeAudit(auditInput, options?.auditSink),
        saveSession,
        loadSession,
        now,
      },
    );
  } catch (error) {
    if (error instanceof OfficeAgentError) {
      return emptyResult({ code: error.code, message: error.message });
    }
    throw error;
  }
}

export { nextOfficeEventId };

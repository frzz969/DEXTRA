import type { ClarificationSession } from './types.ts';

/**
 * In-memory clarification session storage.
 *
 * Process-local and non-persistent by design: sessions and chat bindings live
 * in module Maps and are lost on restart. This is not audit and not a plan
 * source of truth; it only carries questions/answers within one process.
 * Cross-process persistence, if needed, is the caller's backend concern.
 */
export interface ChatRequestBinding {
  chat_key: string;
  request_id: string;
  updated_at: string;
}

export interface SessionStore {
  loadSession: (requestId: string) => Promise<ClarificationSession | null>;
  saveSession: (session: ClarificationSession) => Promise<void>;
}

const sessionsById = new Map<string, ClarificationSession>();
const chatsByKey = new Map<string, ChatRequestBinding>();

export const inMemorySessionStore: SessionStore = {
  async loadSession(requestId: string): Promise<ClarificationSession | null> {
    for (const session of sessionsById.values()) {
      if (session.request_id === requestId) return session;
    }
    return null;
  },
  async saveSession(session: ClarificationSession): Promise<void> {
    sessionsById.set(session.session_id, session);
  },
};

/** Test/maintenance helper: drop all process-local sessions and chat bindings. */
export function resetSessionStore(): void {
  sessionsById.clear();
  chatsByKey.clear();
}

export async function loadSession(requestId: string): Promise<ClarificationSession | null> {
  return inMemorySessionStore.loadSession(requestId);
}

export async function saveSession(session: ClarificationSession): Promise<void> {
  return inMemorySessionStore.saveSession(session);
}

export async function listSessions(): Promise<ClarificationSession[]> {
  return [...sessionsById.values()];
}

export async function resolveChatRequest(
  chatKey: string,
  proposedRequestId: string,
  now: Date = new Date(),
): Promise<string> {
  const key = chatKey.trim();
  if (key === '') return proposedRequestId;
  const existing = chatsByKey.get(key);
  if (existing !== undefined) return existing.request_id;
  chatsByKey.set(key, { chat_key: key, request_id: proposedRequestId, updated_at: now.toISOString() });
  return proposedRequestId;
}

export async function getChatRequest(chatKey: string): Promise<string | null> {
  return chatsByKey.get(chatKey)?.request_id ?? null;
}

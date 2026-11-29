/**
 * lib/atomArchiveObserver.ts
 *
 * Atom's per-user isolated continuity observer & automatic Books OS chronicler.
 * Each Youniverse (`scopeKey` = handle or "guest") maintains its own separate
 * local memory buffer, reads its own real Books OS ledger (`GET /api/not-notes/archive`),
 * and writes `daily_record` entries strictly to that authenticated user's Books OS vault.
 *
 * Privacy invariants:
 *  - Never captures passwords, raw form values, emails, or tokens.
 *  - Redacts accidental email/bearer-token patterns before buffering or archiving.
 *  - Strictly namespaces localStorage keys per Youniverse handle so users never cross-contaminate.
 *  - Backs off silently on 401/403 so unauthenticated visitors never see console spam.
 */

export type AtomObservationKind =
  | "screen_visit"
  | "focus_context"
  | "interaction"
  | "bre_shift"
  | "atom_hint";

export interface AtomBreSnapshot {
  score: number;
  integrity: number;
  status: string;
}

export interface AtomObservationEvent {
  id: string;
  kind: AtomObservationKind;
  label: string;
  host: string;
  path: string;
  timestamp: string;
  bre?: AtomBreSnapshot;
}

export interface AtomArchivedMemory {
  id: string;
  entryType: string;
  towerId: string;
  shelfId: string;
  bookId: string;
  pageId?: string | null;
  title: string;
  summary?: string | null;
  createdAt: string;
}

export interface AtomArchivePayload {
  entryType: "daily_record";
  title: string;
  summary: string;
  bodyMarkdown: string;
  sourceArtifactId: string;
  payloadJson: Record<string, unknown>;
}

export interface AtomStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AtomArchiveSessionDeps {
  scopeKey?: string;
  storage?: AtomStorageLike | null;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  cooldownMs?: number;
  getToken?: () => string | null;
}

export const ATOM_OBSERVATION_STORAGE_PREFIX = "atom_observations_v1";
export const ATOM_OBSERVATION_STORAGE_KEY = ATOM_OBSERVATION_STORAGE_PREFIX;

const MAX_STORED_EVENTS = 100;
const DEDUP_WINDOW_MS = 10_000;
const DEFAULT_FLUSH_COOLDOWN_MS = 60_000;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SECRET_TOKEN_PATTERN = /\b(Bearer\s+[A-Za-z0-9._-]+|sk_(?:live|test)_[A-Za-z0-9]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/gi;
const PASSWORD_HINT_PATTERN = /\b(password|passcode|secret|private[\s_-]*key|api[\s_-]*key)\s*[:=]\s*\S+/gi;

export function getAtomStorageKey(scopeKey?: string): string {
  const clean = String(scopeKey ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_-]/g, "");
  return `${ATOM_OBSERVATION_STORAGE_PREFIX}:${clean || "guest"}`;
}

export function sanitizeObservationLabel(raw: string): string {
  const cleaned = String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(PASSWORD_HINT_PATTERN, "[redacted]")
    .replace(SECRET_TOKEN_PATTERN, "[redacted]")
    .replace(EMAIL_PATTERN, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Presence observed";
  return cleaned.length > 140 ? `${cleaned.slice(0, 137)}...` : cleaned;
}

export function buildAtomDailyArchivePayload(params: {
  events: AtomObservationEvent[];
  handle?: string;
  host: string;
  bre?: AtomBreSnapshot;
  now?: Date;
}): AtomArchivePayload {
  const nowDate = params.now ?? new Date();
  const dateStr = nowDate.toISOString().slice(0, 10);
  const cleanHandle = String(params.handle ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "");
  const cleanHost = String(params.host || "itsyouonline.com").trim().toLowerCase();
  const events = Array.isArray(params.events) ? params.events : [];
  const latest = events[events.length - 1];
  const bre = params.bre ?? latest?.bre;

  const ownerLabel = cleanHandle ? `@${cleanHandle}` : cleanHost;
  const title = `Atom Chronicle — ${ownerLabel} (${dateStr})`;
  const breText = bre ? `BRE ${bre.status} (${bre.score}, integrity ${bre.integrity}%)` : "BRE active";
  const latestText = latest ? sanitizeObservationLabel(latest.label) : "Continuous presence";
  const summary = `${events.length} continuity observation${events.length === 1 ? "" : "s"} · Latest: ${latestText} · ${breText}`;

  const lines = [
    `# ${title}`,
    "",
    `- **Observer:** Atom (ONE AI · First Friend)`,
    `- **Scope:** ${ownerLabel} (${cleanHost})`,
    `- **Status:** ${breText}`,
    `- **Recorded Events:** ${events.length}`,
    "",
    "## Continuity Timeline",
    "",
    ...events.slice(-60).map((ev) => {
      const timeOnly = ev.timestamp.slice(11, 19) || ev.timestamp;
      return `- \`${timeOnly}Z\` **[${ev.kind}]** ${sanitizeObservationLabel(ev.label)} _(${ev.host}${ev.path})_`;
    }),
  ];

  return {
    entryType: "daily_record",
    title,
    summary: summary.slice(0, 280),
    bodyMarkdown: lines.join("\n"),
    sourceArtifactId: `atom-observer-${dateStr}`,
    payloadJson: {
      source: "atom_flowing_light",
      date: dateStr,
      handle: cleanHandle || null,
      host: cleanHost,
      bre: bre ?? null,
      eventCount: events.length,
      events: events.slice(-60),
    },
  };
}

function resolveDefaultStorage(): AtomStorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

function resolveDefaultToken(): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return (
        window.localStorage.getItem("youniverse_session_token") ||
        window.localStorage.getItem("weaver_jwt") ||
        null
      );
    }
  } catch {
    return null;
  }
  return null;
}

export interface AtomArchiveSession {
  readonly scopeKey: string;
  readonly storageKey: string;
  record(input: {
    kind: AtomObservationKind;
    label: string;
    host?: string;
    path?: string;
    bre?: AtomBreSnapshot;
  }): AtomObservationEvent | null;
  flush(options?: {
    force?: boolean;
    handle?: string;
    host?: string;
    bre?: AtomBreSnapshot;
  }): Promise<{ ok: boolean; skipped?: string; badge?: unknown }>;
  hydrateFromArchive(options?: {
    limit?: number;
  }): Promise<{ ok: boolean; archives: AtomArchivedMemory[]; skipped?: string }>;
  getMemoryContextSummary(handle?: string): string;
  getHydratedArchives(): AtomArchivedMemory[];
  getRecentObservations(limit?: number): AtomObservationEvent[];
  resetAuthBackoff(): void;
  getState(): {
    scopeKey: string;
    storageKey: string;
    totalBuffered: number;
    unsyncedCount: number;
    hydratedCount: number;
    authPaused: boolean;
    lastArchivedAt: number | null;
    lastBadge: unknown;
  };
}

let activeAtomSession: AtomArchiveSession | null = null;

export function setActiveAtomSession(session: AtomArchiveSession | null): void {
  activeAtomSession = session;
}

export function getActiveAtomSession(): AtomArchiveSession | null {
  return activeAtomSession;
}

export function createAtomArchiveSession(
  deps: AtomArchiveSessionDeps = {}
): AtomArchiveSession {
  const scopeKey = String(deps.scopeKey ?? "guest")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "") || "guest";
  const storageKey = getAtomStorageKey(scopeKey);
  const storage = deps.storage !== undefined ? deps.storage : resolveDefaultStorage();
  const fetchFn =
    deps.fetchFn ??
    (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);
  const nowFn = deps.nowFn ?? (() => Date.now());
  const cooldownMs = deps.cooldownMs ?? DEFAULT_FLUSH_COOLDOWN_MS;
  const getToken = deps.getToken ?? resolveDefaultToken;

  let bufferedEvents: AtomObservationEvent[] = [];
  if (storage) {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          bufferedEvents = parsed.slice(-MAX_STORED_EVENTS);
        }
      }
    } catch {
      bufferedEvents = [];
    }
  }

  let unsyncedEvents: AtomObservationEvent[] = [];
  let hydratedArchives: AtomArchivedMemory[] = [];
  let lastFlushedAt = 0;
  let lastArchivedAt: number | null = null;
  let lastBadge: unknown = null;
  let authPaused = false;
  let flushing = false;
  let hydrating = false;
  let seq = 0;

  const persistBuffer = () => {
    if (!storage) return;
    try {
      storage.setItem(
        storageKey,
        JSON.stringify(bufferedEvents.slice(-MAX_STORED_EVENTS))
      );
    } catch {
      // Ignore quota / privacy mode errors
    }
  };

  const buildAuthHeaders = (): Record<string, string> => {
    const token = getToken();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Portals-Request": "1",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  return {
    scopeKey,
    storageKey,

    record(input) {
      const nowMs = nowFn();
      const label = sanitizeObservationLabel(input.label);
      const host = String(
        input.host ??
          (typeof window !== "undefined" ? window.location.hostname : "itsyouonline.com")
      )
        .trim()
        .toLowerCase();
      const path = String(
        input.path ??
          (typeof window !== "undefined" ? window.location.pathname || "/" : "/")
      ).trim();

      const prev = bufferedEvents[bufferedEvents.length - 1];
      if (
        prev &&
        prev.kind === input.kind &&
        prev.label === label &&
        prev.path === path &&
        nowMs - Date.parse(prev.timestamp) < DEDUP_WINDOW_MS
      ) {
        return null;
      }

      const event: AtomObservationEvent = {
        id: `atom-${nowMs}-${++seq}`,
        kind: input.kind,
        label,
        host,
        path,
        timestamp: new Date(nowMs).toISOString(),
        ...(input.bre ? { bre: input.bre } : {}),
      };

      bufferedEvents = [...bufferedEvents.slice(-(MAX_STORED_EVENTS - 1)), event];
      unsyncedEvents = [...unsyncedEvents.slice(-(MAX_STORED_EVENTS - 1)), event];
      persistBuffer();
      return event;
    },

    async flush(options = {}) {
      if (!fetchFn) {
        return { ok: false, skipped: "no_fetch" };
      }
      if (unsyncedEvents.length === 0) {
        return { ok: true, skipped: "empty" };
      }
      if (authPaused) {
        return { ok: false, skipped: "auth_paused" };
      }
      if (flushing) {
        return { ok: false, skipped: "in_flight" };
      }

      const nowMs = nowFn();
      if (!options.force && lastFlushedAt > 0 && nowMs - lastFlushedAt < cooldownMs) {
        return { ok: false, skipped: "cooldown" };
      }

      const batch = [...unsyncedEvents];
      const host =
        options.host ??
        (typeof window !== "undefined" ? window.location.hostname : "itsyouonline.com");
      const payload = buildAtomDailyArchivePayload({
        events: batch,
        handle: options.handle ?? (scopeKey !== "guest" ? scopeKey : undefined),
        host,
        bre: options.bre,
        now: new Date(nowMs),
      });

      flushing = true;
      try {
        const res = await fetchFn("/api/not-notes/archive", {
          method: "POST",
          credentials: "include",
          keepalive: true,
          headers: buildAuthHeaders(),
          body: JSON.stringify(payload),
        });

        if (res.status === 401 || res.status === 403) {
          authPaused = true;
          return { ok: false, skipped: "unauthenticated" };
        }

        if (!res.ok) {
          return { ok: false, skipped: `http_${res.status}` };
        }

        const data = await res.json().catch(() => ({}));
        lastFlushedAt = nowMs;
        lastArchivedAt = nowMs;
        lastBadge = data?.badge ?? null;
        const archivedIds = new Set(batch.map((e) => e.id));
        unsyncedEvents = unsyncedEvents.filter((e) => !archivedIds.has(e.id));
        return { ok: true, badge: lastBadge };
      } catch {
        return { ok: false, skipped: "network_error" };
      } finally {
        flushing = false;
      }
    },

    async hydrateFromArchive(options = {}) {
      if (!fetchFn) {
        return { ok: false, archives: hydratedArchives, skipped: "no_fetch" };
      }
      if (authPaused) {
        return { ok: false, archives: hydratedArchives, skipped: "auth_paused" };
      }
      if (hydrating) {
        return { ok: false, archives: hydratedArchives, skipped: "in_flight" };
      }

      const limit = Math.min(Math.max(Number(options.limit ?? 15) || 15, 1), 50);
      const token = getToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      hydrating = true;
      try {
        const res = await fetchFn(`/api/not-notes/archive?limit=${limit}`, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers,
        });

        if (res.status === 401 || res.status === 403) {
          authPaused = true;
          return { ok: false, archives: hydratedArchives, skipped: "unauthenticated" };
        }

        if (!res.ok) {
          return { ok: false, archives: hydratedArchives, skipped: `http_${res.status}` };
        }

        const data = await res.json().catch(() => ({}));
        const list = Array.isArray(data?.archives) ? data.archives : [];
        hydratedArchives = list.map((item: any) => ({
          id: String(item.id ?? ""),
          entryType: String(item.entryType ?? "daily_record"),
          towerId: String(item.towerId ?? ""),
          shelfId: String(item.shelfId ?? ""),
          bookId: String(item.bookId ?? ""),
          pageId: item.pageId ? String(item.pageId) : null,
          title: sanitizeObservationLabel(String(item.title ?? "Archive Entry")),
          summary: item.summary ? sanitizeObservationLabel(String(item.summary)) : null,
          createdAt: String(item.createdAt ?? ""),
        }));
        return { ok: true, archives: hydratedArchives };
      } catch {
        return { ok: false, archives: hydratedArchives, skipped: "network_error" };
      } finally {
        hydrating = false;
      }
    },

    getMemoryContextSummary(handle) {
      const resolvedHandle = String(handle ?? (scopeKey !== "guest" ? scopeKey : ""))
        .trim()
        .toLowerCase()
        .replace(/^@+/, "");
      const parts: string[] = [];

      if (resolvedHandle) {
        parts.push(`Owner Youniverse: @${resolvedHandle}`);
      }
      if (hydratedArchives.length > 0) {
        const recentVault = hydratedArchives
          .slice(0, 5)
          .map((a) => `[${a.bookId || a.shelfId}] ${a.title}${a.summary ? ` (${a.summary})` : ""}`)
          .join("; ");
        parts.push(`Books OS memory: ${recentVault}`);
      }
      if (bufferedEvents.length > 0) {
        const recentEvents = bufferedEvents
          .slice(-5)
          .map((e) => `${e.kind}: ${e.label}`)
          .join("; ");
        parts.push(`Recent activity: ${recentEvents}`);
      }

      const combined = parts.join(" | ");
      return combined.length > 600 ? `${combined.slice(0, 597)}...` : combined;
    },

    getHydratedArchives() {
      return [...hydratedArchives];
    },

    getRecentObservations(limit = 10) {
      return bufferedEvents.slice(-limit);
    },

    resetAuthBackoff() {
      authPaused = false;
    },

    getState() {
      return {
        scopeKey,
        storageKey,
        totalBuffered: bufferedEvents.length,
        unsyncedCount: unsyncedEvents.length,
        hydratedCount: hydratedArchives.length,
        authPaused,
        lastArchivedAt,
        lastBadge,
      };
    },
  };
}

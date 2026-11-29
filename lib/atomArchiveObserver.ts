/**
 * lib/atomArchiveObserver.ts
 *
 * Atom's privacy-safe continuity observer & automatic Books OS daily chronicler.
 * Buffers meaningful screen visits, context focuses, non-secret interactions, and
 * BRE alignment shifts, then flushes deduplicated `daily_record` entries to the
 * authenticated user's unique Books OS ledger (`POST /api/not-notes/archive`).
 *
 * Privacy invariants:
 *  - Never captures passwords, raw form values, emails, or tokens.
 *  - Redacts accidental email/bearer-token patterns before buffering or archiving.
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
  storage?: AtomStorageLike | null;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  cooldownMs?: number;
  getToken?: () => string | null;
}

export const ATOM_OBSERVATION_STORAGE_KEY = "atom_observations_v1";
const MAX_STORED_EVENTS = 100;
const DEDUP_WINDOW_MS = 10_000;
const DEFAULT_FLUSH_COOLDOWN_MS = 60_000;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SECRET_TOKEN_PATTERN = /\b(Bearer\s+[A-Za-z0-9._-]+|sk_(?:live|test)_[A-Za-z0-9]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/gi;
const PASSWORD_HINT_PATTERN = /\b(password|passcode|secret|private[\s_-]*key|api[\s_-]*key)\s*[:=]\s*\S+/gi;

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
  resetAuthBackoff(): void;
  getState(): {
    totalBuffered: number;
    unsyncedCount: number;
    authPaused: boolean;
    lastArchivedAt: number | null;
    lastBadge: unknown;
  };
}

export function createAtomArchiveSession(
  deps: AtomArchiveSessionDeps = {}
): AtomArchiveSession {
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
      const raw = storage.getItem(ATOM_OBSERVATION_STORAGE_KEY);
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
  let lastFlushedAt = 0;
  let lastArchivedAt: number | null = null;
  let lastBadge: unknown = null;
  let authPaused = false;
  let flushing = false;
  let seq = 0;

  const persistBuffer = () => {
    if (!storage) return;
    try {
      storage.setItem(
        ATOM_OBSERVATION_STORAGE_KEY,
        JSON.stringify(bufferedEvents.slice(-MAX_STORED_EVENTS))
      );
    } catch {
      // Ignore quota / privacy mode errors
    }
  };

  return {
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
        handle: options.handle,
        host,
        bre: options.bre,
        now: new Date(nowMs),
      });

      const token = getToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Portals-Request": "1",
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      flushing = true;
      try {
        const res = await fetchFn("/api/not-notes/archive", {
          method: "POST",
          credentials: "include",
          keepalive: true,
          headers,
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
        // Remove archived events while keeping any new ones recorded mid-flight
        const archivedIds = new Set(batch.map((e) => e.id));
        unsyncedEvents = unsyncedEvents.filter((e) => !archivedIds.has(e.id));
        return { ok: true, badge: lastBadge };
      } catch {
        return { ok: false, skipped: "network_error" };
      } finally {
        flushing = false;
      }
    },

    resetAuthBackoff() {
      authPaused = false;
    },

    getState() {
      return {
        totalBuffered: bufferedEvents.length,
        unsyncedCount: unsyncedEvents.length,
        authPaused,
        lastArchivedAt,
        lastBadge,
      };
    },
  };
}

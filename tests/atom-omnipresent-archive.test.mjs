import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  buildAtomDailyArchivePayload,
  createAtomArchiveSession,
  getAtomStorageKey,
  sanitizeObservationLabel,
} from "../lib/atomArchiveObserver.ts";
import notNotesDispatcher from "../api/not-notes/[action].ts";
import { createIsolatedTestDb, TEST_FIXTURES } from "../lib/localTestDb.ts";
import { createSession } from "../lib/neonSession.ts";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

test("sanitizeObservationLabel redacts emails, passwords, tokens, and caps length", () => {
  assert.equal(
    sanitizeObservationLabel("Signed in as alice@example.com with password=supersecret"),
    "Signed in as [redacted] with [redacted]"
  );
  assert.equal(
    sanitizeObservationLabel("Bearer eyJhbGciOiJIUzI1NiJ9.abc.def sk_live_123456"),
    "[redacted] [redacted]"
  );
  assert.equal(sanitizeObservationLabel("   \n\t  "), "Presence observed");
  assert.equal(sanitizeObservationLabel("x".repeat(200)).length, 140);
});

test("buildAtomDailyArchivePayload produces Books OS daily_record payload", () => {
  const now = new Date("2026-11-28T23:10:00.000Z");
  const payload = buildAtomDailyArchivePayload({
    handle: "@Trader",
    host: "trader.itsyouonline.com",
    now,
    bre: { score: 12, integrity: 98, status: "STABLE" },
    events: [
      {
        id: "e1",
        kind: "screen_visit",
        label: "Visited / on trader.itsyouonline.com",
        host: "trader.itsyouonline.com",
        path: "/",
        timestamp: "2026-11-28T23:09:00.000Z",
      },
    ],
  });

  assert.equal(payload.entryType, "daily_record");
  assert.equal(payload.sourceArtifactId, "atom-observer-2026-11-28");
  assert.equal(payload.title, "Atom Chronicle — @trader (2026-11-28)");
  assert.ok(payload.bodyMarkdown.includes("## Continuity Timeline"));
  assert.ok(payload.bodyMarkdown.includes("Visited / on trader.itsyouonline.com"));
  assert.equal(payload.payloadJson.source, "atom_flowing_light");
});

test("createAtomArchiveSession buffers, deduplicates, posts to /api/not-notes/archive, and respects cooldown/401 backoff", async () => {
  let now = 1_764_370_000_000;
  const storage = makeMemoryStorage();
  const calls = [];
  let responseStatus = 200;

  const session = createAtomArchiveSession({
    storage,
    nowFn: () => now,
    cooldownMs: 60_000,
    getToken: () => "test-jwt",
    fetchFn: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return {
        ok: responseStatus >= 200 && responseStatus < 300,
        status: responseStatus,
        json: async () => ({
          success: responseStatus === 200,
          badge: { recordId: "rec-1", towerId: "NOV", shelfId: "NOV-26" },
        }),
      };
    },
  });

  // Records first event and deduplicates rapid duplicate within 10s
  const ev1 = session.record({ kind: "screen_visit", label: "Entered @trader", host: "trader.itsyouonline.com", path: "/" });
  const evDup = session.record({ kind: "screen_visit", label: "Entered @trader", host: "trader.itsyouonline.com", path: "/" });
  assert.ok(ev1);
  assert.equal(evDup, null);
  assert.ok(storage.getItem(session.storageKey));

  // Unauthenticated 401 pauses cleanly without throwing
  responseStatus = 401;
  const unauthRes = await session.flush({ handle: "trader", host: "trader.itsyouonline.com" });
  assert.equal(unauthRes.ok, false);
  assert.equal(unauthRes.skipped, "unauthenticated");
  assert.equal(session.getState().authPaused, true);
  assert.equal(calls.length, 1);

  // Subsequent flush skips while authPaused
  const pausedRes = await session.flush({ handle: "trader", host: "trader.itsyouonline.com" });
  assert.equal(pausedRes.skipped, "auth_paused");
  assert.equal(calls.length, 1);

  // Reset auth backoff & succeed
  session.resetAuthBackoff();
  responseStatus = 200;
  const okRes = await session.flush({ handle: "trader", host: "trader.itsyouonline.com" });
  assert.equal(okRes.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "/api/not-notes/archive");
  assert.equal(calls[1].init.headers["X-Portals-Request"], "1");
  assert.equal(calls[1].body.entryType, "daily_record");
  assert.equal(session.getState().unsyncedCount, 0);

  // New event inside 60s cooldown defers unless forced
  now += 15_000;
  session.record({ kind: "interaction", label: "Opened Weaver", host: "trader.itsyouonline.com", path: "/" });
  const cooled = await session.flush({ handle: "trader", host: "trader.itsyouonline.com" });
  assert.equal(cooled.skipped, "cooldown");
  assert.equal(calls.length, 2);

  // Forced flush (e.g., pagehide) sends immediately
  const forced = await session.flush({ force: true, handle: "trader", host: "trader.itsyouonline.com" });
  assert.equal(forced.ok, true);
  assert.equal(calls.length, 3);
});

test("FlowingLight is mounted globally once in App.tsx (not duplicated in Desktop.tsx) and present in bridge script", async () => {
  const appSrc = await fs.readFile(new URL("../App.tsx", import.meta.url), "utf8");
  const desktopSrc = await fs.readFile(
    new URL("../components/Desktop.tsx", import.meta.url),
    "utf8"
  );
  const bridgeSrc = await fs.readFile(
    new URL("../public/youniverse-bridge.js", import.meta.url),
    "utf8"
  );

  assert.equal((appSrc.match(/<FlowingLight/g) || []).length, 1);
  assert.ok(appSrc.includes("canArchive={Boolean(subdomainOsActive)}"));
  assert.equal(desktopSrc.includes("<FlowingLight"), false);
  assert.ok(bridgeSrc.includes("startAmbientAtomOrb"));
  assert.ok(bridgeSrc.includes("atom_multiverse_observations_v1"));
});

test("per-user Atom sessions strictly isolate storage keys and memory across handles", () => {
  const storage = makeMemoryStorage();
  const traderSession = createAtomArchiveSession({ scopeKey: "@Trader", storage });
  const aliceSession = createAtomArchiveSession({ scopeKey: "Alice", storage });

  assert.equal(getAtomStorageKey("@Trader"), "atom_observations_v1:trader");
  assert.equal(traderSession.storageKey, "atom_observations_v1:trader");
  assert.equal(aliceSession.storageKey, "atom_observations_v1:alice");

  traderSession.record({ kind: "interaction", label: "Trader opened Weaver", host: "trader.itsyouonline.com", path: "/" });
  aliceSession.record({ kind: "interaction", label: "Alice opened NotNotes", host: "alice.itsyouonline.com", path: "/" });

  assert.equal(traderSession.getRecentObservations().length, 1);
  assert.equal(aliceSession.getRecentObservations().length, 1);
  assert.ok(traderSession.getMemoryContextSummary().includes("Trader opened Weaver"));
  assert.equal(traderSession.getMemoryContextSummary().includes("Alice opened NotNotes"), false);
  assert.ok(aliceSession.getMemoryContextSummary().includes("Alice opened NotNotes"));
  assert.equal(aliceSession.getMemoryContextSummary().includes("Trader opened Weaver"), false);
});

test("hydrateFromArchive loads user's own Books OS archives into knowing memory context", async () => {
  const storage = makeMemoryStorage();
  const session = createAtomArchiveSession({
    scopeKey: "trader",
    storage,
    getToken: () => "trader-jwt",
    fetchFn: async (url, init) => {
      assert.equal(url, "/api/not-notes/archive?limit=15");
      assert.equal(init.method, "GET");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          archives: [
            {
              id: "arch-1",
              entryType: "daily_record",
              towerId: "NOV",
              shelfId: "NOV-26",
              bookId: "NOV-26-G",
              title: "Atom Chronicle — @trader (2026-11-28)",
              summary: "Built Trader Dashboard",
              createdAt: "2026-11-28T23:00:00.000Z",
            },
          ],
        }),
      };
    },
  });

  const hydrated = await session.hydrateFromArchive();
  assert.equal(hydrated.ok, true);
  assert.equal(hydrated.archives.length, 1);
  const summary = session.getMemoryContextSummary();
  assert.ok(summary.includes("@trader"));
  assert.ok(summary.includes("[NOV-26-G]"));
  assert.ok(summary.includes("Built Trader Dashboard"));
});

test("GET /api/not-notes/archive enforces auth and strictly scopes Books OS archives to authenticated youniverseId", async () => {
  const db = createIsolatedTestDb();
  await db.init();
  const sql = db.sql;
  const ownerSess = await createSession(sql, TEST_FIXTURES.owner.identityId);
  const visitorSess = await createSession(sql, TEST_FIXTURES.visitor.identityId);

  const runDispatcher = async (opts) => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await notNotesDispatcher(
      {
        method: opts.method,
        url: opts.url,
        headers: opts.headers ?? {},
        query: opts.query ?? {},
        body: opts.body ?? {},
      },
      res,
      { sql, databaseUrl: "mock://local" }
    );
    return res;
  };

  // Unauthenticated -> 401
  const unauthRes = await runDispatcher({
    method: "GET",
    url: "/api/not-notes/archive",
  });
  assert.equal(unauthRes.statusCode, 401);

  // Owner posts a daily_record chronicle
  const ownerPost = await runDispatcher({
    method: "POST",
    url: "/api/not-notes/archive",
    headers: {
      origin: "https://itsyouonline.com",
      host: "itsyouonline.com",
      authorization: `Bearer ${ownerSess.rawToken}`,
    },
    body: {
      entryType: "daily_record",
      title: "Atom Chronicle — Owner",
      summary: "Owner session work",
      bodyMarkdown: "# Owner Chronicle",
      sourceArtifactId: "atom-observer-2026-11-28",
      timestamp: "2026-11-28T23:00:00Z",
    },
  });
  assert.equal(ownerPost.statusCode, 200);

  // Visitor posts their own separate daily_record chronicle
  const visitorPost = await runDispatcher({
    method: "POST",
    url: "/api/not-notes/archive",
    headers: {
      origin: "https://itsyouonline.com",
      host: "itsyouonline.com",
      authorization: `Bearer ${visitorSess.rawToken}`,
    },
    body: {
      entryType: "daily_record",
      title: "Atom Chronicle — Visitor",
      summary: "Visitor secret work",
      bodyMarkdown: "# Visitor Chronicle",
      sourceArtifactId: "atom-observer-2026-11-28",
      timestamp: "2026-11-28T23:00:00Z",
    },
  });
  assert.equal(visitorPost.statusCode, 200);

  // Owner GETs /api/not-notes/archive -> receives ONLY Owner's chronicle, never Visitor's
  const ownerGet = await runDispatcher({
    method: "GET",
    url: "/api/not-notes/archive?limit=15",
    headers: {
      host: "itsyouonline.com",
      authorization: `Bearer ${ownerSess.rawToken}`,
    },
    query: { limit: "15" },
  });
  assert.equal(ownerGet.statusCode, 200);
  assert.equal(ownerGet.body?.success, true);
  assert.equal(ownerGet.body?.archives.length, 1);
  assert.equal(ownerGet.body?.archives[0].title, "Atom Chronicle — Owner");

  // Visitor GETs /api/not-notes/archive -> receives ONLY Visitor's chronicle, never Owner's
  const visitorGet = await runDispatcher({
    method: "GET",
    url: "/api/not-notes/archive?limit=15",
    headers: {
      host: "itsyouonline.com",
      authorization: `Bearer ${visitorSess.rawToken}`,
    },
    query: { limit: "15" },
  });
  assert.equal(visitorGet.statusCode, 200);
  assert.equal(visitorGet.body?.archives.length, 1);
  assert.equal(visitorGet.body?.archives[0].title, "Atom Chronicle — Visitor");
});

test("OneAIApp uses real chatWithAtom and Books OS archive vault without placeholder stub", async () => {
  const oneAiSrc = await fs.readFile(
    new URL("../apps/OneAIApp.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(oneAiSrc.includes("chatWithAtom"));
  assert.ok(oneAiSrc.includes("hydrateFromArchive"));
  assert.ok(oneAiSrc.includes("getChatStorageKey"));
  assert.equal(oneAiSrc.includes("Processing sovereign thought locally..."), false);
});

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  ATOM_OBSERVATION_STORAGE_KEY,
  buildAtomDailyArchivePayload,
  createAtomArchiveSession,
  sanitizeObservationLabel,
} from "../lib/atomArchiveObserver.ts";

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
  assert.ok(storage.getItem(ATOM_OBSERVATION_STORAGE_KEY));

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

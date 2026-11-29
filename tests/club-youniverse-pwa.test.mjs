import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  CLUB_YOUNIVERSE_HOST,
  CLUB_YOUNIVERSE_URL,
} from "../lib/clubYouniverse.ts";

test("CLUB_YOUNIVERSE_URL and HOST point to clubyouniverse.itsyouonline.com", () => {
  assert.equal(CLUB_YOUNIVERSE_HOST, "clubyouniverse.itsyouonline.com");
  assert.equal(CLUB_YOUNIVERSE_URL, "https://clubyouniverse.itsyouonline.com");
});

test("no stale clubyouniverse.live links remain in Club Youniverse UI or onboarding", async () => {
  const files = [
    "../components/YouuniverseRadioBar.tsx",
    "../apps/ClubYouniverse/index.tsx",
    "../apps/OneAIApp.tsx",
    "../components/onboarding/OnboardingFlow.tsx",
  ];

  for (const rel of files) {
    const src = await fs.readFile(new URL(rel, import.meta.url), "utf8");
    assert.equal(
      /clubyouniverse\.live/i.test(src),
      false,
      `Found stale clubyouniverse.live reference in ${rel}`
    );
  }
});

test("bubble and OS window both embed CLUB_YOUNIVERSE_URL iframe and external full-app link", async () => {
  const bubbleSrc = await fs.readFile(
    new URL("../components/YouuniverseRadioBar.tsx", import.meta.url),
    "utf8"
  );
  const windowSrc = await fs.readFile(
    new URL("../apps/ClubYouniverse/index.tsx", import.meta.url),
    "utf8"
  );

  for (const src of [bubbleSrc, windowSrc]) {
    assert.ok(src.includes("<iframe"));
    assert.ok(src.includes("src={CLUB_YOUNIVERSE_URL}"));
    assert.ok(src.includes("href={CLUB_YOUNIVERSE_URL}"));
    assert.ok(src.includes('target="_blank"'));
    assert.ok(src.includes('rel="noopener noreferrer"'));
  }

  // Bubble can also expand into the full Portals OS window
  assert.ok(bubbleSrc.includes('openWindow("clubYouniverse"'));
});

test("App.tsx does not mount ClubRadioProvider so Club Youniverse audio never plays on the @ landing page", async () => {
  const appSrc = await fs.readFile(new URL("../App.tsx", import.meta.url), "utf8");
  assert.equal(appSrc.includes("ClubRadioProvider"), false);
});

test("App.tsx mounts Atom (FlowingLight) on the @ landing page", async () => {
  const appSrc = await fs.readFile(new URL("../App.tsx", import.meta.url), "utf8");
  assert.ok(appSrc.includes("<FlowingLight"));
});

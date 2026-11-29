import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  buildYouniverseDestinationUrl,
  resolveEmailInbox,
} from "../lib/emailInboxLinks.ts";

test("resolveEmailInbox routes Gmail and Googlemail directly to exact authuser account", () => {
  const gmail = resolveEmailInbox("  creator@gmail.com ");
  assert.equal(gmail.providerId, "gmail");
  assert.equal(gmail.label, "Open Gmail");
  assert.equal(gmail.isCustomDomain, false);
  assert.ok(gmail.url.startsWith("https://mail.google.com/mail/u/?authuser=creator%40gmail.com"));
  assert.ok(gmail.url.includes("#search/Verify%20your%20Youniverse%20handle"));
  assert.equal(gmail.url.startsWith("mailto:"), false);

  const googlemail = resolveEmailInbox("User.Name+tag@GoogleMail.com");
  assert.equal(googlemail.providerId, "gmail");
  assert.ok(
    googlemail.url.includes("authuser=User.Name%2Btag%40GoogleMail.com")
  );
});

test("resolveEmailInbox routes Outlook, Hotmail, Live, and MSN to Outlook webmail with login_hint", () => {
  for (const addr of [
    "user@outlook.com",
    "user@hotmail.com",
    "user@live.com",
    "user@msn.com",
    "user@outlook.co.uk",
  ]) {
    const resolved = resolveEmailInbox(addr);
    assert.equal(resolved.providerId, "outlook");
    assert.equal(resolved.label, "Open Outlook");
    assert.ok(resolved.url.startsWith("https://outlook.live.com/mail/0/?login_hint="));
    assert.equal(resolved.url.startsWith("mailto:"), false);
  }
});

test("resolveEmailInbox routes Yahoo, iCloud, Proton, Fastmail, AOL, and Zoho to webmail", () => {
  const cases = [
    ["a@yahoo.com", "yahoo", "Open Yahoo Mail", "https://mail.yahoo.com"],
    ["a@ymail.com", "yahoo", "Open Yahoo Mail", "https://mail.yahoo.com"],
    ["a@icloud.com", "icloud", "Open iCloud Mail", "https://www.icloud.com/mail"],
    ["a@me.com", "icloud", "Open iCloud Mail", "https://www.icloud.com/mail"],
    ["a@proton.me", "proton", "Open Proton Mail", "https://mail.proton.me"],
    ["a@protonmail.com", "proton", "Open Proton Mail", "https://mail.proton.me"],
    ["a@fastmail.com", "fastmail", "Open Fastmail", "https://app.fastmail.com"],
    ["a@aol.com", "aol", "Open AOL Mail", "https://mail.aol.com"],
    ["a@zoho.com", "zoho", "Open Zoho Mail", "https://mail.zoho.com"],
  ];

  for (const [email, expectedId, expectedLabel, expectedPrefix] of cases) {
    const resolved = resolveEmailInbox(email);
    assert.equal(resolved.providerId, expectedId);
    assert.equal(resolved.label, expectedLabel);
    assert.ok(resolved.url.startsWith(expectedPrefix));
    assert.equal(resolved.url.startsWith("mailto:"), false);
  }
});

test("resolveEmailInbox routes custom domains to Gmail Workspace with Outlook 365 alternate", () => {
  const custom = resolveEmailInbox("founder@acme.io");
  assert.equal(custom.providerId, "custom");
  assert.equal(custom.label, "Open in Gmail");
  assert.equal(custom.isCustomDomain, true);
  assert.ok(custom.url.includes("authuser=founder%40acme.io"));
  assert.equal(custom.alternateLinks.length, 1);
  assert.equal(custom.alternateLinks[0].label, "Outlook");
  assert.ok(
    custom.alternateLinks[0].url.startsWith(
      "https://outlook.office.com/mail/?login_hint=founder%40acme.io"
    )
  );
  assert.equal(custom.url.startsWith("mailto:"), false);
});

test("resolveEmailInbox safely handles empty input without mailto:", () => {
  const empty = resolveEmailInbox("");
  assert.equal(empty.providerId, "gmail");
  assert.equal(empty.url, "https://mail.google.com");
  assert.equal(empty.url.startsWith("mailto:"), false);
});

test("buildYouniverseDestinationUrl handles local, preview, and production hosts", () => {
  assert.equal(
    buildYouniverseDestinationUrl("@Alice", "localhost"),
    "/?@=alice"
  );
  assert.equal(
    buildYouniverseDestinationUrl("alice", "portals-os-preview.vercel.app"),
    "/?@=alice"
  );
  assert.equal(
    buildYouniverseDestinationUrl("alice", "itsyouonline.com"),
    "https://alice.itsyouonline.com"
  );
});

test("VerificationBanner and AtomWelcome never use mailto: links", async () => {
  const bannerSrc = await fs.readFile(
    new URL("../components/onboarding/VerificationBanner.tsx", import.meta.url),
    "utf8"
  );
  const welcomeSrc = await fs.readFile(
    new URL("../components/AtomWelcome.tsx", import.meta.url),
    "utf8"
  );

  assert.equal(/mailto:/i.test(bannerSrc), false);
  assert.equal(/mailto:/i.test(welcomeSrc), false);
});

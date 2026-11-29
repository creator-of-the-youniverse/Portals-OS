import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  BOOKS_OS_HOST,
  BOOKS_OS_URL,
  buildBooksOsAppUrl,
  isBooksOsHost,
} from "../lib/booksOsApp.ts";

test("BOOKS_OS constants and host matcher point to books.itsyouonline.com", () => {
  assert.equal(BOOKS_OS_HOST, "books.itsyouonline.com");
  assert.equal(BOOKS_OS_URL, "https://books.itsyouonline.com");
  assert.equal(isBooksOsHost("BOOKS.itsyouonline.com"), true);
  assert.equal(isBooksOsHost("clubyouniverse.itsyouonline.com"), false);
});

test("buildBooksOsAppUrl handles base URL, user handle, and archive coordinates", () => {
  assert.equal(buildBooksOsAppUrl(), "https://books.itsyouonline.com");
  assert.equal(buildBooksOsAppUrl({}), "https://books.itsyouonline.com");
  assert.equal(
    buildBooksOsAppUrl({ handle: "@Trader" }),
    "https://books.itsyouonline.com/?handle=trader"
  );

  const deepUrl = buildBooksOsAppUrl({
    handle: "Trader",
    towerId: "tower-01",
    shelfId: "shelf-creative",
    bookId: "book-2026",
    pageId: "page-42",
    recordId: "rec-99",
  });
  const parsed = new URL(deepUrl);
  assert.equal(parsed.origin, "https://books.itsyouonline.com");
  assert.equal(parsed.searchParams.get("handle"), "trader");
  assert.equal(parsed.searchParams.get("tower"), "tower-01");
  assert.equal(parsed.searchParams.get("shelf"), "shelf-creative");
  assert.equal(parsed.searchParams.get("book"), "book-2026");
  assert.equal(parsed.searchParams.get("page"), "page-42");
  assert.equal(parsed.searchParams.get("record"), "rec-99");
});

test("booksOs is registered in BuiltInAppId, apps.config.ts, and kernel window manager", async () => {
  const typesSrc = await fs.readFile(new URL("../src/types/types.ts", import.meta.url), "utf8");
  const configSrc = await fs.readFile(new URL("../apps.config.ts", import.meta.url), "utf8");
  const kernelSrc = await fs.readFile(new URL("../store/kernel.ts", import.meta.url), "utf8");

  assert.ok(typesSrc.includes('"booksOs"'));
  assert.ok(configSrc.includes("booksOs:"));
  assert.ok(configSrc.includes("./apps/BooksOS"));
  assert.ok(configSrc.includes('"booksOs" as BuiltInAppId'));
  assert.ok(kernelSrc.includes("metadata: metadata !== undefined ? metadata : w.metadata"));
  assert.ok(kernelSrc.includes("appId === 'booksOs'"));
});

test("BooksOS visual app window embeds books.itsyouonline.com iframe and external full-app link", async () => {
  const appSrc = await fs.readFile(
    new URL("../apps/BooksOS/index.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(appSrc.includes("<iframe"));
  assert.ok(appSrc.includes("buildBooksOsAppUrl"));
  assert.ok(appSrc.includes("src={appUrl}"));
  assert.ok(appSrc.includes("href={appUrl}"));
  assert.ok(appSrc.includes('target="_blank"'));
  assert.ok(appSrc.includes('rel="noopener noreferrer"'));
});

test("OneAIApp and WeaverStudio wire direct entry into the Books OS visual window", async () => {
  const atomSrc = await fs.readFile(new URL("../apps/OneAIApp.tsx", import.meta.url), "utf8");
  const weaverSrc = await fs.readFile(
    new URL("../components/weaver/WeaverStudio.tsx", import.meta.url),
    "utf8"
  );

  assert.ok(atomSrc.includes('openWindow("booksOs"'));
  assert.ok(atomSrc.includes("Enter Books OS"));
  assert.ok(weaverSrc.includes('openWindow("booksOs"'));
});

/**
 * lib/booksOsApp.ts
 *
 * Single-source constants and launch URL builders for the standalone Books OS
 * visual PWA at `https://books.itsyouonline.com`.
 * Erasable TypeScript only (direct Node ESM test execution + Vite bundle).
 */

export const BOOKS_OS_HOST = "books.itsyouonline.com";
export const BOOKS_OS_URL = `https://${BOOKS_OS_HOST}`;
export const BOOKS_OS_IFRAME_ALLOW =
  "autoplay; fullscreen; clipboard-read; clipboard-write; microphone";

export interface BooksOsLaunchParams {
  handle?: string;
  towerId?: string;
  shelfId?: string;
  bookId?: string;
  pageId?: string;
  recordId?: string;
}

export function isBooksOsHost(host: string): boolean {
  return host.trim().toLowerCase() === BOOKS_OS_HOST;
}

function sanitizeHandle(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
}

export function buildBooksOsAppUrl(params?: BooksOsLaunchParams): string {
  if (!params) return BOOKS_OS_URL;

  const url = new URL(BOOKS_OS_URL);
  const handle = sanitizeHandle(params.handle);
  if (handle) url.searchParams.set("handle", handle);

  const mappings: Array<[string, string | undefined]> = [
    ["tower", params.towerId],
    ["shelf", params.shelfId],
    ["book", params.bookId],
    ["page", params.pageId],
    ["record", params.recordId],
  ];

  for (const [key, value] of mappings) {
    const clean = value?.trim();
    if (clean) url.searchParams.set(key, clean);
  }

  return url.search ? url.toString() : BOOKS_OS_URL;
}

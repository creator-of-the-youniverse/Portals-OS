/**
 * Vercel runtime packaging regression test.
 *
 * Validates the artifacts produced by an ORDINARY `vercel build` (no
 * scripts/sync-vercel-typescript-runtime.mjs post-processing). It must never
 * invoke the sync script: a failing artifact must not be able to "pass" by
 * being repaired first.
 *
 * Failure mode guarded (production incident, dpl_38Qiext7aHrZJLptH1x3ZcpfogL4):
 *   Error [ERR_MODULE_NOT_FOUND]: Cannot find module
 *   '/var/task/lib/creatorOwnership.ts' imported from /var/task/api/youniverseIdentity.js
 *
 * @vercel/node emits api/*.js with relative `.ts` specifiers intact, so Node 24
 * ESM needs those literal .ts files inside each function bundle.
 *
 * Requires `.vercel/output` (run `vercel build` first). Set
 * VERCEL_PACKAGING_REQUIRED=1 (CI does) to fail instead of skip when absent.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const FUNCTIONS_DIR = path.join(ROOT, ".vercel", "output", "functions");
const REQUIRED = process.env.VERCEL_PACKAGING_REQUIRED === "1";

export const EXPECTED_FUNCTIONS = [
  "api/auth/[route]",
  "api/claim",
  "api/cron/process-relinquishments",
  "api/gemini",
  "api/genesis/[action]",
  "api/not-notes/[action]",
  "api/stripe/[action]",
  "api/v1/auth/verify",
  "api/verify-token",
  "api/weaver/generate",
  "api/youniverse/[handle]/[action]",
  "api/youniverseIdentity",
];

// Matches: from "./x.ts", import "./x.ts", import("./x.ts"), export ... from "./x.ts"
const REL_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

function findFuncDirs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (!e.isDirectory()) continue;
    if (e.name.endsWith(".func")) out.push(p);
    else findFuncDirs(p, out);
  }
  return out;
}

function relImports(file) {
  const src = fs.readFileSync(file, "utf8");
  const found = new Set();
  for (const m of src.matchAll(REL_IMPORT)) found.add(m[1]);
  return [...found];
}

/** Walk the real runtime import graph from the handler, exactly as Node would. */
export function missingRuntimeFiles(funcDir) {
  const cfg = JSON.parse(fs.readFileSync(path.join(funcDir, ".vc-config.json"), "utf8"));
  const entry = path.join(funcDir, cfg.handler);
  const missing = [];
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!fs.existsSync(file)) {
      missing.push(path.relative(funcDir, file).replace(/\\/g, "/"));
      continue;
    }
    if (!/\.(js|mjs|ts)$/.test(file)) continue;
    for (const spec of relImports(file)) {
      if (!/\.(ts|js|mjs|json)$/.test(spec)) continue; // extensionless/type-only: not a literal runtime file
      const target = path.resolve(path.dirname(file), spec);
      if (!(target + path.sep).startsWith(funcDir + path.sep)) {
        missing.push(`${spec} (escapes bundle from ${path.relative(funcDir, file)})`);
        continue;
      }
      queue.push(target);
    }
  }
  return { missing, visited: seen.size };
}

const outputPresent = fs.existsSync(FUNCTIONS_DIR);
const skip =
  !outputPresent && !REQUIRED
    ? ".vercel/output not found; run `vercel build` first (CI sets VERCEL_PACKAGING_REQUIRED=1)"
    : false;

test("vercel build output exists", { skip }, () => {
  assert.ok(outputPresent, ".vercel/output/functions missing - run `vercel build --prod` before this test");
});

test("exactly the 12 expected function bundles are present", { skip }, () => {
  const found = findFuncDirs(FUNCTIONS_DIR)
    .map((d) => path.relative(FUNCTIONS_DIR, d).replace(/\\/g, "/").replace(/\.func$/, ""))
    .sort();
  assert.deepEqual(found, [...EXPECTED_FUNCTIONS].sort());
});

for (const name of EXPECTED_FUNCTIONS) {
  test(`bundle ${name}: every runtime .ts/.js import resolves on disk`, { skip }, () => {
    const dir = path.join(FUNCTIONS_DIR, `${name}.func`);
    assert.ok(fs.existsSync(dir), `missing bundle ${name}.func`);
    const { missing, visited } = missingRuntimeFiles(dir);
    assert.deepEqual(missing, [], `${name}: ${missing.length} unresolved runtime file(s) (visited ${visited})`);
  });

  test(`bundle ${name}: ships lib/creatorOwnership (assertSafeDatabaseTarget guard)`, { skip }, () => {
    const dir = path.join(FUNCTIONS_DIR, `${name}.func`);
    const { visited } = missingRuntimeFiles(dir);
    assert.ok(visited > 0);
    const guard = path.join(dir, "lib", "creatorOwnership.js");
    const graphReferencesGuard = (function walk(file, seen = new Set()) {
      if (seen.has(file) || !fs.existsSync(file)) return false;
      seen.add(file);
      if (/^creatorOwnership\.(ts|js)$/.test(path.basename(file))) return true;
      if (!/\.(js|mjs|ts)$/.test(file)) return false;
      return relImports(file).some(
        (s) => /\.(ts|js|mjs)$/.test(s) && walk(path.resolve(path.dirname(file), s), seen)
      );
    })(path.join(dir, JSON.parse(fs.readFileSync(path.join(dir, ".vc-config.json"), "utf8")).handler));
    // Every one of the 12 entry points must reach the safety guard; a vacuous pass is a failure.
    assert.ok(graphReferencesGuard, `${name}: import graph never reaches creatorOwnership (guard check would be vacuous)`);
    assert.ok(fs.existsSync(guard), `${name}: lib/creatorOwnership.js absent from bundle`);
  });
}

test("emitted JS has no literal relative .ts specifiers (tsconfig rewriteRelativeImportExtensions)", { skip }, () => {
  const offenders = [];
  (function scan(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) scan(p);
      else if (e.name.endsWith(".js")) {
        for (const spec of relImports(p)) {
          if (/\.m?tsx?$/.test(spec)) offenders.push(`${path.relative(FUNCTIONS_DIR, p)} -> ${spec}`);
        }
      }
    }
  })(FUNCTIONS_DIR);
  assert.deepEqual(offenders, []);
});

test("emitted JS has no extensionless relative specifiers (invalid in Node ESM)", { skip }, () => {
  const offenders = [];
  (function scan(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) scan(p);
      else if (e.name.endsWith(".js")) {
        for (const spec of relImports(p)) {
          // Only flag specifiers that point at a shipped module (ignores code inside template strings, e.g. generated Weaver app code).
          if (!/\.(m?js|cjs|json|node)$/.test(spec) && fs.existsSync(path.resolve(path.dirname(p), spec + ".js"))) offenders.push(`${path.relative(FUNCTIONS_DIR, p)} -> ${spec}`);
        }
      }
    }
  })(FUNCTIONS_DIR);
  assert.deepEqual(offenders, []);
});

for (const name of EXPECTED_FUNCTIONS) {
  test(`bundle ${name}: handler module actually imports under Node ESM (real import smoke)`, { skip }, () => {
    const dir = path.join(FUNCTIONS_DIR, `${name}.func`);
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, ".vc-config.json"), "utf8"));
    const url = pathToFileURL(path.join(dir, cfg.handler)).href;
    const r = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `const m = await import(${JSON.stringify(url)}); if (typeof m.default !== "function") { throw new Error("default export is not a function"); }`],
      { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } }
    );
    assert.equal(r.status, 0, `${name}: import failed\n${(r.stderr || "").split("\n").slice(0, 6).join("\n")}`);
  });
}
test("bundles never contain secrets, env files, tests, or migrations", { skip }, () => {
  const forbidden = /(^|[\\/])(\.env[^\\/]*|.*\.pem|.*\.key|env\.prod|tests?|db|scratch|scripts)([\\/]|$)/i;
  const offenders = [];
  (function scan(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      const rel = path.relative(FUNCTIONS_DIR, p).replace(/\\/g, "/");
      const inBundle = rel.split(".func/")[1] ?? "";
      if (inBundle && forbidden.test(inBundle)) offenders.push(rel);
      if (e.isDirectory()) scan(p);
    }
  })(FUNCTIONS_DIR);
  assert.deepEqual(offenders, []);
});

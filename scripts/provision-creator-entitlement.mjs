#!/usr/bin/env node
/**
 * scripts/provision-creator-entitlement.mjs
 *
 * One-time server-side provisioning tool for the designated Creator account
 * (`creatoroftheyouniverse@itsyouonline.com`).
 *
 * Preconditions:
 *   1. Migration 011 (`db/migrations/011_creator_multi_youniverse_ownership.sql`)
 *      must already be applied to the target Neon database.
 *   2. `creatoroftheyouniverse@itsyouonline.com` must already have completed
 *      email verification through the standard verification flow.
 *   3. `DATABASE_URL` and `CREATOR_PROVISIONING_SECRET` (>= 16 chars) must be set.
 *   4. Cannot execute under Vercel Preview (`VERCEL_ENV === "preview"`) or
 *      from non-production runtimes against Production Neon unless `VERCEL_ENV=production`.
 *
 * Usage:
 *   node scripts/provision-creator-entitlement.mjs --dry-run
 *   node scripts/provision-creator-entitlement.mjs --provisioned-by="founder-cli"
 */

import { neon } from "@neondatabase/serverless";
import {
  DESIGNATED_CREATOR_EMAIL,
  isCreatorRuntimeAllowed,
  provisionCreatorEntitlement,
} from "../lib/creatorOwnership.ts";

function parseArgs(argv) {
  let dryRun = false;
  let provisionedBy = process.env.CREATOR_PROVISIONED_BY || process.env.USER || process.env.USERNAME || "platform-operator";

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg.startsWith("--provisioned-by=")) {
      provisionedBy = arg.slice("--provisioned-by=".length).trim() || provisionedBy;
    }
  }

  return { dryRun, provisionedBy };
}

async function main() {
  const { dryRun, provisionedBy } = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    console.error("[provision-creator] ERROR: DATABASE_URL is required.");
    process.exit(1);
  }

  const runtimeCheck = isCreatorRuntimeAllowed(process.env, databaseUrl);
  if (!runtimeCheck.allowed) {
    console.error(
      `[provision-creator] BLOCKED (${runtimeCheck.reason}): Creator provisioning is disallowed in this environment.`
    );
    process.exit(1);
  }

  const sql = neon(databaseUrl);

  if (dryRun) {
    const identities = await sql`
      SELECT identity_id, username, identity_type, is_live, email_verified_at
      FROM youniverse_identities
      WHERE lower(btrim(email)) = ${DESIGNATED_CREATOR_EMAIL}
      ORDER BY created_at ASC
    `;
    const accounts = await sql`
      SELECT account_id, primary_email, email_verified_at, is_creator, creator_provisioned_at, status
      FROM public.owner_accounts
      WHERE primary_email = ${DESIGNATED_CREATOR_EMAIL}
      LIMIT 1
    `;
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          runtimeEnv: runtimeCheck.runtimeEnv,
          designatedCreatorEmail: DESIGNATED_CREATOR_EMAIL,
          matchingIdentities: identities.map((i) => ({
            identityId: i.identity_id,
            username: i.username,
            identityType: i.identity_type,
            isLive: i.is_live,
            verified: i.email_verified_at !== null,
          })),
          ownerAccount: accounts[0] ?? null,
        },
        null,
        2
      )
    );
    return;
  }

  const provisioningSecret = process.env.CREATOR_PROVISIONING_SECRET?.trim() ?? "";
  const result = await provisionCreatorEntitlement(sql, {
    provisioningSecret,
    provisionedBy,
    env: process.env,
    databaseUrl,
  });

  if (!result.ok) {
    console.error(`[provision-creator] FAILED (${result.error}): ${result.message}`);
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        accountId: result.accountId,
        linkedHandles: result.linkedHandles,
        message: result.message,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[provision-creator] Unexpected error:", err?.message || err);
  process.exit(1);
});

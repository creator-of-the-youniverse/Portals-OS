/**
 * GET /api/youniverse/stars
 *
 * Public Living Youniverse Starfield feed (routed via consolidated
 * `api/youniverse/[handle]/[action].ts` to preserve the Vercel 12-function cap).
 *
 * Strict Privacy Boundary:
 *   - Returns ONLY live verified Youniverses and pending claims within 24 hours.
 *   - Exposes ONLY safe public metadata (`id`, `handle`, `displayName`,
 *     `identityType`, `claimedAt`, `status`, `publishedWidgetCount`,
 *     `collectionPointCount`).
 *   - Never exposes emails, internal identity IDs, or private CRM data.
 */

import { neon } from "@neondatabase/serverless";
import { assertSafeDatabaseTarget } from "../../creatorOwnership.ts";
import { listPublicStars } from "../../starfieldConstellations.ts";

export default async function handler(req: any, res: any, deps: any = {}) {
  const method = String(req?.method ?? "").toUpperCase();
  if (method !== "GET") {
    if (typeof res.setHeader === "function") {
      res.setHeader("Allow", "GET");
    }
    return res.status(405).json({
      success: false,
      error: "method_not_allowed",
    });
  }

  if (typeof res.setHeader === "function") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
  }

  const env = deps?.env ?? process.env;
  const databaseUrl = deps.databaseUrl ?? env.DATABASE_URL;

  if (!databaseUrl && !deps.sql) {
    return res.status(500).json({
      success: false,
      error: "server_misconfiguration",
    });
  }
  if (!deps.sql) {
    assertSafeDatabaseTarget(databaseUrl, env);
  }

  try {
    const sql = deps.sql ?? neon(databaseUrl!);
    const feed = await listPublicStars(sql, { now: deps.now });

    return res.status(200).json({
      success: true,
      stars: feed.stars,
      count: feed.count,
      generatedAt: feed.generatedAt,
    });
  } catch (error) {
    console.error("[YouniverseStars] Starfield feed error:", error);
    return res.status(500).json({
      success: false,
      error: "starfield_unavailable",
    });
  }
}

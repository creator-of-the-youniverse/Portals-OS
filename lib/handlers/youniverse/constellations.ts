/**
 * GET / PUT /api/youniverse/constellations
 *
 * Authenticated owner constellation & starfield coordinates persistence
 * (routed via consolidated `api/youniverse/[handle]/[action].ts` to preserve
 * the Vercel 12-function Hobby cap).
 *
 * Security Invariants:
 *   - Enforces `enforceAntiCsrf` on PUT mutations whenever Origin is present or
 *     Bearer auth is absent.
 *   - Enforces `authenticateRequest` on both GET and PUT (fails closed 401/403).
 *   - Enforces tenant origin handle ownership when Origin is a *.itsyouonline.com
 *     tenant subdomain.
 *   - Keyed strictly to the authenticated human's canonical `ownerIdentityId`.
 */

import { neon } from "@neondatabase/serverless";
import {
  assertSafeDatabaseTarget,
  enforceAntiCsrf,
  extractTenantOriginHandle,
  isUndefinedTableError,
} from "../../creatorOwnership.ts";
import { authenticateRequest } from "../../serverlessAuth.ts";
import {
  getUserConstellations,
  resolveOwnerConstellationContext,
  sanitizeConstellationsBody,
  upsertUserConstellations,
} from "../../starfieldConstellations.ts";

export default async function handler(req: any, res: any, deps: any = {}) {
  const method = String(req?.method ?? "").toUpperCase();
  if (method !== "GET" && method !== "PUT") {
    if (typeof res.setHeader === "function") {
      res.setHeader("Allow", "GET, PUT");
    }
    return res.status(405).json({
      success: false,
      error: "method_not_allowed",
    });
  }

  if (typeof res.setHeader === "function") {
    res.setHeader("Cache-Control", "no-store");
  }

  const env = deps?.env ?? process.env;

  if (method === "PUT") {
    const hasOriginHeader = Boolean(req?.headers?.origin ?? req?.headers?.Origin);
    const hasCookieHeader = Boolean(req?.headers?.cookie ?? req?.headers?.Cookie);
    const rawAuthHeader = req?.headers?.authorization ?? req?.headers?.Authorization;
    const hasBearerAuth =
      typeof rawAuthHeader === "string" &&
      rawAuthHeader.startsWith("Bearer ") &&
      rawAuthHeader.slice(7).trim().length > 0;

    if (hasOriginHeader || !hasBearerAuth || hasCookieHeader) {
      const normalizedHeaders =
        !req?.headers?.origin && req?.headers?.Origin
          ? { ...req.headers, origin: req.headers.Origin }
          : req?.headers;
      const csrfReq =
        normalizedHeaders === req?.headers ? req : { ...req, headers: normalizedHeaders };
      const csrf = enforceAntiCsrf(csrfReq, env, {
        allowSameOriginTenantSubdomain: true,
      });
      if (csrf.blocked) {
        return res.status(403).json({
          success: false,
          error: "csrf_rejected",
          message: csrf.reason,
        });
      }
    }
  }

  const auth = deps.authenticateRequest
    ? await deps.authenticateRequest(req)
    : await authenticateRequest(req, {
        sql: deps.sql,
        databaseUrl: deps.databaseUrl,
        jwtSecret: deps.jwtSecret,
        prisma: deps.prisma,
        env,
      });

  if (!auth.ok) {
    const errAuth = auth as { status: number; error: string; message: string };
    return res.status(errAuth.status).json({
      success: false,
      error: errAuth.error,
      message: errAuth.message,
    });
  }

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
    const context = await resolveOwnerConstellationContext(sql, auth.user);

    const originTenantHandle = extractTenantOriginHandle(req);
    if (originTenantHandle && !context.ownedHandles.includes(originTenantHandle)) {
      return res.status(403).json({
        success: false,
        error: "csrf_rejected",
        message: "Origin tenant handle is not owned by the authenticated user.",
      });
    }

    if (method === "GET") {
      const state = await getUserConstellations(sql, context.ownerIdentityId);
      return res.status(200).json({
        success: true,
        constellations: state.constellations,
        starOverrides: state.starOverrides,
        collections: state.collections,
        ownedHandles: context.ownedHandles,
        homeverseHandle: context.homeverseHandle,
        updatedAt: state.updatedAt,
      });
    }

    const sanitized = sanitizeConstellationsBody(req?.body);
    if (!sanitized.ok) {
      const errRes = sanitized as {
        ok: false;
        status: 400 | 413;
        error: string;
        message: string;
      };
      return res.status(errRes.status).json({
        success: false,
        error: errRes.error,
        message: errRes.message,
      });
    }

    const payloadToSave =
      req?.body?.collections === undefined
        ? {
            ...sanitized.data,
            collections: (await getUserConstellations(sql, context.ownerIdentityId)).collections,
          }
        : sanitized.data;

    const saved = await upsertUserConstellations(sql, context.ownerIdentityId, payloadToSave);
    return res.status(200).json({
      success: true,
      constellations: saved.constellations,
      starOverrides: saved.starOverrides,
      collections: saved.collections,
      ownedHandles: context.ownedHandles,
      homeverseHandle: context.homeverseHandle,
      updatedAt: saved.updatedAt,
    });
  } catch (error: any) {
    if (isUndefinedTableError(error)) {
      return res.status(503).json({
        success: false,
        error: "constellations_storage_unavailable",
        message: "Constellation storage schema is not yet available.",
      });
    }
    console.error("[YouniverseConstellations] Handler error:", error);
    return res.status(500).json({
      success: false,
      error: "constellations_unavailable",
    });
  }
}

/**
 * /api/youniverse/[handle]/[action]
 *
 * Consolidated Youniverse Handle Dispatcher (consolidates 4 routes into 1 Vercel Function):
 *   - GET       /api/youniverse/:handle/context
 *   - GET/POST  /api/youniverse/:handle/public
 *   - GET       /api/youniverse/stars          (via _starfield rewrite)
 *   - GET/PUT   /api/youniverse/constellations (via _starfield rewrite)
 */

import contextHandler from "../../../lib/handlers/youniverse/context.ts";
import publicHandler from "../../../lib/handlers/youniverse/public.ts";
import starsHandler from "../../../lib/handlers/youniverse/stars.ts";
import constellationsHandler from "../../../lib/handlers/youniverse/constellations.ts";

const YOUNIVERSE_ACTION_MAP: Record<string, (req: any, res: any, deps?: any) => Promise<any>> = {
  context: contextHandler,
  public: publicHandler,
  stars: starsHandler,
  constellations: constellationsHandler,
};

export function resolveYouniverseParams(req: any): { handle: string; action: string } {
  const rawHandleParam = req?.params?.handle ?? req?.query?.handle;
  const rawActionParam = req?.params?.action ?? req?.query?.action;

  let handle = Array.isArray(rawHandleParam)
    ? String(rawHandleParam[0] ?? "")
    : typeof rawHandleParam === "string"
      ? rawHandleParam
      : "";
  let action = Array.isArray(rawActionParam)
    ? String(rawActionParam[0] ?? "")
    : typeof rawActionParam === "string"
      ? rawActionParam
      : "";

  handle = handle.trim();
  action = action.trim();
  if (handle === "[handle]") handle = "";
  if (action === "[action]") action = "";

  if ((!handle || !action) && typeof req?.url === "string") {
    const pathname = req.url.split("?")[0].replace(/^\/+|\/+$/g, "");
    const starfieldMatch = pathname.match(/^api\/youniverse\/(stars|constellations)$/i);
    if (starfieldMatch) {
      if (!handle) handle = "_starfield";
      if (!action) action = starfieldMatch[1];
    } else {
      const match = pathname.match(/^api\/youniverse\/([^/]+)\/([^/]+)$/i);
      if (match) {
        if (!handle) handle = match[1];
        if (!action) action = match[2];
      }
    }
  }

  if (handle && req && typeof req === "object") {
    if (!req.query || typeof req.query !== "object") {
      req.query = {};
    }
    if (!req.query.handle) {
      req.query.handle = handle;
    }
  }

  return {
    handle,
    action: action.replace(/\.ts$/i, "").toLowerCase(),
  };
}

export default async function handler(req: any, res: any, deps: any = {}) {
  const { handle, action } = resolveYouniverseParams(req);
  if ((action === "stars" || action === "constellations") && handle && handle !== "_starfield") {
    return res.status(404).json({
      success: false,
      error: "not_found",
    });
  }

  const targetHandler = YOUNIVERSE_ACTION_MAP[action];

  if (!targetHandler) {
    return res.status(404).json({
      success: false,
      error: "not_found",
    });
  }

  return targetHandler(req, res, deps);
}

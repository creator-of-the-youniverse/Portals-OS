/**
 * lib/starfieldConstellations.ts
 *
 * Public Starfield Feed & Owner Constellation persistence helpers.
 *
 * Security & Privacy Invariants:
 *  - Public starfield serialization exposes ONLY the explicit 8-field allowlist:
 *    `id`, `handle`, `displayName`, `identityType`, `claimedAt`, `status`,
 *    `publishedWidgetCount`, `collectionPointCount`.
 *  - Public `id` is deterministic (`star_<handle>`), never exposing internal `identity_id`.
 *  - Emails, private CRM metrics (`collection_point_submissions`), `plan`, and
 *    unpublished/draft widgets are NEVER selected or exposed publicly.
 *  - Pending claims (`email_verified_at IS NULL`) remain visible for 24 hours
 *    (`PENDING_STAR_TTL_MS`) with zero widget/collection counts, then expire.
 *  - Constellation layouts and star overrides are keyed strictly to the
 *    authenticated human principal (`owner_identity_id`).
 */

import { isUndefinedTableError, listOwnedYouniversesForIdentity } from "./creatorOwnership.ts";
import { isIdentityEmailVerified } from "./handlers/youniverse/public.ts";
import type { AuthenticatedUser } from "./serverlessAuth.ts";

export const PENDING_STAR_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_CONSTELLATION_PAYLOAD_BYTES = 131_072; // 128 KB

const MAX_CONSTELLATIONS = 100;
const MAX_STAR_HANDLES_PER_CONSTELLATION = 200;
const MAX_LINES_PER_CONSTELLATION = 500;
const MAX_STAR_OVERRIDES = 500;
const MAX_COLLECTIONS = 50;
const MAX_COORD_ABS = 100_000;
const STORAGE_META_KEY = "__meta";

const RESERVED_STAR_HANDLES = new Set(["www", "welcome", "claim", "api", "_starfield"]);
const VALID_HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$/;
const VALID_CONSTELLATION_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const ALLOWED_LAYOUTS = new Set<ConstellationLayoutMode>(["freeform", "circular", "spiral", "grid"]);
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const textEncoder = new TextEncoder();

function isUndefinedColumnError(err: any): boolean {
  return (
    err?.code === "42703" ||
    /column .* does not exist/i.test(String(err?.message ?? ""))
  );
}

export type PublicStarStatus = "verified" | "pending";

export interface PurchasedYouniverseSummary {
  handle: string;
  displayName: string;
  isHomeverse: boolean;
  publishedWidgetCount: number;
}

export interface PublicStarDTO {
  id: string;
  handle: string;
  displayName: string;
  identityType: "person" | "agent";
  claimedAt: string;
  status: PublicStarStatus;
  publishedWidgetCount: number;
  collectionPointCount: number;
  /** All Youniverses owned by this Homeverse's human (Homeverse + additional purchased Youniverses). */
  purchasedYouniverses?: PurchasedYouniverseSummary[];
  /** Public Founding tier badge if this Homeverse holds an active Founding Membership. */
  foundingTier?: string | null;
}

export interface StarWidgetCounts {
  publishedWidgetCount: number;
  collectionPointCount: number;
}

export type ConstellationLayoutMode = "freeform" | "circular" | "spiral" | "grid";
export type ConstellationVisibility = "private";

export interface ConstellationCollectionRecord {
  id: string;
  name: string;
  description?: string;
  color?: string;
  icon?: string;
}

export interface ConstellationRecord {
  id: string;
  name?: string;
  description?: string;
  color?: string;
  icon?: string;
  visibility?: ConstellationVisibility;
  collectionId?: string;
  layout?: ConstellationLayoutMode;
  starHandles: string[];
  anchorX: number;
  anchorY: number;
  lines: [string, string][];
}

export interface StarOverrideRecord {
  x: number;
  y: number;
  constellationId?: string;
  label?: string;
  note?: string;
  accentColor?: string;
}

export interface UserConstellationsPayload {
  constellations: ConstellationRecord[];
  starOverrides: Record<string, StarOverrideRecord>;
  collections?: ConstellationCollectionRecord[];
}

export interface UserConstellationsState extends UserConstellationsPayload {
  collections: ConstellationCollectionRecord[];
  updatedAt: string | null;
}

export type SanitizeConstellationsResult =
  | { ok: true; data: UserConstellationsPayload }
  | { ok: false; status: 400 | 413; error: string; message: string };

export interface OwnerConstellationContext {
  ownerIdentityId: string;
  ownedHandles: string[];
  homeverseHandle: string | null;
}

function normalizeHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/^@+/, "");
  if (!cleaned || !VALID_HANDLE_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function isFiniteCoord(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && Math.abs(val) <= MAX_COORD_ABS;
}

function parseTimestampMs(raw: unknown): number | null {
  if (raw == null) return null;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed || /^\d+$/.test(trimmed)) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function buildPublicStarDTO(
  row: Record<string, any>,
  counts: Partial<StarWidgetCounts> | undefined,
  nowMs: number = Date.now()
): PublicStarDTO | null {
  if (!row || row.is_live !== true) {
    return null;
  }

  const handle = normalizeHandle(row.username);
  if (!handle || RESERVED_STAR_HANDLES.has(handle)) {
    return null;
  }

  const createdMs = parseTimestampMs(row.created_at);
  if (createdMs === null) {
    return null;
  }

  const verified = isIdentityEmailVerified(row.email_verified_at);
  if (!verified && nowMs - createdMs > PENDING_STAR_TTL_MS) {
    return null;
  }

  const rawDisplay =
    typeof row.display_name === "string"
      ? row.display_name.replace(CONTROL_CHAR_REGEX, "").trim().slice(0, 80)
      : "";

  const publishedWidgetCount = verified
    ? Math.max(0, Math.trunc(Number(counts?.publishedWidgetCount ?? 0) || 0))
    : 0;
  const collectionPointCount = verified
    ? Math.max(0, Math.trunc(Number(counts?.collectionPointCount ?? 0) || 0))
    : 0;

  return {
    id: `star_${handle}`,
    handle,
    displayName: rawDisplay || handle,
    identityType: row.identity_type === "agent" ? "agent" : "person",
    claimedAt: new Date(createdMs).toISOString(),
    status: verified ? "verified" : "pending",
    publishedWidgetCount,
    collectionPointCount,
  };
}

export async function listPublicStars(
  sql: any,
  options: { now?: Date } = {}
): Promise<{ stars: PublicStarDTO[]; count: number; generatedAt: string }> {
  const nowDate =
    options.now instanceof Date && Number.isFinite(options.now.getTime())
      ? options.now
      : new Date();
  const nowMs = nowDate.getTime();
  const pendingCutoffIso = new Date(nowMs - PENDING_STAR_TTL_MS).toISOString();

  const identityRows = await sql`
    SELECT identity_id, username, display_name, identity_type, is_live, email_verified_at, created_at
    FROM youniverse_identities
    WHERE is_live = TRUE
      AND (email_verified_at IS NOT NULL OR created_at >= ${pendingCutoffIso})
    ORDER BY created_at ASC
  `;

  const countsByIdentityId = new Map<string, StarWidgetCounts>();

  try {
    const widgetCountRows = await sql`
      SELECT
        "youniverseId" AS identity_id,
        COUNT(*) FILTER (
          WHERE content->>'type' = 'REACT_WIDGET'
            AND LOWER(COALESCE(content->>'publicationStatus', 'draft')) = 'published'
            AND LENGTH(TRIM(COALESCE(content->>'code', ''))) > 0
        )::int AS published_widget_count,
        COUNT(*) FILTER (
          WHERE content->>'type' = 'REACT_WIDGET'
            AND LOWER(COALESCE(content->>'publicationStatus', 'draft')) = 'published'
            AND LENGTH(TRIM(COALESCE(content->>'code', ''))) > 0
            AND COALESCE((content->'sandboxConfig'->'activeChips'->>'collectionPoint')::boolean, FALSE) = TRUE
        )::int AS collection_point_count
      FROM "NotNote"
      WHERE status = 'APPROVED'
      GROUP BY "youniverseId"
    `;

    if (Array.isArray(widgetCountRows)) {
      for (const row of widgetCountRows) {
        const id = row?.identity_id ? String(row.identity_id) : "";
        if (!id) continue;
        countsByIdentityId.set(id, {
          publishedWidgetCount: Math.max(0, Math.trunc(Number(row.published_widget_count ?? 0) || 0)),
          collectionPointCount: Math.max(0, Math.trunc(Number(row.collection_point_count ?? 0) || 0)),
        });
      }
    }
  } catch (err: any) {
    if (!isUndefinedTableError(err)) {
      throw err;
    }
  }

  // Optional Homeverse grouping & Founding badge enrichment (fail-soft if tables absent in mocks/legacy DBs)
  const associationsByIdentityId = new Map<
    string,
    { humanId: string; isHomeverse: boolean }
  >();
  try {
    const assocRows = await sql`
      SELECT human_id, identity_id, is_homeverse
      FROM human_youniverse_associations
      WHERE role = 'owner'
        AND revoked_at IS NULL
        AND verification_status IN ('verified', 'pending')
      ORDER BY is_homeverse DESC, created_at ASC
    `;
    if (Array.isArray(assocRows)) {
      for (const aRow of assocRows) {
        const iid = aRow?.identity_id ? String(aRow.identity_id) : "";
        const hid = aRow?.human_id ? String(aRow.human_id) : "";
        if (!iid || !hid) continue;
        associationsByIdentityId.set(iid, {
          humanId: hid,
          isHomeverse: aRow?.is_homeverse === true,
        });
      }
    }
  } catch (err: any) {
    if (!isUndefinedTableError(err) && !isUndefinedColumnError(err)) {
      throw err;
    }
  }

  const foundingTierByIdentityId = new Map<string, string>();
  try {
    const foundingRows = await sql`
      SELECT identity_id, founding_tier
      FROM public.founding_angel_memberships
      WHERE status = 'active'
    `;
    if (Array.isArray(foundingRows)) {
      for (const fRow of foundingRows) {
        const iid = fRow?.identity_id ? String(fRow.identity_id) : "";
        if (!iid) continue;
        const rawTier = String(fRow?.founding_tier ?? "founding_angel");
        const label =
          rawTier === "founding_cherubim"
            ? "Founding Cherubim"
            : rawTier === "founding_archangel"
              ? "Founding Archangel"
              : "Founding Angel";
        foundingTierByIdentityId.set(iid, label);
      }
    }
  } catch (err: any) {
    if (!isUndefinedTableError(err) && !isUndefinedColumnError(err)) {
      throw err;
    }
  }

  // Build candidate DTOs keyed by identity_id so each human's Homeverse becomes 1 star
  // carrying their full Younique Portfolio in purchasedYouniverses.
  interface CandidateEntry {
    identityId: string;
    dto: PublicStarDTO;
    humanId: string | null;
    isHomeverse: boolean;
  }

  const candidates: CandidateEntry[] = [];
  if (Array.isArray(identityRows)) {
    for (const row of identityRows) {
      const id = row?.identity_id ? String(row.identity_id) : "";
      const dto = buildPublicStarDTO(row, id ? countsByIdentityId.get(id) : undefined, nowMs);
      if (!dto) continue;
      const assoc = id ? associationsByIdentityId.get(id) : undefined;
      candidates.push({
        identityId: id,
        dto,
        humanId: assoc?.humanId ?? null,
        isHomeverse: assoc?.isHomeverse ?? true,
      });
    }
  }

  const byHumanId = new Map<string, CandidateEntry[]>();
  const ungrouped: CandidateEntry[] = [];
  for (const entry of candidates) {
    if (entry.humanId) {
      const list = byHumanId.get(entry.humanId) ?? [];
      list.push(entry);
      byHumanId.set(entry.humanId, list);
    } else {
      ungrouped.push(entry);
    }
  }

  const stars: PublicStarDTO[] = [];
  const finalizeGroup = (group: CandidateEntry[]) => {
    const primary = group.find((e) => e.isHomeverse) ?? group[0];
    if (!primary) return;
    const ordered = [primary, ...group.filter((e) => e !== primary)];
    const purchasedYouniverses: PurchasedYouniverseSummary[] = ordered.map((e) => ({
      handle: e.dto.handle,
      displayName: e.dto.displayName,
      isHomeverse: e === primary,
      publishedWidgetCount: e.dto.publishedWidgetCount,
    }));
    const totalWidgets = ordered.reduce((acc, e) => acc + e.dto.publishedWidgetCount, 0);
    const totalCollectionPoints = ordered.reduce((acc, e) => acc + e.dto.collectionPointCount, 0);
    const foundingTier =
      ordered
        .map((e) => foundingTierByIdentityId.get(e.identityId))
        .find((t) => Boolean(t)) ?? null;

    stars.push({
      ...primary.dto,
      publishedWidgetCount: totalWidgets,
      collectionPointCount: totalCollectionPoints,
      purchasedYouniverses,
      foundingTier,
    });
  };

  for (const group of byHumanId.values()) {
    finalizeGroup(group);
  }
  for (const single of ungrouped) {
    finalizeGroup([single]);
  }

  return {
    stars,
    count: stars.length,
    generatedAt: nowDate.toISOString(),
  };
}

function sanitizeOptionalText(
  raw: unknown,
  maxLen: number,
  fieldLabel: string,
  errorCode: string
): { ok: true; value?: string } | { ok: false; status: 400; error: string; message: string } {
  if (raw === undefined || raw === null) return { ok: true };
  if (typeof raw !== "string") {
    return { ok: false, status: 400, error: errorCode, message: `${fieldLabel} must be a string.` };
  }
  const trimmed = raw.replace(CONTROL_CHAR_REGEX, "").trim().slice(0, maxLen);
  return trimmed ? { ok: true, value: trimmed } : { ok: true };
}

function sanitizeOptionalHexColor(
  raw: unknown,
  fieldLabel: string
): { ok: true; value?: string } | { ok: false; status: 400; error: string; message: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true };
  if (typeof raw !== "string" || !HEX_COLOR_RE.test(raw.trim())) {
    return {
      ok: false,
      status: 400,
      error: "invalid_color",
      message: `${fieldLabel} must be a 6-digit hex color (#rrggbb).`,
    };
  }
  return { ok: true, value: raw.trim().toLowerCase() };
}

function sanitizeCollectionsArray(
  rawCollections: unknown
):
  | { ok: true; collections: ConstellationCollectionRecord[] }
  | { ok: false; status: 400; error: string; message: string } {
  if (!Array.isArray(rawCollections)) {
    return { ok: false, status: 400, error: "invalid_collections", message: "collections must be an array." };
  }
  if (rawCollections.length > MAX_COLLECTIONS) {
    return {
      ok: false,
      status: 400,
      error: "too_many_collections",
      message: `At most ${MAX_COLLECTIONS} collections are permitted.`,
    };
  }

  const out: ConstellationCollectionRecord[] = [];
  const seenIds = new Set<string>();

  for (let idx = 0; idx < rawCollections.length; idx++) {
    const item = rawCollections[idx];
    if (!isPlainObject(item)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_collection",
        message: `collections[${idx}] must be an object.`,
      };
    }

    const rawId = typeof item.id === "string" ? item.id.trim() : "";
    if (!rawId || !VALID_CONSTELLATION_ID_RE.test(rawId)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_collection_id",
        message: `collections[${idx}].id must be 1-80 alphanumeric, dash, or underscore characters.`,
      };
    }
    if (seenIds.has(rawId)) {
      return {
        ok: false,
        status: 400,
        error: "duplicate_collection_id",
        message: `Duplicate collection id '${rawId}'.`,
      };
    }
    seenIds.add(rawId);

    const nameRes = sanitizeOptionalText(item.name, 80, `collections[${idx}].name`, "invalid_collection_name");
    if (!nameRes.ok) return nameRes;
    if (!nameRes.value) {
      return {
        ok: false,
        status: 400,
        error: "invalid_collection_name",
        message: `collections[${idx}].name must be a non-empty string.`,
      };
    }

    const descRes = sanitizeOptionalText(
      item.description,
      280,
      `collections[${idx}].description`,
      "invalid_collection_description"
    );
    if (!descRes.ok) return descRes;

    const colorRes = sanitizeOptionalHexColor(item.color, `collections[${idx}].color`);
    if (!colorRes.ok) return colorRes;

    const iconRes = sanitizeOptionalText(item.icon, 24, `collections[${idx}].icon`, "invalid_collection_icon");
    if (!iconRes.ok) return iconRes;

    out.push({
      id: rawId,
      name: nameRes.value,
      ...(descRes.value ? { description: descRes.value } : {}),
      ...(colorRes.value ? { color: colorRes.value } : {}),
      ...(iconRes.value ? { icon: iconRes.value } : {}),
    });
  }

  return { ok: true, collections: out };
}

export function sanitizeConstellationsBody(body: unknown): SanitizeConstellationsResult {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      error: "bad_request",
      message: "Request body must be a JSON object.",
    };
  }

  let rawBytes = 0;
  try {
    rawBytes = textEncoder.encode(JSON.stringify(body)).byteLength;
  } catch {
    return {
      ok: false,
      status: 400,
      error: "bad_request",
      message: "Request body is not JSON-serializable.",
    };
  }

  if (rawBytes > MAX_CONSTELLATION_PAYLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "payload_too_large",
      message: `Constellation payload exceeds ${MAX_CONSTELLATION_PAYLOAD_BYTES} byte limit.`,
    };
  }

  if (
    body.constellations === undefined &&
    body.starOverrides === undefined &&
    body.collections === undefined
  ) {
    return {
      ok: false,
      status: 400,
      error: "bad_request",
      message: "Request body must include constellations, starOverrides, or collections.",
    };
  }

  const sanitizedConstellations: ConstellationRecord[] = [];
  if (body.constellations !== undefined) {
    if (!Array.isArray(body.constellations)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_constellations",
        message: "constellations must be an array.",
      };
    }
    if (body.constellations.length > MAX_CONSTELLATIONS) {
      return {
        ok: false,
        status: 400,
        error: "too_many_constellations",
        message: `At most ${MAX_CONSTELLATIONS} constellations are permitted.`,
      };
    }

    const seenIds = new Set<string>();
    for (let idx = 0; idx < body.constellations.length; idx++) {
      const item = body.constellations[idx];
      if (!isPlainObject(item)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_constellation",
          message: `constellations[${idx}] must be an object.`,
        };
      }

      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      if (!rawId || !VALID_CONSTELLATION_ID_RE.test(rawId)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_constellation_id",
          message: `constellations[${idx}].id must be 1-80 alphanumeric, dash, or underscore characters.`,
        };
      }
      if (seenIds.has(rawId)) {
        return {
          ok: false,
          status: 400,
          error: "duplicate_constellation_id",
          message: `Duplicate constellation id '${rawId}'.`,
        };
      }
      seenIds.add(rawId);

      let cleanedName: string | undefined;
      if (item.name !== undefined && item.name !== null) {
        if (typeof item.name !== "string") {
          return {
            ok: false,
            status: 400,
            error: "invalid_constellation_name",
            message: `constellations[${idx}].name must be a string.`,
          };
        }
        const trimmed = item.name.replace(CONTROL_CHAR_REGEX, "").trim().slice(0, 80);
        if (trimmed) {
          cleanedName = trimmed;
        }
      }

      if (!Array.isArray(item.starHandles)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_star_handles",
          message: `constellations[${idx}].starHandles must be an array.`,
        };
      }
      if (item.starHandles.length > MAX_STAR_HANDLES_PER_CONSTELLATION) {
        return {
          ok: false,
          status: 400,
          error: "invalid_star_handles",
          message: `constellations[${idx}].starHandles exceeds ${MAX_STAR_HANDLES_PER_CONSTELLATION} items.`,
        };
      }

      const starHandles: string[] = [];
      const seenHandles = new Set<string>();
      for (const rawHandle of item.starHandles) {
        const normalized = normalizeHandle(rawHandle);
        if (!normalized) {
          return {
            ok: false,
            status: 400,
            error: "invalid_star_handle",
            message: `constellations[${idx}].starHandles contains an invalid handle.`,
          };
        }
        if (!seenHandles.has(normalized)) {
          seenHandles.add(normalized);
          starHandles.push(normalized);
        }
      }

      if (!isFiniteCoord(item.anchorX) || !isFiniteCoord(item.anchorY)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_coordinates",
          message: `constellations[${idx}] anchorX and anchorY must be finite numbers within [-${MAX_COORD_ABS}, ${MAX_COORD_ABS}].`,
        };
      }

      if (!Array.isArray(item.lines)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_lines",
          message: `constellations[${idx}].lines must be an array.`,
        };
      }
      if (item.lines.length > MAX_LINES_PER_CONSTELLATION) {
        return {
          ok: false,
          status: 400,
          error: "invalid_lines",
          message: `constellations[${idx}].lines exceeds ${MAX_LINES_PER_CONSTELLATION} edges.`,
        };
      }

      const lines: [string, string][] = [];
      for (const edge of item.lines) {
        if (!Array.isArray(edge) || edge.length !== 2) {
          return {
            ok: false,
            status: 400,
            error: "invalid_line_edge",
            message: `constellations[${idx}].lines entries must be [handleA, handleB] tuples.`,
          };
        }
        const a = normalizeHandle(edge[0]);
        const b = normalizeHandle(edge[1]);
        if (!a || !b) {
          return {
            ok: false,
            status: 400,
            error: "invalid_line_edge",
            message: `constellations[${idx}].lines contains an invalid handle.`,
          };
        }
        lines.push([a, b]);
      }

      const descRes = sanitizeOptionalText(
        item.description,
        280,
        `constellations[${idx}].description`,
        "invalid_constellation_description"
      );
      if (!descRes.ok) return descRes;

      const colorRes = sanitizeOptionalHexColor(item.color, `constellations[${idx}].color`);
      if (!colorRes.ok) return colorRes;

      const iconRes = sanitizeOptionalText(
        item.icon,
        24,
        `constellations[${idx}].icon`,
        "invalid_constellation_icon"
      );
      if (!iconRes.ok) return iconRes;

      let visibility: ConstellationVisibility | undefined;
      if (item.visibility !== undefined && item.visibility !== null) {
        if (item.visibility !== "private") {
          return {
            ok: false,
            status: 400,
            error: "invalid_visibility",
            message: `constellations[${idx}].visibility must be 'private'.`,
          };
        }
        visibility = "private";
      }

      let collectionId: string | undefined;
      if (item.collectionId !== undefined && item.collectionId !== null) {
        if (typeof item.collectionId !== "string") {
          return {
            ok: false,
            status: 400,
            error: "invalid_collection_id",
            message: `constellations[${idx}].collectionId must be a string.`,
          };
        }
        const trimmedCollectionId = item.collectionId.trim();
        if (trimmedCollectionId.length > 0) {
          if (!VALID_CONSTELLATION_ID_RE.test(trimmedCollectionId)) {
            return {
              ok: false,
              status: 400,
              error: "invalid_collection_id",
              message: `constellations[${idx}].collectionId is invalid.`,
            };
          }
          collectionId = trimmedCollectionId;
        }
      }

      let layout: ConstellationLayoutMode | undefined;
      if (item.layout !== undefined && item.layout !== null) {
        if (typeof item.layout !== "string" || !ALLOWED_LAYOUTS.has(item.layout as ConstellationLayoutMode)) {
          return {
            ok: false,
            status: 400,
            error: "invalid_layout",
            message: `constellations[${idx}].layout must be freeform, circular, spiral, or grid.`,
          };
        }
        layout = item.layout as ConstellationLayoutMode;
      }

      const record: ConstellationRecord = {
        id: rawId,
        ...(cleanedName ? { name: cleanedName } : {}),
        ...(descRes.value ? { description: descRes.value } : {}),
        ...(colorRes.value ? { color: colorRes.value } : {}),
        ...(iconRes.value ? { icon: iconRes.value } : {}),
        ...(visibility ? { visibility } : {}),
        ...(collectionId ? { collectionId } : {}),
        ...(layout ? { layout } : {}),
        starHandles,
        anchorX: item.anchorX,
        anchorY: item.anchorY,
        lines,
      };
      sanitizedConstellations.push(record);
    }
  }

  const sanitizedOverrides: Record<string, StarOverrideRecord> = {};
  if (body.starOverrides !== undefined) {
    if (!isPlainObject(body.starOverrides)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_star_overrides",
        message: "starOverrides must be a plain object.",
      };
    }

    const entries = Object.entries(body.starOverrides);
    if (entries.length > MAX_STAR_OVERRIDES) {
      return {
        ok: false,
        status: 400,
        error: "too_many_star_overrides",
        message: `At most ${MAX_STAR_OVERRIDES} starOverrides entries are permitted.`,
      };
    }

    for (const [rawKey, rawValue] of entries) {
      if (rawKey === STORAGE_META_KEY) {
        return {
          ok: false,
          status: 400,
          error: "invalid_star_handle",
          message: `starOverrides key '${rawKey}' is reserved.`,
        };
      }
      const handle = normalizeHandle(rawKey);
      if (!handle) {
        return {
          ok: false,
          status: 400,
          error: "invalid_star_handle",
          message: `starOverrides key '${rawKey}' is not a valid handle.`,
        };
      }
      if (!isPlainObject(rawValue)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_star_override",
          message: `starOverrides['${handle}'] must be an object.`,
        };
      }
      if (!isFiniteCoord(rawValue.x) || !isFiniteCoord(rawValue.y)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_coordinates",
          message: `starOverrides['${handle}'] x and y must be finite numbers within [-${MAX_COORD_ABS}, ${MAX_COORD_ABS}].`,
        };
      }

      let constellationId: string | undefined;
      if (rawValue.constellationId !== undefined && rawValue.constellationId !== null) {
        if (typeof rawValue.constellationId !== "string") {
          return {
            ok: false,
            status: 400,
            error: "invalid_constellation_id",
            message: `starOverrides['${handle}'].constellationId must be a string.`,
          };
        }
        const trimmedCid = rawValue.constellationId.trim();
        if (trimmedCid.length > 0) {
          if (!VALID_CONSTELLATION_ID_RE.test(trimmedCid)) {
            return {
              ok: false,
              status: 400,
              error: "invalid_constellation_id",
              message: `starOverrides['${handle}'].constellationId is invalid.`,
            };
          }
          constellationId = trimmedCid;
        }
      }

      const labelRes = sanitizeOptionalText(rawValue.label, 60, `starOverrides['${handle}'].label`, "invalid_star_label");
      if (!labelRes.ok) return labelRes;

      const noteRes = sanitizeOptionalText(rawValue.note, 240, `starOverrides['${handle}'].note`, "invalid_star_note");
      if (!noteRes.ok) return noteRes;

      const accentColorRes = sanitizeOptionalHexColor(rawValue.accentColor, `starOverrides['${handle}'].accentColor`);
      if (!accentColorRes.ok) return accentColorRes;

      sanitizedOverrides[handle] = {
        x: rawValue.x,
        y: rawValue.y,
        ...(constellationId ? { constellationId } : {}),
        ...(labelRes.value ? { label: labelRes.value } : {}),
        ...(noteRes.value ? { note: noteRes.value } : {}),
        ...(accentColorRes.value ? { accentColor: accentColorRes.value } : {}),
      };
    }
  }

  let sanitizedCollections: ConstellationCollectionRecord[] = [];
  if (body.collections !== undefined) {
    const colRes = sanitizeCollectionsArray(body.collections);
    if (!colRes.ok) return colRes;
    sanitizedCollections = colRes.collections;
  }

  return {
    ok: true,
    data: {
      constellations: sanitizedConstellations,
      starOverrides: sanitizedOverrides,
      collections: sanitizedCollections,
    },
  };
}

export async function resolveOwnerConstellationContext(
  sql: any,
  authUser: Pick<AuthenticatedUser, "userId" | "humanId" | "handle">
): Promise<OwnerConstellationContext> {
  let resolvedHumanId =
    typeof authUser.humanId === "string" && authUser.humanId.trim().length > 0
      ? authUser.humanId.trim()
      : null;

  if (!resolvedHumanId && authUser.userId) {
    try {
      const assocRows = await sql`
        SELECT human_id
        FROM human_youniverse_associations
        WHERE identity_id = ${String(authUser.userId)}
          AND role = 'owner'
          AND verification_status = 'verified'
          AND revoked_at IS NULL
        LIMIT 1
      `;
      if (Array.isArray(assocRows) && assocRows.length > 0 && assocRows[0]?.human_id) {
        resolvedHumanId = String(assocRows[0].human_id).trim() || null;
      }
    } catch (err: any) {
      if (!isUndefinedTableError(err)) {
        throw err;
      }
    }
  }

  const ownerIdentityId = resolvedHumanId || String(authUser.userId);
  const ownedHandleSet = new Set<string>();
  let homeverseHandle: string | null = null;

  if (resolvedHumanId) {
    try {
      const humanOwnedRows = await sql`
        SELECT yi.identity_id, yi.username, hya.is_homeverse
        FROM human_youniverse_associations hya
        JOIN youniverse_identities yi ON yi.identity_id = hya.identity_id
        WHERE hya.human_id = ${resolvedHumanId}
          AND hya.role = 'owner'
          AND hya.verification_status = 'verified'
          AND hya.revoked_at IS NULL
          AND yi.is_live = TRUE
        ORDER BY hya.is_homeverse DESC, hya.created_at ASC
      `;

      if (Array.isArray(humanOwnedRows)) {
        for (const row of humanOwnedRows) {
          const handle = normalizeHandle(row?.username ?? row?.handle);
          if (!handle) continue;
          ownedHandleSet.add(handle);
          if (row?.is_homeverse === true && !homeverseHandle) {
            homeverseHandle = handle;
          }
        }
        if (!homeverseHandle && humanOwnedRows.length > 0) {
          homeverseHandle = normalizeHandle(
            humanOwnedRows[0]?.username ?? humanOwnedRows[0]?.handle
          );
        }
      }
    } catch (err: any) {
      if (!isUndefinedTableError(err)) {
        throw err;
      }
    }
  }

  if (authUser.userId) {
    const legacyOwned = await listOwnedYouniversesForIdentity(sql, String(authUser.userId));
    for (const entry of legacyOwned) {
      const handle = normalizeHandle(entry?.handle);
      if (handle) {
        ownedHandleSet.add(handle);
      }
    }
  }

  const sessionHandle = normalizeHandle(authUser.handle);
  if (sessionHandle) {
    ownedHandleSet.add(sessionHandle);
  }

  const ownedHandles = Array.from(ownedHandleSet);
  if (!homeverseHandle) {
    homeverseHandle = sessionHandle ?? ownedHandles[0] ?? null;
  }

  return {
    ownerIdentityId,
    ownedHandles,
    homeverseHandle,
  };
}

function parseJsonValue<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function toIsoStringOrNull(raw: unknown): string | null {
  if (raw == null) return null;
  const d = raw instanceof Date ? raw : new Date(String(raw));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export async function getUserConstellations(
  sql: any,
  ownerIdentityId: string
): Promise<UserConstellationsState> {
  try {
    const rows = await sql`
      SELECT owner_identity_id, constellations, star_overrides, updated_at
      FROM public.user_constellations
      WHERE owner_identity_id = ${ownerIdentityId}
      LIMIT 1
    `;

    if (!Array.isArray(rows) || rows.length === 0) {
      return {
        constellations: [],
        starOverrides: {},
        collections: [],
        updatedAt: null,
      };
    }

    const row = rows[0];
    const constellations = parseJsonValue<ConstellationRecord[]>(row.constellations, []);
    const rawOverrides = parseJsonValue<Record<string, any>>(row.star_overrides, {});

    let collections: ConstellationCollectionRecord[] = [];
    const starOverrides: Record<string, StarOverrideRecord> = {};
    if (isPlainObject(rawOverrides)) {
      const meta = rawOverrides[STORAGE_META_KEY];
      if (isPlainObject(meta) && Array.isArray(meta.collections)) {
        const colRes = sanitizeCollectionsArray(meta.collections);
        if (colRes.ok) {
          collections = colRes.collections;
        }
      }
      for (const [k, v] of Object.entries(rawOverrides)) {
        if (k === STORAGE_META_KEY) continue;
        if (isPlainObject(v)) {
          starOverrides[k] = v as unknown as StarOverrideRecord;
        }
      }
    }

    return {
      constellations: Array.isArray(constellations) ? constellations : [],
      starOverrides,
      collections,
      updatedAt: toIsoStringOrNull(row.updated_at),
    };
  } catch (err: any) {
    if (isUndefinedTableError(err)) {
      return {
        constellations: [],
        starOverrides: {},
        collections: [],
        updatedAt: null,
      };
    }
    throw err;
  }
}

export async function upsertUserConstellations(
  sql: any,
  ownerIdentityId: string,
  data: UserConstellationsPayload
): Promise<UserConstellationsState> {
  const collections = Array.isArray(data.collections) ? data.collections : [];
  const storedOverrides: Record<string, unknown> = {
    ...data.starOverrides,
    ...(collections.length > 0 ? { [STORAGE_META_KEY]: { collections } } : {}),
  };
  const constellationsJson = JSON.stringify(data.constellations);
  const starOverridesJson = JSON.stringify(storedOverrides);

  const rows = await sql`
    INSERT INTO public.user_constellations (
      owner_identity_id,
      constellations,
      star_overrides,
      created_at,
      updated_at
    )
    VALUES (
      ${ownerIdentityId},
      ${constellationsJson}::jsonb,
      ${starOverridesJson}::jsonb,
      NOW(),
      NOW()
    )
    ON CONFLICT (owner_identity_id) DO UPDATE
    SET constellations = EXCLUDED.constellations,
        star_overrides = EXCLUDED.star_overrides,
        updated_at = NOW()
    RETURNING updated_at
  `;

  const updatedAt =
    Array.isArray(rows) && rows.length > 0
      ? toIsoStringOrNull(rows[0]?.updated_at) ?? new Date().toISOString()
      : new Date().toISOString();

  return {
    constellations: data.constellations,
    starOverrides: data.starOverrides,
    collections,
    updatedAt,
  };
}

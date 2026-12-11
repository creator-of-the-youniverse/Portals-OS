/**
 * lib/starfieldPhysics.ts
 *
 * Pure, DOM-free physics, portal exclusion geometry, constellation state
 * transitions, secret sign-in gesture detectors, and Atom landing speech script.
 *
 * Shared between `components/landing/YouniverseStarfield.tsx`,
 * `components/gateway/AtLineGateway.tsx`, `components/FlowingLight.tsx`,
 * `App.tsx`, and Node 24 ESM unit tests (`tests/starfield-constellations.test.mjs`).
 */

import type {
  ConstellationCollectionRecord,
  ConstellationLayoutMode,
  ConstellationRecord,
  ConstellationVisibility,
  StarOverrideRecord,
} from "./starfieldConstellations.ts";

export interface ViewportBounds {
  width: number;
  height: number;
  portalRadiusRatio?: number;
  portalPadding?: number;
  margin?: number;
  centerX?: number;
  centerY?: number;
  portalRadius?: number;
  exclusionRadius?: number;
}

export interface PortalExclusionZone {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  portalRadius: number;
  exclusionRadius: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface StarPhysicsBody {
  handle: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  targetX?: number;
  targetY?: number;
}

export interface ConstellationLayoutState {
  constellations: ConstellationRecord[];
  starOverrides: Record<string, StarOverrideRecord>;
  collections?: ConstellationCollectionRecord[];
}

export interface AtomSpeechStep {
  id: string;
  text: string;
  delayMs: number;
  durationFrames: number;
}

export const ATOM_LANDING_SPEECH_SEQUENCE: readonly AtomSpeechStep[] = [
  {
    id: "landing-greeting",
    text: "I am Atom. Welcome to The Youniverse.",
    delayMs: 500,
    durationFrames: 600,
  },
  {
    id: "landing-stars",
    text: "Every star outside the portal is a claimed Youniverse — hover any star to inspect its stats, or claim a name on the @ Line to light a new star.",
    delayMs: 4500,
    durationFrames: 900,
  },
  {
    id: "landing-signin-constellations",
    text: "Hold left-click and tap right-click on desktop (or triple-tap @ on mobile) to sign in right here — your Youniverses glow blue and you can drag stars together into constellations.",
    delayMs: 10500,
    durationFrames: 1050,
  },
];

export const ATOM_POST_SIGNIN_MESSAGE =
  "Welcome back. Your Youniverses shine blue — drag stars together to weave constellations, or enter any @handle on the line.";

const VALID_HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$/;
const NORMALIZED_SCALE = 1000;

function normalizeHandle(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase().replace(/^@+/, "");
  if (!clean || !VALID_HANDLE_RE.test(clean)) return null;
  return clean;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(val: number, min: number, max: number): number {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

export function computePortalExclusionZone(bounds: ViewportBounds): PortalExclusionZone {
  const width = Math.max(160, Number.isFinite(bounds.width) ? bounds.width : 1280);
  const height = Math.max(160, Number.isFinite(bounds.height) ? bounds.height : 720);
  const minDim = Math.min(width, height);
  const margin = Math.max(8, bounds.margin ?? 20);
  const portalRadius =
    typeof bounds.portalRadius === "number" && Number.isFinite(bounds.portalRadius)
      ? bounds.portalRadius
      : minDim * (bounds.portalRadiusRatio ?? 0.3);
  const padding = bounds.portalPadding ?? Math.max(28, minDim * 0.045);
  const maxAllowedRadius = Math.max(40, minDim / 2 - margin - 12);
  const exclusionRadius =
    typeof bounds.exclusionRadius === "number" && Number.isFinite(bounds.exclusionRadius)
      ? Math.min(bounds.exclusionRadius, maxAllowedRadius)
      : Math.min(portalRadius + padding, maxAllowedRadius);
  const centerX =
    typeof bounds.centerX === "number" && Number.isFinite(bounds.centerX)
      ? bounds.centerX
      : width / 2;
  const centerY =
    typeof bounds.centerY === "number" && Number.isFinite(bounds.centerY)
      ? bounds.centerY
      : height / 2;

  return {
    width,
    height,
    centerX,
    centerY,
    portalRadius,
    exclusionRadius,
    minX: margin,
    maxX: Math.max(margin, width - margin),
    minY: margin,
    maxY: Math.max(margin, height - margin),
  };
}

export function isInsidePortalExclusion(
  x: number,
  y: number,
  zone: PortalExclusionZone
): boolean {
  return Math.hypot(x - zone.centerX, y - zone.centerY) < zone.exclusionRadius;
}

export function enforcePortalExclusion(
  x: number,
  y: number,
  zone: PortalExclusionZone
): { x: number; y: number; pushed: boolean } {
  let px = clamp(Number.isFinite(x) ? x : zone.minX, zone.minX, zone.maxX);
  let py = clamp(Number.isFinite(y) ? y : zone.minY, zone.minY, zone.maxY);

  const dx = px - zone.centerX;
  const dy = py - zone.centerY;
  const dist = Math.hypot(dx, dy);

  if (dist >= zone.exclusionRadius) {
    return { x: px, y: py, pushed: false };
  }

  const targetR = zone.exclusionRadius + 1;
  const ux = dist > 1e-4 ? dx / dist : 1;
  const uy = dist > 1e-4 ? dy / dist : 0;

  px = clamp(zone.centerX + ux * targetR, zone.minX, zone.maxX);
  py = clamp(zone.centerY + uy * targetR, zone.minY, zone.maxY);

  // If viewport edge clamping pushed the point back inside the circle, project onto
  // the nearest valid flank point outside targetR within [minX, maxX] x [minY, maxY].
  if (Math.hypot(px - zone.centerX, py - zone.centerY) < zone.exclusionRadius) {
    const candidates: Array<{ x: number; y: number }> = [];
    const dyEdge = py - zone.centerY;
    if (Math.abs(dyEdge) < targetR) {
      const horiz = Math.sqrt(Math.max(0, targetR * targetR - dyEdge * dyEdge));
      candidates.push(
        { x: clamp(zone.centerX + horiz, zone.minX, zone.maxX), y: py },
        { x: clamp(zone.centerX - horiz, zone.minX, zone.maxX), y: py }
      );
    }
    const dxEdge = px - zone.centerX;
    if (Math.abs(dxEdge) < targetR) {
      const vert = Math.sqrt(Math.max(0, targetR * targetR - dxEdge * dxEdge));
      candidates.push(
        { x: px, y: clamp(zone.centerY + vert, zone.minY, zone.maxY) },
        { x: px, y: clamp(zone.centerY - vert, zone.minY, zone.maxY) }
      );
    }
    candidates.push(
      { x: zone.minX, y: zone.minY },
      { x: zone.maxX, y: zone.minY },
      { x: zone.minX, y: zone.maxY },
      { x: zone.maxX, y: zone.maxY }
    );

    let best: { x: number; y: number } | null = null;
    let bestDist = Infinity;
    for (const c of candidates) {
      if (Math.hypot(c.x - zone.centerX, c.y - zone.centerY) >= zone.exclusionRadius) {
        const d = Math.hypot(c.x - px, c.y - py);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
    }
    if (best) {
      px = best.x;
      py = best.y;
    }
  }

  return { x: px, y: py, pushed: true };
}

export function toNormalizedCoord(
  px: number,
  py: number,
  zone: PortalExclusionZone
): { x: number; y: number } {
  const safe = enforcePortalExclusion(px, py, zone);
  const nx = ((safe.x - zone.centerX) / (zone.width / 2)) * NORMALIZED_SCALE;
  const ny = ((safe.y - zone.centerY) / (zone.height / 2)) * NORMALIZED_SCALE;
  return {
    x: Number(clamp(nx, -NORMALIZED_SCALE, NORMALIZED_SCALE).toFixed(2)),
    y: Number(clamp(ny, -NORMALIZED_SCALE, NORMALIZED_SCALE).toFixed(2)),
  };
}

export function fromNormalizedCoord(
  nx: number,
  ny: number,
  zone: PortalExclusionZone
): { x: number; y: number } {
  const rawX = zone.centerX + (nx / NORMALIZED_SCALE) * (zone.width / 2);
  const rawY = zone.centerY + (ny / NORMALIZED_SCALE) * (zone.height / 2);
  const safe = enforcePortalExclusion(rawX, rawY, zone);
  return { x: safe.x, y: safe.y };
}

export function spawnStarOutsidePortal(
  handle: string,
  zone: PortalExclusionZone,
  seedOffset = 0
): { x: number; y: number; vx: number; vy: number; phase: number } {
  const h1 = hashString(`${handle}:${seedOffset}:a`);
  const h2 = hashString(`${handle}:${seedOffset}:b`);
  const h3 = hashString(`${handle}:${seedOffset}:c`);

  const angle = ((h1 % 3600) / 3600) * Math.PI * 2;
  const maxOuter = Math.max(
    zone.exclusionRadius + 24,
    Math.hypot(zone.width / 2 - 28, zone.height / 2 - 28) * 0.9
  );
  const minOuter = zone.exclusionRadius + 16;
  const radius = minOuter + ((h2 % 1000) / 1000) * Math.max(12, maxOuter - minOuter);

  const rawX = zone.centerX + Math.cos(angle) * radius;
  const rawY = zone.centerY + Math.sin(angle) * radius;
  const safe = enforcePortalExclusion(rawX, rawY, zone);

  const velAngle = ((h3 % 3600) / 3600) * Math.PI * 2;
  const speed = 4 + ((h1 % 600) / 100); // 4..10 px/s
  const phase = ((h2 % 6283) / 1000);

  return {
    x: safe.x,
    y: safe.y,
    vx: Math.cos(velAngle) * speed,
    vy: Math.sin(velAngle) * speed,
    phase,
  };
}

export function stepDriftingStar(
  body: StarPhysicsBody,
  zone: PortalExclusionZone,
  dtSeconds: number,
  options: { morphToTarget?: boolean; timeSeconds?: number } = {}
): StarPhysicsBody {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
  const t = options.timeSeconds ?? 0;

  if (
    options.morphToTarget &&
    typeof body.targetX === "number" &&
    Number.isFinite(body.targetX) &&
    typeof body.targetY === "number" &&
    Number.isFinite(body.targetY)
  ) {
    const factor = 1 - Math.exp(-dt * 4.5);
    const shimmerX = Math.sin(t * 1.1 + body.phase) * 1.1;
    const shimmerY = Math.cos(t * 0.9 + body.phase) * 1.1;
    const desiredX = body.targetX + shimmerX;
    const desiredY = body.targetY + shimmerY;
    const nextX = body.x + (desiredX - body.x) * factor;
    const nextY = body.y + (desiredY - body.y) * factor;
    const safe = enforcePortalExclusion(nextX, nextY, zone);
    return {
      ...body,
      x: safe.x,
      y: safe.y,
      vx: (safe.x - body.x) / Math.max(dt, 1e-3),
      vy: (safe.y - body.y) / Math.max(dt, 1e-3),
    };
  }

  // Gentle organic wander
  const wanderX = Math.sin(t * 0.35 + body.phase) * 2.2;
  const wanderY = Math.cos(t * 0.29 + body.phase * 1.3) * 2.2;
  let vx = body.vx + wanderX * dt;
  let vy = body.vy + wanderY * dt;

  // Smooth radial repulsion buffer around the portal exclusion boundary
  const dx = body.x - zone.centerX;
  const dy = body.y - zone.centerY;
  const dist = Math.hypot(dx, dy);
  const bufferRadius = zone.exclusionRadius + 36;
  if (dist < bufferRadius) {
    const ux = dist > 1e-4 ? dx / dist : 1;
    const uy = dist > 1e-4 ? dy / dist : 0;
    const strength = ((bufferRadius - dist) / 36) * 28;
    // Repel radially + slight tangential glide
    vx += (ux * strength - uy * strength * 0.35) * dt;
    vy += (uy * strength + ux * strength * 0.35) * dt;
  }

  // Clamp drift speed
  const speed = Math.hypot(vx, vy);
  const maxSpeed = 18;
  if (speed > maxSpeed) {
    vx = (vx / speed) * maxSpeed;
    vy = (vy / speed) * maxSpeed;
  }

  let nextX = body.x + vx * dt;
  let nextY = body.y + vy * dt;

  // Soft bounce off viewport margins
  if (nextX < zone.minX) {
    nextX = zone.minX;
    vx = Math.abs(vx);
  } else if (nextX > zone.maxX) {
    nextX = zone.maxX;
    vx = -Math.abs(vx);
  }
  if (nextY < zone.minY) {
    nextY = zone.minY;
    vy = Math.abs(vy);
  } else if (nextY > zone.maxY) {
    nextY = zone.maxY;
    vy = -Math.abs(vy);
  }

  const safe = enforcePortalExclusion(nextX, nextY, zone);
  if (safe.pushed) {
    const pushDx = safe.x - zone.centerX;
    const pushDy = safe.y - zone.centerY;
    const pushDist = Math.hypot(pushDx, pushDy) || 1;
    const nx = pushDx / pushDist;
    const ny = pushDy / pushDist;
    const radialDot = vx * nx + vy * ny;
    if (radialDot < 0) {
      vx -= 1.6 * radialDot * nx;
      vy -= 1.6 * radialDot * ny;
    }
  }

  return {
    ...body,
    x: safe.x,
    y: safe.y,
    vx,
    vy,
  };
}

export function findConstellationForStar(
  constellations: readonly ConstellationRecord[],
  rawHandle: string
): ConstellationRecord | null {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return null;
  for (const c of constellations) {
    if (c.starHandles.some((h) => normalizeHandle(h) === handle)) {
      return c;
    }
  }
  return null;
}

function dedupeUndirectedLines(lines: readonly [string, string][]): [string, string][] {
  const out: [string, string][] = [];
  const seen = new Set<string>();
  for (const [rawA, rawB] of lines) {
    const a = normalizeHandle(rawA);
    const b = normalizeHandle(rawB);
    if (!a || !b || a === b) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([a, b]);
    }
  }
  return out;
}

function computeConstellationAnchor(
  starHandles: readonly string[],
  starOverrides: Record<string, StarOverrideRecord>,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): { anchorX: number; anchorY: number } {
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const h of starHandles) {
    const ov = starOverrides[h];
    if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
      sumX += ov.x;
      sumY += ov.y;
      count += 1;
    } else if (positionsPx[h]) {
      const norm = toNormalizedCoord(positionsPx[h].x, positionsPx[h].y, zone);
      sumX += norm.x;
      sumY += norm.y;
      count += 1;
    }
  }
  if (count === 0) {
    return { anchorX: 0, anchorY: 0 };
  }
  return {
    anchorX: Number((sumX / count).toFixed(2)),
    anchorY: Number((sumY / count).toFixed(2)),
  };
}

function preserveOverrideMeta(prev?: StarOverrideRecord): Partial<StarOverrideRecord> {
  if (!prev) return {};
  return {
    ...(prev.label ? { label: prev.label } : {}),
    ...(prev.note ? { note: prev.note } : {}),
    ...(prev.accentColor ? { accentColor: prev.accentColor } : {}),
  };
}

function ensureMemberOverride(
  nextOverrides: Record<string, StarOverrideRecord>,
  handle: string,
  constellationId: string,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
) {
  const pos = positionsPx[handle];
  const meta = preserveOverrideMeta(nextOverrides[handle]);
  if (pos) {
    const norm = toNormalizedCoord(pos.x, pos.y, zone);
    nextOverrides[handle] = {
      ...meta,
      x: norm.x,
      y: norm.y,
      constellationId,
    };
  } else if (nextOverrides[handle]) {
    nextOverrides[handle] = {
      ...nextOverrides[handle],
      constellationId,
    };
  } else {
    const fallback = spawnStarOutsidePortal(handle, zone);
    const norm = toNormalizedCoord(fallback.x, fallback.y, zone);
    nextOverrides[handle] = {
      ...meta,
      x: norm.x,
      y: norm.y,
      constellationId,
    };
  }
}

export function linkOrMergeStarsIntoConstellation(
  state: ConstellationLayoutState,
  rawDraggedHandle: string,
  rawTargetHandle: string,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone,
  createId: () => string = () => `const-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
): ConstellationLayoutState {
  const dragged = normalizeHandle(rawDraggedHandle);
  const target = normalizeHandle(rawTargetHandle);
  if (!dragged || !target || dragged === target) {
    return state;
  }

  const nextOverrides: Record<string, StarOverrideRecord> = { ...state.starOverrides };
  const draggedGroup = findConstellationForStar(state.constellations, dragged);
  const targetGroup = findConstellationForStar(state.constellations, target);

  let nextConstellations = state.constellations.map((c) => ({
    ...c,
    starHandles: [...c.starHandles],
    lines: c.lines.map((edge) => [edge[0], edge[1]] as [string, string]),
  }));

  let resultingId = "";

  if (!draggedGroup && !targetGroup) {
    // Case 1: Neither star belongs to a constellation -> create a new one
    resultingId = createId();
    const starHandles = [target, dragged];
    const lines = dedupeUndirectedLines([[target, dragged]]);
    for (const h of starHandles) {
      ensureMemberOverride(nextOverrides, h, resultingId, positionsPx, zone);
    }
    const anchor = computeConstellationAnchor(starHandles, nextOverrides, positionsPx, zone);
    nextConstellations.push({
      id: resultingId,
      starHandles,
      anchorX: anchor.anchorX,
      anchorY: anchor.anchorY,
      lines,
    });
  } else if (!draggedGroup && targetGroup) {
    // Case 2: Target belongs to a constellation, dragged is standalone
    resultingId = targetGroup.id;
    const group = nextConstellations.find((c) => c.id === resultingId)!;
    if (!group.starHandles.includes(dragged)) {
      group.starHandles.push(dragged);
    }
    group.lines = dedupeUndirectedLines([...group.lines, [target, dragged]]);
    for (const h of group.starHandles) {
      ensureMemberOverride(nextOverrides, h, resultingId, positionsPx, zone);
    }
    const anchor = computeConstellationAnchor(group.starHandles, nextOverrides, positionsPx, zone);
    group.anchorX = anchor.anchorX;
    group.anchorY = anchor.anchorY;
  } else if (draggedGroup && !targetGroup) {
    // Case 3: Dragged belongs to a constellation, target is standalone
    resultingId = draggedGroup.id;
    const group = nextConstellations.find((c) => c.id === resultingId)!;
    if (!group.starHandles.includes(target)) {
      group.starHandles.push(target);
    }
    group.lines = dedupeUndirectedLines([...group.lines, [dragged, target]]);
    for (const h of group.starHandles) {
      ensureMemberOverride(nextOverrides, h, resultingId, positionsPx, zone);
    }
    const anchor = computeConstellationAnchor(group.starHandles, nextOverrides, positionsPx, zone);
    group.anchorX = anchor.anchorX;
    group.anchorY = anchor.anchorY;
  } else if (draggedGroup && targetGroup && draggedGroup.id === targetGroup.id) {
    // Case 4a: Both stars are in the same constellation -> ensure edge exists
    resultingId = draggedGroup.id;
    const group = nextConstellations.find((c) => c.id === resultingId)!;
    group.lines = dedupeUndirectedLines([...group.lines, [dragged, target]]);
    for (const h of group.starHandles) {
      ensureMemberOverride(nextOverrides, h, resultingId, positionsPx, zone);
    }
    const anchor = computeConstellationAnchor(group.starHandles, nextOverrides, positionsPx, zone);
    group.anchorX = anchor.anchorX;
    group.anchorY = anchor.anchorY;
  } else if (draggedGroup && targetGroup) {
    // Case 4b: Merge draggedGroup and targetGroup into targetGroup (preserving target's identity)
    resultingId = targetGroup.id;
    const keep = nextConstellations.find((c) => c.id === targetGroup.id)!;
    const mergedFrom = nextConstellations.find((c) => c.id === draggedGroup.id)!;

    const handleSet = new Set<string>([...keep.starHandles, ...mergedFrom.starHandles]);
    keep.starHandles = Array.from(handleSet);
    keep.lines = dedupeUndirectedLines([...keep.lines, ...mergedFrom.lines, [dragged, target]]);
    if (!keep.name && mergedFrom.name) {
      keep.name = mergedFrom.name;
    }

    for (const [k, ov] of Object.entries(nextOverrides)) {
      if (ov.constellationId === mergedFrom.id) {
        nextOverrides[k] = { ...ov, constellationId: keep.id };
      }
    }
    for (const h of keep.starHandles) {
      ensureMemberOverride(nextOverrides, h, keep.id, positionsPx, zone);
    }
    const anchor = computeConstellationAnchor(keep.starHandles, nextOverrides, positionsPx, zone);
    keep.anchorX = anchor.anchorX;
    keep.anchorY = anchor.anchorY;

    nextConstellations = nextConstellations.filter((c) => c.id !== mergedFrom.id);
  }

  return {
    constellations: nextConstellations,
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function translateConstellationGroup(
  state: ConstellationLayoutState,
  constellationId: string,
  deltaPxX: number,
  deltaPxY: number,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const targetGroup = state.constellations.find((c) => c.id === constellationId);
  if (!targetGroup) return state;

  const nextOverrides: Record<string, StarOverrideRecord> = { ...state.starOverrides };
  const updatedPositions: Record<string, { x: number; y: number }> = { ...positionsPx };

  for (const h of targetGroup.starHandles) {
    const currentPx =
      positionsPx[h] ??
      (nextOverrides[h]
        ? fromNormalizedCoord(nextOverrides[h].x, nextOverrides[h].y, zone)
        : spawnStarOutsidePortal(h, zone));
    const safe = enforcePortalExclusion(currentPx.x + deltaPxX, currentPx.y + deltaPxY, zone);
    updatedPositions[h] = { x: safe.x, y: safe.y };
    const norm = toNormalizedCoord(safe.x, safe.y, zone);
    nextOverrides[h] = {
      ...preserveOverrideMeta(nextOverrides[h]),
      x: norm.x,
      y: norm.y,
      constellationId,
    };
  }

  const nextConstellations = state.constellations.map((c) => {
    if (c.id !== constellationId) return c;
    const anchor = computeConstellationAnchor(c.starHandles, nextOverrides, updatedPositions, zone);
    return {
      ...c,
      anchorX: anchor.anchorX,
      anchorY: anchor.anchorY,
    };
  });

  return {
    constellations: nextConstellations,
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function updateSingleStarOverride(
  state: ConstellationLayoutState,
  rawHandle: string,
  pxX: number,
  pxY: number,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return state;

  const parent = findConstellationForStar(state.constellations, handle);
  const norm = toNormalizedCoord(pxX, pxY, zone);
  const nextOverrides: Record<string, StarOverrideRecord> = {
    ...state.starOverrides,
    [handle]: {
      ...preserveOverrideMeta(state.starOverrides[handle]),
      x: norm.x,
      y: norm.y,
      ...(parent ? { constellationId: parent.id } : {}),
    },
  };

  const nextConstellations = parent
    ? state.constellations.map((c) => {
        if (c.id !== parent.id) return c;
        const anchor = computeConstellationAnchor(c.starHandles, nextOverrides, {}, zone);
        return {
          ...c,
          anchorX: anchor.anchorX,
          anchorY: anchor.anchorY,
        };
      })
    : state.constellations;

  return {
    constellations: nextConstellations,
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

function resolveStarPositionPx(
  handle: string,
  starOverrides: Record<string, StarOverrideRecord>,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): { x: number; y: number } {
  const live = positionsPx[handle];
  if (live && Number.isFinite(live.x) && Number.isFinite(live.y)) {
    return enforcePortalExclusion(live.x, live.y, zone);
  }
  const ov = starOverrides[handle];
  if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
    return fromNormalizedCoord(ov.x, ov.y, zone);
  }
  const spawned = spawnStarOutsidePortal(handle, zone);
  return { x: spawned.x, y: spawned.y };
}

function buildSequentialChain(handles: readonly string[]): [string, string][] {
  const lines: [string, string][] = [];
  for (let i = 0; i < handles.length - 1; i++) {
    lines.push([handles[i], handles[i + 1]]);
  }
  return dedupeUndirectedLines(lines);
}

export function releaseStarFromConstellation(
  state: ConstellationLayoutState,
  rawHandle: string,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return state;

  const currentPos = resolveStarPositionPx(handle, state.starOverrides, positionsPx, zone);
  const norm = toNormalizedCoord(currentPos.x, currentPos.y, zone);
  const nextOverrides: Record<string, StarOverrideRecord> = {
    ...state.starOverrides,
    [handle]: {
      ...preserveOverrideMeta(state.starOverrides[handle]),
      x: norm.x,
      y: norm.y,
    },
  };

  const nextConstellations: ConstellationRecord[] = [];
  for (const c of state.constellations) {
    const hasMember = c.starHandles.some((h) => normalizeHandle(h) === handle);
    if (!hasMember) {
      nextConstellations.push(c);
      continue;
    }
    const remainingHandles = c.starHandles.filter((h) => normalizeHandle(h) !== handle);
    const remainingLines = c.lines.filter(
      ([a, b]) => normalizeHandle(a) !== handle && normalizeHandle(b) !== handle
    );
    if (remainingHandles.length === 0 && !c.name?.trim()) {
      continue;
    }
    const anchor =
      remainingHandles.length > 0
        ? computeConstellationAnchor(remainingHandles, nextOverrides, positionsPx, zone)
        : { anchorX: c.anchorX, anchorY: c.anchorY };
    nextConstellations.push({
      ...c,
      starHandles: remainingHandles,
      lines: remainingLines,
      anchorX: anchor.anchorX,
      anchorY: anchor.anchorY,
    });
  }

  return {
    constellations: nextConstellations,
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function assignStarToConstellation(
  state: ConstellationLayoutState,
  rawHandle: string,
  targetConstellationId: string,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return state;
  const targetExists = state.constellations.some((c) => c.id === targetConstellationId);
  if (!targetExists) return state;

  const released = releaseStarFromConstellation(state, handle, positionsPx, zone);
  const nextOverrides: Record<string, StarOverrideRecord> = { ...released.starOverrides };
  ensureMemberOverride(nextOverrides, handle, targetConstellationId, positionsPx, zone);

  const nextConstellations = released.constellations.map((c) => {
    if (c.id !== targetConstellationId) return c;
    const prevLast = c.starHandles[c.starHandles.length - 1];
    const nextHandles = c.starHandles.includes(handle) ? [...c.starHandles] : [...c.starHandles, handle];
    const nextLines =
      prevLast && prevLast !== handle
        ? dedupeUndirectedLines([...c.lines, [prevLast, handle]])
        : [...c.lines];
    const anchor = computeConstellationAnchor(nextHandles, nextOverrides, positionsPx, zone);
    return {
      ...c,
      starHandles: nextHandles,
      lines: nextLines,
      anchorX: anchor.anchorX,
      anchorY: anchor.anchorY,
    };
  });

  return {
    constellations: nextConstellations,
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function createConstellation(
  state: ConstellationLayoutState,
  input: {
    name?: string;
    description?: string;
    color?: string;
    icon?: string;
    collectionId?: string;
    starHandles?: string[];
    anchorPx?: { x: number; y: number };
  },
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone,
  createId: () => string = () => `const-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
): { state: ConstellationLayoutState; constellation: ConstellationRecord } {
  const id = createId();
  let working: ConstellationLayoutState = {
    constellations: state.constellations.map((c) => ({ ...c, starHandles: [...c.starHandles], lines: [...c.lines] })),
    starOverrides: { ...state.starOverrides },
    ...(state.collections ? { collections: [...state.collections] } : {}),
  };

  const validHandles: string[] = [];
  for (const raw of input.starHandles ?? []) {
    const h = normalizeHandle(raw);
    if (h && !validHandles.includes(h)) {
      working = releaseStarFromConstellation(working, h, positionsPx, zone);
      validHandles.push(h);
    }
  }

  for (const h of validHandles) {
    ensureMemberOverride(working.starOverrides, h, id, positionsPx, zone);
  }

  const anchor =
    validHandles.length > 0
      ? computeConstellationAnchor(validHandles, working.starOverrides, positionsPx, zone)
      : input.anchorPx
        ? (() => {
            const norm = toNormalizedCoord(input.anchorPx.x, input.anchorPx.y, zone);
            return { anchorX: norm.x, anchorY: norm.y };
          })()
        : { anchorX: 0, anchorY: 0 };

  const constellation: ConstellationRecord = {
    id,
    ...(input.name?.trim() ? { name: input.name.trim().slice(0, 80) } : {}),
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 280) } : {}),
    ...(input.color?.trim() ? { color: input.color.trim().toLowerCase() } : {}),
    ...(input.icon?.trim() ? { icon: input.icon.trim().slice(0, 24) } : {}),
    visibility: "private" as ConstellationVisibility,
    ...(input.collectionId?.trim() ? { collectionId: input.collectionId.trim() } : {}),
    layout: "freeform",
    starHandles: validHandles,
    anchorX: anchor.anchorX,
    anchorY: anchor.anchorY,
    lines: buildSequentialChain(validHandles),
  };

  working.constellations.push(constellation);
  return { state: working, constellation };
}

export function updateConstellationMetadata(
  state: ConstellationLayoutState,
  constellationId: string,
  patch: {
    name?: string | null;
    description?: string | null;
    color?: string | null;
    icon?: string | null;
    visibility?: ConstellationVisibility;
    collectionId?: string | null;
  }
): ConstellationLayoutState {
  const nextConstellations = state.constellations.map((c) => {
    if (c.id !== constellationId) return c;
    const next: ConstellationRecord = { ...c };
    if (patch.name !== undefined) {
      const clean = patch.name?.trim().slice(0, 80);
      if (clean) next.name = clean;
      else delete next.name;
    }
    if (patch.description !== undefined) {
      const clean = patch.description?.trim().slice(0, 280);
      if (clean) next.description = clean;
      else delete next.description;
    }
    if (patch.color !== undefined) {
      const clean = patch.color?.trim().toLowerCase();
      if (clean && /^#[0-9a-f]{6}$/i.test(clean)) next.color = clean;
      else delete next.color;
    }
    if (patch.icon !== undefined) {
      const clean = patch.icon?.trim().slice(0, 24);
      if (clean) next.icon = clean;
      else delete next.icon;
    }
    if (patch.visibility === "private") {
      next.visibility = "private";
    }
    if (patch.collectionId !== undefined) {
      const clean = patch.collectionId?.trim();
      if (clean) next.collectionId = clean;
      else delete next.collectionId;
    }
    return next;
  });

  return {
    constellations: nextConstellations,
    starOverrides: state.starOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function deleteConstellation(
  state: ConstellationLayoutState,
  constellationId: string,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const target = state.constellations.find((c) => c.id === constellationId);
  if (!target) return state;

  const nextOverrides: Record<string, StarOverrideRecord> = { ...state.starOverrides };
  for (const rawH of target.starHandles) {
    const h = normalizeHandle(rawH);
    if (!h) continue;
    const pos = resolveStarPositionPx(h, nextOverrides, positionsPx, zone);
    const norm = toNormalizedCoord(pos.x, pos.y, zone);
    nextOverrides[h] = {
      ...preserveOverrideMeta(nextOverrides[h]),
      x: norm.x,
      y: norm.y,
    };
  }

  return {
    constellations: state.constellations.filter((c) => c.id !== constellationId),
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function reorderConstellationStars(
  state: ConstellationLayoutState,
  constellationId: string,
  orderedHandles: readonly string[]
): ConstellationLayoutState {
  const target = state.constellations.find((c) => c.id === constellationId);
  if (!target) return state;

  const existingSet = new Set(target.starHandles.map((h) => normalizeHandle(h)).filter(Boolean));
  const cleanedOrder: string[] = [];
  for (const raw of orderedHandles) {
    const h = normalizeHandle(raw);
    if (h && existingSet.has(h) && !cleanedOrder.includes(h)) {
      cleanedOrder.push(h);
    }
  }
  if (cleanedOrder.length !== existingSet.size) {
    return state;
  }

  const nextLines = buildSequentialChain(cleanedOrder);
  return {
    constellations: state.constellations.map((c) =>
      c.id === constellationId
        ? { ...c, starHandles: cleanedOrder, lines: nextLines }
        : c
    ),
    starOverrides: state.starOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function applyConstellationLayout(
  state: ConstellationLayoutState,
  constellationId: string,
  layout: ConstellationLayoutMode,
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const target = state.constellations.find((c) => c.id === constellationId);
  if (!target) return state;

  if (layout === "freeform" || target.starHandles.length === 0) {
    return {
      constellations: state.constellations.map((c) =>
        c.id === constellationId ? { ...c, layout } : c
      ),
      starOverrides: state.starOverrides,
      ...(state.collections ? { collections: state.collections } : {}),
    };
  }

  const members = target.starHandles.map((h) => normalizeHandle(h)).filter((h): h is string => Boolean(h));
  const n = members.length;
  const resolved = members.map((h) => resolveStarPositionPx(h, state.starOverrides, positionsPx, zone));
  let cx = resolved.reduce((acc, p) => acc + p.x, 0) / n;
  let cy = resolved.reduce((acc, p) => acc + p.y, 0) / n;

  const safeCentroid = enforcePortalExclusion(cx, cy, zone);
  cx = safeCentroid.x;
  cy = safeCentroid.y;

  const nextOverrides: Record<string, StarOverrideRecord> = { ...state.starOverrides };
  const nextPositions: Record<string, { x: number; y: number }> = { ...positionsPx };

  if (layout === "circular") {
    const radius = Math.max(46, Math.min(115, 28 + n * 10));
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const safe = enforcePortalExclusion(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, zone);
      nextPositions[members[i]] = safe;
      const norm = toNormalizedCoord(safe.x, safe.y, zone);
      nextOverrides[members[i]] = {
        ...preserveOverrideMeta(nextOverrides[members[i]]),
        x: norm.x,
        y: norm.y,
        constellationId,
      };
    }
  } else if (layout === "spiral") {
    for (let i = 0; i < n; i++) {
      const r = 24 + i * 20;
      const angle = i * 1.15 - Math.PI / 2;
      const safe = enforcePortalExclusion(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, zone);
      nextPositions[members[i]] = safe;
      const norm = toNormalizedCoord(safe.x, safe.y, zone);
      nextOverrides[members[i]] = {
        ...preserveOverrideMeta(nextOverrides[members[i]]),
        x: norm.x,
        y: norm.y,
        constellationId,
      };
    }
  } else if (layout === "grid") {
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const pitch = 58;
    const rows = Math.ceil(n / cols);
    const originX = cx - ((cols - 1) * pitch) / 2;
    const originY = cy - ((rows - 1) * pitch) / 2;
    for (let i = 0; i < n; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const safe = enforcePortalExclusion(originX + col * pitch, originY + row * pitch, zone);
      nextPositions[members[i]] = safe;
      const norm = toNormalizedCoord(safe.x, safe.y, zone);
      nextOverrides[members[i]] = {
        ...preserveOverrideMeta(nextOverrides[members[i]]),
        x: norm.x,
        y: norm.y,
        constellationId,
      };
    }
  }

  let nextLines = buildSequentialChain(members);
  if (layout === "circular" && n >= 3) {
    nextLines = dedupeUndirectedLines([...nextLines, [members[n - 1], members[0]]]);
  }
  const anchor = computeConstellationAnchor(members, nextOverrides, nextPositions, zone);

  return {
    constellations: state.constellations.map((c) =>
      c.id === constellationId
        ? {
            ...c,
            layout,
            lines: nextLines,
            anchorX: anchor.anchorX,
            anchorY: anchor.anchorY,
          }
        : c
    ),
    starOverrides: nextOverrides,
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function updateStarDetailsOverride(
  state: ConstellationLayoutState,
  rawHandle: string,
  details: { label?: string | null; note?: string | null; accentColor?: string | null },
  positionsPx: Record<string, { x: number; y: number }>,
  zone: PortalExclusionZone
): ConstellationLayoutState {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return state;

  const existing = state.starOverrides[handle];
  const parent = findConstellationForStar(state.constellations, handle);
  const pos = resolveStarPositionPx(handle, state.starOverrides, positionsPx, zone);
  const norm = toNormalizedCoord(pos.x, pos.y, zone);

  const nextEntry: StarOverrideRecord = {
    x: existing?.x ?? norm.x,
    y: existing?.y ?? norm.y,
    ...(parent ? { constellationId: parent.id } : existing?.constellationId ? { constellationId: existing.constellationId } : {}),
    ...preserveOverrideMeta(existing),
  };

  if (details.label !== undefined) {
    const clean = details.label?.trim().slice(0, 60);
    if (clean) nextEntry.label = clean;
    else delete nextEntry.label;
  }
  if (details.note !== undefined) {
    const clean = details.note?.trim().slice(0, 240);
    if (clean) nextEntry.note = clean;
    else delete nextEntry.note;
  }
  if (details.accentColor !== undefined) {
    const clean = details.accentColor?.trim().toLowerCase();
    if (clean && /^#[0-9a-f]{6}$/i.test(clean)) nextEntry.accentColor = clean;
    else delete nextEntry.accentColor;
  }

  return {
    constellations: state.constellations,
    starOverrides: {
      ...state.starOverrides,
      [handle]: nextEntry,
    },
    ...(state.collections ? { collections: state.collections } : {}),
  };
}

export function createCollection(
  state: ConstellationLayoutState,
  input: { name: string; description?: string; color?: string; icon?: string },
  createId: () => string = () => `col-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
): { state: ConstellationLayoutState; collection: ConstellationCollectionRecord | null } {
  const cleanName = input.name.trim().slice(0, 80);
  if (!cleanName) return { state, collection: null };

  const collection: ConstellationCollectionRecord = {
    id: createId(),
    name: cleanName,
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 280) } : {}),
    ...(input.color?.trim() && /^#[0-9a-f]{6}$/i.test(input.color.trim())
      ? { color: input.color.trim().toLowerCase() }
      : {}),
    ...(input.icon?.trim() ? { icon: input.icon.trim().slice(0, 24) } : {}),
  };

  const nextCollections = [...(state.collections ?? []), collection];
  return {
    state: {
      constellations: state.constellations,
      starOverrides: state.starOverrides,
      collections: nextCollections,
    },
    collection,
  };
}

export function updateCollection(
  state: ConstellationLayoutState,
  collectionId: string,
  patch: { name?: string; description?: string | null; color?: string | null; icon?: string | null }
): ConstellationLayoutState {
  const nextCollections = (state.collections ?? []).map((col) => {
    if (col.id !== collectionId) return col;
    const next: ConstellationCollectionRecord = { ...col };
    if (patch.name !== undefined) {
      const clean = patch.name.trim().slice(0, 80);
      if (clean) next.name = clean;
    }
    if (patch.description !== undefined) {
      const clean = patch.description?.trim().slice(0, 280);
      if (clean) next.description = clean;
      else delete next.description;
    }
    if (patch.color !== undefined) {
      const clean = patch.color?.trim().toLowerCase();
      if (clean && /^#[0-9a-f]{6}$/i.test(clean)) next.color = clean;
      else delete next.color;
    }
    if (patch.icon !== undefined) {
      const clean = patch.icon?.trim().slice(0, 24);
      if (clean) next.icon = clean;
      else delete next.icon;
    }
    return next;
  });

  return {
    constellations: state.constellations,
    starOverrides: state.starOverrides,
    collections: nextCollections,
  };
}

export function deleteEmptyCollection(
  state: ConstellationLayoutState,
  collectionId: string
): { ok: true; state: ConstellationLayoutState } | { ok: false; error: "collection_not_empty"; state: ConstellationLayoutState } {
  const inUse = state.constellations.some((c) => c.collectionId === collectionId);
  if (inUse) {
    return { ok: false, error: "collection_not_empty", state };
  }
  return {
    ok: true,
    state: {
      constellations: state.constellations,
      starOverrides: state.starOverrides,
      collections: (state.collections ?? []).filter((col) => col.id !== collectionId),
    },
  };
}

export function assignConstellationToCollection(
  state: ConstellationLayoutState,
  constellationId: string,
  collectionId: string | null
): ConstellationLayoutState {
  const targetCollectionId = collectionId?.trim() || null;
  if (targetCollectionId && !(state.collections ?? []).some((col) => col.id === targetCollectionId)) {
    return state;
  }
  return updateConstellationMetadata(state, constellationId, { collectionId: targetCollectionId });
}

export interface StarLongPressController {
  onPointerDown(input: {
    pointerId: number;
    x: number;
    y: number;
    pointerType: string;
    isPrimary?: boolean;
    handle: string | null;
  }): void;
  onPointerMove(input: { pointerId: number; x: number; y: number }): void;
  onPointerUp(input: { pointerId: number }): { action: "select" | "none"; handle: string | null };
  onPointerCancel(input: { pointerId: number }): void;
  cancel(): void;
  isLongPressActive(): boolean;
}

export function createStarLongPressController(options: {
  holdMs?: number;
  moveThresholdPx?: number;
  onSelect?: (handle: string) => void;
  onLongPress?: (handle: string) => void;
}): StarLongPressController {
  const holdMs = options.holdMs ?? 500;
  const moveThresholdPx = options.moveThresholdPx ?? 10;

  let activePointerId: number | null = null;
  let activeHandle: string | null = null;
  let startX = 0;
  let startY = 0;
  let moved = false;
  let longPressTriggered = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const reset = () => {
    clearTimer();
    activePointerId = null;
    activeHandle = null;
    moved = false;
    longPressTriggered = false;
  };

  return {
    onPointerDown({ pointerId, x, y, pointerType, isPrimary = true, handle }) {
      if (!isPrimary || !handle || pointerType !== "touch") {
        reset();
        return;
      }
      reset();
      activePointerId = pointerId;
      activeHandle = handle;
      startX = x;
      startY = y;
      const capturedPointerId = pointerId;
      const capturedHandle = handle;

      timer = setTimeout(() => {
        timer = null;
        if (activePointerId !== capturedPointerId || moved || !activeHandle) {
          return;
        }
        longPressTriggered = true;
        options.onLongPress?.(capturedHandle);
      }, holdMs);
    },
    onPointerMove({ pointerId, x, y }) {
      if (activePointerId !== pointerId || moved) return;
      if (Math.hypot(x - startX, y - startY) > moveThresholdPx) {
        moved = true;
        clearTimer();
      }
    },
    onPointerUp({ pointerId }) {
      if (activePointerId !== pointerId) {
        return { action: "none", handle: null };
      }
      clearTimer();
      const handle = activeHandle;
      const shouldSelect = !moved && !longPressTriggered && Boolean(handle);
      reset();
      if (shouldSelect && handle) {
        options.onSelect?.(handle);
        return { action: "select", handle };
      }
      return { action: "none", handle: null };
    },
    onPointerCancel({ pointerId }) {
      if (activePointerId === pointerId) {
        reset();
      }
    },
    cancel() {
      reset();
    },
    isLongPressActive() {
      return longPressTriggered;
    },
  };
}

export interface DesktopSignInChordDetector {
  onMouseDown(
    button: number,
    buttons?: number,
    nowMs?: number
  ): { triggered: boolean; suppressContextMenu: boolean };
  onMouseUp(button: number, buttons?: number): void;
  onContextMenu(
    buttons?: number,
    nowMs?: number
  ): { suppress: boolean; suppressContextMenu: boolean };
  reset(): void;
}

export function createDesktopSignInChordDetector(
  cooldownMs = 750
): DesktopSignInChordDetector {
  let isLeftButtonDown = false;
  let suppressContextMenuUntil = 0;

  return {
    onMouseDown(button: number, buttons?: number, nowMs: number = Date.now()) {
      const leftActive =
        isLeftButtonDown || (typeof buttons === "number" && (buttons & 1) === 1);

      if (button === 0) {
        isLeftButtonDown = true;
        return { triggered: false, suppressContextMenu: false };
      }
      if (button === 2 && leftActive) {
        isLeftButtonDown = false;
        suppressContextMenuUntil = nowMs + cooldownMs;
        return { triggered: true, suppressContextMenu: true };
      }
      return { triggered: false, suppressContextMenu: false };
    },
    onMouseUp(button: number, buttons?: number) {
      if (button === 0 || (typeof buttons === "number" && (buttons & 1) === 0)) {
        isLeftButtonDown = false;
      }
    },
    onContextMenu(buttons?: number, nowMs: number = Date.now()) {
      const shouldSuppress =
        isLeftButtonDown ||
        (typeof buttons === "number" && (buttons & 1) === 1) ||
        nowMs <= suppressContextMenuUntil;
      return {
        suppress: shouldSuppress,
        suppressContextMenu: shouldSuppress,
      };
    },
    reset() {
      isLeftButtonDown = false;
      suppressContextMenuUntil = 0;
    },
  };
}

export function buildPublicYouniverseUrl(
  rawHandle: string,
  currentHost: string
): string {
  const cleanHandle = normalizeHandle(rawHandle);
  if (!cleanHandle) return "";
  const host = String(currentHost ?? "").trim().toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.includes("vercel.app")
  ) {
    return `/?@=${encodeURIComponent(cleanHandle)}&view=public`;
  }
  return `https://${cleanHandle}.itsyouonline.com/?view=public`;
}

export interface TripleTapDetector {
  registerTap(nowMs: number): { triggered: boolean; tapCount: number };
  reset(): void;
}

export function createTripleTapDetector(
  windowMs = 600,
  requiredTaps = 3
): TripleTapDetector {
  let timestamps: number[] = [];

  return {
    registerTap(nowMs: number) {
      const cutoff = nowMs - windowMs;
      timestamps = timestamps.filter((ts) => ts >= cutoff);
      timestamps.push(nowMs);
      if (timestamps.length >= requiredTaps) {
        timestamps = [];
        return { triggered: true, tapCount: requiredTaps };
      }
      return { triggered: false, tapCount: timestamps.length };
    },
    reset() {
      timestamps = [];
    },
  };
}

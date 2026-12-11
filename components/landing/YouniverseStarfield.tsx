import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  ConstellationRecord,
  PublicStarDTO,
  StarOverrideRecord,
} from "../../lib/starfieldConstellations";
import {
  buildPublicYouniverseUrl,
  computePortalExclusionZone,
  enforcePortalExclusion,
  findConstellationForStar,
  fromNormalizedCoord,
  linkOrMergeStarsIntoConstellation,
  spawnStarOutsidePortal,
  stepDriftingStar,
  translateConstellationGroup,
  updateSingleStarOverride,
  type PortalExclusionZone,
  type StarPhysicsBody,
} from "../../lib/starfieldPhysics";

export interface YouniverseStarfieldProps {
  stars: PublicStarDTO[];
  isSignedIn: boolean;
  ownedHandles: string[];
  homeverseHandle: string | null;
  constellations: ConstellationRecord[];
  starOverrides: Record<string, StarOverrideRecord>;
  newlyClaimedHandle?: string | null;
  onSelectStar?: (handle: string) => void;
  onStarInsight?: (star: PublicStarDTO) => void;
  onConstellationsChange?: (next: {
    constellations: ConstellationRecord[];
    starOverrides: Record<string, StarOverrideRecord>;
  }) => void;
}

interface ActiveDragState {
  pointerId: number;
  mode: "star" | "constellation";
  handle: string;
  clickedStarHandle: string | null;
  constellationId: string | null;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  chordCancelled: boolean;
  hoverTargetHandle: string | null;
  lastCollectedHandle: string;
  collectedSet: Set<string>;
  didCollectDuringDrag: boolean;
  groupSnapshot: Record<string, { x: number; y: number }>;
}

interface PendingStarClick {
  pointerId: number;
  handle: string;
  startX: number;
  startY: number;
  moved: boolean;
  cancelled: boolean;
}

const STAR_HIT_RADIUS_PX = 16;
const LINE_HIT_DISTANCE_PX = 10;
const MERGE_SNAP_RADIUS_PX = 30;
const CLICK_MOVE_THRESHOLD_PX = 5;

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-4) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function formatClaimDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Recently";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const YouniverseStarfield: React.FC<YouniverseStarfieldProps> = ({
  stars,
  isSignedIn,
  ownedHandles,
  homeverseHandle,
  constellations,
  starOverrides,
  newlyClaimedHandle,
  onSelectStar,
  onStarInsight,
  onConstellationsChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bodiesRef = useRef<Map<string, StarPhysicsBody>>(new Map());
  const birthTimestampsRef = useRef<Map<string, number>>(new Map());
  const zoneRef = useRef<PortalExclusionZone>(
    computePortalExclusionZone({
      width: typeof window !== "undefined" ? window.innerWidth : 1280,
      height: typeof window !== "undefined" ? window.innerHeight : 720,
    })
  );
  const dragRef = useRef<ActiveDragState | null>(null);
  const pendingClickRef = useRef<PendingStarClick | null>(null);
  const hoverHandleRef = useRef<string | null>(null);

  const [hoveredStarInfo, setHoveredStarInfo] = useState<{
    star: PublicStarDTO;
    x: number;
    y: number;
  } | null>(null);
  const [cursorMode, setCursorMode] = useState<"default" | "pointer" | "grab" | "grabbing">(
    "default"
  );

  // Refs synced with latest props for zero-staleness animation loop
  const starsRef = useRef(stars);
  starsRef.current = stars;
  const starMap = useMemo(() => {
    const map = new Map<string, PublicStarDTO>();
    for (const s of stars) {
      map.set(s.handle.toLowerCase(), s);
    }
    return map;
  }, [stars]);
  const starMapRef = useRef(starMap);
  starMapRef.current = starMap;

  const isSignedInRef = useRef(isSignedIn);
  isSignedInRef.current = isSignedIn;

  const ownedSet = useMemo(
    () => new Set(ownedHandles.map((h) => h.toLowerCase())),
    [ownedHandles]
  );
  const ownedSetRef = useRef(ownedSet);
  ownedSetRef.current = ownedSet;

  const homeverseNormalized = homeverseHandle ? homeverseHandle.toLowerCase() : null;
  const homeverseRef = useRef<string | null>(homeverseNormalized);
  homeverseRef.current = homeverseNormalized;

  const constellationsRef = useRef(constellations);
  constellationsRef.current = constellations;
  const starOverridesRef = useRef(starOverrides);
  starOverridesRef.current = starOverrides;
  const onChangeRef = useRef(onConstellationsChange);
  onChangeRef.current = onConstellationsChange;
  const onSelectStarRef = useRef(onSelectStar);
  onSelectStarRef.current = onSelectStar;
  const onStarInsightRef = useRef(onStarInsight);
  onStarInsightRef.current = onStarInsight;
  const [statCardStar, setStatCardStar] = useState<PublicStarDTO | null>(null);
  const lastTouchTapRef = useRef<{ handle: string; at: number } | null>(null);

  const activateStarSelection = (handle: string, pointerType: string) => {
    const dto = starMapRef.current.get(handle.toLowerCase());
    if (!dto) return;
    if (pointerType === "touch") {
      const now = Date.now();
      const prev = lastTouchTapRef.current;
      if (prev && prev.handle === dto.handle && now - prev.at <= 450) {
        lastTouchTapRef.current = null;
        setStatCardStar(dto);
        return;
      }
      lastTouchTapRef.current = { handle: dto.handle, at: now };
      const body = bodiesRef.current.get(dto.handle.toLowerCase());
      if (body) {
        setHoveredStarInfo({ star: dto, x: body.x, y: body.y });
      }
      onStarInsightRef.current?.(dto);
      return;
    }
    setStatCardStar(dto);
  };

  // Cancel any pending star click if the user right-clicks (e.g. desktop sign-in chord)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cancelPendingClickOnChord = (e: MouseEvent) => {
      if (e.button === 2 || (e.buttons & 2) === 2) {
        if (dragRef.current) dragRef.current.chordCancelled = true;
        if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
      }
    };
    window.addEventListener("mousedown", cancelPendingClickOnChord, { capture: true });
    return () => {
      window.removeEventListener("mousedown", cancelPendingClickOnChord, { capture: true });
    };
  }, []);

  // Record birth shimmer timestamps when a star is newly claimed or added as pending
  useEffect(() => {
    const now = performance.now();
    if (newlyClaimedHandle) {
      birthTimestampsRef.current.set(newlyClaimedHandle.toLowerCase(), now);
    }
    for (const s of stars) {
      const h = s.handle.toLowerCase();
      if (s.status === "pending" && !birthTimestampsRef.current.has(h)) {
        birthTimestampsRef.current.set(h, now);
      }
    }
  }, [stars, newlyClaimedHandle]);

  // Sync physics bodies whenever star list, sign-in state, or saved overrides update
  useEffect(() => {
    const zone = zoneRef.current;
    const nextMap = new Map<string, StarPhysicsBody>();

    stars.forEach((star, idx) => {
      const h = star.handle.toLowerCase();
      const existing = bodiesRef.current.get(h);
      const base = existing ?? {
        handle: h,
        ...spawnStarOutsidePortal(h, zone, idx),
      };

      const safePos = enforcePortalExclusion(base.x, base.y, zone);
      const override = isSignedIn ? starOverrides[h] : undefined;

      let targetX: number | undefined;
      let targetY: number | undefined;
      if (isSignedIn && override && Number.isFinite(override.x) && Number.isFinite(override.y)) {
        const mapped = fromNormalizedCoord(override.x, override.y, zone);
        targetX = mapped.x;
        targetY = mapped.y;
      }

      nextMap.set(h, {
        ...base,
        x: safePos.x,
        y: safePos.y,
        targetX,
        targetY,
      });
    });

    bodiesRef.current = nextMap;
  }, [stars, isSignedIn, starOverrides, constellations]);

  // Animation loop & canvas sizing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const nextZone = computePortalExclusionZone({ width, height });
      zoneRef.current = nextZone;

      // Keep all existing bodies & targets strictly outside the updated portal zone
      const signedIn = isSignedInRef.current;
      const overrides = starOverridesRef.current;
      bodiesRef.current.forEach((body, h) => {
        const safe = enforcePortalExclusion(body.x, body.y, nextZone);
        body.x = safe.x;
        body.y = safe.y;
        const ov = signedIn ? overrides[h] : undefined;
        if (signedIn && ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
          const mapped = fromNormalizedCoord(ov.x, ov.y, nextZone);
          body.targetX = mapped.x;
          body.targetY = mapped.y;
        }
      });
    };

    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTime) / 1000));
      lastTime = nowMs;
      const tSec = nowMs / 1000;
      const zone = zoneRef.current;
      const signedIn = isSignedInRef.current;
      const drag = dragRef.current;

      // 1. Step physics for non-dragged stars
      bodiesRef.current.forEach((body, h) => {
        const isDraggedStar =
          drag &&
          ((drag.mode === "star" && drag.handle === h) ||
            (drag.mode === "constellation" && drag.groupSnapshot[h] !== undefined));
        if (isDraggedStar) return;

        const stepped = stepDriftingStar(body, zone, dt, {
          morphToTarget:
            signedIn &&
            typeof body.targetX === "number" &&
            typeof body.targetY === "number",
          timeSeconds: tSec,
        });
        bodiesRef.current.set(h, stepped);
      });

      // Keep hover card anchored gently while hovered
      if (hoverHandleRef.current && !drag) {
        const hoveredBody = bodiesRef.current.get(hoverHandleRef.current);
        const hoveredDto = starMapRef.current.get(hoverHandleRef.current);
        if (hoveredBody && hoveredDto) {
          setHoveredStarInfo((prev) => {
            if (!prev || prev.star.handle.toLowerCase() !== hoverHandleRef.current) {
              return { star: hoveredDto, x: hoveredBody.x, y: hoveredBody.y };
            }
            if (Math.hypot(prev.x - hoveredBody.x, prev.y - hoveredBody.y) < 0.75) {
              return prev;
            }
            return { star: hoveredDto, x: hoveredBody.x, y: hoveredBody.y };
          });
        }
      }

      // 2. Render sky
      ctx.clearRect(0, 0, zone.width, zone.height);

      // Draw constellation stardust lines (signed-in only)
      if (signedIn && constellationsRef.current.length > 0) {
        for (const group of constellationsRef.current) {
          for (const [rawA, rawB] of group.lines) {
            const a = bodiesRef.current.get(rawA.toLowerCase());
            const b = bodiesRef.current.get(rawB.toLowerCase());
            if (!a || !b) continue;

            const isGroupOwned =
              ownedSetRef.current.has(a.handle) || ownedSetRef.current.has(b.handle);
            const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
            if (isGroupOwned) {
              grad.addColorStop(0, "rgba(96, 165, 250, 0.42)");
              grad.addColorStop(0.5, "rgba(186, 230, 253, 0.58)");
              grad.addColorStop(1, "rgba(96, 165, 250, 0.42)");
            } else {
              grad.addColorStop(0, "rgba(253, 230, 138, 0.24)");
              grad.addColorStop(0.5, "rgba(255, 248, 220, 0.40)");
              grad.addColorStop(1, "rgba(253, 230, 138, 0.24)");
            }

            ctx.save();
            ctx.strokeStyle = grad;
            ctx.lineWidth = isGroupOwned ? 1.25 : 0.95;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Draw live magnetic tether line while dragging onto another star
      if (signedIn && drag?.hoverTargetHandle) {
        const fromBody = bodiesRef.current.get(drag.handle);
        const toBody = bodiesRef.current.get(drag.hoverTargetHandle);
        if (fromBody && toBody) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "rgba(103, 232, 249, 0.85)";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(fromBody.x, fromBody.y);
          ctx.lineTo(toBody.x, toBody.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Draw individual stars
      bodiesRef.current.forEach((body, h) => {
        const dto = starMapRef.current.get(h);
        if (!dto) return;

        const isOwned = signedIn && ownedSetRef.current.has(h);
        const isHomeverse = signedIn && homeverseRef.current === h;
        const isPending = dto.status === "pending";
        const isHovered = hoverHandleRef.current === h || drag?.hoverTargetHandle === h;

        const twinkle =
          0.66 + 0.34 * Math.sin(tSec * (isPending ? 2.8 : 1.7) + body.phase);

        // Birth shimmer ring for recently claimed stars (first 2.4s)
        const birthAt = birthTimestampsRef.current.get(h);
        if (birthAt !== undefined) {
          const ageMs = nowMs - birthAt;
          if (ageMs >= 0 && ageMs < 2400) {
            const p = ageMs / 2400;
            const ringR = 5 + p * 22;
            ctx.save();
            ctx.strokeStyle = `rgba(254, 243, 199, ${(1 - p) * 0.7})`;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(body.x, body.y, ringR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Glow halo
        const glowRadius = isHomeverse
          ? 20
          : isOwned
            ? 12.5
            : isHovered
              ? 11
              : isPending
                ? 9.5
                : 7.5;

        const halo = ctx.createRadialGradient(body.x, body.y, 0, body.x, body.y, glowRadius);
        if (isHomeverse) {
          halo.addColorStop(0, `rgba(224, 242, 254, ${0.98 * twinkle})`);
          halo.addColorStop(0.28, `rgba(96, 165, 250, ${0.72 * twinkle})`);
          halo.addColorStop(0.65, `rgba(56, 189, 248, ${0.26 * twinkle})`);
          halo.addColorStop(1, "rgba(56, 189, 248, 0)");
        } else if (isOwned) {
          halo.addColorStop(0, `rgba(219, 234, 254, ${0.9 * twinkle})`);
          halo.addColorStop(0.35, `rgba(96, 165, 250, ${0.52 * twinkle})`);
          halo.addColorStop(1, "rgba(59, 130, 246, 0)");
        } else {
          // Warm white with subtle yellow tint
          halo.addColorStop(0, `rgba(255, 252, 235, ${0.88 * twinkle})`);
          halo.addColorStop(0.42, `rgba(254, 235, 174, ${0.34 * twinkle})`);
          halo.addColorStop(1, "rgba(254, 235, 174, 0)");
        }

        ctx.save();
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(body.x, body.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();

        // Star core
        const coreRadius = isHomeverse ? 2.9 : isOwned ? 2.15 : isHovered ? 2.1 : 1.55;
        ctx.fillStyle = isHomeverse
          ? "#f0f9ff"
          : isOwned
            ? "#dbeafe"
            : "#fffbeb";
        ctx.beginPath();
        ctx.arc(body.x, body.y, coreRadius, 0, Math.PI * 2);
        ctx.fill();

        // Delicate 4-point flare on the Homeverse star
        if (isHomeverse) {
          const flareLen = 9 + Math.sin(tSec * 2.1 + body.phase) * 1.5;
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.7 * twinkle})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(body.x - flareLen, body.y);
          ctx.lineTo(body.x + flareLen, body.y);
          ctx.moveTo(body.x, body.y - flareLen);
          ctx.lineTo(body.x, body.y + flareLen);
          ctx.stroke();
        }

        // Subtle selection/target ring on hover or merge snap
        if (isHovered) {
          ctx.strokeStyle = isOwned
            ? "rgba(125, 211, 252, 0.72)"
            : "rgba(254, 240, 199, 0.65)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(body.x, body.y, isHomeverse ? 7.5 : 5.5, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.restore();
      });

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const findStarAt = (
    x: number,
    y: number,
    maxDist: number,
    excludeHandle?: string
  ): StarPhysicsBody | null => {
    let best: StarPhysicsBody | null = null;
    let bestDist = maxDist;
    bodiesRef.current.forEach((body, h) => {
      if (excludeHandle && h === excludeHandle) return;
      const d = Math.hypot(body.x - x, body.y - y);
      if (d <= bestDist) {
        bestDist = d;
        best = body;
      }
    });
    return best;
  };

  const findConstellationLineAt = (x: number, y: number): ConstellationRecord | null => {
    for (const group of constellationsRef.current) {
      for (const [rawA, rawB] of group.lines) {
        const a = bodiesRef.current.get(rawA.toLowerCase());
        const b = bodiesRef.current.get(rawB.toLowerCase());
        if (!a || !b) continue;
        if (distanceToSegment(x, y, a.x, a.y, b.x, b.y) <= LINE_HIT_DISTANCE_PX) {
          return group;
        }
      }
    }
    return null;
  };

  const snapshotPositionsPx = (): Record<string, { x: number; y: number }> => {
    const out: Record<string, { x: number; y: number }> = {};
    bodiesRef.current.forEach((body, h) => {
      out[h] = { x: body.x, y: body.y };
    });
    return out;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 || (e.buttons & 2) === 2) {
      if (dragRef.current) dragRef.current.chordCancelled = true;
      if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
      return;
    }

    if (e.button !== 0) return;

    const x = e.clientX;
    const y = e.clientY;
    const hitStar = findStarAt(x, y, STAR_HIT_RADIUS_PX);

    if (!isSignedInRef.current) {
      if (hitStar) {
        pendingClickRef.current = {
          pointerId: e.pointerId,
          handle: hitStar.handle,
          startX: x,
          startY: y,
          moved: false,
          cancelled: false,
        };
      } else {
        pendingClickRef.current = null;
      }
      return;
    }

    const hitLineGroup = hitStar ? null : findConstellationLineAt(x, y);

    if (!hitStar && !hitLineGroup) {
      // Leave empty-sky clicks uncaptured so the desktop secret sign-in chord
      // and underlying canvas feel completely natural.
      return;
    }

    const canvas = canvasRef.current;
    if (canvas && typeof canvas.setPointerCapture === "function") {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
    }

    if (hitStar) {
      const parentGroup = !e.altKey
        ? findConstellationForStar(constellationsRef.current, hitStar.handle)
        : null;
      const snapshot: Record<string, { x: number; y: number }> = {};
      const collectedSet = new Set<string>([hitStar.handle.toLowerCase()]);
      if (parentGroup) {
        for (const member of parentGroup.starHandles) {
          const m = member.toLowerCase();
          collectedSet.add(m);
          const b = bodiesRef.current.get(m);
          if (b) snapshot[m] = { x: b.x, y: b.y };
        }
      }
      dragRef.current = {
        pointerId: e.pointerId,
        mode: parentGroup ? "constellation" : "star",
        handle: hitStar.handle,
        clickedStarHandle: hitStar.handle,
        constellationId: parentGroup?.id ?? null,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        moved: false,
        chordCancelled: false,
        hoverTargetHandle: null,
        lastCollectedHandle: hitStar.handle.toLowerCase(),
        collectedSet,
        didCollectDuringDrag: false,
        groupSnapshot: snapshot,
      };
    } else if (hitLineGroup) {
      const snapshot: Record<string, { x: number; y: number }> = {};
      const collectedSet = new Set<string>();
      for (const member of hitLineGroup.starHandles) {
        const m = member.toLowerCase();
        collectedSet.add(m);
        const b = bodiesRef.current.get(m);
        if (b) snapshot[m] = { x: b.x, y: b.y };
      }
      const primaryHandle = hitLineGroup.starHandles[0]?.toLowerCase() ?? "";
      dragRef.current = {
        pointerId: e.pointerId,
        mode: "constellation",
        handle: primaryHandle,
        clickedStarHandle: null,
        constellationId: hitLineGroup.id,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        moved: false,
        chordCancelled: false,
        hoverTargetHandle: null,
        lastCollectedHandle: primaryHandle,
        collectedSet,
        didCollectDuringDrag: false,
        groupSnapshot: snapshot,
      };
    }

    setHoveredStarInfo(null);
    setCursorMode("grabbing");
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const x = e.clientX;
    const y = e.clientY;
    const pendingClick = pendingClickRef.current;
    if (
      pendingClick &&
      pendingClick.pointerId === e.pointerId &&
      Math.hypot(x - pendingClick.startX, y - pendingClick.startY) > CLICK_MOVE_THRESHOLD_PX
    ) {
      pendingClick.moved = true;
    }

    const drag = dragRef.current;
    const zone = zoneRef.current;

    if (drag && drag.pointerId === e.pointerId) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (Math.hypot(dx, dy) > CLICK_MOVE_THRESHOLD_PX) {
        drag.moved = true;
      }
      if (!drag.moved) {
        return;
      }
      drag.lastX = x;
      drag.lastY = y;

      const collectStarDuringDrag = (targetHandle: string) => {
        const targetLower = targetHandle.toLowerCase();
        if (drag.collectedSet.has(targetLower)) return;
        const positions = snapshotPositionsPx();
        const nextState = linkOrMergeStarsIntoConstellation(
          {
            constellations: constellationsRef.current,
            starOverrides: starOverridesRef.current,
          },
          drag.lastCollectedHandle,
          targetLower,
          positions,
          zone
        );
        constellationsRef.current = nextState.constellations;
        starOverridesRef.current = nextState.starOverrides;
        drag.lastCollectedHandle = targetLower;
        drag.didCollectDuringDrag = true;
        drag.hoverTargetHandle = targetLower;

        const mergedGroup = findConstellationForStar(nextState.constellations, drag.handle);
        if (mergedGroup) {
          for (const m of mergedGroup.starHandles) {
            drag.collectedSet.add(m.toLowerCase());
          }
          if (drag.mode === "constellation") {
            drag.constellationId = mergedGroup.id;
          }
        } else {
          drag.collectedSet.add(targetLower);
        }
      };

      if (drag.mode === "star") {
        const body = bodiesRef.current.get(drag.handle);
        if (body) {
          const safe = enforcePortalExclusion(x, y, zone);
          body.x = safe.x;
          body.y = safe.y;
          body.targetX = safe.x;
          body.targetY = safe.y;
          const snapTarget = findStarAt(safe.x, safe.y, MERGE_SNAP_RADIUS_PX, drag.handle);
          if (snapTarget && !drag.collectedSet.has(snapTarget.handle.toLowerCase())) {
            collectStarDuringDrag(snapTarget.handle);
          } else {
            drag.hoverTargetHandle = snapTarget?.handle ?? null;
          }
        }
      } else if (drag.mode === "constellation") {
        Object.entries(drag.groupSnapshot).forEach(([member, origin]) => {
          const body = bodiesRef.current.get(member);
          if (!body) return;
          const safe = enforcePortalExclusion(origin.x + dx, origin.y + dy, zone);
          body.x = safe.x;
          body.y = safe.y;
          body.targetX = safe.x;
          body.targetY = safe.y;
        });

        const primaryBody = bodiesRef.current.get(drag.handle);
        if (primaryBody) {
          let snapTarget: StarPhysicsBody | null = null;
          let bestDist = MERGE_SNAP_RADIUS_PX;
          bodiesRef.current.forEach((candidate, ch) => {
            if (drag.collectedSet.has(ch)) return;
            const d = Math.hypot(candidate.x - primaryBody.x, candidate.y - primaryBody.y);
            if (d <= bestDist) {
              bestDist = d;
              snapTarget = candidate;
            }
          });
          if (snapTarget) {
            collectStarDuringDrag((snapTarget as StarPhysicsBody).handle);
          } else {
            drag.hoverTargetHandle = null;
          }
        }
      }
      return;
    }

    const hit = findStarAt(x, y, 15);
    if (hit) {
      hoverHandleRef.current = hit.handle;
      const dto = starMapRef.current.get(hit.handle);
      if (dto) {
        setHoveredStarInfo({ star: dto, x: hit.x, y: hit.y });
      }
      setCursorMode(isSignedInRef.current ? "grab" : "pointer");
    } else {
      hoverHandleRef.current = null;
      setHoveredStarInfo(null);
      if (isSignedInRef.current && findConstellationLineAt(x, y)) {
        setCursorMode("grab");
      } else {
        setCursorMode("default");
      }
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isCancel = e.type === "pointercancel";

    if (!isCancel && e.button !== 0) {
      if (dragRef.current) dragRef.current.chordCancelled = true;
      if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
      return;
    }

    const pendingClick = pendingClickRef.current;
    if (pendingClick && pendingClick.pointerId === e.pointerId) {
      pendingClickRef.current = null;
      if (!isCancel && !pendingClick.moved && !pendingClick.cancelled) {
        activateStarSelection(pendingClick.handle, e.pointerType);
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setCursorMode("default");

    const canvas = canvasRef.current;
    if (canvas && typeof canvas.releasePointerCapture === "function") {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (isCancel) return;

    if (!drag.moved) {
      if (!drag.chordCancelled && drag.clickedStarHandle) {
        activateStarSelection(drag.clickedStarHandle, e.pointerType);
      }
      return;
    }

    if (!isSignedInRef.current) return;

    const zone = zoneRef.current;
    const positions = snapshotPositionsPx();
    const currentState = {
      constellations: constellationsRef.current,
      starOverrides: starOverridesRef.current,
    };

    let nextState = currentState;

    if (drag.hoverTargetHandle && !drag.collectedSet.has(drag.hoverTargetHandle.toLowerCase())) {
      nextState = linkOrMergeStarsIntoConstellation(
        currentState,
        drag.lastCollectedHandle,
        drag.hoverTargetHandle,
        positions,
        zone
      );
    }

    if (drag.mode === "star") {
      const body = bodiesRef.current.get(drag.handle);
      if (body) {
        nextState = updateSingleStarOverride(
          nextState,
          drag.handle,
          body.x,
          body.y,
          zone
        );
      }
    } else if (drag.mode === "constellation" && drag.constellationId) {
      const dx = drag.lastX - drag.startX;
      const dy = drag.lastY - drag.startY;
      nextState = translateConstellationGroup(
        nextState,
        drag.constellationId,
        dx,
        dy,
        drag.groupSnapshot,
        zone
      );
    }

    onChangeRef.current?.(nextState);
  };

  const handlePointerLeave = () => {
    if (!dragRef.current) {
      hoverHandleRef.current = null;
      setHoveredStarInfo(null);
      setCursorMode("default");
    }
  };

  const hoveredCardPos = useMemo(() => {
    if (!hoveredStarInfo || typeof window === "undefined") return null;
    const cardW = 228;
    const cardH = 144;
    const pad = 14;
    let left = hoveredStarInfo.x + 14;
    let top = hoveredStarInfo.y - cardH - 10;
    if (left + cardW > window.innerWidth - pad) {
      left = hoveredStarInfo.x - cardW - 14;
    }
    if (left < pad) left = pad;
    if (top < pad) {
      top = hoveredStarInfo.y + 16;
    }
    if (top + cardH > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - cardH - pad);
    }
    return { left, top };
  }, [hoveredStarInfo]);

  return (
    <div className="fixed inset-0 z-[15] pointer-events-none select-none">
      <canvas
        ref={canvasRef}
        data-starfield-canvas="true"
        data-starfield-gesture="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={handlePointerLeave}
        style={{ cursor: cursorMode, touchAction: isSignedIn ? "none" : "auto" }}
        className="block w-full h-full pointer-events-auto"
      />

      {hoveredStarInfo && hoveredCardPos && (
        <div
          role="status"
          className="fixed z-30 pointer-events-none w-[224px] rounded-xl border border-white/15 bg-black/65 px-3 py-2.5 text-left backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.65)]"
          style={{ left: hoveredCardPos.left, top: hoveredCardPos.top }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-xs font-semibold text-white">
              @{hoveredStarInfo.star.handle}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {isSignedIn && homeverseNormalized === hoveredStarInfo.star.handle.toLowerCase() ? (
                <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider text-sky-200">
                  Homeverse
                </span>
              ) : isSignedIn && ownedSet.has(hoveredStarInfo.star.handle.toLowerCase()) ? (
                <span className="rounded-full border border-blue-400/40 bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider text-blue-200">
                  Owned
                </span>
              ) : null}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider ${
                  hoveredStarInfo.star.status === "verified"
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "bg-amber-500/15 text-amber-200 border border-amber-500/30"
                }`}
              >
                {hoveredStarInfo.star.status}
              </span>
            </div>
          </div>

          <div className="mt-0.5 truncate text-[11px] text-white/80">
            {hoveredStarInfo.star.displayName}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-white/45">
            <span className="capitalize">{hoveredStarInfo.star.identityType}</span>
            <span>{formatClaimDate(hoveredStarInfo.star.claimedAt)}</span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-white/10 pt-1.5 text-[10px] font-mono">
            <div className="text-white/60">
              Widgets:{" "}
              <span className="text-white/95 font-semibold">
                {hoveredStarInfo.star.publishedWidgetCount}
              </span>
            </div>
            <div className="text-white/60 text-right">
              Portfolio:{" "}
              <span className="text-white/95 font-semibold">
                {hoveredStarInfo.star.purchasedYouniverses?.length || 1}
              </span>
            </div>
          </div>

          {hoveredStarInfo.star.foundingTier && (
            <div className="mt-1.5 text-[9px] font-mono uppercase tracking-wider text-amber-300/90">
              {hoveredStarInfo.star.foundingTier}
            </div>
          )}

          <div className="mt-1.5 text-[9px] font-mono uppercase tracking-wider text-sky-300/75">
            Click for Younique Stat Card
          </div>
        </div>
      )}

      {/* Pop-Out Younique Stat Card */}
      {statCardStar && (
        <div
          className="fixed inset-0 z-40 pointer-events-auto flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setStatCardStar(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Younique Stat Card for @${statCardStar.handle}`}
            data-testid="younique-stat-card"
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#060913]/95 p-5 text-left shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-white truncate">
                    @{statCardStar.handle}
                  </span>
                  <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-sky-200">
                    Homeverse
                  </span>
                  {statCardStar.foundingTier && (
                    <span className="rounded-full border border-amber-300/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-amber-200">
                      {statCardStar.foundingTier}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-white/75 truncate">
                  {statCardStar.displayName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Younique Stat Card"
                onClick={() => setStatCardStar(null)}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-mono text-white/60 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* Younique Stats */}
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-center font-mono">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/45">
                  Youniverses
                </div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {statCardStar.purchasedYouniverses?.length || 1}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/45">
                  Widgets
                </div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {statCardStar.publishedWidgetCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/45">
                  Collections
                </div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {statCardStar.collectionPointCount}
                </div>
              </div>
            </div>

            {/* Purchased Youniverses Portfolio */}
            <div className="mt-4">
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-white/45 mb-2">
                Younique Portfolio
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {(
                  statCardStar.purchasedYouniverses &&
                  statCardStar.purchasedYouniverses.length > 0
                    ? statCardStar.purchasedYouniverses
                    : [
                        {
                          handle: statCardStar.handle,
                          displayName: statCardStar.displayName,
                          isHomeverse: true,
                          publishedWidgetCount: statCardStar.publishedWidgetCount,
                        },
                      ]
                ).map((item) => {
                  const destUrl =
                    typeof window !== "undefined"
                      ? buildPublicYouniverseUrl(item.handle, window.location.hostname)
                      : `https://${item.handle}.itsyouonline.com`;
                  return (
                    <a
                      key={item.handle}
                      href={destUrl}
                      onClick={(e) => {
                        if (onSelectStarRef.current) {
                          e.preventDefault();
                          setStatCardStar(null);
                          onSelectStarRef.current(item.handle);
                        }
                      }}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 hover:border-cyan-400/40 hover:bg-cyan-400/[0.06] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-white truncate">
                            @{item.handle}
                          </span>
                          <span className="text-[9px] font-mono uppercase tracking-wider text-white/45">
                            {item.isHomeverse ? "Homeverse" : "Purchased"}
                          </span>
                        </div>
                        <div className="text-[10px] text-white/55 truncate">
                          {item.handle}.itsyouonline.com
                        </div>
                      </div>
                      <span className="shrink-0 text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                        Enter -&gt;
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default YouniverseStarfield;

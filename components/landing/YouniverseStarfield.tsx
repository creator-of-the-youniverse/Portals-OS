import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { List, MoreVertical, Sparkles, Telescope, X } from "lucide-react";
import { useAccessibleDialog } from "../../hooks/useAccessibleDialog";
import {
  detectSystemReducedMotion,
  loadAtomPreferences,
  subscribeAtomPreferences,
} from "../../lib/atomPreferences";
import type {
  ConstellationCollectionRecord,
  ConstellationLayoutMode,
  ConstellationRecord,
  PublicStarDTO,
  StarOverrideRecord,
} from "../../lib/starfieldConstellations";
import {
  applyConstellationLayout,
  assignConstellationToCollection,
  assignStarToConstellation,
  buildPublicYouniverseUrl,
  computePortalExclusionZone,
  createCollection,
  createConstellation,
  createStarLongPressController,
  deleteConstellation,
  deleteEmptyCollection,
  enforcePortalExclusion,
  findConstellationForStar,
  fromNormalizedCoord,
  linkOrMergeStarsIntoConstellation,
  releaseStarFromConstellation,
  reorderConstellationStars,
  spawnStarOutsidePortal,
  stepDriftingStar,
  translateConstellationGroup,
  updateCollection,
  updateConstellationMetadata,
  updateSingleStarOverride,
  updateStarDetailsOverride,
  type ConstellationLayoutState,
  type PortalExclusionZone,
  type StarPhysicsBody,
} from "../../lib/starfieldPhysics";
import {
  buildEmptySkyContextActions,
  buildStarContextActions,
  type EmptySkyActionId,
  type StarActionId,
} from "../../lib/starfieldActions";
import { StarfieldContextMenu } from "./StarfieldContextMenu";
import { MultiverseObservatoryWindow } from "./MultiverseObservatoryWindow";
import { ConstellationManagerModal, StarDetailsModal } from "./ConstellationManagerModal";

export interface PortalExclusionOverride {
  centerX: number;
  centerY: number;
  portalRadius: number;
  exclusionRadius: number;
}

export interface ConstellationChangePayload {
  constellations: ConstellationRecord[];
  starOverrides: Record<string, StarOverrideRecord>;
  collections?: ConstellationCollectionRecord[];
}

export type ConstellationPersistResult = { ok: boolean; error?: string } | void;

export interface YouniverseStarfieldProps {
  stars: PublicStarDTO[];
  isSignedIn: boolean;
  ownedHandles: string[];
  homeverseHandle: string | null;
  constellations: ConstellationRecord[];
  starOverrides: Record<string, StarOverrideRecord>;
  collections?: ConstellationCollectionRecord[];
  newlyClaimedHandle?: string | null;
  portalExclusionOverride?: PortalExclusionOverride | null;
  onSelectStar?: (handle: string) => void;
  onStarInsight?: (star: PublicStarDTO) => void;
  onRequestSignIn?: () => void;
  onConstellationsChange?: (
    next: ConstellationChangePayload
  ) => Promise<ConstellationPersistResult> | ConstellationPersistResult;
}

function hexToRgba(hex: string | undefined, alpha: number, fallback: string): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
  const clean = hex.slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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
  collections = [],
  newlyClaimedHandle,
  portalExclusionOverride = null,
  onSelectStar,
  onStarInsight,
  onRequestSignIn,
  onConstellationsChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bodiesRef = useRef<Map<string, StarPhysicsBody>>(new Map());
  const birthTimestampsRef = useRef<Map<string, number>>(new Map());
  const portalOverrideRef = useRef<PortalExclusionOverride | null>(portalExclusionOverride);
  portalOverrideRef.current = portalExclusionOverride;
  const zoneRef = useRef<PortalExclusionZone>(
    computePortalExclusionZone({
      width: typeof window !== "undefined" ? window.innerWidth : 1280,
      height: typeof window !== "undefined" ? window.innerHeight : 720,
      ...(portalExclusionOverride ?? {}),
    })
  );
  const dragRef = useRef<ActiveDragState | null>(null);
  const pendingClickRef = useRef<PendingStarClick | null>(null);
  const hoverHandleRef = useRef<string | null>(null);
  const chordSuppressUntilRef = useRef<number>(0);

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
  const starOverridesRef = useRef(starOverrides);
  const collectionsRef = useRef(collections);
  const dragStartSnapshotRef = useRef<{
    constellations: ConstellationRecord[];
    starOverrides: Record<string, StarOverrideRecord>;
    collections: ConstellationCollectionRecord[];
  } | null>(null);
  const onChangeRef = useRef(onConstellationsChange);
  onChangeRef.current = onConstellationsChange;
  const onSelectStarRef = useRef(onSelectStar);
  onSelectStarRef.current = onSelectStar;
  const onStarInsightRef = useRef(onStarInsight);
  onStarInsightRef.current = onStarInsight;
  const onRequestSignInRef = useRef(onRequestSignIn);
  onRequestSignInRef.current = onRequestSignIn;

  const [statCardStar, setStatCardStar] = useState<PublicStarDTO | null>(null);
  const statCardOpenedAtRef = useRef<number>(0);
  const backdropPointerDownRef = useRef<boolean>(false);
  const statCardDialogRef = useRef<HTMLDivElement>(null);
  const explorerDialogRef = useRef<HTMLDivElement>(null);
  const explorerButtonRef = useRef<HTMLButtonElement>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const reducedMotionRef = useRef<boolean>(
    detectSystemReducedMotion() || loadAtomPreferences().reducedMotion
  );

  useEffect(() => {
    const syncReduced = () => {
      reducedMotionRef.current =
        detectSystemReducedMotion() || loadAtomPreferences().reducedMotion;
    };
    const unsubPrefs = subscribeAtomPreferences((next) => {
      reducedMotionRef.current = next.reducedMotion || detectSystemReducedMotion();
    });
    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    mq?.addEventListener?.("change", syncReduced);
    return () => {
      unsubPrefs();
      mq?.removeEventListener?.("change", syncReduced);
    };
  }, []);

  const [contextMenu, setContextMenu] = useState<
    | { kind: "star"; star: PublicStarDTO; x: number; y: number }
    | { kind: "empty"; x: number; y: number }
    | null
  >(null);
  const [observatoryState, setObservatoryState] = useState<{
    open: boolean;
    starHandle: string | null;
  }>({ open: false, starHandle: null });
  const [managerState, setManagerState] = useState<{
    open: boolean;
    tab: "constellations" | "collections";
    constellationId: string | null;
    starHandle: string | null;
  }>({ open: false, tab: "constellations", constellationId: null, starHandle: null });
  const [starDetailsTarget, setStarDetailsTarget] = useState<PublicStarDTO | null>(null);
  const [activeCollectionFilter, setActiveCollectionFilter] = useState<string | null>(null);
  const activeCollectionFilterRef = useRef<string | null>(null);
  activeCollectionFilterRef.current = activeCollectionFilter;

  const [shapingState, setShapingState] = useState<{
    constellationId: string;
    snapshot: {
      constellations: ConstellationRecord[];
      starOverrides: Record<string, StarOverrideRecord>;
      collections: ConstellationCollectionRecord[];
    };
    draft: {
      constellations: ConstellationRecord[];
      starOverrides: Record<string, StarOverrideRecord>;
    };
    undoStack: Array<{
      constellations: ConstellationRecord[];
      starOverrides: Record<string, StarOverrideRecord>;
    }>;
  } | null>(null);
  const [nudgeStarHandle, setNudgeStarHandle] = useState<string>("");
  const shapingIdRef = useRef<string | null>(null);
  shapingIdRef.current = shapingState?.constellationId ?? null;

  // Keep refs synced with props unless actively shaping in draft mode
  if (!shapingState) {
    constellationsRef.current = constellations;
    starOverridesRef.current = starOverrides;
    collectionsRef.current = collections;
  } else {
    constellationsRef.current = shapingState.draft.constellations;
    starOverridesRef.current = shapingState.draft.starOverrides;
  }

  // Close owner-only UI cleanly if session signs out / expires
  useEffect(() => {
    if (!isSignedIn) {
      setManagerState({ open: false, tab: "constellations", constellationId: null, starHandle: null });
      setStarDetailsTarget(null);
      setShapingState(null);
      setContextMenu(null);
      setActiveCollectionFilter(null);
    }
  }, [isSignedIn]);

  const [persistError, setPersistError] = useState<string | null>(null);
  const [isSavingState, setIsSavingState] = useState(false);

  const openStatCardForStar = useCallback((dto: PublicStarDTO) => {
    statCardOpenedAtRef.current = performance.now();
    backdropPointerDownRef.current = false;
    setStatCardStar(dto);
  }, []);

  const longPressControllerRef = useRef(
    createStarLongPressController({
      holdMs: 500,
      moveThresholdPx: 10,
      onSelect: (handle) => {
        const dto = starMapRef.current.get(handle.toLowerCase());
        if (!dto) return;
        const body = bodiesRef.current.get(dto.handle.toLowerCase());
        if (body) {
          setHoveredStarInfo({ star: dto, x: body.x, y: body.y });
        }
        onStarInsightRef.current?.(dto);
      },
      onLongPress: (handle) => {
        const dto = starMapRef.current.get(handle.toLowerCase());
        if (!dto) return;
        dragRef.current = null;
        pendingClickRef.current = null;
        setCursorMode("default");
        openStatCardForStar(dto);
      },
    })
  );

  useEffect(() => {
    const controller = longPressControllerRef.current;
    return () => {
      controller.cancel();
    };
  }, []);

  // Cancel any pending star click if the user right-clicks (e.g. desktop sign-in chord)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cancelPendingClickOnChord = (e: MouseEvent) => {
      if (e.button === 2 || (e.buttons & 2) === 2) {
        if ((e.buttons & 1) === 1) {
          chordSuppressUntilRef.current = Date.now() + 800;
        }
        if (dragRef.current) dragRef.current.chordCancelled = true;
        if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
        longPressControllerRef.current.cancel();
      }
    };
    window.addEventListener("mousedown", cancelPendingClickOnChord, { capture: true });
    return () => {
      window.removeEventListener("mousedown", cancelPendingClickOnChord, { capture: true });
    };
  }, []);

  useAccessibleDialog({
    isOpen: Boolean(statCardStar),
    containerRef: statCardDialogRef,
    fallbackReturnFocusRef: explorerButtonRef,
    trapFocus: !contextMenu && !managerState.open && !starDetailsTarget,
    onClose: () => {
      if (!contextMenu && !managerState.open && !starDetailsTarget) {
        setStatCardStar(null);
      }
    },
  });

  useAccessibleDialog({
    isOpen: explorerOpen,
    containerRef: explorerDialogRef,
    onClose: () => setExplorerOpen(false),
  });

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

  // Update portal exclusion dynamically when responsive Gateway layout changes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nextZone = computePortalExclusionZone({
      width: window.innerWidth,
      height: window.innerHeight,
      ...(portalExclusionOverride ?? {}),
    });
    zoneRef.current = nextZone;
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
  }, [portalExclusionOverride]);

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

      const nextZone = computePortalExclusionZone({
        width,
        height,
        ...(portalOverrideRef.current ?? {}),
      });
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
      const isReducedMotion = reducedMotionRef.current;
      bodiesRef.current.forEach((body, h) => {
        const isDraggedStar =
          drag &&
          ((drag.mode === "star" && drag.handle === h) ||
            (drag.mode === "constellation" && drag.groupSnapshot[h] !== undefined));
        if (isDraggedStar || isReducedMotion) return;

        const stepped = stepDriftingStar(body, zone, dt, {
          morphToTarget:
            signedIn &&
            typeof body.targetX === "number" &&
            typeof body.targetY === "number",
          timeSeconds: tSec,
        });
        bodiesRef.current.set(h, stepped);
      });

      // Keep hover card anchored without queueing redundant React updates on tiny rAF jitter
      if (hoverHandleRef.current && !drag) {
        const hoveredBody = bodiesRef.current.get(hoverHandleRef.current);
        const hoveredDto = starMapRef.current.get(hoverHandleRef.current);
        if (hoveredBody && hoveredDto) {
          setHoveredStarInfo((prev) => {
            if (prev && prev.star.handle.toLowerCase() === hoverHandleRef.current) {
              return prev;
            }
            return { star: hoveredDto, x: hoveredBody.x, y: hoveredBody.y };
          });
        }
      }

      // 2. Render sky
      ctx.clearRect(0, 0, zone.width, zone.height);

      // Draw constellation stardust lines & labels (signed-in only)
      const colFilter = activeCollectionFilterRef.current;
      if (signedIn && constellationsRef.current.length > 0) {
        for (const group of constellationsRef.current) {
          if (colFilter === "__unorganized__" && group.collectionId) continue;
          if (colFilter && colFilter !== "__unorganized__" && group.collectionId !== colFilter) continue;

          const isShapingTarget = shapingIdRef.current === group.id;
          for (const [rawA, rawB] of group.lines) {
            const a = bodiesRef.current.get(rawA.toLowerCase());
            const b = bodiesRef.current.get(rawB.toLowerCase());
            if (!a || !b) continue;

            const isGroupOwned =
              ownedSetRef.current.has(a.handle) || ownedSetRef.current.has(b.handle);
            const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
            if (group.color) {
              grad.addColorStop(0, hexToRgba(group.color, 0.48, "rgba(96, 165, 250, 0.42)"));
              grad.addColorStop(0.5, hexToRgba(group.color, 0.85, "rgba(186, 230, 253, 0.58)"));
              grad.addColorStop(1, hexToRgba(group.color, 0.48, "rgba(96, 165, 250, 0.42)"));
            } else if (isGroupOwned) {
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
            ctx.lineWidth = isShapingTarget ? 1.8 : isGroupOwned ? 1.25 : 0.95;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();
          }

          if (group.name && group.starHandles.length > 0) {
            let sumX = 0;
            let sumY = 0;
            let cnt = 0;
            for (const rawH of group.starHandles) {
              const b = bodiesRef.current.get(rawH.toLowerCase());
              if (b) {
                sumX += b.x;
                sumY += b.y;
                cnt += 1;
              }
            }
            if (cnt > 0) {
              const label = `${group.icon ? `${group.icon} ` : ""}${group.name}`;
              ctx.save();
              ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
              ctx.fillStyle = hexToRgba(group.color, 0.85, "rgba(186, 230, 253, 0.72)");
              ctx.textAlign = "center";
              ctx.fillText(label, sumX / cnt, sumY / cnt - 14);
              ctx.restore();
            }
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

        const twinkle = reducedMotionRef.current
          ? 1
          : 0.66 + 0.34 * Math.sin(tSec * (isPending ? 2.8 : 1.7) + body.phase);

        // Birth shimmer ring for recently claimed stars (suppressed under reduced motion)
        const birthAt = birthTimestampsRef.current.get(h);
        if (!reducedMotionRef.current && birthAt !== undefined) {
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
          const flareLen = reducedMotionRef.current
            ? 9
            : 9 + Math.sin(tSec * 2.1 + body.phase) * 1.5;
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.7 * twinkle})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(body.x - flareLen, body.y);
          ctx.lineTo(body.x + flareLen, body.y);
          ctx.moveTo(body.x, body.y - flareLen);
          ctx.lineTo(body.x, body.y + flareLen);
          ctx.stroke();
        }

        // Custom owner accent ring if personalized
        const starOv = signedIn ? starOverridesRef.current[h] : undefined;
        if (starOv?.accentColor) {
          ctx.strokeStyle = hexToRgba(starOv.accentColor, 0.85, "rgba(56, 189, 248, 0.8)");
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(body.x, body.y, isHomeverse ? 9.5 : 6.5, 0, Math.PI * 2);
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
    const colFilter = activeCollectionFilterRef.current;
    for (const group of constellationsRef.current) {
      if (colFilter === "__unorganized__" && group.collectionId) continue;
      if (colFilter && colFilter !== "__unorganized__" && group.collectionId !== colFilter) continue;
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

  const syncBodyTargets = useCallback((overrides: Record<string, StarOverrideRecord>) => {
    const zone = zoneRef.current;
    bodiesRef.current.forEach((body, h) => {
      const ov = overrides[h];
      if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
        const mapped = fromNormalizedCoord(ov.x, ov.y, zone);
        body.targetX = mapped.x;
        body.targetY = mapped.y;
      } else {
        body.targetX = undefined;
        body.targetY = undefined;
      }
    });
  }, []);

  const commitState = useCallback(
    async (
      next: ConstellationChangePayload,
      options: {
        updateBodies?: boolean;
        rollback?: {
          constellations: ConstellationRecord[];
          starOverrides: Record<string, StarOverrideRecord>;
          collections: ConstellationCollectionRecord[];
        };
      } = {}
    ): Promise<{ ok: boolean; error?: string }> => {
      const prevConstellations = options.rollback?.constellations ?? constellationsRef.current;
      const prevOverrides = options.rollback?.starOverrides ?? starOverridesRef.current;
      const prevCollections = options.rollback?.collections ?? collectionsRef.current;

      constellationsRef.current = next.constellations;
      starOverridesRef.current = next.starOverrides;
      if (next.collections !== undefined) {
        collectionsRef.current = next.collections;
      }

      if (options.updateBodies) {
        syncBodyTargets(next.starOverrides);
      }

      setPersistError(null);
      if (!onChangeRef.current) {
        return { ok: true };
      }

      setIsSavingState(true);
      try {
        const res = await onChangeRef.current({
          constellations: next.constellations,
          starOverrides: next.starOverrides,
          collections: next.collections ?? collectionsRef.current,
        });
        if (res && typeof res === "object" && res.ok === false) {
          constellationsRef.current = prevConstellations;
          starOverridesRef.current = prevOverrides;
          collectionsRef.current = prevCollections;
          syncBodyTargets(prevOverrides);
          const msg = res.error || "Could not save constellation changes.";
          setPersistError(msg);
          return { ok: false, error: msg };
        }
        return { ok: true };
      } catch {
        constellationsRef.current = prevConstellations;
        starOverridesRef.current = prevOverrides;
        collectionsRef.current = prevCollections;
        syncBodyTargets(prevOverrides);
        const msg = "Could not reach Starfield persistence service.";
        setPersistError(msg);
        return { ok: false, error: msg };
      } finally {
        setIsSavingState(false);
      }
    },
    [syncBodyTargets]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 || (e.buttons & 2) === 2) {
      if ((e.buttons & 1) === 1) {
        chordSuppressUntilRef.current = Date.now() + 800;
      }
      if (dragRef.current) dragRef.current.chordCancelled = true;
      if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
      longPressControllerRef.current.cancel();
      return;
    }

    if (e.button !== 0) return;

    const x = e.clientX;
    const y = e.clientY;
    const hitStar = findStarAt(x, y, STAR_HIT_RADIUS_PX);

    if (!hitStar) {
      hoverHandleRef.current = null;
      setHoveredStarInfo(null);
    }

    if (e.pointerType === "touch") {
      longPressControllerRef.current.onPointerDown({
        pointerId: e.pointerId,
        x,
        y,
        pointerType: e.pointerType,
        isPrimary: e.isPrimary,
        handle: hitStar?.handle ?? null,
      });
    }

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
      return;
    }

    dragStartSnapshotRef.current = {
      constellations: structuredClone(constellationsRef.current),
      starOverrides: structuredClone(starOverridesRef.current),
      collections: structuredClone(collectionsRef.current),
    };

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
      const isShapingMember = Boolean(
        parentGroup && shapingIdRef.current === parentGroup.id
      );
      const snapshot: Record<string, { x: number; y: number }> = {};
      const collectedSet = new Set<string>([hitStar.handle.toLowerCase()]);
      if (parentGroup && !isShapingMember) {
        for (const member of parentGroup.starHandles) {
          const m = member.toLowerCase();
          collectedSet.add(m);
          const b = bodiesRef.current.get(m);
          if (b) snapshot[m] = { x: b.x, y: b.y };
        }
      }
      dragRef.current = {
        pointerId: e.pointerId,
        mode: parentGroup && !isShapingMember ? "constellation" : "star",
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
    if (e.pointerType === "touch") {
      longPressControllerRef.current.onPointerMove({ pointerId: e.pointerId, x, y });
    }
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
      const moveThreshold = e.pointerType === "touch" ? 10 : CLICK_MOVE_THRESHOLD_PX;
      if (Math.hypot(dx, dy) > moveThreshold) {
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
    const isTouch = e.pointerType === "touch";

    if (!isCancel && e.button !== 0) {
      if (dragRef.current) dragRef.current.chordCancelled = true;
      if (pendingClickRef.current) pendingClickRef.current.cancelled = true;
      longPressControllerRef.current.cancel();
      return;
    }

    if (isTouch) {
      if (isCancel) {
        longPressControllerRef.current.onPointerCancel({ pointerId: e.pointerId });
      }
    }

    const pendingClick = pendingClickRef.current;
    if (pendingClick && pendingClick.pointerId === e.pointerId) {
      pendingClickRef.current = null;
      if (isTouch) {
        if (!isCancel) {
          longPressControllerRef.current.onPointerUp({ pointerId: e.pointerId });
        }
        return;
      }
      if (!isCancel && !pendingClick.moved && !pendingClick.cancelled) {
        const dto = starMapRef.current.get(pendingClick.handle.toLowerCase());
        if (dto) openStatCardForStar(dto);
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      if (isTouch && !isCancel) {
        longPressControllerRef.current.onPointerUp({ pointerId: e.pointerId });
      }
      return;
    }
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

    if (isCancel) {
      dragStartSnapshotRef.current = null;
      return;
    }

    if (drag.chordCancelled) {
      const rollback = dragStartSnapshotRef.current;
      dragStartSnapshotRef.current = null;
      if (rollback) {
        constellationsRef.current = rollback.constellations;
        starOverridesRef.current = rollback.starOverrides;
        collectionsRef.current = rollback.collections;
        syncBodyTargets(rollback.starOverrides);
      }
      return;
    }

    if (!drag.moved) {
      dragStartSnapshotRef.current = null;
      if (isTouch) {
        longPressControllerRef.current.onPointerUp({ pointerId: e.pointerId });
        return;
      }
      if (drag.clickedStarHandle) {
        const dto = starMapRef.current.get(drag.clickedStarHandle.toLowerCase());
        if (dto) openStatCardForStar(dto);
      }
      return;
    }

    if (isTouch) {
      longPressControllerRef.current.cancel();
    }

    if (!isSignedInRef.current) {
      dragStartSnapshotRef.current = null;
      return;
    }

    const rollbackSnapshot = dragStartSnapshotRef.current;
    dragStartSnapshotRef.current = null;

    const zone = zoneRef.current;
    const positions = snapshotPositionsPx();
    const currentState: ConstellationLayoutState = {
      constellations: constellationsRef.current,
      starOverrides: starOverridesRef.current,
      collections: collectionsRef.current,
    };

    let nextState: ConstellationLayoutState = currentState;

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

    if (shapingIdRef.current) {
      const prevDraft = {
        constellations: structuredClone(currentState.constellations),
        starOverrides: structuredClone(currentState.starOverrides),
      };
      constellationsRef.current = nextState.constellations;
      starOverridesRef.current = nextState.starOverrides;
      setShapingState((prev) =>
        prev
          ? {
              ...prev,
              draft: {
                constellations: nextState.constellations,
                starOverrides: nextState.starOverrides,
              },
              undoStack: [...prev.undoStack, prevDraft],
            }
          : null
      );
      return;
    }

    void commitState(nextState, { rollback: rollbackSnapshot ?? undefined });
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() <= chordSuppressUntilRef.current || (e.buttons & 1) === 1) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const hit = findStarAt(e.clientX, e.clientY, STAR_HIT_RADIUS_PX);
    if (hit) {
      const dto = starMapRef.current.get(hit.handle);
      if (dto) {
        setContextMenu({ kind: "star", star: dto, x: e.clientX, y: e.clientY });
        return;
      }
    }
    setContextMenu({ kind: "empty", x: e.clientX, y: e.clientY });
  };

  const handleStarContextAction = async (
    star: PublicStarDTO,
    actionId: StarActionId,
    targetConstellationId?: string
  ) => {
    setContextMenu(null);
    const zone = zoneRef.current;
    const positions = snapshotPositionsPx();
    const stateNow = {
      constellations: constellationsRef.current,
      starOverrides: starOverridesRef.current,
      collections: collectionsRef.current,
    };

    if (actionId === "view_info") {
      openStatCardForStar(star);
      return;
    }
    if (actionId === "open_observatory") {
      setObservatoryState({ open: true, starHandle: star.handle });
      return;
    }
    if (actionId === "sign_in") {
      onRequestSignInRef.current?.();
      return;
    }
    if (actionId === "edit_star_details") {
      setStarDetailsTarget(star);
      return;
    }
    if (actionId === "edit_constellation") {
      const group = findConstellationForStar(stateNow.constellations, star.handle);
      if (group) {
        setManagerState({
          open: true,
          tab: "constellations",
          constellationId: group.id,
          starHandle: null,
        });
      }
      return;
    }
    if (actionId === "remove_from_constellation") {
      const next = releaseStarFromConstellation(stateNow, star.handle, positions, zone);
      await commitState(next, { updateBodies: true });
      return;
    }
    if (actionId === "add_to_constellation" || actionId === "move_to_constellation") {
      if (targetConstellationId === "__new__") {
        setManagerState({
          open: true,
          tab: "constellations",
          constellationId: null,
          starHandle: star.handle,
        });
        return;
      }
      if (targetConstellationId) {
        const next = assignStarToConstellation(
          stateNow,
          star.handle,
          targetConstellationId,
          positions,
          zone
        );
        await commitState(next, { updateBodies: true });
      }
    }
  };

  const handleEmptyContextAction = (actionId: EmptySkyActionId) => {
    setContextMenu(null);
    if (actionId === "open_observatory") {
      setObservatoryState({ open: true, starHandle: null });
      return;
    }
    if (actionId === "sign_in") {
      onRequestSignInRef.current?.();
      return;
    }
    if (actionId === "create_constellation") {
      setManagerState({
        open: true,
        tab: "constellations",
        constellationId: null,
        starHandle: null,
      });
      return;
    }
    if (actionId === "manage_collections") {
      setManagerState({
        open: true,
        tab: "collections",
        constellationId: null,
        starHandle: null,
      });
    }
  };

  const startShapingConstellation = (constellationId: string) => {
    const snapConstellations = structuredClone(constellationsRef.current);
    const snapOverrides = structuredClone(starOverridesRef.current);
    setShapingState({
      constellationId,
      snapshot: {
        constellations: snapConstellations,
        starOverrides: snapOverrides,
        collections: structuredClone(collectionsRef.current),
      },
      draft: {
        constellations: structuredClone(snapConstellations),
        starOverrides: structuredClone(snapOverrides),
      },
      undoStack: [],
    });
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

  const activeStatCardConstellation = useMemo(
    () =>
      statCardStar
        ? findConstellationForStar(constellations, statCardStar.handle)
        : null,
    [statCardStar, constellations]
  );

  const activeShapingConstellation = useMemo(
    () =>
      shapingState
        ? shapingState.draft.constellations.find((c) => c.id === shapingState.constellationId) ?? null
        : null,
    [shapingState]
  );

  const hoveredStarOverride = hoveredStarInfo
    ? starOverrides[hoveredStarInfo.star.handle.toLowerCase()]
    : undefined;
  const statCardOverride = statCardStar
    ? starOverrides[statCardStar.handle.toLowerCase()]
    : undefined;

  return (
    <div data-starfield-gesture="true" className="contents select-none">
      <canvas
        ref={canvasRef}
        data-starfield-canvas="true"
        data-starfield-gesture="true"
        aria-label="Youniverse Starfield sky canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={handlePointerLeave}
        onContextMenu={handleCanvasContextMenu}
        style={{ cursor: cursorMode, touchAction: isSignedIn ? "none" : "auto" }}
        className="fixed inset-0 z-[15] block w-full h-full pointer-events-auto"
      />

      {/* Keyboard & Screen-Reader Starfield Explorer Trigger */}
      <div className="fixed top-3 right-3 z-30 pointer-events-auto flex items-center gap-2">
        <button
          ref={explorerButtonRef}
          type="button"
          data-atom-id="starfield-explorer-btn"
          data-testid="starfield-accessible-list-btn"
          onClick={() => setExplorerOpen(true)}
          aria-expanded={explorerOpen}
          aria-controls="starfield-explorer-dialog"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/90 px-3.5 py-1.5 font-mono text-xs text-slate-100 hover:border-cyan-300/60 hover:bg-slate-900 transition-colors shadow-[0_6px_24px_rgba(0,0,0,0.6)] backdrop-blur-md cursor-pointer"
        >
          <List className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
          <span>Stars ({stars.length})</span>
        </button>
      </div>

      {/* Owner Starfield Toolbar */}
      {isSignedIn && (
        <div
          data-atom-container="true"
          data-testid="starfield-owner-toolbar"
          className="fixed top-3 left-3 z-30 pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full border border-white/15 bg-black/80 px-2.5 py-1 text-[11px] font-mono text-slate-100 backdrop-blur-md shadow-[0_6px_24px_rgba(0,0,0,0.6)]"
        >
          <button
            type="button"
            data-testid="open-constellation-manager-btn"
            onClick={() =>
              setManagerState({
                open: true,
                tab: "constellations",
                constellationId: constellations[0]?.id ?? null,
                starHandle: null,
              })
            }
            className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 py-1 text-cyan-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>Constellations</span>
          </button>

          {collections.length > 0 && (
            <select
              aria-label="Filter constellations by collection"
              value={activeCollectionFilter ?? ""}
              onChange={(e) => setActiveCollectionFilter(e.target.value || null)}
              className="rounded-full border border-white/15 bg-black/60 px-2 py-0.5 text-[10px] text-white/80 focus:outline-none"
            >
              <option value="">All Sky</option>
              <option value="__unorganized__">Unorganized</option>
              {collections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            data-testid="open-observatory-toolbar-btn"
            onClick={() => setObservatoryState({ open: true, starHandle: null })}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 py-1 text-sky-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Telescope className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Observatory</span>
          </button>
        </div>
      )}

      {/* Persistence Error Banner */}
      {persistError && (
        <div
          role="alert"
          data-testid="starfield-persist-error"
          className="fixed top-14 left-1/2 -translate-x-1/2 z-50 pointer-events-auto flex items-center gap-2 rounded-full border border-rose-400/40 bg-rose-950/90 px-4 py-1.5 font-mono text-xs text-rose-100 shadow-lg"
        >
          <span>{persistError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setPersistError(null)}
            className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded text-rose-200 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Live Constellation Shaping Bar */}
      {shapingState && activeShapingConstellation && (
        <div
          data-atom-container="true"
          data-testid="constellation-shaper-bar"
          className="fixed bottom-14 sm:bottom-16 left-1/2 -translate-x-1/2 z-40 pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-cyan-400/40 bg-[#060a15]/95 px-3 py-2 text-xs font-mono text-white shadow-[0_14px_45px_rgba(0,0,0,0.85)] backdrop-blur-xl max-w-[95vw]"
        >
          <span className="px-1.5 text-cyan-200 font-semibold truncate max-w-[140px]">
            {activeShapingConstellation.name || "Constellation"}
          </span>
          {(["freeform", "circular", "spiral", "grid"] as ConstellationLayoutMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              data-testid={`shaper-layout-${mode}`}
              onClick={() => {
                const prevDraft = {
                  constellations: structuredClone(shapingState.draft.constellations),
                  starOverrides: structuredClone(shapingState.draft.starOverrides),
                };
                const next = applyConstellationLayout(
                  {
                    constellations: shapingState.draft.constellations,
                    starOverrides: shapingState.draft.starOverrides,
                    collections: collectionsRef.current,
                  },
                  shapingState.constellationId,
                  mode,
                  snapshotPositionsPx(),
                  zoneRef.current
                );
                constellationsRef.current = next.constellations;
                starOverridesRef.current = next.starOverrides;
                syncBodyTargets(next.starOverrides);
                setShapingState((prev) =>
                  prev
                    ? {
                        ...prev,
                        draft: {
                          constellations: next.constellations,
                          starOverrides: next.starOverrides,
                        },
                        undoStack: [...prev.undoStack, prevDraft],
                      }
                    : null
                );
              }}
              className={`rounded-lg border px-2 py-1 text-[10px] capitalize cursor-pointer ${
                (activeShapingConstellation.layout || "freeform") === mode
                  ? "border-cyan-400/50 bg-cyan-500/25 text-cyan-100"
                  : "border-white/15 bg-white/5 text-white/75 hover:text-white"
              }`}
            >
              {mode}
            </button>
          ))}
          {activeShapingConstellation.starHandles.length > 0 && (
            <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
              <select
                aria-label="Select star to nudge with keyboard"
                value={
                  nudgeStarHandle && activeShapingConstellation.starHandles.includes(nudgeStarHandle)
                    ? nudgeStarHandle
                    : activeShapingConstellation.starHandles[0]
                }
                onChange={(e) => setNudgeStarHandle(e.target.value)}
                className="min-h-[28px] rounded-md border border-white/15 bg-black/70 px-1.5 py-0.5 text-[10px] text-white"
              >
                {activeShapingConstellation.starHandles.map((h) => (
                  <option key={h} value={h}>
                    @{h}
                  </option>
                ))}
              </select>
              {(
                [
                  { label: "←", title: "Move star left", dx: -24, dy: 0 },
                  { label: "↑", title: "Move star up", dx: 0, dy: -24 },
                  { label: "↓", title: "Move star down", dx: 0, dy: 24 },
                  { label: "→", title: "Move star right", dx: 24, dy: 0 },
                ] as const
              ).map((dir) => (
                <button
                  key={dir.title}
                  type="button"
                  aria-label={dir.title}
                  title={dir.title}
                  onClick={() => {
                    const targetH =
                      nudgeStarHandle && activeShapingConstellation.starHandles.includes(nudgeStarHandle)
                        ? nudgeStarHandle
                        : activeShapingConstellation.starHandles[0];
                    if (!targetH) return;
                    const key = targetH.toLowerCase();
                    const body = bodiesRef.current.get(key);
                    if (!body) return;
                    const prevDraft = {
                      constellations: structuredClone(shapingState.draft.constellations),
                      starOverrides: structuredClone(shapingState.draft.starOverrides),
                    };
                    const safe = enforcePortalExclusion(
                      body.x + dir.dx,
                      body.y + dir.dy,
                      zoneRef.current
                    );
                    body.x = safe.x;
                    body.y = safe.y;
                    body.targetX = safe.x;
                    body.targetY = safe.y;
                    const next = updateSingleStarOverride(
                      {
                        constellations: shapingState.draft.constellations,
                        starOverrides: shapingState.draft.starOverrides,
                        collections: collectionsRef.current,
                      },
                      targetH,
                      safe.x,
                      safe.y,
                      zoneRef.current
                    );
                    constellationsRef.current = next.constellations;
                    starOverridesRef.current = next.starOverrides;
                    setShapingState((prev) =>
                      prev
                        ? {
                            ...prev,
                            draft: {
                              constellations: next.constellations,
                              starOverrides: next.starOverrides,
                            },
                            undoStack: [...prev.undoStack, prevDraft],
                          }
                        : null
                    );
                  }}
                  className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md border border-white/15 bg-white/5 text-xs text-slate-100 hover:bg-white/15 cursor-pointer"
                >
                  {dir.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            data-testid="shaper-undo-btn"
            disabled={shapingState.undoStack.length === 0}
            onClick={() => {
              const last = shapingState.undoStack[shapingState.undoStack.length - 1];
              if (!last) return;
              constellationsRef.current = last.constellations;
              starOverridesRef.current = last.starOverrides;
              syncBodyTargets(last.starOverrides);
              setShapingState((prev) =>
                prev
                  ? {
                      ...prev,
                      draft: last,
                      undoStack: prev.undoStack.slice(0, -1),
                    }
                  : null
              );
            }}
            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-white/75 hover:text-white disabled:opacity-35 cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            data-testid="shaper-cancel-btn"
            onClick={() => {
              constellationsRef.current = shapingState.snapshot.constellations;
              starOverridesRef.current = shapingState.snapshot.starOverrides;
              collectionsRef.current = shapingState.snapshot.collections;
              syncBodyTargets(shapingState.snapshot.starOverrides);
              setShapingState(null);
            }}
            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-white/75 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="shaper-save-btn"
            disabled={isSavingState}
            onClick={async () => {
              const res = await commitState(
                {
                  constellations: shapingState.draft.constellations,
                  starOverrides: shapingState.draft.starOverrides,
                  collections: collectionsRef.current,
                },
                { updateBodies: true, rollback: shapingState.snapshot }
              );
              if (res.ok) {
                setShapingState(null);
              }
            }}
            className="rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50 cursor-pointer"
          >
            {isSavingState ? "Saving..." : "Save"}
          </button>
        </div>
      )}

      {hoveredStarInfo && hoveredCardPos && (
        <div
          data-testid="star-hover-card"
          className="fixed z-30 pointer-events-none w-[224px] rounded-xl border border-white/15 bg-black/75 px-3 py-2.5 text-left backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.65)]"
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
            {isSignedIn && hoveredStarOverride?.label
              ? `${hoveredStarOverride.label} · ${hoveredStarInfo.star.displayName}`
              : hoveredStarInfo.star.displayName}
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
            Hold or Click for Stat Card
          </div>
        </div>
      )}

      {/* Pop-Out Younique Stat Card */}
      {statCardStar && (
        <div
          data-testid="younique-stat-card-backdrop"
          className="fixed inset-0 z-40 pointer-events-auto flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              backdropPointerDownRef.current = true;
            }
          }}
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            const elapsed = performance.now() - statCardOpenedAtRef.current;
            if (elapsed > 220 && (e.detail === 0 || backdropPointerDownRef.current)) {
              backdropPointerDownRef.current = false;
              setStatCardStar(null);
            }
          }}
        >
          <div
            ref={statCardDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="younique-stat-card-heading"
            data-atom-id="younique-stat-card"
            data-testid="younique-stat-card"
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#060913]/95 p-5 text-left shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="younique-stat-card-heading" className="font-mono text-base font-bold text-white truncate">
                    @{statCardStar.handle}
                  </h2>
                  <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-sky-200">
                    Homeverse
                  </span>
                  {activeStatCardConstellation && (
                    <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-mono text-cyan-200">
                      {activeStatCardConstellation.icon ? `${activeStatCardConstellation.icon} ` : ""}
                      {activeStatCardConstellation.name || "Constellation"}
                    </span>
                  )}
                  {statCardStar.foundingTier && (
                    <span className="rounded-full border border-amber-300/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-amber-200">
                      {statCardStar.foundingTier}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-white/75 truncate">
                  {statCardStar.displayName}
                  {isSignedIn && statCardOverride?.label ? ` · ${statCardOverride.label}` : ""}
                </p>
                {isSignedIn && statCardOverride?.note && (
                  <p className="mt-1 text-[11px] font-mono text-cyan-200/75">
                    {statCardOverride.note}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="stat-card-actions-btn"
                  aria-label="Star actions menu"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setContextMenu({
                      kind: "star",
                      star: statCardStar,
                      x: rect.left,
                      y: rect.bottom + 6,
                    });
                  }}
                  className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Close Younique Stat Card"
                  onClick={() => setStatCardStar(null)}
                  className="inline-flex min-h-[32px] items-center rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-mono text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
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

      {/* Contextual Menu (Desktop Right-Click & Mobile Three-Dot Shared Actions) */}
      {contextMenu && (
        <StarfieldContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          title={
            contextMenu.kind === "star"
              ? `@${contextMenu.star.handle}`
              : "Youniverse Starfield"
          }
          items={
            contextMenu.kind === "star"
              ? buildStarContextActions({
                  star: contextMenu.star,
                  isSignedIn,
                  currentConstellation: findConstellationForStar(
                    constellations,
                    contextMenu.star.handle
                  ),
                  allConstellations: constellations,
                })
              : buildEmptySkyContextActions({
                  isSignedIn,
                  constellationCount: constellations.length,
                  collectionCount: collections.length,
                })
          }
          onClose={() => setContextMenu(null)}
          onSelect={(actionId, targetId) => {
            if (contextMenu.kind === "star") {
              void handleStarContextAction(
                contextMenu.star,
                actionId as StarActionId,
                targetId
              );
            } else {
              handleEmptyContextAction(actionId as EmptySkyActionId);
            }
          }}
        />
      )}

      {/* Constellations & Collections Manager */}
      <ConstellationManagerModal
        isOpen={managerState.open}
        stars={stars}
        constellations={constellations}
        collections={collections}
        initialTab={managerState.tab}
        initialConstellationId={managerState.constellationId}
        initialStarHandle={managerState.starHandle}
        activeCollectionFilter={activeCollectionFilter}
        onSelectCollectionFilter={setActiveCollectionFilter}
        onClose={() =>
          setManagerState({
            open: false,
            tab: "constellations",
            constellationId: null,
            starHandle: null,
          })
        }
        onCreateConstellation={async (input) => {
          const created = createConstellation(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            input,
            snapshotPositionsPx(),
            zoneRef.current
          );
          const res = await commitState(created.state, { updateBodies: true });
          return { ...res, createdId: created.constellation.id };
        }}
        onUpdateConstellationMeta={async (constellationId, patch) => {
          const next = updateConstellationMetadata(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            constellationId,
            patch
          );
          return commitState(next);
        }}
        onDeleteConstellation={async (constellationId) => {
          const next = deleteConstellation(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            constellationId,
            snapshotPositionsPx(),
            zoneRef.current
          );
          return commitState(next, { updateBodies: true });
        }}
        onReorderStars={async (constellationId, orderedHandles) => {
          const next = reorderConstellationStars(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            constellationId,
            orderedHandles
          );
          return commitState(next);
        }}
        onReleaseStar={async (handle) => {
          const next = releaseStarFromConstellation(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            handle,
            snapshotPositionsPx(),
            zoneRef.current
          );
          return commitState(next, { updateBodies: true });
        }}
        onAssignStar={async (handle, constellationId) => {
          const next = assignStarToConstellation(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            handle,
            constellationId,
            snapshotPositionsPx(),
            zoneRef.current
          );
          return commitState(next, { updateBodies: true });
        }}
        onApplyLayout={async (constellationId, layout) => {
          const next = applyConstellationLayout(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            constellationId,
            layout,
            snapshotPositionsPx(),
            zoneRef.current
          );
          return commitState(next, { updateBodies: true });
        }}
        onStartShaping={(constellationId) => startShapingConstellation(constellationId)}
        onCreateCollection={async (input) => {
          const res = createCollection(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            input
          );
          if (!res.collection) return { ok: false, error: "Invalid collection name." };
          return commitState(res.state);
        }}
        onUpdateCollection={async (collectionId, patch) => {
          const next = updateCollection(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            collectionId,
            patch
          );
          return commitState(next);
        }}
        onDeleteEmptyCollection={async (collectionId) => {
          const res = deleteEmptyCollection(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            collectionId
          );
          if (!res.ok) {
            return {
              ok: false,
              error: "Remove all constellations from this collection before deleting it.",
            };
          }
          if (activeCollectionFilter === collectionId) {
            setActiveCollectionFilter(null);
          }
          return commitState(res.state);
        }}
      />

      {/* Star Personalization Details Modal */}
      <StarDetailsModal
        star={starDetailsTarget}
        override={
          starDetailsTarget
            ? starOverrides[starDetailsTarget.handle.toLowerCase()]
            : undefined
        }
        onClose={() => setStarDetailsTarget(null)}
        onSave={async (handle, details) => {
          const next = updateStarDetailsOverride(
            {
              constellations: constellationsRef.current,
              starOverrides: starOverridesRef.current,
              collections: collectionsRef.current,
            },
            handle,
            details,
            snapshotPositionsPx(),
            zoneRef.current
          );
          return commitState(next);
        }}
      />

      {/* Floating Multiverse Observatory Window (preserves Starfield state underneath) */}
      <MultiverseObservatoryWindow
        isOpen={observatoryState.open}
        contextStarHandle={observatoryState.starHandle}
        onClose={() => setObservatoryState({ open: false, starHandle: null })}
      />

      {/* Keyboard-Accessible Starfield Explorer Drawer */}
      {explorerOpen && (
        <div
          className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-end bg-black/65 backdrop-blur-sm"
          onClick={() => setExplorerOpen(false)}
        >
          <div
            ref={explorerDialogRef}
            id="starfield-explorer-dialog"
            data-testid="starfield-explorer-dialog"
            data-scrollable="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby="starfield-explorer-heading"
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-sm overflow-y-auto border-l border-white/15 bg-[#060a15]/98 p-5 text-left text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h2 id="starfield-explorer-heading" className="font-mono text-sm font-bold text-white">
                  Starfield Explorer
                </h2>
                <p className="mt-0.5 text-xs text-slate-300">
                  Browse Youniverses and constellations with keyboard navigation.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Starfield Explorer"
                onClick={() => setExplorerOpen(false)}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={() => {
                    setExplorerOpen(false);
                    setManagerState({
                      open: true,
                      tab: "constellations",
                      constellationId: constellations[0]?.id ?? null,
                      starHandle: null,
                    });
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 font-mono text-xs text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Manage Constellations ({constellations.length})
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="starfield-explorer-signin-btn"
                  onClick={() => {
                    setExplorerOpen(false);
                    onRequestSignInRef.current?.();
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3 py-1.5 font-mono text-xs text-emerald-100 hover:bg-emerald-500/25 cursor-pointer"
                >
                  Sign In to Manage Constellations
                </button>
              )}
              <button
                type="button"
                data-testid="starfield-explorer-observatory-btn"
                onClick={() => {
                  setExplorerOpen(false);
                  setObservatoryState({ open: true, starHandle: null });
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 font-mono text-xs text-sky-100 hover:bg-sky-500/25 cursor-pointer"
              >
                <Telescope className="h-3.5 w-3.5" aria-hidden="true" />
                Open Observatory
              </button>
            </div>

            <ul className="mt-4 space-y-2" aria-label="Stars in sky">
              {stars.map((s) => {
                const group = findConstellationForStar(constellations, s.handle);
                return (
                  <li key={s.handle}>
                    <button
                      type="button"
                      aria-label={`Inspect @${s.handle} (${s.displayName})`}
                      onClick={() => {
                        setExplorerOpen(false);
                        statCardOpenedAtRef.current = performance.now();
                        setStatCardStar(s);
                      }}
                      className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-left hover:border-cyan-400/50 hover:bg-cyan-500/10 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-white truncate">
                          @{s.handle}
                        </div>
                        <div className="text-[11px] text-slate-300 truncate">
                          {s.displayName}
                          {group ? ` · ${group.name || "Constellation"}` : ""}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                        Inspect
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default YouniverseStarfield;

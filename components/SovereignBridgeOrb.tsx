import React, { useState, useEffect, useRef, useCallback } from "react";
import { ArrowUpRight, Globe, Home, Lock, GripHorizontal } from "lucide-react";

export interface OwnerHomeverseInfo {
  handle: string;
  displayName?: string;
}

interface SovereignBridgeOrbProps {
  currentHandle: string;
  ownerHomeverse?: OwnerHomeverseInfo | null;
  onOpenOwnerLogin: () => void;
  gatewayUrl?: string;
}

const ORB_SIZE = 44;
const EDGE_MARGIN = 10;

function clampOrbCoords(x: number, y: number): { x: number; y: number } {
  if (typeof window === "undefined") return { x: 16, y: 16 };
  const vw = window.innerWidth || 390;
  const vh = window.innerHeight || 844;
  const maxX = Math.max(EDGE_MARGIN, vw - ORB_SIZE - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, vh - ORB_SIZE - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, Math.round(x)), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, Math.round(y)), maxY),
  };
}

function getStorageKey(handle: string): string {
  const clean = handle.trim().toLowerCase().replace(/^@+/, "");
  return `youniverse_bridge_react_pos_v2:${clean || "public"}`;
}

export const SovereignBridgeOrb: React.FC<SovereignBridgeOrbProps> = ({
  currentHandle,
  ownerHomeverse,
  onOpenOwnerLogin,
  gatewayUrl = "https://itsyouonline.com",
}) => {
  const cleanHandle = currentHandle.trim().toLowerCase().replace(/^@+/, "");
  const cleanGateway = gatewayUrl.replace(/\/+$/, "");

  const [coords, setCoords] = useState<{ x: number; y: number }>(() => {
    if (typeof window === "undefined") return { x: 16, y: 16 };
    try {
      const saved = window.localStorage.getItem(getStorageKey(currentHandle));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
          return clampOrbCoords(parsed.x, parsed.y);
        }
      }
    } catch {
      // Ignore storage errors
    }
    return clampOrbCoords((window.innerWidth || 390) - ORB_SIZE - 14, 72);
  });

  const [isOpen, setIsOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const pointerInsideRef = useRef(false);
  const closeGraceTimerRef = useRef<number | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const coordsRef = useRef(coords);
  coordsRef.current = coords;

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const clearTimers = useCallback(() => {
    if (closeGraceTimerRef.current !== null) {
      window.clearTimeout(closeGraceTimerRef.current);
      closeGraceTimerRef.current = null;
    }
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  const closePopout = useCallback(() => {
    clearTimers();
    setIsOpen(false);
  }, [clearTimers]);

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (pointerInsideRef.current) return;
    inactivityTimerRef.current = window.setTimeout(() => {
      closePopout();
    }, 4500);
  }, [closePopout]);

  const openPopout = useCallback(() => {
    clearTimers();
    setIsOpen(true);
    resetInactivityTimer();
  }, [clearTimers, resetInactivityTimer]);

  const scheduleMousePopIn = useCallback(() => {
    if (closeGraceTimerRef.current !== null) {
      window.clearTimeout(closeGraceTimerRef.current);
    }
    closeGraceTimerRef.current = window.setTimeout(() => {
      if (!pointerInsideRef.current) {
        closePopout();
      }
    }, 380);
  }, [closePopout]);

  useEffect(() => {
    const handleResize = () => {
      setCoords((prev) => clampOrbCoords(prev.x, prev.y));
    };
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (hostRef.current && hostRef.current.contains(e.target as Node)) return;
      closePopout();
    };
    const handleScroll = () => {
      closePopout();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePopout();
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closePopout]);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: coordsRef.current.x,
      originY: coordsRef.current.y,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture issues
    }
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= 6) {
      drag.moved = true;
      clearTimers();
    }
    if (drag.moved) {
      setCoords(clampOrbCoords(drag.originX + dx, drag.originY + dy));
    }
  };

  const handleDragPointerEnd = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.moved) {
      suppressNextClickRef.current = true;
      try {
        window.localStorage.setItem(
          getStorageKey(currentHandle),
          JSON.stringify(coordsRef.current)
        );
      } catch {
        // Ignore storage errors
      }
      if (isOpen) resetInactivityTimer();
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 80);
    }
    dragStateRef.current = null;
  };

  const resolvedHvHandle = (ownerHomeverse?.handle || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "");
  const resolvedHvDisplay = (ownerHomeverse?.displayName || "").trim();
  const hvTitle =
    resolvedHvDisplay && resolvedHvDisplay.toLowerCase() !== resolvedHvHandle
      ? resolvedHvDisplay
      : `@${resolvedHvHandle}`;
  const hvUrl = resolvedHvHandle
    ? `https://${resolvedHvHandle}.itsyouonline.com/?view=public`
    : "";

  const vw = typeof window !== "undefined" ? window.innerWidth || 390 : 390;
  const vh = typeof window !== "undefined" ? window.innerHeight || 844 : 844;
  const alignRight = coords.x + ORB_SIZE / 2 >= vw / 2;
  const openUpward = coords.y + ORB_SIZE / 2 >= vh / 2;

  return (
    <div
      ref={hostRef}
      style={{ left: `${coords.x}px`, top: `${coords.y}px`, width: ORB_SIZE, height: ORB_SIZE }}
      className="fixed z-[9990]"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        pointerInsideRef.current = true;
        clearTimers();
        openPopout();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        pointerInsideRef.current = false;
        scheduleMousePopIn();
      }}
    >
      <button
        type="button"
        data-atom-id="public-youniverse-bridge"
        onPointerDown={handleDragPointerDown}
        onPointerMove={handleDragPointerMove}
        onPointerUp={handleDragPointerEnd}
        onPointerCancel={handleDragPointerEnd}
        onClick={() => {
          if (suppressNextClickRef.current) return;
          if (isOpen) {
            closePopout();
          } else {
            openPopout();
          }
        }}
        aria-label="Open Youniverse bridge menu"
        title="Drag to move · Tap for Homeverse, Owner Sign In & Portals"
        style={{ touchAction: "none" }}
        className={`w-11 h-11 rounded-full flex items-center justify-center font-mono font-extrabold text-base text-cyan-300 select-none cursor-grab active:cursor-grabbing transition-transform active:scale-95 bg-zinc-950/95 border shadow-[0_8px_26px_rgba(0,0,0,0.6),0_0_18px_rgba(168,85,247,0.35)] ${
          isOpen ? "border-purple-400/80 shadow-[0_8px_30px_rgba(0,0,0,0.7),0_0_24px_rgba(34,211,238,0.5)]" : "border-cyan-400/55"
        }`}
      >
        @
      </button>

      {isOpen && (
        <div
          onPointerDown={() => resetInactivityTimer()}
          style={{
            ...(alignRight ? { right: 0, left: "auto" } : { left: 0, right: "auto" }),
            ...(openUpward ? { bottom: ORB_SIZE + 8, top: "auto" } : { top: ORB_SIZE + 8, bottom: "auto" }),
            width: "min(252px, calc(100vw - 24px))",
          }}
          className="absolute z-[9991] rounded-2xl p-2 bg-zinc-950/95 border border-purple-500/40 shadow-[0_18px_48px_rgba(0,0,0,0.75),0_0_28px_rgba(6,182,212,0.18)] backdrop-blur-xl flex flex-col gap-1.5"
        >
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerEnd}
            onPointerCancel={handleDragPointerEnd}
            style={{ touchAction: "none" }}
            className="flex items-center justify-between gap-2 px-2 py-1 border-b border-white/10 cursor-grab active:cursor-grabbing select-none"
          >
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-zinc-400 truncate">
              {cleanHandle ? `@${cleanHandle}` : "itsyouonline"}
            </span>
            <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 flex-none" />
          </div>

          {hvUrl && (
            <a
              href={hvUrl}
              className="flex items-center justify-between gap-2.5 min-h-[44px] px-2.5 py-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Home className="w-4 h-4 text-cyan-300 flex-none" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-cyan-200 truncate">{hvTitle}</div>
                  <div className="text-[10px] font-mono text-zinc-400 truncate">
                    @{resolvedHvHandle} · Public Homeverse
                  </div>
                </div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-cyan-300/70 flex-none" />
            </a>
          )}

          <button
            type="button"
            onClick={() => {
              closePopout();
              onOpenOwnerLogin();
            }}
            className="w-full text-left flex items-center justify-between gap-2.5 min-h-[44px] px-2.5 py-2 rounded-xl border border-purple-500/45 bg-gradient-to-r from-cyan-500/20 to-purple-500/25 hover:from-cyan-500/30 hover:to-purple-500/35 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="w-4 h-4 text-purple-200 flex-none" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Owner Sign In</div>
                <div className="text-[10px] font-mono text-zinc-300 truncate">
                  {cleanHandle ? `Owner face · @${cleanHandle}` : "Enter Owner OS"}
                </div>
              </div>
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-300 flex-none" />
          </button>

          <a
            href={cleanGateway}
            className="flex items-center justify-between gap-2.5 min-h-[44px] px-2.5 py-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Globe className="w-4 h-4 text-zinc-300 flex-none" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-zinc-100 truncate">Portals</div>
                <div className="text-[10px] font-mono text-zinc-400 truncate">itsyouonline.com</div>
              </div>
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400 flex-none" />
          </a>
        </div>
      )}
    </div>
  );
};

export default SovereignBridgeOrb;

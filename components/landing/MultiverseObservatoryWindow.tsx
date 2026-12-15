import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  RotateCw,
  Telescope,
  X,
} from "lucide-react";
import { MULTIVERSE_OBSERVATORY_URL } from "../../lib/starfieldActions";
import { useAccessibleDialog } from "../../hooks/useAccessibleDialog";

export interface MultiverseObservatoryWindowProps {
  isOpen: boolean;
  onClose: () => void;
  contextStarHandle?: string | null;
}

interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_WIDTH = 320;
const MIN_HEIGHT = 260;

function computeInitialRect(): WindowRect {
  if (typeof window === "undefined") {
    return { x: 120, y: 70, width: 880, height: 600 };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 768;
  const width = isMobile ? Math.max(MIN_WIDTH, Math.floor(vw * 0.94)) : Math.min(960, Math.floor(vw * 0.84));
  const height = isMobile ? Math.max(MIN_HEIGHT, Math.floor(vh * 0.72)) : Math.min(680, Math.floor(vh * 0.78));
  return {
    x: Math.max(10, Math.floor((vw - width) / 2)),
    y: Math.max(12, Math.floor((vh - height) / 2)),
    width,
    height,
  };
}

export const MultiverseObservatoryWindow: React.FC<MultiverseObservatoryWindowProps> = ({
  isOpen,
  onClose,
  contextStarHandle,
}) => {
  const [rect, setRect] = useState<WindowRect>(() => computeInitialRect());
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [iframeState, setIframeState] = useState<"loading" | "loaded" | "error">("loading");
  const [showSlowHint, setShowSlowHint] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [interacting, setInteracting] = useState<"drag" | "resize" | null>(null);
  const observatoryDialogRef = useRef<HTMLDivElement>(null);

  useAccessibleDialog({
    isOpen: isOpen && !minimized,
    containerRef: observatoryDialogRef,
    onClose,
  });

  const interactionRef = useRef<{
    type: "drag" | "resize";
    pointerId: number;
    startX: number;
    startY: number;
    origin: WindowRect;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      interactionRef.current = null;
      setInteracting(null);
      setMinimized(false);
      setMaximized(false);
      return;
    }
    setRect(computeInitialRect());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || iframeState !== "loading") {
      setShowSlowHint(false);
      return;
    }
    const timer = window.setTimeout(() => setShowSlowHint(true), 6000);
    return () => window.clearTimeout(timer);
  }, [isOpen, iframeState, iframeKey]);

  const handleReload = useCallback(() => {
    setIframeState("loading");
    setShowSlowHint(false);
    setIframeKey((k) => k + 1);
  }, []);

  const handleWindowPointerMove = useCallback((e: PointerEvent) => {
    const active = interactionRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;

    if (active.type === "drag") {
      const nextX = Math.max(8, Math.min(vw - Math.min(active.origin.width, vw - 16) - 8, active.origin.x + dx));
      const nextY = Math.max(8, Math.min(vh - 64, active.origin.y + dy));
      setRect((prev) => ({ ...prev, x: nextX, y: nextY }));
    } else {
      const maxW = Math.max(MIN_WIDTH, vw - active.origin.x - 8);
      const maxH = Math.max(MIN_HEIGHT, vh - active.origin.y - 8);
      const nextW = Math.max(MIN_WIDTH, Math.min(maxW, active.origin.width + dx));
      const nextH = Math.max(MIN_HEIGHT, Math.min(maxH, active.origin.height + dy));
      setRect((prev) => ({ ...prev, width: nextW, height: nextH }));
    }
  }, []);

  const handleWindowPointerUp = useCallback((e: PointerEvent) => {
    const active = interactionRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    interactionRef.current = null;
    setInteracting(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerUp);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerUp);
    };
  }, [isOpen, handleWindowPointerMove, handleWindowPointerUp]);

  if (!isOpen) return null;

  const startInteraction = (type: "drag" | "resize", e: React.PointerEvent) => {
    if (maximized) return;
    if (e.target instanceof Element && e.target.closest("button, a")) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    if (typeof target.setPointerCapture === "function") {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic capture failures
      }
    }
    setInteracting(type);
    interactionRef.current = {
      type,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origin: rect,
    };
  };

  return (
    <>
      {minimized && (
        <div className="fixed bottom-14 left-4 z-50 pointer-events-auto">
          <button
            type="button"
            data-testid="observatory-minimized-pill"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2 rounded-full border border-cyan-400/40 bg-[#060913]/95 px-3.5 py-2 text-xs font-mono text-cyan-100 shadow-[0_8px_28px_rgba(0,0,0,0.75)] backdrop-blur-xl hover:border-cyan-300/70 transition-colors cursor-pointer"
          >
            <Telescope className="h-3.5 w-3.5 text-cyan-300" />
            <span>ItsYouOnline Multiverse Observatory</span>
            <span className="text-[10px] uppercase tracking-wider text-cyan-300/80">Restore</span>
          </button>
        </div>
      )}

      <div
        ref={observatoryDialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="ItsYouOnline Multiverse Observatory"
        data-atom-id="observatory-window"
        data-atom-container="true"
        data-testid="multiverse-observatory-window"
        className="fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-cyan-400/30 bg-[#050811]/95 text-white shadow-[0_24px_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl pointer-events-auto"
        style={
          minimized
            ? { display: "none" }
            : maximized
              ? { left: 12, top: 12, right: 12, bottom: 12 }
              : {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                }
        }
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Title / Drag Bar */}
        <div
          data-testid="observatory-drag-bar"
          onPointerDown={(e) => startInteraction("drag", e)}
          className={`flex items-center justify-between gap-2 border-b border-white/10 bg-black/75 px-3 py-2 select-none ${
            maximized ? "cursor-default" : "cursor-move"
          }`}
          style={{ touchAction: "none" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Telescope className="h-4 w-4 shrink-0 text-cyan-300" />
            <span className="truncate font-mono text-xs font-semibold text-white">
              ItsYouOnline Multiverse Observatory
            </span>
            {contextStarHandle && (
              <span className="hidden sm:inline-block rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-200">
                @{contextStarHandle}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleReload}
              title="Reload Observatory"
              aria-label="Reload Observatory"
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
            <a
              href={MULTIVERSE_OBSERVATORY_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Open Observatory in new tab"
              aria-label="Open Observatory in new tab"
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-cyan-200 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              data-testid="observatory-minimize-btn"
              onClick={() => setMinimized(true)}
              title="Minimize"
              aria-label="Minimize Observatory"
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="observatory-maximize-btn"
              onClick={() => setMaximized((m) => !m)}
              title={maximized ? "Restore size" : "Maximize"}
              aria-label={maximized ? "Restore Observatory window" : "Maximize Observatory window"}
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              {maximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              data-testid="observatory-close-btn"
              onClick={onClose}
              title="Close"
              aria-label="Close Observatory"
              className="rounded-md p-1.5 text-white/60 hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Iframe Container */}
        <div className="relative flex-1 min-h-0 bg-zinc-950">
          {iframeState === "loading" && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#050811] px-6 text-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-300" />
              <p className="font-mono text-xs uppercase tracking-[0.18em] text-cyan-200/80">
                Connecting to creatoroftheyouniverse.itsyouonline.com...
              </p>
              {showSlowHint && (
                <div className="mt-1 flex flex-col items-center gap-2">
                  <p className="text-[11px] text-white/55">
                    Taking longer than usual or blocked by browser privacy settings?
                  </p>
                  <a
                    href={MULTIVERSE_OBSERVATORY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 font-mono text-xs text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <span>Open Standalone Observatory</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </div>
          )}

          {iframeState === "error" ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="font-mono text-sm font-semibold text-white">
                Could not embed the Multiverse Observatory inline.
              </p>
              <p className="max-w-md text-xs text-white/60">
                Open the live Observatory PWA directly or retry embedding.
              </p>
              <div className="flex items-center gap-2">
                <a
                  href={MULTIVERSE_OBSERVATORY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 px-3.5 py-2 font-mono text-xs text-cyan-200 hover:bg-cyan-500/30"
                >
                  <span>Open Observatory</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={handleReload}
                  className="rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 font-mono text-xs text-white/75 hover:text-white cursor-pointer"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : (
            <iframe
              key={iframeKey}
              src={MULTIVERSE_OBSERVATORY_URL}
              title="ItsYouOnline Multiverse Observatory"
              allow="autoplay; fullscreen; clipboard-write"
              onLoad={() => setIframeState("loaded")}
              onError={() => setIframeState("error")}
              className={`h-full w-full border-0 bg-zinc-950 ${interacting ? "pointer-events-none" : ""}`}
            />
          )}
        </div>

        {/* Resize Handle */}
        {!maximized && (
          <div
            data-testid="observatory-resize-handle"
            onPointerDown={(e) => startInteraction("resize", e)}
            title="Drag to resize"
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize Observatory window"
            className="absolute bottom-0 right-0 z-20 h-7 w-7 cursor-nwse-resize flex items-end justify-end p-1 text-slate-300 hover:text-cyan-300"
            style={{ touchAction: "none" }}
          >
            <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
              <path d="M11 2v9H2l9-9zm-4 6v3H4l3-3z" />
            </svg>
          </div>
        )}
      </div>
    </>
  );
};

export default MultiverseObservatoryWindow;

/**
 * @file YouuniverseRadioBar — Club Youniverse Floating Bubble & Expandable PWA Iframe.
 *
 * Renders a small, draggable on-screen bubble that expands inline into the live
 * `clubyouniverse.itsyouonline.com` PWA iframe, can pop out into a full Portals OS
 * window, and always links directly to the standalone full app address.
 */

import React, { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Radio, Maximize2, Minimize2, ExternalLink, RotateCw, X } from "lucide-react";
import { useKernel } from "../store/kernel";
import {
  CLUB_YOUNIVERSE_HOST,
  CLUB_YOUNIVERSE_IFRAME_ALLOW,
  CLUB_YOUNIVERSE_URL,
} from "../lib/clubYouniverse";

export const YouuniverseRadioBar: React.FC<{ onEnterClub?: () => void }> = ({
  onEnterClub,
}) => {
  const openWindow = useKernel((s) => s.openWindow);
  const isVisible = useKernel((s) => s.isRadioWidgetVisible);
  const setVisible = useKernel((s) => s.setRadioWidgetVisible);

  const [expanded, setExpanded] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);

  const wasDraggedRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dragResetTimerRef.current !== null) {
        window.clearTimeout(dragResetTimerRef.current);
      }
    };
  }, []);

  const handleDragStart = useCallback(() => {
    wasDraggedRef.current = true;
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
    }
  }, []);

  const handleDragEnd = useCallback(() => {
    dragResetTimerRef.current = window.setTimeout(() => {
      wasDraggedRef.current = false;
    }, 120);
  }, []);

  const handleOpenOsWindow = useCallback(() => {
    setExpanded(false);
    if (onEnterClub) {
      onEnterClub();
    } else {
      openWindow("clubYouniverse" as any, { width: 1040, height: 720 });
    }
  }, [onEnterClub, openWindow]);

  const handleReloadIframe = useCallback(() => {
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
  }, []);

  if (!isVisible) return null;

  return (
    <motion.div
      drag
      dragMomentum={false}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      initial={{ x: -60, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ delay: 0.6, duration: 0.5, ease: "easeOut" }}
      className="fixed bottom-6 left-4 z-50 select-none"
      style={{ pointerEvents: "auto", touchAction: "none" }}
    >
      <AnimatePresence mode="wait">
        {!expanded ? (
          /* ── COLLAPSED: Small On-Screen Floating Bubble ── */
          <motion.button
            key="club-bubble"
            type="button"
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.85, opacity: 0 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              if (wasDraggedRef.current) return;
              setIframeLoaded(false);
              setExpanded(true);
            }}
            title="Club Youniverse — Click to expand PWA"
            aria-label="Open Club Youniverse PWA bubble"
            className="group relative flex h-12 w-12 items-center justify-center rounded-full border border-purple-500/40 bg-black/85 backdrop-blur-2xl shadow-[0_0_28px_rgba(168,85,247,0.35),0_4px_18px_rgba(0,0,0,0.65)] hover:border-cyan-400/60 transition-colors cursor-pointer"
          >
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-purple-600/20 via-transparent to-cyan-500/20 opacity-80 group-hover:opacity-100 transition-opacity" />
            <Radio className="relative z-10 h-5 w-5 text-purple-300 group-hover:text-cyan-300 transition-colors" />
            <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-gradient-to-r from-purple-400 to-cyan-400 border border-black" />
            </span>
          </motion.button>
        ) : (
          /* ── EXPANDED: Inline PWA Iframe Drawer ── */
          <motion.div
            key="club-panel"
            initial={{ scale: 0.92, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.92, opacity: 0, y: 12 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="flex flex-col w-[390px] max-w-[92vw] h-[540px] max-h-[75vh] rounded-2xl border border-purple-500/30 bg-zinc-950/95 backdrop-blur-2xl shadow-[0_0_50px_rgba(168,85,247,0.28),0_12px_36px_rgba(0,0,0,0.8)] overflow-hidden"
          >
            {/* Header / Drag Handle */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 bg-black/60 cursor-move">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-gradient-to-r from-purple-400 to-cyan-400 animate-pulse flex-none" />
                <span className="text-xs font-bold tracking-wide text-white truncate">
                  Club Youniverse
                </span>
              </div>

              <div
                className="flex items-center gap-1 flex-none"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReloadIframe();
                  }}
                  title="Reload Club Youniverse"
                  className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenOsWindow();
                  }}
                  title="Open in Portals OS window"
                  className="p-1.5 rounded-lg text-white/50 hover:text-cyan-300 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>

                <a
                  href={CLUB_YOUNIVERSE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title={`Open full app (${CLUB_YOUNIVERSE_HOST})`}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-gradient-to-r from-purple-600/80 to-cyan-600/80 hover:from-purple-500 hover:to-cyan-500 text-[10px] font-bold uppercase tracking-wider text-white transition-all"
                >
                  <span>Full App</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(false);
                  }}
                  title="Minimize to bubble"
                  className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(false);
                    setVisible(false);
                  }}
                  title="Hide Club Youniverse bubble"
                  className="p-1.5 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Live PWA Iframe Viewport */}
            <div
              className="relative flex-1 bg-zinc-950"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {!iframeLoaded && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-zinc-950 gap-3">
                  <div className="h-9 w-9 rounded-full border-2 border-purple-500/30 border-t-cyan-400 animate-spin" />
                  <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-purple-300/70">
                    Loading {CLUB_YOUNIVERSE_HOST}...
                  </span>
                </div>
              )}
              <iframe
                key={iframeKey}
                src={CLUB_YOUNIVERSE_URL}
                allow={CLUB_YOUNIVERSE_IFRAME_ALLOW}
                title="Club Youniverse PWA"
                onLoad={() => setIframeLoaded(true)}
                className="h-full w-full border-0 bg-zinc-950"
              />
            </div>

            {/* Footer Link to Full App Address */}
            <div
              className="flex items-center justify-between px-3 py-1.5 border-t border-white/10 bg-black/70 text-[10px] font-mono"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <span className="text-white/40">Standalone PWA</span>
              <a
                href={CLUB_YOUNIVERSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
              >
                <span>{CLUB_YOUNIVERSE_HOST}</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default YouuniverseRadioBar;

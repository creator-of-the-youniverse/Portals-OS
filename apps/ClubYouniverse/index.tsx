/**
 * @file ClubYouniverse — Portals-OS App
 * Embeds the standalone Club Youniverse PWA (`https://clubyouniverse.itsyouonline.com`)
 * inside a resizable Portals-OS window with direct 1-click launch to the full app address.
 */

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Radio, ExternalLink, RotateCw, AlertCircle } from "lucide-react";
import {
  CLUB_YOUNIVERSE_HOST,
  CLUB_YOUNIVERSE_IFRAME_ALLOW,
  CLUB_YOUNIVERSE_URL,
} from "../../lib/clubYouniverse";

const WaveformLoader: React.FC = () => (
  <div className="flex items-end gap-1 h-8">
    {[0.4, 0.7, 1.0, 0.8, 0.6, 0.9, 0.5, 0.75, 0.45, 0.85].map((h, i) => (
      <motion.div
        key={i}
        className="w-1 rounded-full bg-gradient-to-t from-purple-700 to-cyan-400"
        animate={{ height: [`${32 * h}px`, `${10 * h}px`, `${28 * h}px`] }}
        transition={{
          duration: 0.8 + i * 0.05,
          repeat: Infinity,
          repeatType: "mirror",
          ease: "easeInOut",
          delay: i * 0.06,
        }}
        style={{ minHeight: "4px" }}
      />
    ))}
  </div>
);

interface ClubYouniverseProps {
  metadata?: unknown;
}

const ClubYouniverse: React.FC<ClubYouniverseProps> = () => {
  const [iframeState, setIframeState] = useState<"loading" | "loaded" | "error">("loading");
  const [iframeKey, setIframeKey] = useState(0);
  const [showSlowHint, setShowSlowHint] = useState(false);

  useEffect(() => {
    if (iframeState !== "loading") {
      setShowSlowHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowSlowHint(true);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [iframeState, iframeKey]);

  const handleReload = useCallback(() => {
    setIframeState("loading");
    setShowSlowHint(false);
    setIframeKey((k) => k + 1);
  }, []);

  return (
    <div className="h-full w-full flex flex-col bg-zinc-950 text-white overflow-hidden">
      {/* Top App Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10 bg-black/70 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-purple-600/30 to-cyan-600/30 border border-purple-500/40 flex items-center justify-center flex-none">
            <Radio className="h-3.5 w-3.5 text-purple-300" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white leading-tight truncate">
              Club Youniverse
            </div>
            <div className="text-[10px] font-mono text-purple-300/70 truncate">
              {CLUB_YOUNIVERSE_HOST}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-none">
          <button
            type="button"
            onClick={handleReload}
            title="Reload embedded PWA"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[11px] text-white/70 hover:text-white hover:border-purple-500/40 transition-colors cursor-pointer"
          >
            <RotateCw className="h-3 w-3" />
            <span className="hidden sm:inline">Reload</span>
          </button>

          <a
            href={CLUB_YOUNIVERSE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-cyan-600 hover:from-purple-500 hover:to-cyan-500 text-[11px] font-bold tracking-wide text-white shadow-[0_0_20px_rgba(168,85,247,0.3)] transition-all"
          >
            <span>Open Full App</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 w-full bg-zinc-950">
        {iframeState === "error" ? (
          <div className="h-full w-full flex flex-col items-center justify-center px-6 text-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center">
              <AlertCircle className="h-6 w-6 text-purple-300" />
            </div>
            <div className="max-w-sm">
              <h3 className="text-base font-bold text-white mb-1">
                Club Youniverse Standalone App
              </h3>
              <p className="text-xs text-white/60 leading-relaxed">
                Could not embed the live frame here. Open the full standalone PWA directly at{" "}
                <span className="text-cyan-300 font-mono">{CLUB_YOUNIVERSE_HOST}</span>.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={CLUB_YOUNIVERSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-600 text-xs font-bold uppercase tracking-wider text-white hover:from-purple-500 hover:to-cyan-500 transition-all shadow-[0_0_24px_rgba(168,85,247,0.35)]"
              >
                <span>Open {CLUB_YOUNIVERSE_HOST}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={handleReload}
                className="px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 text-xs text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                Retry Embedded View
              </button>
            </div>
          </div>
        ) : (
          <>
            <AnimatePresence>
              {iframeState === "loading" && (
                <motion.div
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-zinc-950 gap-4 px-6 text-center"
                >
                  <WaveformLoader />
                  <p className="text-xs font-mono uppercase tracking-[0.2em] text-purple-300/70 animate-pulse">
                    Connecting to {CLUB_YOUNIVERSE_HOST}...
                  </p>
                  {showSlowHint && (
                    <div className="flex flex-col items-center gap-2 mt-2">
                      <p className="text-[11px] text-white/40">
                        Taking a moment? Jump straight to the standalone app:
                      </p>
                      <a
                        href={CLUB_YOUNIVERSE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors"
                      >
                        <span>Open {CLUB_YOUNIVERSE_HOST}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <iframe
              key={iframeKey}
              src={CLUB_YOUNIVERSE_URL}
              allow={CLUB_YOUNIVERSE_IFRAME_ALLOW}
              title="Club Youniverse"
              onLoad={() => setIframeState("loaded")}
              onError={() => setIframeState("error")}
              className="h-full w-full border-0 bg-zinc-950"
              style={{
                opacity: iframeState === "loaded" ? 1 : 0,
                transition: "opacity 0.4s ease",
              }}
            />
          </>
        )}
      </div>
    </div>
  );
};

export default ClubYouniverse;

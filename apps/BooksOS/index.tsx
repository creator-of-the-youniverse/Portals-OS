/**
 * @file BooksOS — Portals-OS Visual App
 * Embeds the standalone Books OS visual PWA (`https://books.itsyouonline.com`)
 * inside a resizable Portals-OS window with coordinate pass-through and direct
 * 1-click launch to the full standalone app address.
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BookOpen, ExternalLink, RotateCw, AlertCircle } from "lucide-react";
import { useYouniverse } from "../../components/YouniverseProvider";
import {
  BOOKS_OS_HOST,
  BOOKS_OS_IFRAME_ALLOW,
  buildBooksOsAppUrl,
  type BooksOsLaunchParams,
} from "../../lib/booksOsApp";

const ArchiveShelfLoader: React.FC = () => (
  <div className="flex items-end gap-1.5 h-8">
    {[0.55, 0.9, 0.7, 1.0, 0.65, 0.85, 0.5].map((h, i) => (
      <motion.div
        key={i}
        className="w-1.5 rounded-sm bg-gradient-to-t from-amber-500 to-cyan-400"
        animate={{ height: [`${32 * h}px`, `${12 * h}px`, `${30 * h}px`] }}
        transition={{
          duration: 0.9 + i * 0.06,
          repeat: Infinity,
          repeatType: "mirror",
          ease: "easeInOut",
          delay: i * 0.07,
        }}
        style={{ minHeight: "6px" }}
      />
    ))}
  </div>
);

interface BooksOSProps {
  metadata?: BooksOsLaunchParams;
}

const BooksOS: React.FC<BooksOSProps> = ({ metadata }) => {
  const { identity } = useYouniverse();
  const [iframeState, setIframeState] = useState<"loading" | "loaded" | "error">("loading");
  const [iframeKey, setIframeKey] = useState(0);
  const [showSlowHint, setShowSlowHint] = useState(false);

  const appUrl = useMemo(
    () =>
      buildBooksOsAppUrl({
        handle: metadata?.handle || identity?.username || undefined,
        towerId: metadata?.towerId,
        shelfId: metadata?.shelfId,
        bookId: metadata?.bookId,
        pageId: metadata?.pageId,
        recordId: metadata?.recordId,
      }),
    [
      metadata?.handle,
      metadata?.towerId,
      metadata?.shelfId,
      metadata?.bookId,
      metadata?.pageId,
      metadata?.recordId,
      identity?.username,
    ]
  );

  const coordinateLabel = useMemo(() => {
    const parts = [metadata?.towerId, metadata?.shelfId, metadata?.bookId].filter(
      (v): v is string => Boolean(v && v.trim())
    );
    return parts.join(" · ");
  }, [metadata?.towerId, metadata?.shelfId, metadata?.bookId]);

  useEffect(() => {
    setIframeState("loading");
    setShowSlowHint(false);
  }, [appUrl]);

  useEffect(() => {
    if (iframeState !== "loading") {
      setShowSlowHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowSlowHint(true);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [iframeState, iframeKey, appUrl]);

  const handleReload = useCallback(() => {
    setIframeState("loading");
    setShowSlowHint(false);
    setIframeKey((k) => k + 1);
  }, []);

  return (
    <div className="h-full w-full flex flex-col bg-zinc-950 text-white overflow-hidden">
      {/* Top App Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10 bg-black/75 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-amber-500/25 to-cyan-500/25 border border-amber-400/40 flex items-center justify-center flex-none">
            <BookOpen className="h-3.5 w-3.5 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white leading-tight truncate">
                Books OS
              </span>
              {coordinateLabel && (
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-mono bg-amber-500/15 border border-amber-400/35 text-amber-200 truncate max-w-[220px]">
                  {coordinateLabel}
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono text-amber-300/75 truncate">
              {BOOKS_OS_HOST}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-none">
          <button
            type="button"
            onClick={handleReload}
            title="Reload Books OS view"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[11px] text-white/70 hover:text-white hover:border-amber-400/40 transition-colors cursor-pointer"
          >
            <RotateCw className="h-3 w-3" />
            <span className="hidden sm:inline">Reload</span>
          </button>

          <a
            href={appUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-cyan-600 hover:from-amber-400 hover:to-cyan-500 text-[11px] font-bold tracking-wide text-black shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all"
          >
            <span>Open Full App</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Main Visual Viewport */}
      <div className="relative flex-1 w-full bg-zinc-950">
        {iframeState === "error" ? (
          <div className="h-full w-full flex flex-col items-center justify-center px-6 text-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-center">
              <AlertCircle className="h-6 w-6 text-amber-300" />
            </div>
            <div className="max-w-sm">
              <h3 className="text-base font-bold text-white mb-1">
                Books OS Standalone App
              </h3>
              <p className="text-xs text-white/60 leading-relaxed">
                Could not embed the live frame here. Enter the full visual Books OS app directly at{" "}
                <span className="text-amber-300 font-mono">{BOOKS_OS_HOST}</span>.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-cyan-600 text-xs font-bold uppercase tracking-wider text-black hover:from-amber-400 hover:to-cyan-500 transition-all shadow-[0_0_24px_rgba(245,158,11,0.35)]"
              >
                <span>Open {BOOKS_OS_HOST}</span>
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
                  <ArchiveShelfLoader />
                  <p className="text-xs font-mono uppercase tracking-[0.2em] text-amber-300/75 animate-pulse">
                    Entering {BOOKS_OS_HOST}...
                  </p>
                  {showSlowHint && (
                    <div className="flex flex-col items-center gap-2 mt-2">
                      <p className="text-[11px] text-white/40">
                        Taking a moment? Jump straight into the full app:
                      </p>
                      <a
                        href={appUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-amber-400/35 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
                      >
                        <span>Open {BOOKS_OS_HOST}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <iframe
              key={`${iframeKey}:${appUrl}`}
              src={appUrl}
              allow={BOOKS_OS_IFRAME_ALLOW}
              title="Books OS"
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

export default BooksOS;

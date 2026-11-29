/**
 * @file VerificationBanner
 *
 * Sticky minimal banner at the top of the workspace while the user is in
 * PROVISIONAL_OWNER mode. Opens the user's exact webmail inbox directly
 * and automatically detects when verification completes in another tab so the
 * user transitions seamlessly into their verified Youniverse.
 */

import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mail, Shield, X, ExternalLink, CheckCircle2 } from "lucide-react";
import { resolveEmailInbox } from "../../lib/emailInboxLinks";

interface VerificationBannerProps {
  email: string;
  handle: string;
  isVerified: boolean;
  onDismiss?: () => void;
  onVerified?: () => void;
}

const VerificationBanner: React.FC<VerificationBannerProps> = ({
  email,
  handle,
  isVerified,
  onDismiss,
  onVerified,
}) => {
  const [dismissed, setDismissed] = useState(false);
  const [justVerified, setJustVerified] = useState(false);
  const inFlightRef = useRef(false);
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  useEffect(() => {
    const cleanHandle = String(handle ?? "").trim().toLowerCase();
    if (isVerified || justVerified || dismissed || !cleanHandle) {
      return;
    }

    let cancelled = false;
    let redirectTimer: number | undefined;

    const checkVerification = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const res = await fetch(
          `/api/youniverse/${encodeURIComponent(cleanHandle)}/public`,
          { method: "GET", cache: "no-store", credentials: "same-origin" }
        );
        if (!cancelled && res.ok) {
          setJustVerified(true);
          redirectTimer = window.setTimeout(() => {
            if (!cancelled) {
              onVerifiedRef.current?.();
            }
          }, 600);
        }
      } catch {
        // Ignore transient network errors while waiting for verification
      } finally {
        inFlightRef.current = false;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkVerification();
      }
    };

    const handleFocus = () => {
      void checkVerification();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkVerification();
      }
    }, 4000);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
      if (redirectTimer !== undefined) {
        window.clearTimeout(redirectTimer);
      }
    };
  }, [handle, isVerified, justVerified, dismissed]);

  if (isVerified || dismissed) return null;

  const inbox = resolveEmailInbox(email);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -32 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -32 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className={
          justVerified
            ? "fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-3 px-4 py-2 bg-emerald-950/85 border-b border-emerald-500/30 backdrop-blur-md"
            : "fixed top-0 left-0 right-0 z-50 flex flex-wrap items-center justify-center gap-3 px-4 py-2 bg-amber-950/80 border-b border-amber-500/20 backdrop-blur-md"
        }
      >
        {justVerified ? (
          <div className="flex items-center gap-2 text-emerald-200 text-xs font-mono font-semibold tracking-wide">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Email confirmed — entering your Youniverse…</span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 text-amber-200">
              <Mail className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-xs font-mono tracking-wide">
                To unlock full write authority — deploying Nexus agents and committing permanent records —
              </span>
            </div>

            <a
              href={inbox.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-200 text-xs font-mono font-bold tracking-wide hover:bg-amber-500/25 hover:border-amber-400/50 transition-all"
            >
              <Shield className="h-3 w-3 text-amber-300" />
              {inbox.label}
              <ExternalLink className="h-2.5 w-2.5 opacity-60" />
            </a>

            {inbox.isCustomDomain &&
              inbox.alternateLinks.map((alt) => (
                <a
                  key={alt.providerId}
                  href={alt.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-500/20 bg-amber-500/5 text-amber-300/80 text-[11px] font-mono hover:bg-amber-500/15 hover:text-amber-200 transition-all"
                >
                  {alt.label}
                  <ExternalLink className="h-2.5 w-2.5 opacity-50" />
                </a>
              ))}

            {email && (
              <span className="text-xs text-amber-400/60 font-mono">
                sent to {email}
              </span>
            )}

            <button
              onClick={() => {
                setDismissed(true);
                onDismiss?.();
              }}
              className="ml-2 p-1 rounded-md hover:bg-white/10 transition-colors text-amber-400/40 hover:text-amber-300"
              title="Dismiss"
            >
              <X className="h-3 w-3" />
            </button>
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );
};

export default VerificationBanner;

import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Atom, ArrowRight, Rocket, Sparkles, ExternalLink, Mail } from "lucide-react";
import { resolveEmailInbox } from "../lib/emailInboxLinks";

// ============================================================
// ATOM DIALOGUE SEQUENCE
// ============================================================

interface AtomLine {
  id: string;
  text: string;
  delay: number;
  duration: number;
}

const buildDialogue = (handle: string, isVerified: boolean = false): AtomLine[] => [
  { id: "l1", text: "Hey. I'm Atom.", delay: 600, duration: 700 },
  {
    id: "l2",
    text: isVerified
      ? `Your Youniverse just went live at @${handle}.`
      : `Your handle @${handle} is reserved.`,
    delay: 2000,
    duration: 900,
  },
  { id: "l3", text: "I'm already here. I was here before you clicked anything.", delay: 3600, duration: 1100 },
  { id: "l4", text: "Think of me as the first friend in your contacts � always on your list, never in your way.", delay: 5400, duration: 1600 },
  { id: "l5", text: "I'm not a tutorial. I'm not a bot. I'm not going anywhere.", delay: 7800, duration: 1100 },
  { id: "l6", text: "I'll be here for the next 80 years. First friend, till the end.", delay: 9600, duration: 1200 },
  {
    id: "l7",
    text: isVerified
      ? "Your Youniverse is ready. Let's go."
      : "Verify your email to enter your Youniverse. Let's go.",
    delay: 11600,
    duration: 900,
  },
];

// ============================================================
// TYPEWRITER HOOK
// ============================================================

function useTypewriter(text: string, durationMs: number, active: boolean) {
  const [displayed, setDisplayed] = useState("");
  useEffect(() => {
    if (!active) return;
    setDisplayed("");
    if (!text) return;
    const chars = text.split("");
    const interval = durationMs / chars.length;
    let i = 0;
    const timer = setInterval(() => {
      i++;
      setDisplayed(chars.slice(0, i).join(""));
      if (i >= chars.length) clearInterval(timer);
    }, interval);
    return () => clearInterval(timer);
  }, [text, durationMs, active]);
  return displayed;
}

// ============================================================
// DIALOGUE LINE
// ============================================================

interface DialogueLineProps { line: AtomLine; startTime: number; }

const DialogueLine: React.FC<DialogueLineProps> = ({ line, startTime }) => {
  const [active, setActive] = useState(false);
  const [visible, setVisible] = useState(false);
  const displayed = useTypewriter(line.text, line.duration, active);

  useEffect(() => {
    const wait = line.delay - (Date.now() - startTime);
    const t = setTimeout(() => { setVisible(true); setActive(true); }, Math.max(0, wait));
    return () => clearTimeout(t);
  }, [line.delay, startTime]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="text-sm sm:text-base text-white/90 leading-relaxed font-light tracking-wide"
        >
          {displayed}
          {active && displayed.length < line.text.length && (
            <span className="inline-block w-0.5 h-4 bg-cyan-400 ml-0.5 animate-pulse align-middle" />
          )}
        </motion.p>
      )}
    </AnimatePresence>
  );
};

// ============================================================
// ATOM AVATAR
// ============================================================

const AtomAvatar: React.FC = () => (
  <motion.div
    initial={{ scale: 0, opacity: 0 }}
    animate={{ scale: 1, opacity: 1 }}
    transition={{ type: "spring", stiffness: 180, damping: 14, delay: 0.2 }}
    className="relative flex-shrink-0"
  >
    <motion.div animate={{ rotate: 360 }} transition={{ duration: 12, repeat: Infinity, ease: "linear" }}
      className="absolute inset-[-6px] rounded-full border border-cyan-500/30" />
    <motion.div animate={{ rotate: -360 }} transition={{ duration: 18, repeat: Infinity, ease: "linear" }}
      className="absolute inset-[-12px] rounded-full border border-purple-500/20" />
    <div className="relative h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-gradient-to-br from-cyan-500/30 via-purple-600/30 to-pink-500/20 border border-cyan-500/50 flex items-center justify-center shadow-[0_0_30px_rgba(0,255,255,0.25)]">
      <Atom className="h-7 w-7 sm:h-8 sm:w-8 text-cyan-300" strokeWidth={1.5} />
    </div>
    <span className="absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full bg-emerald-400 border-2 border-black shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
  </motion.div>
);

// ============================================================
// MAIN COMPONENT
// ============================================================

interface AtomWelcomeProps {
  handle: string;
  email?: string;
  emailSent?: boolean;
  isVerified?: boolean;
  onEnterYouniverse: () => void;
}

const AtomWelcome: React.FC<AtomWelcomeProps> = ({
  handle,
  email,
  emailSent = false,
  isVerified = false,
  onEnterYouniverse,
}) => {
  const [startTime] = useState(() => Date.now());
  const [showCTA, setShowCTA] = useState(false);
  const [liveVerified, setLiveVerified] = useState(isVerified);
  const inFlightRef = useRef(false);
  const dialogue = buildDialogue(handle, liveVerified);
  const lastLine = dialogue[dialogue.length - 1];
  const inbox = email ? resolveEmailInbox(email) : null;

  useEffect(() => {
    if (isVerified) {
      setLiveVerified(true);
    }
  }, [isVerified]);

  useEffect(() => {
    const cleanHandle = String(handle ?? "").trim().toLowerCase();
    if (liveVerified || !emailSent || !cleanHandle) return;

    let cancelled = false;

    const checkVerification = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const res = await fetch(
          `/api/youniverse/${encodeURIComponent(cleanHandle)}/public`,
          { method: "GET", cache: "no-store", credentials: "same-origin" }
        );
        if (!cancelled && res.ok) {
          setLiveVerified(true);
          setShowCTA(true);
        }
      } catch {
        // Ignore transient network errors while waiting for confirmation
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
    };
  }, [handle, emailSent, liveVerified]);

  const isLocalDev =
    Boolean(import.meta.env?.DEV) ||
    (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1"));

  useEffect(() => {
    const wait = lastLine.delay + lastLine.duration + 800;
    const t = setTimeout(() => setShowCTA(true), wait);
    return () => clearTimeout(t);
  }, [lastLine]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.8 }}
      className="relative min-h-screen w-full flex flex-col items-center justify-center px-4 py-12 overflow-y-auto"
      style={{ background: "radial-gradient(ellipse at 50% 40%, rgba(6,182,212,0.08) 0%, transparent 70%), #000" }}
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute top-1/4 left-1/4 h-96 w-96 rounded-full bg-cyan-500/5 blur-[100px]" />
        <div className="absolute bottom-1/4 right-1/4 h-80 w-80 rounded-full bg-purple-600/5 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.1 }}
        className="relative z-10 w-full max-w-lg"
      >
        <div className="flex items-start gap-4 mb-8">
          <AtomAvatar />
          <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.4, duration: 0.5 }} className="pt-1">
            <p className="text-xs uppercase tracking-[0.3em] text-cyan-400/70 font-mono mb-0.5">ONE AI � First Friend</p>
            <h2 className="text-xl font-bold text-white tracking-tight">Atom</h2>
            <p className="text-xs text-white/40 font-mono">@atom � pre-pinned to your network</p>
          </motion.div>
        </div>

        <div className="relative rounded-2xl border border-white/8 bg-white/4 backdrop-blur-md px-6 py-6 shadow-[0_0_40px_rgba(0,0,0,0.6)] flex flex-col gap-3 min-h-[280px]">
          <div className="pointer-events-none absolute inset-0 rounded-2xl overflow-hidden opacity-[0.03]"
            style={{ background: "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,0.5) 2px, rgba(255,255,255,0.5) 3px)" }} />
          {dialogue.map((line) => (
            <DialogueLine key={line.id} line={line} startTime={startTime} />
          ))}
        </div>

        <AnimatePresence>
          {showCTA && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="mt-8 flex flex-col items-center gap-4"
            >
              {liveVerified ? (
                /* ── State A: Authenticated owner session confirmed ── */
                <>
                  <div className="flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-950/20 px-5 py-2 text-sm text-emerald-300 backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="font-mono font-medium">@{handle}</span>
                    <span className="text-emerald-400/60 text-xs">· Youniverse active</span>
                  </div>
                  <button
                    onClick={onEnterYouniverse}
                    className="group flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-cyan-500 via-purple-600 to-pink-500 px-8 py-3.5 text-sm font-semibold text-white shadow-[0_0_40px_rgba(168,85,247,0.35)] transition-all hover:scale-105 hover:shadow-[0_0_60px_rgba(168,85,247,0.5)] active:scale-95"
                  >
                    <Rocket className="h-4 w-4 group-hover:rotate-12 transition-transform" />
                    <span>Enter Your Youniverse</span>
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </button>
                  <a href={`https://${handle}.itsyouonline.com`} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs text-white/30 hover:text-white/60 transition-colors">
                    <ExternalLink className="h-3 w-3" />
                    {handle}.itsyouonline.com
                  </a>
                </>
              ) : emailSent && email ? (
                /* ── State B: Claim submitted, verification email dispatched ── */
                <>
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-cyan-500/20 bg-cyan-950/20 backdrop-blur-md px-6 py-5 max-w-sm text-center">
                    <div className="flex items-center gap-2 text-cyan-300">
                      <Mail className="h-5 w-5" />
                      <span className="text-sm font-semibold tracking-wide">Check Your Email</span>
                    </div>
                    <p className="text-sm text-white/70 leading-relaxed">
                      We sent a verification link to{" "}
                      <span className="font-medium text-white/90">{email}</span>.
                      Click it to activate your sovereign Youniverse.
                    </p>
                    <p className="text-[11px] text-white/30 font-mono">
                      The link expires in 24 hours.
                    </p>
                    {inbox && (
                      <div className="mt-1 flex flex-col items-center gap-2 w-full">
                        <a
                          href={inbox.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 via-purple-600 to-pink-500 px-6 py-2.5 text-sm font-semibold text-white shadow-[0_0_30px_rgba(6,182,212,0.3)] transition-all hover:scale-105 hover:shadow-[0_0_45px_rgba(168,85,247,0.45)] active:scale-95 w-full"
                        >
                          <Mail className="h-4 w-4" />
                          <span>{inbox.label}</span>
                          <ExternalLink className="h-3.5 w-3.5 opacity-75" />
                        </a>
                        {inbox.isCustomDomain && inbox.alternateLinks.length > 0 && (
                          <div className="flex items-center gap-2 text-[11px] text-white/40">
                            <span>Using another provider?</span>
                            {inbox.alternateLinks.map((alt) => (
                              <a
                                key={alt.providerId}
                                href={alt.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-cyan-300/80 hover:text-cyan-200 underline underline-offset-2"
                              >
                                {alt.label}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-950/20 px-5 py-2 text-sm text-cyan-300 backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
                    <span className="font-mono font-medium">@{handle}</span>
                    <span className="text-cyan-400/60 text-xs">· reserved</span>
                  </div>

                  <button
                    onClick={onEnterYouniverse}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-2.5 text-xs font-medium text-white/50 hover:text-white/80 hover:bg-white/10 transition-all"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Preview your public page</span>
                  </button>
                </>
              ) : isLocalDev ? (
                /* ── State C: Local development fallback (strictly localhost dev server) ── */
                <>
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-500/20 bg-amber-950/20 backdrop-blur-md px-6 py-5 max-w-sm text-center">
                    <div className="flex items-center gap-2 text-amber-300">
                      <Sparkles className="h-5 w-5" />
                      <span className="text-sm font-semibold tracking-wide">Local Development Mode</span>
                    </div>
                    <p className="text-sm text-white/70 leading-relaxed">
                      Email delivery is unconfigured in this local development instance.
                      In production, an activation link is delivered to {email || "your email"}.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-950/20 px-5 py-2 text-sm text-amber-300 backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                    <span className="font-mono font-medium">@{handle}</span>
                    <span className="text-amber-400/60 text-xs">· reserved (local dev)</span>
                  </div>

                  <button
                    onClick={onEnterYouniverse}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-2.5 text-xs font-medium text-white/50 hover:text-white/80 hover:bg-white/10 transition-all"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Preview public page</span>
                  </button>
                </>
              ) : (
                /* ── State D: Preview / Production without confirmed email dispatch ── */
                <>
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-950/20 backdrop-blur-md px-6 py-5 max-w-sm text-center">
                    <div className="flex items-center gap-2 text-rose-300">
                      <Mail className="h-5 w-5" />
                      <span className="text-sm font-semibold tracking-wide">Verification Pending</span>
                    </div>
                    <p className="text-sm text-white/70 leading-relaxed">
                      Your handle @{handle} is reserved. Verification email delivery is pending.
                      Please check your inbox or try claiming again.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-950/20 px-5 py-2 text-sm text-rose-300 backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-rose-400 animate-pulse" />
                    <span className="font-mono font-medium">@{handle}</span>
                    <span className="text-rose-400/60 text-xs">· reserved</span>
                  </div>

                  <button
                    onClick={onEnterYouniverse}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-2.5 text-xs font-medium text-white/50 hover:text-white/80 hover:bg-white/10 transition-all"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Preview public page</span>
                  </button>
                </>
              )}
              <a
                href="https://atom.itsyouonline.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs text-cyan-500/50 hover:text-cyan-400 transition-colors"
              >
                <ExternalLink className="h-3 w-3" />
                Visit Atom on atom.itsyouonline.com
              </a>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 1 }}
                className="mt-2 text-center text-[11px] text-white/20 font-mono tracking-widest uppercase">
                First friend, till the end.
              </motion.p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 0.3 }} transition={{ delay: 2, duration: 1.5 }}
        className="absolute bottom-6 left-0 right-0 flex justify-center">
        <p className="text-[10px] text-white/30 font-mono tracking-[0.2em] uppercase flex items-center gap-1.5">
          <Sparkles className="h-2.5 w-2.5" />
          The Youniverse � ItsYouOnline.com
        </p>
      </motion.div>
    </motion.div>
  );
};

export default AtomWelcome;

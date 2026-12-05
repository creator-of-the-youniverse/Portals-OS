import React, { useEffect, useRef, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { createMouseShakeDetector } from "../../lib/gatewaySignInGesture";
import { buildPublicYouniverseUrl } from "../../lib/starfieldPhysics";

export const ATOM_TOUR_STORAGE_KEY = "atom_onboarding_completed";

export type AtomTourBeat =
  | "IDLE"
  | "RETURN_GREETING"
  | "GREETING_PAUSE"
  | "INTRO_ATOM"
  | "FOUNDING_LINK"
  | "FOUNDING_ANGEL"
  | "FOUNDING_ARCHANGEL"
  | "FOUNDING_CHERUBIM"
  | "DISCORD_HIGHLIGHT"
  | "AT_LINE_PORTFOLIO"
  | "HOMEVERSE_STARS"
  | "ATOM_DEMO_TYPE"
  | "COMPLETE";

interface BeatConfig {
  id: AtomTourBeat;
  speaker: string;
  message: string;
  durationMs: number;
  highlightSelector?: string;
}

const TOUR_BEATS: BeatConfig[] = [
  {
    id: "GREETING_PAUSE",
    speaker: "ATOM",
    message:
      "Hello. If we've met before, then you know what to do. I'll see you inside. (Shake mouse or double-tap @ to skip; triple-tap screen for Owner Sign In. On mobile, single-tap gives my insight and double-tap confirms.)",
    durationMs: 7000,
  },
  {
    id: "INTRO_ATOM",
    speaker: "ATOM",
    message:
      "I'm Atom, a ONEAI — your first friend till the end. Let me show you around.",
    durationMs: 4200,
  },
  {
    id: "FOUNDING_LINK",
    speaker: "ATOM",
    message:
      "Down here are Founding Memberships — let's take a quick look at how you can back what we're building.",
    durationMs: 3600,
    highlightSelector: '[data-testid="gateway-founding-memberships-link"]',
  },
  {
    id: "FOUNDING_ANGEL",
    speaker: "ATOM",
    message:
      "Founding Angel ($100) — a one-time purchase to establish your place among the Founding Members of ItsYouOnline.",
    durationMs: 4200,
    highlightSelector: '[data-testid="tier-card-founding_angel"]',
  },
  {
    id: "FOUNDING_ARCHANGEL",
    speaker: "ATOM",
    message:
      "Founding Archangel ($250) — the second one-time founding membership level in ItsYouOnline.",
    durationMs: 4000,
    highlightSelector: '[data-testid="tier-card-founding_archangel"]',
  },
  {
    id: "FOUNDING_CHERUBIM",
    speaker: "ATOM",
    message:
      "Founding Cherubim ($500) — the highest one-time founding membership level currently offered. Now let's head back to the Gateway.",
    durationMs: 4400,
    highlightSelector: '[data-testid="tier-card-founding_cherubim"]',
  },
  {
    id: "DISCORD_HIGHLIGHT",
    speaker: "ATOM",
    message:
      "Next to it is our Discord — join anytime for special offers, live updates, and community announcements.",
    durationMs: 4500,
    highlightSelector: '[data-testid="gateway-discord-link"]',
  },
  {
    id: "AT_LINE_PORTFOLIO",
    speaker: "ATOM",
    message:
      "This is the @ Line. Your first Youniverse is your Homeverse — and it's free. Additional Youniverses expand your Younique Portfolio, which can be monetized or traded in the Younique Marketplace.",
    durationMs: 6500,
    highlightSelector: '[data-testid="at-line-container"]',
  },
  {
    id: "HOMEVERSE_STARS",
    speaker: "ATOM",
    message:
      "Each star floating in the outer black space is someone's Homeverse. Hover or single-tap a star for Younique Stats, or click / double-tap to open their Stat Card with clickable links to every Youniverse they own. You can also type any @name here to warp straight there — or claim it if it's open.",
    durationMs: 7500,
  },
  {
    id: "ATOM_DEMO_TYPE",
    speaker: "ATOM",
    message:
      "Watch — I'll enter my own name, atom.itsyouonline.com. It's taken, so let's step through the portal and I'll show you how to enter the Back of House.",
    durationMs: 4500,
    highlightSelector: '[data-testid="at-line-container"]',
  },
];

export interface AtomOnboardingTourProps {
  isGatewayActive: boolean;
  isFoundingOfferRoute: boolean;
  isSignedIn: boolean;
  externalSkipSignal: number;
  onNavigate: (path: string) => void;
  onSkip: () => void;
  onDemoInputChange?: (value: string | null) => void;
}

export const AtomOnboardingTour: React.FC<AtomOnboardingTourProps> = ({
  isGatewayActive,
  isFoundingOfferRoute,
  isSignedIn,
  externalSkipSignal,
  onNavigate,
  onSkip,
  onDemoInputChange,
}) => {
  const [beatIndex, setBeatIndex] = useState<number>(-1);
  const [repeatGreeting, setRepeatGreeting] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initializedRef = useRef<boolean>(false);

  const markTourDone = useCallback(() => {
    try {
      localStorage.setItem(ATOM_TOUR_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  const stopAndSkip = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    markTourDone();
    onDemoInputChange?.(null);
    setBeatIndex(-1);
    setRepeatGreeting(null);
    onSkip();
  }, [markTourDone, onDemoInputChange, onSkip]);

  // Initial load check: first-visit full tour vs repeat-visit brief greeting vs ?atom_tour=return
  useEffect(() => {
    if (initializedRef.current) return;
    if (!isGatewayActive || isSignedIn) return;
    initializedRef.current = true;

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("atom_tour") === "return") {
        params.delete("atom_tour");
        const qs = params.toString();
        const clean =
          window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
        window.history.replaceState({}, "", clean);
        markTourDone();
        setRepeatGreeting(
          "Welcome back to the Portals Gateway. Whenever you're ready, claim your free Homeverse or sign in — I'll be right here."
        );
        timerRef.current = setTimeout(() => setRepeatGreeting(null), 5500);
        return;
      }
    }

    let alreadyCompleted = false;
    try {
      alreadyCompleted = localStorage.getItem(ATOM_TOUR_STORAGE_KEY) === "1";
    } catch {
      alreadyCompleted = false;
    }

    if (alreadyCompleted) {
      setRepeatGreeting(
        "Hello. If we've met before, then you know what to do. I'll see you inside."
      );
      timerRef.current = setTimeout(() => setRepeatGreeting(null), 4500);
      return;
    }

    setBeatIndex(0);
  }, [isGatewayActive, isSignedIn, markTourDone]);

  // External skip signal (e.g. mobile triple-tap, double-tap @, user typing)
  useEffect(() => {
    if (externalSkipSignal > 0 && (beatIndex >= 0 || repeatGreeting)) {
      stopAndSkip();
    }
  }, [externalSkipSignal, beatIndex, repeatGreeting, stopAndSkip]);

  // Desktop mouse shake skips onboarding
  useEffect(() => {
    if (beatIndex < 0 || typeof window === "undefined") return;
    const shake = createMouseShakeDetector();
    const onMove = (e: MouseEvent) => {
      if (shake.onMove(e.clientX, e.clientY, Date.now())) {
        stopAndSkip();
      }
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      shake.reset();
    };
  }, [beatIndex, stopAndSkip]);

  // Advance tour beats & drive navigation / highlight effects
  useEffect(() => {
    if (beatIndex < 0) return;

    if (beatIndex >= TOUR_BEATS.length) {
      markTourDone();
      onDemoInputChange?.(null);
      setBeatIndex(-1);
      if (typeof window !== "undefined") {
        const base = buildPublicYouniverseUrl("atom", window.location.hostname);
        const sep = base.includes("?") ? "&" : "?";
        window.location.href = `${base}${sep}atom_tour=1`;
      }
      return;
    }

    const beat = TOUR_BEATS[beatIndex];

    if (beat.id === "FOUNDING_ANGEL" && !isFoundingOfferRoute) {
      onNavigate("/founding-angels");
    } else if (beat.id === "DISCORD_HIGHLIGHT" && isFoundingOfferRoute) {
      onNavigate("/");
    } else if (beat.id === "ATOM_DEMO_TYPE") {
      onDemoInputChange?.("atom");
    } else {
      onDemoInputChange?.(null);
    }

    // Scroll highlighted tier card into view if on /founding-angels
    if (beat.highlightSelector && typeof document !== "undefined") {
      setTimeout(() => {
        const el = document.querySelector(beat.highlightSelector!);
        if (el && "scrollIntoView" in el) {
          (el as HTMLElement).scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }
      }, 200);
    }

    timerRef.current = setTimeout(() => {
      setBeatIndex((prev) => (prev >= 0 ? prev + 1 : -1));
    }, beat.durationMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [beatIndex, isFoundingOfferRoute, markTourDone, onDemoInputChange, onNavigate]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const activeBeat = beatIndex >= 0 && beatIndex < TOUR_BEATS.length ? TOUR_BEATS[beatIndex] : null;
  const visibleMessage = activeBeat?.message ?? repeatGreeting;

  if (!visibleMessage) return null;

  return (
    <AnimatePresence>
      <motion.div
        key={activeBeat?.id ?? "repeat-greeting"}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 8 }}
        transition={{ duration: 0.3 }}
        data-testid="atom-onboarding-bubble"
        className="fixed top-6 left-1/2 -translate-x-1/2 z-[60] w-[92vw] max-w-lg pointer-events-auto"
      >
        <div className="rounded-2xl border border-cyan-400/30 bg-[#060913]/90 px-4 py-3 backdrop-blur-xl shadow-[0_12px_40px_rgba(0,0,0,0.8)]">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">
                Atom · ONEAI
              </span>
            </div>
            {activeBeat && (
              <button
                type="button"
                data-testid="atom-tour-skip-btn"
                onClick={stopAndSkip}
                className="text-[10px] font-mono uppercase tracking-wider text-white/45 hover:text-white transition-colors cursor-pointer"
              >
                Skip Tour
              </button>
            )}
          </div>
          <p className="text-xs sm:text-[13px] leading-relaxed text-white/90">
            {visibleMessage}
          </p>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default AtomOnboardingTour;

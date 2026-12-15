import React, { useEffect, useRef, useState, useCallback } from "react";
import { createMouseShakeDetector } from "../../lib/gatewaySignInGesture";
import { buildPublicYouniverseUrl } from "../../lib/starfieldPhysics";
import {
  setAtomGuidedTarget,
  setInteractiveTourBubble,
  showSpeechBubble,
} from "../speechBubbleUtils";
import { detectSystemReducedMotion, loadAtomPreferences } from "../../lib/atomPreferences";

export const ATOM_TOUR_STORAGE_KEY = "atom_onboarding_completed";

export type AtomTourBeat =
  | "GREETING_PAUSE"
  | "INTRO_ATOM"
  | "FOUNDING_LINK"
  | "FOUNDING_ANGEL"
  | "FOUNDING_ARCHANGEL"
  | "FOUNDING_CHERUBIM"
  | "DISCORD_HIGHLIGHT"
  | "AT_LINE_PORTFOLIO"
  | "HOMEVERSE_STARS"
  | "ATOM_DEMO_TYPE";

interface BeatConfig {
  id: AtomTourBeat;
  speaker: string;
  message: string;
  nextLabel: string;
  highlightSelector?: string;
}

const TOUR_BEATS: BeatConfig[] = [
  {
    id: "GREETING_PAUSE",
    speaker: "ATOM",
    message:
      "Hello. If we've met before, then you know what to do. I'll see you inside. (Shake mouse or double-tap @ to skip; triple-tap screen for Owner Sign In. On mobile, tap a star for my insight or hold 500ms to open its card.)",
    nextLabel: "Next ->",
  },
  {
    id: "INTRO_ATOM",
    speaker: "ATOM",
    message:
      "I'm Atom, a ONEAI — your first friend till the end. Let me show you around.",
    nextLabel: "Next ->",
  },
  {
    id: "FOUNDING_LINK",
    speaker: "ATOM",
    message:
      "Down here are Founding Memberships — click Next and I'll walk you through the three founding levels.",
    nextLabel: "View Tiers ->",
    highlightSelector: '[data-testid="gateway-founding-memberships-link"]',
  },
  {
    id: "FOUNDING_ANGEL",
    speaker: "ATOM",
    message:
      "Founding Angel ($100) — a one-time purchase to establish your place among the Founding Members of ItsYouOnline.",
    nextLabel: "Next ->",
    highlightSelector: '[data-testid="tier-card-founding_angel"]',
  },
  {
    id: "FOUNDING_ARCHANGEL",
    speaker: "ATOM",
    message:
      "Founding Archangel ($250) — the second one-time founding membership level in ItsYouOnline.",
    nextLabel: "Next ->",
    highlightSelector: '[data-testid="tier-card-founding_archangel"]',
  },
  {
    id: "FOUNDING_CHERUBIM",
    speaker: "ATOM",
    message:
      "Founding Cherubim ($500) — the highest one-time founding membership level currently offered. Click Next to return to the Gateway.",
    nextLabel: "Return ->",
    highlightSelector: '[data-testid="tier-card-founding_cherubim"]',
  },
  {
    id: "DISCORD_HIGHLIGHT",
    speaker: "ATOM",
    message:
      "Next to it is our Discord — join anytime for special offers, live updates, and community announcements.",
    nextLabel: "Next ->",
    highlightSelector: '[data-testid="gateway-discord-link"]',
  },
  {
    id: "AT_LINE_PORTFOLIO",
    speaker: "ATOM",
    message:
      "This is the @ Line. Your first Youniverse is your Homeverse — and it's free. Additional Youniverses expand your Younique Portfolio, which can be monetized or traded in the Younique Marketplace.",
    nextLabel: "Next ->",
    highlightSelector: '[data-testid="at-line-container"]',
  },
  {
    id: "HOMEVERSE_STARS",
    speaker: "ATOM",
    message:
      "Each star floating in the outer black space is someone's Homeverse. Hover or tap a star for Younique Stats, or click / hold 500ms to open its Stat Card with links to every Youniverse they own. Type any @name to warp straight there — or claim it if it's open.",
    nextLabel: "Next ->",
  },
  {
    id: "ATOM_DEMO_TYPE",
    speaker: "ATOM",
    message:
      "Watch — I'll enter my own name, atom.itsyouonline.com. It's taken, so click Enter @atom to step through the portal and see how to open Back of House.",
    nextLabel: "Enter @atom ->",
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
  const initializedRef = useRef<boolean>(false);
  const wasTourActiveRef = useRef<boolean>(false);

  const markTourDone = useCallback(() => {
    try {
      localStorage.setItem(ATOM_TOUR_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  const stopAndSkip = useCallback(() => {
    markTourDone();
    setAtomGuidedTarget(null);
    setInteractiveTourBubble(null);
    onDemoInputChange?.(null);
    setBeatIndex(-1);
    onSkip();
  }, [markTourDone, onDemoInputChange, onSkip]);

  const handleNextBeat = useCallback(() => {
    setBeatIndex((prev) => (prev >= 0 ? prev + 1 : -1));
  }, []);

  // Initial load check: first-visit manual-step tour vs repeat-visit brief Atom bubble vs ?atom_tour=return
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
        setTimeout(() => {
          showSpeechBubble(
            "Welcome back to the Portals Gateway. Whenever you're ready, claim your free Homeverse or sign in — I'll be right here."
          );
        }, 400);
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
      setTimeout(() => {
        showSpeechBubble(
          "Hello. If we've met before, then you know what to do. I'll see you inside."
        );
      }, 450);
      return;
    }

    setBeatIndex(0);
  }, [isGatewayActive, isSignedIn, markTourDone]);

  // External skip signal (e.g. mobile triple-tap, double-tap @, user typing)
  useEffect(() => {
    if (externalSkipSignal > 0 && beatIndex >= 0) {
      stopAndSkip();
    }
  }, [externalSkipSignal, beatIndex, stopAndSkip]);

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

  // Sync current tour beat into Atom's own speech card (NO auto-advance; user clicks Next)
  useEffect(() => {
    if (beatIndex < 0) {
      if (wasTourActiveRef.current) {
        wasTourActiveRef.current = false;
        setAtomGuidedTarget(null);
        setInteractiveTourBubble(null);
      }
      return;
    }

    wasTourActiveRef.current = true;

    if (beatIndex >= TOUR_BEATS.length) {
      wasTourActiveRef.current = false;
      markTourDone();
      setAtomGuidedTarget(null);
      setInteractiveTourBubble(null);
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

    if (beat.highlightSelector && typeof document !== "undefined") {
      const reducedMotion =
        detectSystemReducedMotion() || loadAtomPreferences().reducedMotion;
      setAtomGuidedTarget({
        selector: beat.highlightSelector,
        label: beat.speaker || "Atom",
      });
      setTimeout(() => {
        const el = document.querySelector(beat.highlightSelector!);
        if (el && "scrollIntoView" in el) {
          (el as HTMLElement).scrollIntoView({
            behavior: reducedMotion ? "auto" : "smooth",
            block: "center",
          });
        }
      }, 150);
    } else {
      setAtomGuidedTarget(null);
    }

    setInteractiveTourBubble({
      id: beat.id,
      speaker: beat.speaker,
      text: beat.message,
      nextLabel: beat.nextLabel,
      stepIndex: beatIndex,
      totalSteps: TOUR_BEATS.length,
      highlightSelector: beat.highlightSelector ?? null,
      kind: "tour",
      onNext: handleNextBeat,
      onSkip: stopAndSkip,
    });
  }, [
    beatIndex,
    handleNextBeat,
    isFoundingOfferRoute,
    markTourDone,
    onDemoInputChange,
    onNavigate,
    stopAndSkip,
  ]);

  useEffect(() => {
    return () => {
      setAtomGuidedTarget(null);
      setInteractiveTourBubble(null);
    };
  }, []);

  return null;
};

export default AtomOnboardingTour;

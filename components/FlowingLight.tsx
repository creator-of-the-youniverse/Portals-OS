import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { useBREStore } from '../store/breStore';
import {
  type InteractiveTourBubble,
  type AtomGuidedTarget,
  type AtomSpeechKind,
  registerBubbleCallback,
  registerTourBubbleCallback,
  registerGuidedTargetCallback,
  registerAtomCommandCallbacks,
} from './speechBubbleUtils';
import {
  computeSpeechBoxPlacement,
  computeEdgeMagnetPosition,
  computeGuidedTargetEdgePosition,
  type Point,
  type Rect,
  type EdgeSide,
} from '../lib/atomSpatialEngine';
import {
  resolveElementContext,
  formatElementExplanation,
  type ElementProbeInput,
} from '../lib/atomMetadata';
import {
  createAtomCommentaryController,
  type AtomInteractionKind,
} from '../lib/atomInteractionState';
import {
  loadAtomPreferences,
  subscribeAtomPreferences,
  detectSystemReducedMotion,
  type AtomPreferences,
} from '../lib/atomPreferences';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
}

interface ActiveSpeechState {
  id: string;
  speaker: string;
  text: string;
  kind: AtomSpeechKind;
  expiresAt?: number;
}

interface FlowingLightProps {
  activeElement?: string | null;
  isTyping?: boolean;
  lockTarget?: Point | null;
  isThinking?: boolean;
  onIdleChange?: (isIdle: boolean) => void;
  className?: string;
  particleCount?: number;
  lightIntensity?: number;
  fogDensity?: number;
  enableArchiveObserver?: boolean;
  activeHandle?: string;
  canArchive?: boolean;
  isLandingPage?: boolean;
}

const INTERACTIVE_SELECTOR = [
  '[data-atom-id]',
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="tab"]',
].join(', ');

const CONTAINER_SELECTOR = [
  '[data-atom-container]',
  '[role="dialog"]',
  '[data-testid="younique-stat-card"]',
  'form',
].join(', ');

function findInteractiveTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const match = target.closest(INTERACTIVE_SELECTOR);
  if (!(match instanceof HTMLElement)) return null;
  // Never treat full-viewport canvas or outer modal shells as hoverable controls
  if (match.tagName === 'CANVAS' || match.getAttribute('role') === 'dialog') {
    return null;
  }
  return match;
}

function isFullscreenRect(rect: Rect | null, viewport: { width: number; height: number }): boolean {
  if (!rect) return false;
  return rect.width >= viewport.width * 0.85 && rect.height >= viewport.height * 0.85;
}

function getLabelTextForElement(el: HTMLElement): string | null {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }
  const id = el.getAttribute('id');
  if (id) {
    const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (label?.textContent) return label.textContent.trim();
  }
  const wrappingLabel = el.closest('label');
  if (wrappingLabel?.textContent) return wrappingLabel.textContent.trim();
  return null;
}

function getDescribedByText(el: HTMLElement): { description: string | null; error: string | null } {
  let description: string | null = null;
  let error: string | null = null;

  const errId = el.getAttribute('aria-errormessage');
  if (errId) {
    error = document.getElementById(errId)?.textContent?.trim() || null;
  }

  const descId = el.getAttribute('aria-describedby');
  if (descId) {
    const texts = descId
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .filter(Boolean);
    if (texts.length > 0) description = texts.join(' ');
  }

  return { description, error };
}

function probeDomElement(el: HTMLElement): ElementProbeInput {
  const { description, error } = getDescribedByText(el);
  const ariaLabel = el.getAttribute('aria-label') || getLabelTextForElement(el);
  const isInvalid =
    el.getAttribute('aria-invalid') === 'true' ||
    (el instanceof HTMLInputElement && el.validity && !el.validity.valid);

  return {
    atomId: el.getAttribute('data-atom-id'),
    tagName: el.tagName,
    inputType: el instanceof HTMLInputElement ? el.type : undefined,
    role: el.getAttribute('role'),
    ariaLabel,
    ariaDescription: description,
    textContent:
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? null
        : el.textContent,
    title: el.getAttribute('title'),
    placeholder:
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.placeholder
        : null,
    disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
    required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
    invalid: Boolean(isInvalid),
    errorMessage: error,
    busy: el.getAttribute('aria-busy') === 'true',
  };
}

function elementToRect(el: Element | null): Rect | null {
  if (!el || !document.contains(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function speakWithWebSpeech(text: string, prefs: AtomPreferences) {
  if (
    prefs.voiceMuted ||
    !prefs.enabled ||
    typeof window === 'undefined' ||
    !('speechSynthesis' in window)
  ) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = 0.8;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Speech synthesis unavailable; keep silent cleanly.
  }
}

export const FlowingLight: React.FC<FlowingLightProps> = ({
  lockTarget,
  isThinking = false,
  onIdleChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speechBoxRef = useRef<HTMLDivElement>(null);
  const pointerDotRef = useRef<HTMLSpanElement>(null);

  const [prefs, setPrefs] = useState<AtomPreferences>(() => loadAtomPreferences());
  const prefsRef = useRef<AtomPreferences>(prefs);
  prefsRef.current = prefs;

  const [tourBubble, setTourBubble] = useState<InteractiveTourBubble | null>(null);
  const [contextualBubble, setContextualBubble] = useState<ActiveSpeechState | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const tourBubbleRef = useRef<InteractiveTourBubble | null>(null);
  tourBubbleRef.current = tourBubble;

  const contextualBubbleRef = useRef<ActiveSpeechState | null>(null);
  contextualBubbleRef.current = contextualBubble;

  const guidedTargetRef = useRef<AtomGuidedTarget | null>(null);
  const activeElementRef = useRef<HTMLElement | null>(null);
  const activeContainerRef = useRef<HTMLElement | null>(null);
  const commentaryCtrlRef = useRef(createAtomCommentaryController());
  const lastSpokenTextRef = useRef<{ speaker: string; text: string } | null>(null);

  const mouseRef = useRef<Point>({
    x: typeof window !== 'undefined' ? window.innerWidth / 2 : 500,
    y: typeof window !== 'undefined' ? window.innerHeight / 2 : 400,
  });
  const lightRef = useRef<Point>({
    x: typeof window !== 'undefined' ? window.innerWidth * 0.25 : 220,
    y: typeof window !== 'undefined' ? window.innerHeight * 0.35 : 240,
  });
  const particlesRef = useRef<Particle[]>([]);
  const lastMouseMoveRef = useRef<number>(Date.now());
  const isIdleRef = useRef<boolean>(false);
  const lockTargetRef = useRef<Point | null | undefined>(lockTarget);
  lockTargetRef.current = lockTarget;
  const isThinkingRef = useRef<boolean>(isThinking);
  isThinkingRef.current = isThinking;

  const placementSideRef = useRef<EdgeSide>('right');
  const welcomeShownRef = useRef(false);

  const alignmentStatus = useBREStore((s) => s.alignment.status);
  const prevBreStatusRef = useRef<string>(alignmentStatus);

  // Sync ATOM preferences and OS reduced-motion preference
  useEffect(() => {
    const syncPrefs = (next: AtomPreferences) => {
      const reduced = next.reducedMotion || detectSystemReducedMotion();
      const merged = { ...next, reducedMotion: reduced };
      prefsRef.current = merged;
      setPrefs(merged);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.reducedMotion = reduced ? 'true' : 'false';
      }
      if ((merged.voiceMuted || !merged.enabled) && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };

    syncPrefs(loadAtomPreferences());
    const unsubPrefs = subscribeAtomPreferences(syncPrefs);

    let mediaQuery: MediaQueryList | null = null;
    const onMediaChange = () => syncPrefs(loadAtomPreferences());
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      mediaQuery.addEventListener?.('change', onMediaChange);
    }

    return () => {
      unsubPrefs();
      mediaQuery?.removeEventListener?.('change', onMediaChange);
    };
  }, []);

  const publishContextualSpeech = useCallback(
    (
      speaker: string,
      text: string,
      kind: AtomSpeechKind,
      options: { announce?: boolean; ttlMs?: number } = {},
    ) => {
      const currentPrefs = prefsRef.current;
      if (!currentPrefs.enabled) return;

      lastSpokenTextRef.current = { speaker, text };
      const ttl = options.ttlMs ?? (kind === 'error' ? 11000 : 8500);
      setContextualBubble({
        id: `${kind}-${Date.now()}`,
        speaker,
        text,
        kind,
        expiresAt: ttl > 0 ? Date.now() + ttl : undefined,
      });

      if (options.announce) {
        setLiveAnnouncement(text);
      }
      speakWithWebSpeech(text, currentPrefs);
    },
    [],
  );

  // Subscribe to single speech bus, guided targets, and Accessibility control commands
  useEffect(() => {
    const unsubTour = registerTourBubbleCallback((bubble) => {
      setTourBubble(bubble);
      if (bubble) {
        lastSpokenTextRef.current = {
          speaker: bubble.speaker || 'Atom',
          text: bubble.text,
        };
        setLiveAnnouncement(bubble.text);
        speakWithWebSpeech(bubble.text, prefsRef.current);
      }
    });

    const unsubSpeech = registerBubbleCallback((text) => {
      if (!text) return;
      publishContextualSpeech('Atom', text, 'status', { announce: false, ttlMs: 8500 });
    });

    const unsubGuided = registerGuidedTargetCallback((target) => {
      guidedTargetRef.current = target;
    });

    const unsubCommands = registerAtomCommandCallbacks({
      onReplay: () => {
        if (!prefsRef.current.enabled) return;
        const last = lastSpokenTextRef.current;
        if (last) {
          publishContextualSpeech(last.speaker, last.text, 'status', {
            announce: true,
            ttlMs: 9000,
          });
        } else {
          publishContextualSpeech(
            'Atom',
            'I am accompanying you as an assistive guide. Focus or hover any interactive control for details.',
            'status',
            { announce: true, ttlMs: 8500 },
          );
        }
      },
      onExplainCurrent: () => {
        if (!prefsRef.current.enabled) return;
        const target =
          findInteractiveTarget(document.activeElement) ||
          activeElementRef.current ||
          findInteractiveTarget(document.querySelector('[data-atom-id]'));

        if (!target) {
          publishContextualSpeech(
            'Atom',
            'Move focus with Tab or hover an interactive control and I will explain its purpose.',
            'contextual',
            { announce: true, ttlMs: 8500 },
          );
          return;
        }

        const ctx = resolveElementContext(probeDomElement(target));
        if (!ctx) {
          publishContextualSpeech(
            'Atom',
            'This control does not expose additional metadata beyond its visible label.',
            'contextual',
            { announce: true, ttlMs: 7500 },
          );
          return;
        }

        const explanation = formatElementExplanation(ctx, 'focus');
        publishContextualSpeech(`Atom · ${ctx.name}`, explanation, 'contextual', {
          announce: true,
          ttlMs: 10000,
        });
      },
    });

    return () => {
      unsubTour();
      unsubSpeech();
      unsubGuided();
      unsubCommands();
    };
  }, [publishContextualSpeech]);

  // Surface BRE alignment degradation transitions exclusively through the unified translucent speech box
  useEffect(() => {
    const prev = prevBreStatusRef.current;
    prevBreStatusRef.current = alignmentStatus;
    if (prev === alignmentStatus) return;

    if (alignmentStatus === 'CRITICAL') {
      publishContextualSpeech(
        'Atom · Guidance',
        'Take your time — pause for a moment or adjust Pace & Motion in ATOM Accessibility Controls.',
        'status',
        { announce: true, ttlMs: 9000 },
      );
    } else if (alignmentStatus === 'DECAYING') {
      publishContextualSpeech(
        'Atom · Guidance',
        'Notice: interaction load is rising. ATOM can stay parked along the perimeter while you focus.',
        'status',
        { announce: false, ttlMs: 7500 },
      );
    }
  }, [alignmentStatus, publishContextualSpeech]);

  // Brief non-intrusive welcome only once if tour is not active and user hasn't suppressed contextual help
  useEffect(() => {
    if (welcomeShownRef.current) return;
    welcomeShownRef.current = true;
    const timer = window.setTimeout(() => {
      if (
        tourBubbleRef.current ||
        contextualBubbleRef.current ||
        !prefsRef.current.enabled ||
        !prefsRef.current.contextualAssistance
      ) {
        return;
      }
      const alreadyToured =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('atom_onboarding_completed') === '1';
      if (!alreadyToured) return;

      publishContextualSpeech(
        'Atom',
        'Welcome back. Press Alt+Shift+A anytime to explain the focused control or open Accessibility Settings.',
        'welcome',
        { announce: false, ttlMs: 6500 },
      );
    }, 1600);

    return () => window.clearTimeout(timer);
  }, [publishContextualSpeech]);

  // Track pointer movement, focus, hover, and validation errors without EVER blocking or canceling user taps/clicks
  useEffect(() => {
    if (!prefs.enabled) return;

    const evaluateElement = (el: HTMLElement, interaction: AtomInteractionKind) => {
      const currentPrefs = prefsRef.current;
      if (!currentPrefs.enabled || !currentPrefs.contextualAssistance) return;
      // Do not overwrite an active onboarding tour beat with passive hover hints.
      if (tourBubbleRef.current && (interaction === 'hover' || interaction === 'proximity')) {
        return;
      }

      activeElementRef.current = el;
      const container = el.closest(CONTAINER_SELECTOR);
      activeContainerRef.current = container instanceof HTMLElement ? container : el;

      const ctx = resolveElementContext(probeDomElement(el));
      if (!ctx) return;

      const effectiveKind: AtomInteractionKind = ctx.errorState ? 'error' : interaction;
      const decision = commentaryCtrlRef.current.shouldSpeak({
        elementKey: ctx.key,
        kind: effectiveKind,
        stateSignature: ctx.stateSignature,
        frequency: currentPrefs.frequency,
      });

      if (!decision.speak) return;

      const explanation = formatElementExplanation(ctx, effectiveKind);
      commentaryCtrlRef.current.markSpoken({
        elementKey: ctx.key,
        kind: effectiveKind,
        stateSignature: ctx.stateSignature,
        frequency: currentPrefs.frequency,
      });

      publishContextualSpeech(
        `Atom · ${ctx.name}`,
        explanation,
        effectiveKind === 'error' ? 'error' : 'contextual',
        {
          // Only announce focus/errors to screen readers — never hover chatter.
          announce: effectiveKind === 'focus' || effectiveKind === 'error',
          ttlMs: effectiveKind === 'error' ? 11000 : 8000,
        },
      );
    };

    let hoverTimer: number | null = null;

    const onMouseOver = (event: MouseEvent) => {
      const target = findInteractiveTarget(event.target);
      if (!target) return;
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      hoverTimer = window.setTimeout(() => {
        evaluateElement(target, 'hover');
      }, 420);
    };

    const onMouseOut = (event: MouseEvent) => {
      const target = findInteractiveTarget(event.target);
      if (!target) return;
      if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) {
        return;
      }
      if (hoverTimer !== null) {
        window.clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      if (target === activeElementRef.current) {
        activeElementRef.current = null;
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = findInteractiveTarget(event.target);
      if (!target) return;
      evaluateElement(target, 'focus');
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!findInteractiveTarget(document.activeElement)) {
          activeElementRef.current = null;
          activeContainerRef.current = null;
        }
      }, 60);
    };

    const onInputOrInvalid = (event: Event) => {
      const target = findInteractiveTarget(event.target);
      if (!target) return;
      if (
        event.type === 'invalid' ||
        target.getAttribute('aria-invalid') === 'true'
      ) {
        evaluateElement(target, 'error');
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.shiftKey && (event.key === 'a' || event.key === 'A')) {
        event.preventDefault();
        const target =
          findInteractiveTarget(document.activeElement) || activeElementRef.current;
        if (target) {
          commentaryCtrlRef.current.reset();
          evaluateElement(target, 'focus');
        }
      }
    };

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('invalid', onInputOrInvalid, true);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mouseout', onMouseOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('invalid', onInputOrInvalid, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [prefs.enabled, publishContextualSpeech]);

  // Periodically expire transient contextual bubbles without polling React every frame
  useEffect(() => {
    if (!contextualBubble?.expiresAt) return;
    const remaining = Math.max(250, contextualBubble.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      setContextualBubble((prev) =>
        prev && prev.expiresAt && prev.expiresAt <= Date.now() ? null : prev,
      );
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [contextualBubble]);

  // Main animation loop: ATOM orb physics + edge magnetism + 60fps direct transform anchoring of speech box
  useEffect(() => {
    if (!prefs.enabled) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      lightRef.current.x = Math.max(24, Math.min(canvas.width - 24, lightRef.current.x));
      lightRef.current.y = Math.max(24, Math.min(canvas.height - 24, lightRef.current.y));
    };
    resize();

    const onMouseMove = (event: MouseEvent) => {
      mouseRef.current = { x: event.clientX, y: event.clientY };
      lastMouseMoveRef.current = Date.now();
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });

    let rafId = 0;

    const createParticle = (x: number, y: number): Particle => {
      const warmColors = ['#fffdf7', '#fff8e1', '#fef3c7', '#ffecb3', '#ffe082', '#ffffff'];
      const cyanColors = ['#e0f7fa', '#b2ebf2', '#80deea', '#4dd0e1', '#26c6da'];
      const useCyan = Math.random() < 0.28;
      const palette = useCyan ? cyanColors : warmColors;

      return {
        x,
        y,
        vx: (Math.random() - 0.5) * 1.15,
        vy: (Math.random() - 0.5) * 1.15,
        size: Math.random() * 2.8 + 0.9,
        alpha: Math.random() * 0.45 + 0.42,
        life: 0,
        maxLife: Math.random() * 52 + 28,
        color: palette[Math.floor(Math.random() * palette.length)],
      };
    };

    const updateSpeechBoxTransform = (obstacleRects: Rect[]) => {
      const boxEl = speechBoxRef.current;
      if (!boxEl) return;

      const boxRect = boxEl.getBoundingClientRect();
      const boxW = boxRect.width > 40 ? boxRect.width : 310;
      const boxH = boxRect.height > 30 ? boxRect.height : 120;

      const placed = computeSpeechBoxPlacement({
        atomPos: lightRef.current,
        boxSize: { width: boxW, height: boxH },
        viewport: { width: canvas.width, height: canvas.height },
        obstacleRects,
        preferredSide: placementSideRef.current,
        gap: 28,
        viewportMargin: 12,
      });

      placementSideRef.current = placed.placement;
      boxEl.style.transform = `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`;

      const dotEl = pointerDotRef.current;
      if (dotEl) {
        const dotX =
          placed.placement === 'left'
            ? boxW - 5
            : placed.placement === 'right'
              ? -5
              : placed.pointerOffset.x - 4;
        const dotY =
          placed.placement === 'top'
            ? boxH - 5
            : placed.placement === 'bottom'
              ? -5
              : placed.pointerOffset.y - 4;
        dotEl.style.transform = `translate3d(${Math.round(dotX)}px, ${Math.round(dotY)}px, 0)`;
      }
    };

    const animate = () => {
      const currentPrefs = prefsRef.current;
      const reducedMotion = currentPrefs.reducedMotion;
      const now = Date.now();
      const idleDuration = now - lastMouseMoveRef.current;
      const idleNow = idleDuration > 3200;

      if (idleNow !== isIdleRef.current) {
        isIdleRef.current = idleNow;
        onIdleChange?.(idleNow);
      }

      const activeTour = tourBubbleRef.current;
      const guidedSelector =
        activeTour?.highlightSelector || guidedTargetRef.current?.selector || null;
      const viewport = { width: canvas.width, height: canvas.height };
      const guidedEl =
        guidedSelector && typeof document !== 'undefined'
          ? document.querySelector(guidedSelector)
          : null;
      const rawGuidedRect = elementToRect(guidedEl);
      const guidedRect = isFullscreenRect(rawGuidedRect, viewport) ? null : rawGuidedRect;
      const rawActiveElRect = elementToRect(activeElementRef.current);
      const activeElRect = isFullscreenRect(rawActiveElRect, viewport) ? null : rawActiveElRect;
      const rawContainerRect = elementToRect(activeContainerRef.current);
      const containerRect = isFullscreenRect(rawContainerRect, viewport) ? null : rawContainerRect;
      let destX = lightRef.current.x;
      let destY = lightRef.current.y;
      let lerpFactor = reducedMotion ? 0.25 : 0.025;
      const userFocusedInsideContainer = Boolean(
        containerRect &&
          activeElementRef.current &&
          typeof document !== 'undefined' &&
          document.activeElement &&
          (document.activeElement === activeElementRef.current ||
            activeContainerRef.current?.contains(document.activeElement)),
      );

      if (!currentPrefs.movementPaused) {
        if (lockTargetRef.current) {
          destX = lockTargetRef.current.x;
          destY = lockTargetRef.current.y;
          lerpFactor = reducedMotion ? 0.25 : 0.04;
        } else if (userFocusedInsideContainer && containerRect) {
          // Always yield to user's active focused control even if an onboarding beat is active
          const edgePos = computeEdgeMagnetPosition({
            containerRect,
            cursorPos: mouseRef.current,
            viewport,
            margin: 26,
            viewportMargin: 28,
          });
          destX = edgePos.x;
          destY = edgePos.y;
          lerpFactor = reducedMotion ? 0.25 : 0.055;
        } else if (guidedRect && !guidedTargetRef.current?.paused) {
          // Independent onboarding travel to the outer perimeter of the highlighted target (works with or without tourBubble)
          const guidedEdge = computeGuidedTargetEdgePosition({
            targetRect: guidedRect,
            viewport,
            margin: 26,
            viewportMargin: 32,
          });
          destX = guidedEdge.x;
          destY = guidedEdge.y;
          lerpFactor = reducedMotion ? 0.35 : 0.045;
        } else if (containerRect) {
          // Edge magnetism: keep ATOM along an unused outer edge while user operates inside interactive UI
          const edgePos = computeEdgeMagnetPosition({
            containerRect,
            cursorPos: mouseRef.current,
            viewport,
            margin: 26,
            viewportMargin: 28,
          });
          destX = edgePos.x;
          destY = edgePos.y;
          lerpFactor = reducedMotion ? 0.25 : 0.055;
        } else if (idleNow && !reducedMotion) {
          const angle = (now * 0.00025) % (Math.PI * 2);
          const radius = Math.min(120, Math.min(canvas.width, canvas.height) * 0.14);
          destX = canvas.width / 2 + Math.cos(angle) * radius;
          destY = canvas.height * 0.38 + Math.sin(angle * 0.7) * (radius * 0.5);
          lerpFactor = 0.018;
        } else {
          // Keep slight peripheral offset from cursor so ATOM never sits directly under click target
          destX = Math.max(24, Math.min(canvas.width - 24, mouseRef.current.x + 28));
          destY = Math.max(24, Math.min(canvas.height - 24, mouseRef.current.y - 24));
          lerpFactor = reducedMotion ? 0.25 : 0.025;
        }

        lightRef.current.x += (destX - lightRef.current.x) * lerpFactor;
        lightRef.current.y += (destY - lightRef.current.y) * lerpFactor;
      }

      // Draw ATOM orb & gentle trail particles
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const dx = destX - lightRef.current.x;
      const dy = destY - lightRef.current.y;
      const distance = Math.hypot(dx, dy);

      if (!reducedMotion && !currentPrefs.movementPaused && (distance > 3 || isThinkingRef.current)) {
        const count = Math.min(2, Math.floor(distance / 14) + 1);
        for (let i = 0; i < count; i++) {
          particlesRef.current.push(
            createParticle(
              lightRef.current.x + (Math.random() - 0.5) * 14,
              lightRef.current.y + (Math.random() - 0.5) * 14,
            ),
          );
        }
      }

      const particles = particlesRef.current;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life++;
        const progress = p.life / p.maxLife;
        if (progress >= 1 || reducedMotion) {
          particles.splice(i, 1);
          continue;
        }
        const fadeAlpha = p.alpha * (1 - progress);
        ctx.save();
        ctx.globalAlpha = fadeAlpha;
        ctx.fillStyle = p.color;
        ctx.shadowBlur = p.size * 3.5;
        ctx.shadowColor = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - progress * 0.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const outerRadius = reducedMotion ? 22 : isThinkingRef.current ? 30 : 25;
      const grad = ctx.createRadialGradient(
        lightRef.current.x,
        lightRef.current.y,
        0,
        lightRef.current.x,
        lightRef.current.y,
        outerRadius,
      );
      grad.addColorStop(0, 'rgba(255, 253, 240, 0.95)');
      grad.addColorStop(0.35, 'rgba(165, 243, 252, 0.72)');
      grad.addColorStop(0.7, 'rgba(34, 211, 238, 0.25)');
      grad.addColorStop(1, 'rgba(34, 211, 238, 0)');

      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lightRef.current.x, lightRef.current.y, outerRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lightRef.current.x, lightRef.current.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const obstacles: Rect[] = [];
      if (guidedRect) obstacles.push(guidedRect);
      if (containerRect) {
        obstacles.push(containerRect);
      } else if (activeElRect) {
        obstacles.push(activeElRect);
      }
      if (!guidedRect && typeof document !== 'undefined') {
        const atLineEl = document.querySelector('[data-testid="at-line-container"]');
        const atLineRect = elementToRect(atLineEl);
        if (atLineRect && !isFullscreenRect(atLineRect, viewport)) {
          obstacles.push(atLineRect);
        }
      }
      updateSpeechBoxTransform(obstacles);

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [prefs.enabled, onIdleChange]);

  const activeBoxVisible = prefs.enabled && prefs.showSpeechBox && (tourBubble !== null || contextualBubble !== null);

  useLayoutEffect(() => {
    const boxEl = speechBoxRef.current;
    if (!activeBoxVisible || !boxEl || typeof window === 'undefined') return;
    const rect = boxEl.getBoundingClientRect();
    const placed = computeSpeechBoxPlacement({
      atomPos: lightRef.current,
      boxSize: {
        width: rect.width > 40 ? rect.width : 310,
        height: rect.height > 30 ? rect.height : 120,
      },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      preferredSide: placementSideRef.current,
      gap: 28,
      viewportMargin: 12,
    });
    placementSideRef.current = placed.placement;
    boxEl.style.transform = `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`;
  }, [activeBoxVisible, tourBubble?.id, contextualBubble?.id]);

  if (!prefs.enabled) {
    return null;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[9990]"
      />

      {/* Polite screen reader announcements ONLY for meaningful guidance changes */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>

      {/* Single authoritative translucent speech box anchored to ATOM */}
      {activeBoxVisible && (
        <div
          ref={speechBoxRef}
          data-testid="atom-speech-box"
          role="region"
          aria-label="ATOM contextual assistant"
          style={{
            willChange: 'transform',
          }}
          className="fixed top-0 left-0 z-[9992] pointer-events-none w-[min(320px,calc(100vw-24px))]"
        >
          <div className="atom-speech-surface relative rounded-2xl p-3.5 text-left">
            <span
              ref={pointerDotRef}
              aria-hidden="true"
              className="absolute top-0 left-0 h-2.5 w-2.5 rounded-full bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.9)]"
            />

            {tourBubble ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-2 w-2 rounded-full bg-cyan-300 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-200 truncate">
                      {tourBubble.speaker || 'Atom Guide'}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-300 shrink-0">
                    {tourBubble.stepIndex + 1}/{tourBubble.totalSteps}
                  </span>
                </div>

                <p className="text-[13px] leading-relaxed text-slate-50">
                  {tourBubble.text}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
                  <button
                    type="button"
                    onClick={tourBubble.onSkip}
                    data-testid="atom-tour-skip"
                    className="rounded-lg px-2.5 py-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Skip tour
                  </button>

                  {tourBubble.actionHref ? (
                    <a
                      href={tourBubble.actionHref}
                      data-testid={tourBubble.dataTestId || 'atom-tour-action'}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/60 bg-cyan-500/20 px-3 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-cyan-50 hover:bg-cyan-500/35 transition-colors"
                    >
                      {tourBubble.actionLabel || tourBubble.nextLabel}
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={tourBubble.onNext}
                      data-testid="atom-tour-next"
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/60 bg-cyan-500/20 px-3 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-cyan-50 hover:bg-cyan-500/35 transition-colors cursor-pointer"
                    >
                      {tourBubble.nextLabel}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              contextualBubble && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          contextualBubble.kind === 'error' ? 'bg-amber-300' : 'bg-cyan-300'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200 truncate">
                        {contextualBubble.speaker}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setContextualBubble(null)}
                      aria-label="Dismiss ATOM message"
                      className="pointer-events-auto rounded px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <p className="text-[13px] leading-relaxed text-slate-50">
                    {contextualBubble.text}
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default FlowingLight;

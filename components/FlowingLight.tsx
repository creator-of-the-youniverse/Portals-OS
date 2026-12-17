import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { MessageSquareText } from 'lucide-react';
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
  stepSpeechBoxPosition,
  createInitialSpeechBoxMotionState,
  computeFloatingGravityInfluence,
  computeGuidedTargetEdgePosition,
  type SpeechBoxMotionState,
  type Point,
  type Rect,
} from '../lib/atomSpatialEngine';
import {
  ATOM_HOVER_INTENT_MS,
  ATOM_LEAVE_GRACE_MS,
  ATOM_FADE_OUT_MS,
  ATOM_TOUCH_DISMISS_MS,
  ATOM_STATUS_DISMISS_MS,
  shouldKeepContextualBubbleVisible,
  type SpeechBindingMode,
} from '../lib/atomSpeechLifecycle';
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
  getEffectiveReducedMotion,
  type AtomPreferences,
} from '../lib/atomPreferences';

interface LightParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

interface ActiveSpeechState {
  id: string;
  speaker: string;
  text: string;
  kind: AtomSpeechKind;
  bindingMode: SpeechBindingMode;
  sourceElement?: HTMLElement | null;
  sourceContainer?: HTMLElement | null;
  elementKey?: string;
  expiresAt?: number;
}

interface FlowingLightProps {
  activeElement?: string | null;
  isTyping?: boolean;
  lockTarget?: Point | null;
  isThinking?: boolean;
  onIdleChange?: (isIdle: boolean) => void;
  visualOnly?: boolean;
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
  '[data-atom]',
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
  '[role="dialog"]',
  '[data-atom-container]',
  '[data-testid="younique-stat-card"]',
  'form',
].join(', ');

function findInteractiveTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-testid="atom-speech-box"]')) return null;
  const match = target.closest(INTERACTIVE_SELECTOR);
  if (!(match instanceof HTMLElement)) return null;
  if (match.tagName === 'CANVAS' || match.getAttribute('role') === 'dialog') {
    return null;
  }
  return match;
}

function findContextualTarget(target: EventTarget | null): HTMLElement | null {
  const interactive = findInteractiveTarget(target);
  if (interactive) return interactive;
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-testid="atom-speech-box"]')) return null;
  const card = target.closest('[data-atom-container="true"], [data-testid="younique-stat-card"], [data-atom]');
  if (card instanceof HTMLElement && card.tagName !== 'CANVAS') {
    return card;
  }
  return null;
}

function findHoverGravityContainer(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-testid="atom-speech-box"]')) return null;
  const dialog = target.closest('[role="dialog"]');
  if (dialog instanceof HTMLElement) return dialog;
  const card = target.closest('[data-atom-container], [data-testid="younique-stat-card"], form');
  if (card instanceof HTMLElement) return card;
  return findInteractiveTarget(target);
}

/** Outermost-first container resolution so nested forms keep ATOM outside dialogs. */
function resolveOuterContainer(el: HTMLElement): HTMLElement {
  const dialog = el.closest('[role="dialog"]');
  if (dialog instanceof HTMLElement) return dialog;
  const atomCard = el.closest('[data-atom-container], [data-testid="younique-stat-card"]');
  if (atomCard instanceof HTMLElement) return atomCard;
  const form = el.closest('form');
  if (form instanceof HTMLElement) return form;
  const fallback = el.closest(CONTAINER_SELECTOR);
  return fallback instanceof HTMLElement ? fallback : el;
}

function isFullscreenOrOffscreenRect(
  rect: Rect | null,
  viewport: { width: number; height: number },
): boolean {
  if (!rect) return true;
  if (rect.width >= viewport.width * 0.85 && rect.height >= viewport.height * 0.85) {
    return true;
  }
  if (
    rect.top + rect.height < 0 ||
    rect.top > viewport.height ||
    rect.left + rect.width < 0 ||
    rect.left > viewport.width
  ) {
    return true;
  }
  return false;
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

function getDescribedByText(
  el: HTMLElement,
  isInvalid: boolean,
): { description: string | null; error: string | null } {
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
    if (texts.length > 0) {
      description = texts.join(' ');
      if (isInvalid && !error) {
        error = description;
      }
    }
  }

  if (isInvalid && !error) {
    const scope = el.closest('[role="dialog"], form, [data-atom-container]');
    const alertText = scope?.querySelector('[role="alert"]')?.textContent?.trim();
    if (alertText) error = alertText;
  }

  return { description, error };
}

function probeDomElement(el: HTMLElement): ElementProbeInput {
  let isUserInvalid = false;
  try {
    isUserInvalid = el.matches(':user-invalid');
  } catch {
    isUserInvalid = false;
  }
  const isInvalid = el.getAttribute('aria-invalid') === 'true' || isUserInvalid;
  const { description, error } = getDescribedByText(el, isInvalid);
  const isContainer = el.hasAttribute('data-atom-container');
  const explicitAtomHint = el.getAttribute('data-atom')?.trim() || null;
  const ariaLabel =
    el.getAttribute('aria-label') ||
    getLabelTextForElement(el) ||
    (isContainer ? el.querySelector('h1, h2, h3, h4')?.textContent?.trim() || null : null);

  return {
    atomId: el.getAttribute('data-atom-id'),
    tagName: el.tagName,
    inputType: el instanceof HTMLInputElement ? el.type : undefined,
    role: el.getAttribute('role'),
    ariaLabel,
    ariaDescription:
      description ||
      explicitAtomHint ||
      (isContainer ? el.querySelector('p')?.textContent?.trim() || null : null),
    textContent:
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || isContainer
        ? null
        : el.textContent,
    title: el.getAttribute('title'),
    placeholder:
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.placeholder
        : null,
    disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
    required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
    invalid: isInvalid,
    errorMessage: error,
    busy: el.getAttribute('aria-busy') === 'true',
  };
}

function elementToRect(el: Element | null): Rect | null {
  if (!el || !document.contains(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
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
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.volume = 0.8;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Silent fallback if speech synthesis is unavailable
  }
}

export const FlowingLight: React.FC<FlowingLightProps> = ({
  lockTarget,
  isThinking = false,
  onIdleChange,
  visualOnly = false,
  className = '',
  particleCount = 80,
  lightIntensity = 1.0,
  fogDensity = 1.0,
}) => {
  const embeddedContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speechBoxRef = useRef<HTMLDivElement>(null);

  const [prefs, setPrefs] = useState<AtomPreferences>(() => loadAtomPreferences());
  const prefsRef = useRef<AtomPreferences>(prefs);
  prefsRef.current = prefs;

  const [ceremonySuppressed, setCeremonySuppressed] = useState(false);
  const [tourBubble, setTourBubble] = useState<InteractiveTourBubble | null>(null);
  const [contextualBubble, setContextualBubble] = useState<ActiveSpeechState | null>(null);
  const [boxPhase, setBoxPhase] = useState<'entering' | 'visible' | 'exiting'>('visible');
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const tourBubbleRef = useRef<InteractiveTourBubble | null>(null);
  tourBubbleRef.current = tourBubble;

  const contextualBubbleRef = useRef<ActiveSpeechState | null>(null);
  contextualBubbleRef.current = contextualBubble;

  const guidedTargetRef = useRef<AtomGuidedTarget | null>(null);
  const activeElementRef = useRef<HTMLElement | null>(null);
  const activeContainerRef = useRef<HTMLElement | null>(null);
  const hoveredCardElRef = useRef<HTMLElement | null>(null);
  const hoveredTargetRef = useRef<HTMLElement | null>(null);
  const focusedTargetRef = useRef<HTMLElement | null>(null);
  const speechCardEngagedRef = useRef<boolean>(false);
  const lastPointerTypeRef = useRef<string>('mouse');
  const hideGraceTimerRef = useRef<number | null>(null);
  const fadeOutTimerRef = useRef<number | null>(null);
  const commentaryCtrlRef = useRef(createAtomCommentaryController());
  const lastSpokenTextRef = useRef<{ speaker: string; text: string } | null>(null);

  // Cached bounding rects updated off-frame (zero 60Hz layout thrashing inside rAF)
  const cachedGuidedRectRef = useRef<Rect | null>(null);
  const cachedContainerRectRef = useRef<Rect | null>(null);
  const cachedActiveElRectRef = useRef<Rect | null>(null);
  const cachedHoveredCardRectRef = useRef<Rect | null>(null);
  const cachedAtLineRectRef = useRef<Rect | null>(null);
  const cachedBoxSizeRef = useRef<{ width: number; height: number }>({ width: 310, height: 120 });
  const hoverGravityAlphaRef = useRef<number>(0);

  const mouseRef = useRef<Point>(
    lockTarget
      ? { x: lockTarget.x, y: lockTarget.y }
      : {
          x: typeof window !== 'undefined' ? window.innerWidth / 2 : 500,
          y: typeof window !== 'undefined' ? window.innerHeight / 2 : 400,
        },
  );
  const lightRef = useRef<Point>(
    lockTarget
      ? { x: lockTarget.x, y: lockTarget.y }
      : {
          x: typeof window !== 'undefined' ? window.innerWidth * 0.25 : 220,
          y: typeof window !== 'undefined' ? window.innerHeight * 0.35 : 240,
        },
  );
  const particlesRef = useRef<LightParticle[]>([]);
  const lastMouseMoveRef = useRef<number>(Date.now());
  const isIdleRef = useRef<boolean>(false);
  const lockTargetRef = useRef<Point | null | undefined>(lockTarget);
  lockTargetRef.current = lockTarget;
  const isThinkingRef = useRef<boolean>(isThinking);
  isThinkingRef.current = isThinking;

  const speechMotionStateRef = useRef<SpeechBoxMotionState>(
    createInitialSpeechBoxMotionState('right'),
  );
  const welcomeShownRef = useRef(false);
  const drawFrameRef = useRef<(() => void) | null>(null);

  const alignmentStatus = useBREStore((s) => s.alignment.status);
  const alignmentScore = useBREStore((s) => s.alignment.score);
  const prevBreStatusRef = useRef<string>(alignmentStatus);
  const alignmentScoreRef = useRef<number>(alignmentScore);
  alignmentScoreRef.current = alignmentScore;

  const isEmbeddedVisual = visualOnly;

  const announcePolite = useCallback((text: string) => {
    setLiveAnnouncement('');
    window.requestAnimationFrame(() => {
      setLiveAnnouncement(text);
    });
  }, []);

  const refreshCachedRects = useCallback(() => {
    if (isEmbeddedVisual || typeof window === 'undefined') return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };

    const selector =
      tourBubbleRef.current?.highlightSelector || guidedTargetRef.current?.selector || null;
    if (selector) {
      const guidedEl = document.querySelector(selector);
      const r = elementToRect(guidedEl);
      cachedGuidedRectRef.current = isFullscreenOrOffscreenRect(r, viewport) ? null : r;
    } else {
      cachedGuidedRectRef.current = null;
    }

    const activeRect = elementToRect(activeElementRef.current);
    cachedActiveElRectRef.current = isFullscreenOrOffscreenRect(activeRect, viewport)
      ? null
      : activeRect;

    const containerRect = elementToRect(activeContainerRef.current);
    cachedContainerRectRef.current = isFullscreenOrOffscreenRect(containerRect, viewport)
      ? null
      : containerRect;

    const hoveredRect = elementToRect(hoveredCardElRef.current);
    cachedHoveredCardRectRef.current = isFullscreenOrOffscreenRect(hoveredRect, viewport)
      ? null
      : hoveredRect;

    const atLineEl = document.querySelector('[data-testid="at-line-container"]');
    const atLineRect = elementToRect(atLineEl);
    cachedAtLineRectRef.current = isFullscreenOrOffscreenRect(atLineRect, viewport)
      ? null
      : atLineRect;

    if (speechBoxRef.current) {
      const boxRect = speechBoxRef.current.getBoundingClientRect();
      if (boxRect.width > 40 && boxRect.height > 28) {
        cachedBoxSizeRef.current = { width: boxRect.width, height: boxRect.height };
      }
    }
  }, [isEmbeddedVisual]);

  const computeObstacles = useCallback((): Rect[] => {
    const obstacles: Rect[] = [];
    if (cachedGuidedRectRef.current) obstacles.push(cachedGuidedRectRef.current);
    if (cachedContainerRectRef.current) {
      obstacles.push(cachedContainerRectRef.current);
    } else if (cachedActiveElRectRef.current) {
      obstacles.push(cachedActiveElRectRef.current);
    }
    if (!cachedGuidedRectRef.current && cachedAtLineRectRef.current) {
      obstacles.push(cachedAtLineRectRef.current);
    }
    return obstacles;
  }, []);

  const updateSpeechBoxTransform = useCallback(
    (forceImmediate = false) => {
      const boxEl = speechBoxRef.current;
      if (!boxEl || typeof window === 'undefined') return;

      const reduced = forceImmediate || getEffectiveReducedMotion(prefsRef.current);
      const step = stepSpeechBoxPosition({
        state: speechMotionStateRef.current,
        atomPos: lightRef.current,
        boxSize: cachedBoxSizeRef.current,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        obstacleRects: computeObstacles(),
        gap: 28,
        viewportMargin: 12,
        now: Date.now(),
        reducedMotion: reduced,
      });

      speechMotionStateRef.current = step.state;
      if (step.changed || !boxEl.style.transform) {
        boxEl.style.transform = `translate3d(${Math.round(step.state.x)}px, ${Math.round(step.state.y)}px, 0)`;
        boxEl.dataset.placement = step.state.placement;
      }
    },
    [computeObstacles],
  );

  // Sync ATOM preferences, OS reduced-motion, and AtomWelcome ceremony suppression
  useEffect(() => {
    const syncPrefs = (next: AtomPreferences) => {
      prefsRef.current = next;
      setPrefs(next);
      const effectiveReduced = getEffectiveReducedMotion(next);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.reducedMotion = effectiveReduced ? 'true' : 'false';
      }
      if ((next.voiceMuted || !next.enabled) && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      drawFrameRef.current?.();
    };

    syncPrefs(loadAtomPreferences());
    const unsubPrefs = subscribeAtomPreferences(syncPrefs);

    let mediaQuery: MediaQueryList | null = null;
    const onMediaChange = () => syncPrefs(loadAtomPreferences());
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      mediaQuery.addEventListener?.('change', onMediaChange);
    }

    let bodyObserver: MutationObserver | null = null;
    if (!isEmbeddedVisual && typeof document !== 'undefined') {
      const checkCeremony = () => {
        setCeremonySuppressed(document.body.dataset.atomCeremony === 'true');
      };
      checkCeremony();
      bodyObserver = new MutationObserver(checkCeremony);
      bodyObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-atom-ceremony'],
      });
    }

    return () => {
      unsubPrefs();
      mediaQuery?.removeEventListener?.('change', onMediaChange);
      bodyObserver?.disconnect();
    };
  }, [isEmbeddedVisual]);

  const clearHideTimers = useCallback(() => {
    if (hideGraceTimerRef.current !== null) {
      window.clearTimeout(hideGraceTimerRef.current);
      hideGraceTimerRef.current = null;
    }
    if (fadeOutTimerRef.current !== null) {
      window.clearTimeout(fadeOutTimerRef.current);
      fadeOutTimerRef.current = null;
    }
  }, []);

  const isContextualStillRelevant = useCallback((): boolean => {
    const bubble = contextualBubbleRef.current;
    if (!bubble) return false;
    const source = bubble.sourceElement ?? null;
    const sourceConnected = Boolean(source && document.contains(source));
    const hovered = hoveredTargetRef.current;
    const focused = focusedTargetRef.current;

    const isHoveringSource = Boolean(
      hovered &&
        source &&
        (hovered === source || source.contains(hovered)),
    );
    const isFocusingSource = Boolean(
      focused &&
        source &&
        (focused === source || source.contains(focused)),
    );

    return shouldKeepContextualBubbleVisible({
      bindingMode: bubble.bindingMode,
      sourceConnected,
      isHoveringSource,
      isFocusingSource,
      isInteractingWithSpeechCard: speechCardEngagedRef.current,
    });
  }, []);

  const cancelPendingHide = useCallback(() => {
    clearHideTimers();
    if (contextualBubbleRef.current || tourBubbleRef.current) {
      setBoxPhase((prev) => (prev === 'exiting' ? 'visible' : prev));
    }
  }, [clearHideTimers]);

  const scheduleContextualFadeOut = useCallback(
    (immediateGrace = false) => {
      clearHideTimers();
      if (!contextualBubbleRef.current || tourBubbleRef.current) return;

      const graceMs = immediateGrace ? 0 : ATOM_LEAVE_GRACE_MS;
      hideGraceTimerRef.current = window.setTimeout(() => {
        hideGraceTimerRef.current = null;
        if (!contextualBubbleRef.current || tourBubbleRef.current) return;
        if (!immediateGrace && isContextualStillRelevant()) {
          setBoxPhase('visible');
          return;
        }
        setBoxPhase('exiting');
        const fadeMs = getEffectiveReducedMotion(prefsRef.current) ? 0 : ATOM_FADE_OUT_MS;
        fadeOutTimerRef.current = window.setTimeout(() => {
          fadeOutTimerRef.current = null;
          setContextualBubble(null);
          setBoxPhase('visible');
        }, fadeMs);
      }, graceMs);
    },
    [clearHideTimers, isContextualStillRelevant],
  );

  const reconcileContextualVisibility = useCallback(
    (immediateGrace = false) => {
      if (tourBubbleRef.current) {
        cancelPendingHide();
        return;
      }
      if (!contextualBubbleRef.current) return;
      if (isContextualStillRelevant()) {
        cancelPendingHide();
      } else {
        scheduleContextualFadeOut(immediateGrace);
      }
    },
    [cancelPendingHide, isContextualStillRelevant, scheduleContextualFadeOut],
  );

  useEffect(() => () => clearHideTimers(), [clearHideTimers]);

  const publishContextualSpeech = useCallback(
    (
      speaker: string,
      text: string,
      kind: AtomSpeechKind,
      options: {
        announce?: boolean;
        ttlMs?: number;
        forceEvenInTour?: boolean;
        bindingMode?: SpeechBindingMode;
        sourceElement?: HTMLElement | null;
        sourceContainer?: HTMLElement | null;
        elementKey?: string;
      } = {},
    ) => {
      const currentPrefs = prefsRef.current;
      if (!currentPrefs.enabled || isEmbeddedVisual || ceremonySuppressed) return;
      if (tourBubbleRef.current && !options.forceEvenInTour) {
        return;
      }

      clearHideTimers();
      lastSpokenTextRef.current = { speaker, text };

      const bindingMode: SpeechBindingMode =
        options.bindingMode ??
        (kind === 'welcome' ? 'welcome' : kind === 'error' ? 'error' : 'status');

      const defaultTtl =
        bindingMode === 'touch'
          ? ATOM_TOUCH_DISMISS_MS
          : bindingMode === 'status' || bindingMode === 'welcome'
            ? ATOM_STATUS_DISMISS_MS
            : undefined;
      const ttl = options.ttlMs !== undefined ? options.ttlMs : defaultTtl;
      const wasVisible = Boolean(tourBubbleRef.current || contextualBubbleRef.current);

      setContextualBubble({
        id: `${kind}-${Date.now()}`,
        speaker,
        text,
        kind,
        bindingMode,
        sourceElement: options.sourceElement ?? null,
        sourceContainer: options.sourceContainer ?? null,
        elementKey: options.elementKey,
        expiresAt: ttl && ttl > 0 ? Date.now() + ttl : undefined,
      });

      if (!wasVisible && !getEffectiveReducedMotion(currentPrefs)) {
        setBoxPhase('entering');
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            setBoxPhase((prev) => (prev === 'exiting' ? 'exiting' : 'visible'));
          });
        });
      } else {
        setBoxPhase('visible');
      }

      if (options.announce) {
        announcePolite(text);
      }
      speakWithWebSpeech(text, currentPrefs);
    },
    [announcePolite, ceremonySuppressed, clearHideTimers, isEmbeddedVisual],
  );

  // Subscribe to single speech bus, guided targets, and Accessibility controls (skip in visualOnly mode)
  useEffect(() => {
    if (isEmbeddedVisual) return;

    const unsubTour = registerTourBubbleCallback((bubble) => {
      clearHideTimers();
      setTourBubble(bubble);
      if (bubble) {
        setBoxPhase('visible');
      }
      window.setTimeout(() => refreshCachedRects(), 20);
      if (bubble) {
        lastSpokenTextRef.current = {
          speaker: bubble.speaker || 'Atom',
          text: bubble.text,
        };
        announcePolite(bubble.text);
        speakWithWebSpeech(bubble.text, prefsRef.current);
      }
    });

    const unsubSpeech = registerBubbleCallback((text) => {
      if (!text) return;
      publishContextualSpeech('Atom', text, 'status', { announce: false });
    });

    const unsubGuided = registerGuidedTargetCallback((target) => {
      guidedTargetRef.current = target;
      window.setTimeout(() => refreshCachedRects(), 20);
    });

    const unsubCommands = registerAtomCommandCallbacks({
      onReplay: () => {
        if (!prefsRef.current.enabled) return;
        const last = lastSpokenTextRef.current;
        if (last) {
          publishContextualSpeech(last.speaker, last.text, 'status', {
            announce: true,
            ttlMs: ATOM_STATUS_DISMISS_MS,
            forceEvenInTour: false,
          });
        } else {
          publishContextualSpeech(
            'Atom',
            'I am accompanying you as an assistive guide. Focus or hover any interactive control for details.',
            'status',
            { announce: true, ttlMs: ATOM_STATUS_DISMISS_MS },
          );
        }
      },
      onExplainCurrent: (explicitTarget) => {
        if (!prefsRef.current.enabled) return;
        const target =
          (explicitTarget instanceof HTMLElement && document.contains(explicitTarget)
            ? findContextualTarget(explicitTarget) || explicitTarget
            : null) ||
          findContextualTarget(document.activeElement) ||
          activeElementRef.current ||
          findContextualTarget(document.querySelector('[data-atom-id]'));

        if (!target) {
          publishContextualSpeech(
            'Atom',
            'Move focus with Tab or hover an interactive control and I will explain its purpose.',
            'contextual',
            { announce: true, ttlMs: ATOM_STATUS_DISMISS_MS, bindingMode: 'status' },
          );
          return;
        }

        const outerContainer = resolveOuterContainer(target);
        activeElementRef.current = target;
        activeContainerRef.current = outerContainer;
        focusedTargetRef.current = target;
        refreshCachedRects();

        const ctx = resolveElementContext(probeDomElement(target));
        if (!ctx) {
          publishContextualSpeech(
            'Atom',
            'This control does not expose additional metadata beyond its visible label.',
            'contextual',
            {
              announce: true,
              ttlMs: ATOM_STATUS_DISMISS_MS,
              bindingMode: 'status',
            },
          );
          return;
        }

        const explanation = formatElementExplanation(ctx, 'focus');
        publishContextualSpeech(`Atom · ${ctx.name}`, explanation, 'contextual', {
          announce: true,
          bindingMode: 'focus',
          sourceElement: target,
          sourceContainer: outerContainer,
          elementKey: ctx.key,
        });
      },
    });

    return () => {
      unsubTour();
      unsubSpeech();
      unsubGuided();
      unsubCommands();
    };
  }, [announcePolite, clearHideTimers, isEmbeddedVisual, publishContextualSpeech, refreshCachedRects]);

  // Surface BRE alignment degradation transitions exclusively through the unified speech box
  useEffect(() => {
    if (isEmbeddedVisual) return;
    const prev = prevBreStatusRef.current;
    prevBreStatusRef.current = alignmentStatus;
    if (prev === alignmentStatus) return;

    if (alignmentStatus === 'CRITICAL') {
      publishContextualSpeech(
        'Atom · Guidance',
        'Take your time — pause for a moment or adjust Motion in ATOM Accessibility Controls.',
        'status',
        { announce: true, ttlMs: 9000 },
      );
    } else if (alignmentStatus === 'DECAYING') {
      publishContextualSpeech(
        'Atom · Guidance',
        'Interaction load is rising. ATOM can stay parked along the perimeter while you focus.',
        'status',
        { announce: false, ttlMs: 7500 },
      );
    }
  }, [alignmentStatus, isEmbeddedVisual, publishContextualSpeech]);

  // Brief non-intrusive welcome only once if tour is completed
  useEffect(() => {
    if (isEmbeddedVisual || welcomeShownRef.current) return;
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
        'Welcome back. Press Alt+Shift+A anytime to explain the focused control.',
        'welcome',
        { announce: false, ttlMs: 6500 },
      );
    }, 1600);

    return () => window.clearTimeout(timer);
  }, [isEmbeddedVisual, publishContextualSpeech]);

  // Track pointer movement, focus, hover, async validation errors, and dynamic state mutations
  useEffect(() => {
    if (!prefs.enabled || isEmbeddedVisual || ceremonySuppressed) return;

    const evaluateElement = (
      el: HTMLElement,
      interaction: AtomInteractionKind,
      bypassAssistToggle = false,
    ) => {
      if (!document.contains(el)) return;
      const currentPrefs = prefsRef.current;
      if (!currentPrefs.enabled) return;
      if (!bypassAssistToggle && !currentPrefs.contextualAssistance) return;

      const outerContainer = resolveOuterContainer(el);
      activeElementRef.current = el;
      activeContainerRef.current = outerContainer;
      refreshCachedRects();

      // Never overwrite an active tour beat visually or vocally with passive commentary
      if (tourBubbleRef.current && !bypassAssistToggle) {
        return;
      }

      if (!bypassAssistToggle && interaction === 'hover' && currentPrefs.frequency === 'minimal') {
        return;
      }

      const ctx = resolveElementContext(probeDomElement(el));
      if (!ctx) return;

      const effectiveKind: AtomInteractionKind = ctx.errorState ? 'error' : interaction;
      const decision = commentaryCtrlRef.current.shouldSpeak({
        elementKey: ctx.key,
        kind: effectiveKind,
        stateSignature: ctx.stateSignature,
        frequency: currentPrefs.frequency,
      });

      const activeBubble = contextualBubbleRef.current;
      const alreadyShowingSameState = Boolean(
        activeBubble &&
          activeBubble.sourceElement === el &&
          activeBubble.elementKey === ctx.key &&
          activeBubble.kind === (effectiveKind === 'error' ? 'error' : 'contextual'),
      );

      // Avoid repeating the same hovered element if its card is already displayed for it,
      // but always allow immediate clean handoff when moving onto a distinct element.
      if (alreadyShowingSameState && !decision.speak && !bypassAssistToggle) {
        cancelPendingHide();
        return;
      }

      const explanation = formatElementExplanation(ctx, effectiveKind);
      if (decision.speak) {
        commentaryCtrlRef.current.markSpoken({
          elementKey: ctx.key,
          kind: effectiveKind,
          stateSignature: ctx.stateSignature,
          frequency: currentPrefs.frequency,
        });
      }

      const bindingMode: SpeechBindingMode =
        interaction === 'hover' && lastPointerTypeRef.current === 'touch'
          ? 'touch'
          : effectiveKind === 'error'
            ? 'error'
            : interaction === 'focus' || interaction === 'active'
              ? 'focus'
              : 'hover';

      publishContextualSpeech(
        `Atom · ${ctx.name}`,
        explanation,
        effectiveKind === 'error' ? 'error' : 'contextual',
        {
          announce:
            decision.speak && (effectiveKind === 'focus' || effectiveKind === 'error'),
          bindingMode,
          sourceElement: el,
          sourceContainer: outerContainer,
          elementKey: ctx.key,
        },
      );
    };

    let hoverTimer: number | null = null;
    let rectPollTimer: number | null = null;
    let observedScope: HTMLElement | null = null;
    let stateObserver: MutationObserver | null = null;

    const attachStateObserver = (el: HTMLElement) => {
      const nextScope = el.closest('[role="dialog"], form, [data-atom-container]') as HTMLElement | null;
      if (nextScope === observedScope) return;
      stateObserver?.disconnect();
      observedScope = nextScope;
      if (!nextScope) return;
      stateObserver = new MutationObserver(() => {
        const alertText = nextScope.querySelector('[role="alert"]')?.textContent?.trim();
        const invalidField = nextScope.querySelector<HTMLElement>('[aria-invalid="true"]');
        const targetEl =
          (alertText && invalidField && document.contains(invalidField) ? invalidField : null) ||
          activeElementRef.current;
        if (!targetEl || !document.contains(targetEl)) return;
        if (alertText) {
          commentaryCtrlRef.current.reset();
          evaluateElement(targetEl, 'error', true);
        } else if (
          targetEl.getAttribute('aria-invalid') === 'true' ||
          targetEl.getAttribute('aria-busy') === 'true'
        ) {
          evaluateElement(targetEl, 'active');
        }
      });
      stateObserver.observe(nextScope, {
        attributes: true,
        attributeFilter: ['aria-invalid', 'aria-busy', 'aria-disabled', 'disabled'],
        childList: true,
        subtree: true,
      });
    };

    const onMouseOver = (event: MouseEvent) => {
      const gravityTarget = findHoverGravityContainer(event.target);
      hoveredCardElRef.current = gravityTarget;
      if (gravityTarget) {
        refreshCachedRects();
      } else {
        cachedHoveredCardRectRef.current = null;
      }

      const target = findContextualTarget(event.target);
      if (!target) return;
      hoveredTargetRef.current = target;

      const activeBubble = contextualBubbleRef.current;
      if (
        activeBubble?.sourceElement &&
        (activeBubble.sourceElement === target || activeBubble.sourceElement.contains(target))
      ) {
        cancelPendingHide();
        if (hoverTimer !== null) {
          window.clearTimeout(hoverTimer);
          hoverTimer = null;
        }
        return;
      }

      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      if (
        activeBubble &&
        (activeBubble.bindingMode === 'hover' || activeBubble.bindingMode === 'touch') &&
        activeBubble.sourceElement !== target
      ) {
        scheduleContextualFadeOut(true);
      }

      hoverTimer = window.setTimeout(() => {
        hoverTimer = null;
        if (!document.contains(target) || hoveredTargetRef.current !== target) return;
        evaluateElement(target, 'hover');
      }, ATOM_HOVER_INTENT_MS);
    };

    const onMouseOut = (event: MouseEvent) => {
      if (
        hoveredCardElRef.current &&
        (!(event.relatedTarget instanceof Node) ||
          !hoveredCardElRef.current.contains(event.relatedTarget))
      ) {
        const nextHover = findHoverGravityContainer(event.relatedTarget);
        hoveredCardElRef.current = nextHover;
        if (nextHover) {
          refreshCachedRects();
        } else {
          cachedHoveredCardRectRef.current = null;
        }
      }

      const currentHovered = hoveredTargetRef.current;
      if (
        currentHovered &&
        event.relatedTarget instanceof Node &&
        currentHovered.contains(event.relatedTarget)
      ) {
        const innerTarget = findContextualTarget(event.relatedTarget);
        if (!innerTarget || innerTarget === currentHovered) {
          return;
        }
      }

      const nextContextual = findContextualTarget(event.relatedTarget);
      if (!nextContextual) {
        hoveredTargetRef.current = null;
        if (hoverTimer !== null) {
          window.clearTimeout(hoverTimer);
          hoverTimer = null;
        }
      } else if (nextContextual !== currentHovered) {
        hoveredTargetRef.current = nextContextual;
        if (hoverTimer !== null) {
          window.clearTimeout(hoverTimer);
          hoverTimer = null;
        }
      }

      const target = findContextualTarget(event.target);
      if (target && target === activeElementRef.current) {
        activeElementRef.current = null;
        cachedActiveElRectRef.current = null;
      }
      const focusedInsideContainer =
        document.activeElement instanceof Node &&
        activeContainerRef.current?.contains(document.activeElement);
      if (!focusedInsideContainer) {
        activeContainerRef.current = null;
        cachedContainerRectRef.current = null;
      }

      reconcileContextualVisibility();
    };

    const onFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-testid="atom-speech-box"]')
      ) {
        speechCardEngagedRef.current = true;
        cancelPendingHide();
        return;
      }
      const target = findContextualTarget(event.target);
      if (!target) return;
      focusedTargetRef.current = target;
      cancelPendingHide();
      attachStateObserver(target);
      evaluateElement(target, 'focus');
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        const activeEl = document.activeElement;
        speechCardEngagedRef.current = Boolean(
          activeEl instanceof Element && activeEl.closest('[data-testid="atom-speech-box"]'),
        );
        const focusedContextual = findContextualTarget(activeEl);
        focusedTargetRef.current = focusedContextual;
        if (!focusedContextual) {
          activeElementRef.current = null;
          activeContainerRef.current = null;
          cachedActiveElRectRef.current = null;
          cachedContainerRectRef.current = null;
        }
        reconcileContextualVisibility();
      }, 60);
    };

    const onPointerDown = (event: PointerEvent) => {
      lastPointerTypeRef.current = event.pointerType || 'mouse';
      if (event.pointerType === 'touch') {
        const targetNode = event.target instanceof Node ? event.target : null;
        const activeBubble = contextualBubbleRef.current;
        const insideSpeechBox = Boolean(targetNode && speechBoxRef.current?.contains(targetNode));
        const insideSource = Boolean(
          targetNode &&
            (activeBubble?.sourceElement?.contains(targetNode) ||
              activeBubble?.sourceContainer?.contains(targetNode)),
        );
        if (!insideSpeechBox && !insideSource) {
          hoveredTargetRef.current = null;
          if (
            activeBubble &&
            (activeBubble.bindingMode === 'touch' || activeBubble.bindingMode === 'hover')
          ) {
            scheduleContextualFadeOut(true);
          }
        }
      }
    };

    const onInputOrInvalid = (event: Event) => {
      const target = findContextualTarget(event.target);
      if (!target) return;
      let isUserInvalid = false;
      try {
        isUserInvalid = target.matches(':user-invalid');
      } catch {
        isUserInvalid = false;
      }
      if (
        event.type === 'invalid' ||
        target.getAttribute('aria-invalid') === 'true' ||
        isUserInvalid
      ) {
        evaluateElement(target, 'error');
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.shiftKey && (event.key === 'a' || event.key === 'A')) {
        event.preventDefault();
        const target =
          findContextualTarget(document.activeElement) || activeElementRef.current;
        if (target) {
          commentaryCtrlRef.current.reset();
          evaluateElement(target, 'focus', true);
        }
      }
    };

    const onViewportChange = () => refreshCachedRects();

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('invalid', onInputOrInvalid, true);
    document.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown);

    // Lightweight 180ms rect refresh ONLY while tracking an active/guided element
    rectPollTimer = window.setInterval(() => {
      if (activeElementRef.current || activeContainerRef.current || tourBubbleRef.current || guidedTargetRef.current) {
        refreshCachedRects();
      }
    }, 180);

    return () => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      if (rectPollTimer !== null) window.clearInterval(rectPollTimer);
      stateObserver?.disconnect();
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mouseout', onMouseOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('invalid', onInputOrInvalid, true);
      document.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    cancelPendingHide,
    ceremonySuppressed,
    isEmbeddedVisual,
    prefs.enabled,
    publishContextualSpeech,
    reconcileContextualVisibility,
    refreshCachedRects,
    scheduleContextualFadeOut,
  ]);

  // Smoothly fade out expired status, welcome, or touch bubbles unless user is reading the card
  useEffect(() => {
    if (isEmbeddedVisual || !contextualBubble?.expiresAt) return;
    const remaining = Math.max(120, contextualBubble.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      if (speechCardEngagedRef.current) return;
      scheduleContextualFadeOut(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [contextualBubble, isEmbeddedVisual, scheduleContextualFadeOut]);

  // Observe speechBox size changes without polling getBoundingClientRect in rAF
  useEffect(() => {
    const el = speechBoxRef.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 40 && height > 28) {
        cachedBoxSizeRef.current = { width, height };
        updateSpeechBoxTransform();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tourBubble, contextualBubble, updateSpeechBoxTransform]);

  // Immediate pre-paint positioning for speech box + directional pointer dot (prevents 1-frame flash)
  const activeBoxVisible =
    !isEmbeddedVisual &&
    !ceremonySuppressed &&
    prefs.enabled &&
    prefs.showSpeechBox &&
    (tourBubble !== null || contextualBubble !== null);

  useLayoutEffect(() => {
    if (!activeBoxVisible) {
      speechMotionStateRef.current.initialized = false;
      return;
    }
    refreshCachedRects();
    updateSpeechBoxTransform(!speechMotionStateRef.current.initialized);
  }, [activeBoxVisible, tourBubble?.id, contextualBubble?.id, refreshCachedRects, updateSpeechBoxTransform]);

  // Main animation / visual rendering loop (restored mix-blend-mode: difference white point-of-light)
  useEffect(() => {
    if ((!prefs.enabled && !isEmbeddedVisual) || ceremonySuppressed) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cssWidth = 0;
    let cssHeight = 0;

    const createParticle = (x: number, y: number): LightParticle => {
      const angle = Math.random() * Math.PI * 2;
      const chaosMultiplier =
        alignmentScoreRef.current < 0 ? 1 + Math.abs(alignmentScoreRef.current) / 20 : 1;
      const speed = (Math.random() * 2 + 1) * chaosMultiplier;
      const life = Math.random() * 60 + 30;
      return {
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life,
        maxLife: life,
        size: (Math.random() * 3 + 1) * 0.5,
      };
    };

    const initializeParticles = () => {
      particlesRef.current = [];
      for (let i = 0; i < particleCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spawnDist = 12 + Math.random() * 83;
        particlesRef.current.push(
          createParticle(
            lightRef.current.x + Math.cos(angle) * spawnDist,
            lightRef.current.y + Math.sin(angle) * spawnDist,
          ),
        );
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (isEmbeddedVisual && embeddedContainerRef.current) {
        const rect = embeddedContainerRef.current.getBoundingClientRect();
        cssWidth = Math.max(1, rect.width);
        cssHeight = Math.max(1, rect.height);
      } else {
        cssWidth = window.innerWidth;
        cssHeight = window.innerHeight;
      }
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      lightRef.current.x = Math.max(24, Math.min(Math.max(24, cssWidth - 24), lightRef.current.x));
      lightRef.current.y = Math.max(24, Math.min(Math.max(24, cssHeight - 24), lightRef.current.y));
      if (particlesRef.current.length === 0) {
        initializeParticles();
      }
      refreshCachedRects();
    };

    resize();

    const onPointerMove = (event: MouseEvent | PointerEvent) => {
      if (isEmbeddedVisual) return;
      mouseRef.current = { x: event.clientX, y: event.clientY };
      lastMouseMoveRef.current = Date.now();
      const hoverTarget = findHoverGravityContainer(event.target);
      if (hoverTarget !== hoveredCardElRef.current) {
        hoveredCardElRef.current = hoverTarget;
        if (hoverTarget) {
          refreshCachedRects();
        } else {
          cachedHoveredCardRectRef.current = null;
        }
      }
    };

    window.addEventListener('resize', resize);
    if (!isEmbeddedVisual) {
      window.addEventListener('mousemove', onPointerMove, { passive: true });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    let rafId = 0;

    const drawStaticFrame = () => {
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const fogSize = alignmentScoreRef.current < -20 ? 45 : 30;
      const fogGradient = ctx.createRadialGradient(
        lightRef.current.x,
        lightRef.current.y,
        0,
        lightRef.current.x,
        lightRef.current.y,
        fogSize * fogDensity,
      );
      fogGradient.addColorStop(0, `rgba(255, 255, 255, ${0.4 * lightIntensity})`);
      fogGradient.addColorStop(0.3, `rgba(255, 255, 255, ${0.2 * lightIntensity})`);
      fogGradient.addColorStop(0.6, `rgba(255, 255, 255, ${0.08 * lightIntensity})`);
      fogGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.fillStyle = fogGradient;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      ctx.fillStyle = '#ffffff';
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const alpha = (p.life / p.maxLife) * lightIntensity;
        const dx = p.x - lightRef.current.x;
        const dy = p.y - lightRef.current.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= 50) continue;
        const proximityAlpha = Math.max(0, 1 - dist / 50);
        ctx.globalAlpha = Math.min(1, alpha * proximityAlpha * 0.9);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (!lockTargetRef.current) {
        const coreGradient = ctx.createRadialGradient(
          lightRef.current.x,
          lightRef.current.y,
          0,
          lightRef.current.x,
          lightRef.current.y,
          3.75,
        );
        coreGradient.addColorStop(0, `rgba(255, 255, 255, ${1 * lightIntensity})`);
        coreGradient.addColorStop(0.5, `rgba(255, 255, 255, ${0.8 * lightIntensity})`);
        coreGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = coreGradient;
        ctx.beginPath();
        ctx.arc(lightRef.current.x, lightRef.current.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawFrameRef.current = drawStaticFrame;

    const stepMotion = () => {
      const currentPrefs = prefsRef.current;
      const reducedMotion = getEffectiveReducedMotion(currentPrefs);
      const paused = currentPrefs.movementPaused && !isEmbeddedVisual;
      const now = Date.now();
      const idleNow = !isEmbeddedVisual && now - lastMouseMoveRef.current > 3200;

      if (!isEmbeddedVisual && idleNow !== isIdleRef.current) {
        isIdleRef.current = idleNow;
        onIdleChange?.(idleNow);
      }

      const viewport = { width: cssWidth, height: cssHeight };
      const guidedRect = cachedGuidedRectRef.current;
      const hoverActive = Boolean(
        !isEmbeddedVisual &&
          cachedHoveredCardRectRef.current &&
          hoveredCardElRef.current &&
          document.contains(hoveredCardElRef.current),
      );

      if (hoverActive) {
        hoverGravityAlphaRef.current = Math.min(1, hoverGravityAlphaRef.current + 0.08);
      } else {
        hoverGravityAlphaRef.current = Math.max(0, hoverGravityAlphaRef.current - 0.06);
      }

      if (!paused) {
        let destX = lightRef.current.x;
        let destY = lightRef.current.y;
        let lerpFactor = reducedMotion ? 0.04 : 0.025;

        if (lockTargetRef.current) {
          destX = lockTargetRef.current.x;
          destY = lockTargetRef.current.y;
          lerpFactor = reducedMotion ? 0.08 : 0.04;
        } else if (guidedRect && !guidedTargetRef.current?.paused) {
          const guidedEdge = computeGuidedTargetEdgePosition({
            targetRect: guidedRect,
            viewport,
            margin: 28,
            viewportMargin: 32,
          });
          const orbitScale = reducedMotion ? 3 : 10;
          destX = guidedEdge.x + Math.cos(now * 0.0014) * orbitScale;
          destY = guidedEdge.y + Math.sin(now * 0.0011) * orbitScale;
          lerpFactor = reducedMotion ? 0.06 : 0.038;
        } else if (idleNow || isEmbeddedVisual) {
          const angle = (now * 0.00028) % (Math.PI * 2);
          const radius = reducedMotion ? 16 : Math.min(130, Math.min(cssWidth, cssHeight) * 0.16);
          destX = cssWidth / 2 + Math.cos(angle) * radius;
          destY = cssHeight * 0.4 + Math.sin(angle * 0.7) * (radius * 0.55);
          lerpFactor = reducedMotion ? 0.025 : 0.018;
        } else {
          const waveX = reducedMotion ? 0 : Math.cos(now * 0.0013) * 14;
          const waveY = reducedMotion ? 0 : Math.sin(now * 0.001) * 10;
          destX = mouseRef.current.x + 22 + waveX;
          destY = mouseRef.current.y - 22 + waveY;
          lerpFactor = reducedMotion ? 0.05 : 0.025;
        }

        if (!lockTargetRef.current && !(guidedRect && !guidedTargetRef.current?.paused)) {
          const activeHoverRect =
            hoverGravityAlphaRef.current > 0.01 ? cachedHoveredCardRectRef.current : null;
          const gravityPos = computeFloatingGravityInfluence({
            baseFloatPos: { x: destX, y: destY },
            hoveredRect: activeHoverRect,
            cursorPos: mouseRef.current,
            viewport,
            gravityStrength: (reducedMotion ? 0.28 : 0.42) * hoverGravityAlphaRef.current,
            edgeClearance: 24,
            viewportMargin: 24,
          });
          destX = gravityPos.x;
          destY = gravityPos.y;
        }

        const maxX = Math.max(24, cssWidth - 24);
        const maxY = Math.max(24, cssHeight - 24);
        destX = Math.max(24, Math.min(maxX, destX));
        destY = Math.max(24, Math.min(maxY, destY));

        lightRef.current.x += (destX - lightRef.current.x) * lerpFactor;
        lightRef.current.y += (destY - lightRef.current.y) * lerpFactor;

        const force = reducedMotion ? 0.006 : 0.02;
        const damping = reducedMotion ? 0.94 : 0.98;
        const particles = particlesRef.current;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const dx = lightRef.current.x - p.x;
          const dy = lightRef.current.y - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.001) {
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
          }
          p.vx *= damping;
          p.vy *= damping;
          p.x += p.vx;
          p.y += p.vy;
          p.life--;

          if (p.life <= 0 || dist > 165) {
            const angle = Math.random() * Math.PI * 2;
            const spawnDist = 55 + Math.random() * 50;
            p.x = lightRef.current.x + Math.cos(angle) * spawnDist;
            p.y = lightRef.current.y + Math.sin(angle) * spawnDist;
            p.life = p.maxLife;
            const respawnSpeed = reducedMotion ? 0.6 : 1.8;
            p.vx = (Math.random() - 0.5) * respawnSpeed;
            p.vy = (Math.random() - 0.5) * respawnSpeed;
          }
        }
      }

      drawStaticFrame();

      if (!isEmbeddedVisual && speechBoxRef.current) {
        updateSpeechBoxTransform();
      }
    };

    const animate = () => {
      stepMotion();
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      drawFrameRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (!isEmbeddedVisual) {
        window.removeEventListener('mousemove', onPointerMove);
        window.removeEventListener('pointermove', onPointerMove);
      }
    };
  }, [
    prefs.enabled,
    prefs.reducedMotion,
    prefs.movementPaused,
    isEmbeddedVisual,
    ceremonySuppressed,
    particleCount,
    lightIntensity,
    fogDensity,
    onIdleChange,
    refreshCachedRects,
    updateSpeechBoxTransform,
  ]);

  if (isEmbeddedVisual) {
    return (
      <div
        ref={embeddedContainerRef}
        className={`relative w-full h-full bg-transparent overflow-hidden pointer-events-none ${className}`}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{ mixBlendMode: 'difference' }}
        />
      </div>
    );
  }

  if (!prefs.enabled || ceremonySuppressed) {
    return null;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[9990]"
        style={{ mixBlendMode: 'difference' }}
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
          data-phase={boxPhase}
          role="region"
          aria-label="ATOM contextual assistant"
          style={{
            willChange: 'transform, opacity',
          }}
          className="atom-speech-box fixed top-0 left-0 z-[9992] pointer-events-none w-[min(320px,calc(100vw-24px))]"
        >
          <div
            onMouseEnter={() => {
              speechCardEngagedRef.current = true;
              cancelPendingHide();
            }}
            onMouseLeave={() => {
              speechCardEngagedRef.current = false;
              reconcileContextualVisibility();
            }}
            onFocus={() => {
              speechCardEngagedRef.current = true;
              cancelPendingHide();
            }}
            onBlur={() => {
              window.setTimeout(() => {
                const inside =
                  document.activeElement instanceof Element &&
                  Boolean(document.activeElement.closest('[data-testid="atom-speech-box"]'));
                speechCardEngagedRef.current = inside;
                if (!inside) {
                  reconcileContextualVisibility();
                }
              }, 40);
            }}
            className={`atom-speech-surface relative rounded-2xl p-3.5 text-left ${
              boxPhase === 'exiting' ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            {tourBubble ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-200 truncate">
                      {tourBubble.speaker || 'ATOM'}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-200 shrink-0">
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
                    className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Skip tour
                  </button>

                  {tourBubble.actionHref ? (
                    <a
                      href={tourBubble.actionHref}
                      data-testid={tourBubble.dataTestId || 'atom-tour-action'}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-cyan-300/60 bg-cyan-500/20 px-3 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-cyan-50 hover:bg-cyan-500/35 transition-colors"
                    >
                      {tourBubble.actionLabel || tourBubble.nextLabel}
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={tourBubble.onNext}
                      data-testid="atom-tour-next"
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-cyan-300/60 bg-cyan-500/20 px-3 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-cyan-50 hover:bg-cyan-500/35 transition-colors cursor-pointer"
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
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MessageSquareText
                        className={`h-3.5 w-3.5 shrink-0 ${
                          contextualBubble.kind === 'error' ? 'text-amber-300' : 'text-cyan-300'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200 truncate">
                        {contextualBubble.speaker}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        speechCardEngagedRef.current = false;
                        hoveredTargetRef.current = null;
                        focusedTargetRef.current = null;
                        scheduleContextualFadeOut(true);
                      }}
                      aria-label="Dismiss ATOM message"
                      className="pointer-events-auto inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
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

import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { MessageSquareText } from 'lucide-react';
import { useBREStore } from '../store/breStore';
import {
  type InteractiveTourBubble,
  type AtomSpeechKind,
  registerBubbleCallback,
  registerTourBubbleCallback,
  registerAtomCommandCallbacks,
} from './speechBubbleUtils';
import { computeTargetHintPosition, type Point, type Rect } from '../lib/atomSpatialEngine';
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
import {
  ATOM_HOVER_INTENT_MS,
  ATOM_LEAVE_GRACE_MS,
  ATOM_FADE_OUT_MS,
  ATOM_TOUCH_DISMISS_MS,
  ATOM_STATUS_DISMISS_MS,
  shouldKeepContextualBubbleVisible,
  type SpeechBindingMode,
} from '../lib/atomSpeechLifecycle';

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

function findHintTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-testid="atom-speech-box"]')) return null;
  const match = target.closest('[data-atom-id], [data-atom]');
  if (!(match instanceof HTMLElement)) return null;
  if (match.tagName === 'CANVAS') return null;
  return match;
}

function findFocusableControl(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-testid="atom-speech-box"]')) return null;
  const match = target.closest('button, a[href], input, textarea, select, [data-atom-id], [data-atom]');
  return match instanceof HTMLElement ? match : null;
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
  const ariaLabel = el.getAttribute('aria-label') || getLabelTextForElement(el);

  return {
    atomId: el.getAttribute('data-atom-id'),
    atomHint: el.getAttribute('data-atom'),
    tagName: el.tagName,
    inputType: el instanceof HTMLInputElement ? el.type : undefined,
    role: el.getAttribute('role'),
    ariaLabel,
    ariaDescription: description,
    textContent:
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.hasAttribute('data-atom-container')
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

function elementToRect(el: Element | null, viewport: { width: number; height: number }): Rect | null {
  if (!el || !document.contains(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  if (r.width >= viewport.width * 0.85 && r.height >= viewport.height * 0.85) return null;
  if (r.bottom < 0 || r.top > viewport.height || r.right < 0 || r.left > viewport.width) return null;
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

  const hoveredTargetRef = useRef<HTMLElement | null>(null);
  const focusedTargetRef = useRef<HTMLElement | null>(null);
  const activeElementRef = useRef<HTMLElement | null>(null);
  const speechCardEngagedRef = useRef<boolean>(false);
  const lastPointerTypeRef = useRef<string>('mouse');
  const hideGraceTimerRef = useRef<number | null>(null);
  const fadeOutTimerRef = useRef<number | null>(null);
  const commentaryCtrlRef = useRef(createAtomCommentaryController());
  const lastSpokenTextRef = useRef<{ speaker: string; text: string } | null>(null);
  const cachedBoxSizeRef = useRef<{ width: number; height: number }>({ width: 310, height: 112 });

  const lightRef = useRef<Point>(
    lockTarget
      ? { x: lockTarget.x, y: lockTarget.y }
      : {
          x: typeof window !== 'undefined' ? window.innerWidth / 2 : 500,
          y: typeof window !== 'undefined' ? window.innerHeight * 0.44 : 340,
        },
  );
  const particlesRef = useRef<LightParticle[]>([]);
  const lockTargetRef = useRef<Point | null | undefined>(lockTarget);
  lockTargetRef.current = lockTarget;
  const drawFrameRef = useRef<(() => void) | null>(null);

  const alignmentScore = useBREStore((s) => s.alignment.score);
  const alignmentScoreRef = useRef<number>(alignmentScore);
  alignmentScoreRef.current = alignmentScore;

  const isEmbeddedVisual = visualOnly;

  const announcePolite = useCallback((text: string) => {
    setLiveAnnouncement('');
    window.requestAnimationFrame(() => {
      setLiveAnnouncement(text);
    });
  }, []);

  const updateHintPosition = useCallback(() => {
    const boxEl = speechBoxRef.current;
    if (!boxEl || typeof window === 'undefined' || isEmbeddedVisual) return;

    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const boxRect = boxEl.getBoundingClientRect();
    if (boxRect.width > 40 && boxRect.height > 28) {
      cachedBoxSizeRef.current = { width: boxRect.width, height: boxRect.height };
    }

    const activeTour = tourBubbleRef.current;
    const activeCtx = contextualBubbleRef.current;
    const rawSourceEl = activeTour?.highlightSelector
      ? document.querySelector(activeTour.highlightSelector)
      : activeCtx?.sourceElement ?? null;
    const targetEl =
      rawSourceEl && !activeTour?.highlightSelector
        ? rawSourceEl.closest('[role="dialog"]') || rawSourceEl
        : rawSourceEl;

    const placed = computeTargetHintPosition({
      targetRect: elementToRect(targetEl, viewport),
      boxSize: cachedBoxSizeRef.current,
      viewport,
      gap: 16,
      viewportMargin: 12,
    });

    boxEl.style.transform = `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`;
    boxEl.dataset.placement = placed.placement;
  }, [isEmbeddedVisual]);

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
      hovered && source && (hovered === source || source.contains(hovered)),
    );
    const isFocusingSource = Boolean(
      focused && source && (focused === source || source.contains(focused)),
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

  // Subscribe to tour, direct speech bus, and accessibility controls
  useEffect(() => {
    if (isEmbeddedVisual) return;

    const unsubTour = registerTourBubbleCallback((bubble) => {
      clearHideTimers();
      setTourBubble(bubble);
      if (bubble) {
        setBoxPhase('visible');
        lastSpokenTextRef.current = {
          speaker: bubble.speaker || 'Atom',
          text: bubble.text,
        };
        announcePolite(bubble.text);
        speakWithWebSpeech(bubble.text, prefsRef.current);
      }
      window.setTimeout(() => {
        updateHintPosition();
        if (bubble?.highlightSelector && !document.querySelector(bubble.highlightSelector)) {
          window.setTimeout(() => updateHintPosition(), 140);
        }
      }, 24);
    });

    const unsubSpeech = registerBubbleCallback((text) => {
      if (!text) return;
      publishContextualSpeech('Atom', text, 'status', { announce: false });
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
        }
      },
      onExplainCurrent: (explicitTarget) => {
        if (!prefsRef.current.enabled) return;
        const target =
          (explicitTarget instanceof HTMLElement && document.contains(explicitTarget)
            ? findHintTarget(explicitTarget) || explicitTarget
            : null) ||
          findHintTarget(document.activeElement) ||
          findFocusableControl(document.activeElement) ||
          activeElementRef.current ||
          findHintTarget(document.querySelector('[data-atom-id]'));

        if (!target) {
          publishContextualSpeech(
            'Atom',
            'Focus or hover an element with a hint to hear more context.',
            'contextual',
            { announce: true, ttlMs: ATOM_STATUS_DISMISS_MS, bindingMode: 'status' },
          );
          return;
        }

        focusedTargetRef.current = target;
        const ctx = resolveElementContext(probeDomElement(target));
        if (!ctx) {
          publishContextualSpeech(
            'Atom',
            'This control uses its own visible label — no extra context needed.',
            'contextual',
            { announce: true, ttlMs: ATOM_STATUS_DISMISS_MS, bindingMode: 'status', sourceElement: target },
          );
          return;
        }

        const explanation = formatElementExplanation(ctx, 'focus');
        publishContextualSpeech(`Atom · ${ctx.name}`, explanation, 'contextual', {
          announce: true,
          bindingMode: 'focus',
          sourceElement: target,
          elementKey: ctx.key,
        });
      },
    });

    return () => {
      unsubTour();
      unsubSpeech();
      unsubCommands();
    };
  }, [announcePolite, clearHideTimers, isEmbeddedVisual, publishContextualSpeech, updateHintPosition]);

  // Curated hint hover, focus, validation/auth error tracking, and clean dismissal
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
      if (tourBubbleRef.current && !bypassAssistToggle) return;
      if (!bypassAssistToggle && interaction === 'hover' && currentPrefs.frequency === 'minimal') {
        return;
      }

      activeElementRef.current = el;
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
      if (
        activeBubble &&
        activeBubble.sourceElement === el &&
        activeBubble.elementKey === ctx.key &&
        activeBubble.kind === (effectiveKind === 'error' ? 'error' : 'contextual') &&
        !decision.speak &&
        !bypassAssistToggle
      ) {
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
          elementKey: ctx.key,
        },
      );
    };

    let hoverTimer: number | null = null;
    let observedScope: HTMLElement | null = null;
    let stateObserver: MutationObserver | null = null;

    const attachStateObserver = (el: HTMLElement) => {
      const nextScope = (el.closest('[role="dialog"]') ||
        el.closest('form, [data-atom-container]')) as HTMLElement | null;
      if (nextScope === observedScope) return;
      stateObserver?.disconnect();
      observedScope = nextScope;
      if (!nextScope) return;
      stateObserver = new MutationObserver(() => {
        const alertText = nextScope.querySelector('[role="alert"]')?.textContent?.trim();
        const invalidField = nextScope.querySelector<HTMLElement>('[aria-invalid="true"]');
        const targetEl =
          (alertText && invalidField && document.contains(invalidField) ? invalidField : null) ||
          activeElementRef.current ||
          findFocusableControl(document.activeElement);
        if (alertText) {
          commentaryCtrlRef.current.reset();
          if (invalidField && document.contains(invalidField)) {
            evaluateElement(invalidField, 'error', true);
          } else {
            const scopeTitle = nextScope.querySelector('h1, h2, h3')?.textContent?.trim() || 'Notice';
            publishContextualSpeech(`Atom · ${scopeTitle}`, alertText, 'error', {
              announce: true,
              bindingMode: 'error',
              sourceElement: nextScope,
              elementKey: `alert:${scopeTitle.toLowerCase()}`,
            });
          }
          return;
        }
        if (!targetEl || !document.contains(targetEl)) return;
        if (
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
      const target = findHintTarget(event.target);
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
      const currentHovered = hoveredTargetRef.current;
      if (
        currentHovered &&
        event.relatedTarget instanceof Node &&
        currentHovered.contains(event.relatedTarget)
      ) {
        return;
      }

      const nextTarget = findHintTarget(event.relatedTarget);
      if (!nextTarget) {
        hoveredTargetRef.current = null;
        if (hoverTimer !== null) {
          window.clearTimeout(hoverTimer);
          hoverTimer = null;
        }
      } else if (nextTarget !== currentHovered) {
        hoveredTargetRef.current = nextTarget;
        if (hoverTimer !== null) {
          window.clearTimeout(hoverTimer);
          hoverTimer = null;
        }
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

      const focusControl = findFocusableControl(event.target);
      const hintTarget = findHintTarget(event.target);
      focusedTargetRef.current = hintTarget || focusControl;

      if (focusControl) {
        activeElementRef.current = focusControl;
        attachStateObserver(focusControl);
      }

      if (hintTarget) {
        cancelPendingHide();
        evaluateElement(hintTarget, 'focus');
      } else if (
        focusControl &&
        (focusControl.getAttribute('aria-invalid') === 'true' ||
          focusControl.getAttribute('aria-busy') === 'true')
      ) {
        cancelPendingHide();
        evaluateElement(focusControl, 'focus');
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        const activeEl = document.activeElement;
        speechCardEngagedRef.current = Boolean(
          activeEl instanceof Element && activeEl.closest('[data-testid="atom-speech-box"]'),
        );
        const focusedControl = findHintTarget(activeEl) || findFocusableControl(activeEl);
        focusedTargetRef.current = focusedControl;
        if (!focusedControl) {
          activeElementRef.current = null;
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
          targetNode && activeBubble?.sourceElement?.contains(targetNode),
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
      const target = findFocusableControl(event.target);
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
          findHintTarget(document.activeElement) ||
          findFocusableControl(document.activeElement) ||
          activeElementRef.current;
        if (target) {
          commentaryCtrlRef.current.reset();
          evaluateElement(target, 'focus', true);
        }
      }
    };

    const onViewportChange = () => updateHintPosition();

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('invalid', onInputOrInvalid, true);
    document.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      stateObserver?.disconnect();
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mouseout', onMouseOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('invalid', onInputOrInvalid, true);
      document.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    cancelPendingHide,
    ceremonySuppressed,
    isEmbeddedVisual,
    prefs.enabled,
    publishContextualSpeech,
    reconcileContextualVisibility,
    scheduleContextualFadeOut,
    updateHintPosition,
  ]);

  // Smoothly fade out transient status or touch bubbles unless user is reading the card
  useEffect(() => {
    if (isEmbeddedVisual || !contextualBubble?.expiresAt) return;
    const remaining = Math.max(120, contextualBubble.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      if (speechCardEngagedRef.current) return;
      scheduleContextualFadeOut(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [contextualBubble, isEmbeddedVisual, scheduleContextualFadeOut]);

  const activeBoxVisible =
    !isEmbeddedVisual &&
    !ceremonySuppressed &&
    prefs.enabled &&
    prefs.showSpeechBox &&
    (tourBubble !== null || contextualBubble !== null);

  // Recompute steady target-anchored position only when card content or size changes
  useLayoutEffect(() => {
    if (!activeBoxVisible) return;
    updateHintPosition();
  }, [activeBoxVisible, tourBubble?.id, contextualBubble?.id, updateHintPosition]);

  useEffect(() => {
    const el = speechBoxRef.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 40 && height > 28) {
        cachedBoxSizeRef.current = { width, height };
        updateHintPosition();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tourBubble, contextualBubble, updateHintPosition]);

  // Independent, natural floating ATOM animation (white difference-blend core + particle halo)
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
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;

    const drawFrame = () => {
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
        const dist = Math.hypot(p.x - lightRef.current.x, p.y - lightRef.current.y);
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

    drawFrameRef.current = drawFrame;

    const stepMotion = () => {
      const currentPrefs = prefsRef.current;
      const reducedMotion = getEffectiveReducedMotion(currentPrefs);
      const paused = currentPrefs.movementPaused && !isEmbeddedVisual;
      const now = Date.now();

      if (!paused) {
        let destX = lightRef.current.x;
        let destY = lightRef.current.y;
        let lerpFactor = 0.018;

        if (lockTargetRef.current) {
          destX = lockTargetRef.current.x;
          destY = lockTargetRef.current.y;
          lerpFactor = reducedMotion ? 0.08 : 0.04;
        } else {
          const angle = (now * 0.00024) % (Math.PI * 2);
          const rx = reducedMotion ? 16 : Math.min(130, cssWidth * 0.14);
          const ry = reducedMotion ? 10 : Math.min(72, cssHeight * 0.09);
          destX = cssWidth / 2 + Math.cos(angle) * rx;
          destY = cssHeight * 0.44 + Math.sin(angle * 0.7) * ry;
          lerpFactor = reducedMotion ? 0.015 : 0.018;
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

      drawFrame();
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

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>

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

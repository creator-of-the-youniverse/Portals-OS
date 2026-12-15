/**
 * Single authoritative speech & spatial-guidance bus for ATOM.
 */

export type AtomSpeechKind =
  | 'welcome'
  | 'tour'
  | 'contextual'
  | 'status'
  | 'error';

export interface InteractiveTourBubble {
  id: string;
  speaker?: string;
  text: string;
  nextLabel: string;
  stepIndex: number;
  totalSteps: number;
  highlightSelector?: string | null;
  actionHref?: string;
  actionLabel?: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
  dataTestId?: string;
  kind?: AtomSpeechKind;
  onNext: () => void;
  onSkip: () => void;
}

export interface AtomGuidedTarget {
  selector: string | null;
  label?: string;
  paused?: boolean;
}

const listeners = new Set<(text: string) => void>();
const tourBubbleListeners = new Set<(bubble: InteractiveTourBubble | null) => void>();
const guidedTargetListeners = new Set<(target: AtomGuidedTarget | null) => void>();
const replayListeners = new Set<() => void>();
const explainListeners = new Set<(target?: HTMLElement | null) => void>();

let currentTourBubble: InteractiveTourBubble | null = null;
let currentGuidedTarget: AtomGuidedTarget | null = null;

export const registerBubbleCallback = (callback: (text: string) => void) => {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
};

export const unregisterBubbleCallback = (callback: (text: string) => void) => {
  listeners.delete(callback);
};

export const registerTourBubbleCallback = (
  callback: (bubble: InteractiveTourBubble | null) => void,
) => {
  tourBubbleListeners.add(callback);
  callback(currentTourBubble);
  return () => {
    tourBubbleListeners.delete(callback);
  };
};

export const setInteractiveTourBubble = (bubble: InteractiveTourBubble | null) => {
  currentTourBubble = bubble;
  tourBubbleListeners.forEach((callback) => callback(bubble));
};

export const showSpeechBubble = (text: string) => {
  listeners.forEach((callback) => callback(text));
};

export const registerGuidedTargetCallback = (
  callback: (target: AtomGuidedTarget | null) => void,
) => {
  guidedTargetListeners.add(callback);
  callback(currentGuidedTarget);
  return () => {
    guidedTargetListeners.delete(callback);
  };
};

export const setAtomGuidedTarget = (target: AtomGuidedTarget | null) => {
  currentGuidedTarget = target;
  guidedTargetListeners.forEach((callback) => callback(target));
};

export const registerAtomCommandCallbacks = (handlers: {
  onReplay: () => void;
  onExplainCurrent: (target?: HTMLElement | null) => void;
}) => {
  replayListeners.add(handlers.onReplay);
  explainListeners.add(handlers.onExplainCurrent);
  return () => {
    replayListeners.delete(handlers.onReplay);
    explainListeners.delete(handlers.onExplainCurrent);
  };
};

export const requestAtomReplay = () => {
  replayListeners.forEach((cb) => cb());
};

export const requestAtomExplainCurrent = (target?: HTMLElement | null) => {
  explainListeners.forEach((cb) => cb(target));
};

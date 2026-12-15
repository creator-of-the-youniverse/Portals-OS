export type AtomInteractionKind =
  | 'introduction'
  | 'proximity'
  | 'hover'
  | 'focus'
  | 'active'
  | 'complete'
  | 'error';

export type AtomCommentaryFrequency = 'minimal' | 'balanced' | 'detailed';

export interface CommentaryDecisionInput {
  elementKey: string;
  kind: AtomInteractionKind;
  stateSignature: string;
  frequency: AtomCommentaryFrequency;
  now?: number;
}

export interface CommentaryDecision {
  speak: boolean;
  reason: 'allowed' | 'filtered-frequency' | 'cooldown' | 'duplicate';
}

export interface AtomCommentaryControllerOptions {
  minIntervalMs?: number;
  sameElementCooldownMs?: number;
  focusMinIntervalMs?: number;
}

const PASSIVE_KINDS: Record<AtomInteractionKind, boolean> = {
  introduction: false,
  proximity: true,
  hover: true,
  focus: false,
  active: false,
  complete: false,
  error: false,
};

export function createAtomCommentaryController(
  options: AtomCommentaryControllerOptions = {},
) {
  const baseMinInterval = options.minIntervalMs ?? 1800;
  const baseSameElementCooldown = options.sameElementCooldownMs ?? 9000;
  const focusMinInterval = options.focusMinIntervalMs ?? 150;

  let lastSpokenAt = -1;
  let lastElementKey = '';
  let lastKind: AtomInteractionKind | null = null;
  let lastStateSignature = '';
  const history = new Map<string, { at: number; signature: string; kind: AtomInteractionKind }>();

  function getMinInterval(frequency: AtomCommentaryFrequency, kind: AtomInteractionKind): number {
    // Exempt intentional keyboard focus transitions between distinct controls from long hover cooldowns.
    if (kind === 'focus' || kind === 'active') {
      return focusMinInterval;
    }
    if (frequency === 'minimal') return Math.max(baseMinInterval, 4200);
    if (frequency === 'detailed') return Math.min(baseMinInterval, 900);
    return baseMinInterval;
  }

  function shouldSpeak(input: CommentaryDecisionInput): CommentaryDecision {
    const now = input.now ?? Date.now();
    const { elementKey, kind, stateSignature, frequency } = input;

    if (frequency === 'minimal' && PASSIVE_KINDS[kind]) {
      return { speak: false, reason: 'filtered-frequency' };
    }

    if (
      elementKey === lastElementKey &&
      stateSignature === lastStateSignature &&
      kind === lastKind
    ) {
      return { speak: false, reason: 'duplicate' };
    }

    const prevForElement = history.get(elementKey);
    if (
      prevForElement &&
      prevForElement.signature === stateSignature &&
      kind !== 'error' &&
      kind !== 'complete' &&
      kind !== 'focus' &&
      now - prevForElement.at < baseSameElementCooldown
    ) {
      return { speak: false, reason: 'duplicate' };
    }

    // Also dedupe rapid identical focus repeats if state didn't change and it was just spoken.
    if (
      kind === 'focus' &&
      elementKey === lastElementKey &&
      stateSignature === lastStateSignature &&
      lastSpokenAt >= 0 &&
      now - lastSpokenAt < baseSameElementCooldown
    ) {
      return { speak: false, reason: 'duplicate' };
    }

    const isHighPriority = kind === 'error' || kind === 'introduction' || kind === 'complete';
    const minInterval = getMinInterval(frequency, kind);
    if (!isHighPriority && lastSpokenAt >= 0 && now - lastSpokenAt < minInterval) {
      return { speak: false, reason: 'cooldown' };
    }

    return { speak: true, reason: 'allowed' };
  }

  function markSpoken(input: CommentaryDecisionInput): void {
    const now = input.now ?? Date.now();
    lastSpokenAt = now;
    lastElementKey = input.elementKey;
    lastKind = input.kind;
    lastStateSignature = input.stateSignature;
    history.set(input.elementKey, {
      at: now,
      signature: input.stateSignature,
      kind: input.kind,
    });

    if (history.size > 48) {
      const oldestKey = history.keys().next().value;
      if (oldestKey) history.delete(oldestKey);
    }
  }

  function reset(): void {
    lastSpokenAt = -1;
    lastElementKey = '';
    lastKind = null;
    lastStateSignature = '';
    history.clear();
  }

  return {
    shouldSpeak,
    markSpoken,
    reset,
  };
}

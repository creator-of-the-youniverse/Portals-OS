export const ATOM_HOVER_INTENT_MS = 220;
export const ATOM_LEAVE_GRACE_MS = 180;
export const ATOM_FADE_IN_MS = 160;
export const ATOM_FADE_OUT_MS = 200;
export const ATOM_TOUCH_DISMISS_MS = 3200;
export const ATOM_STATUS_DISMISS_MS = 4500;

export type SpeechBindingMode = 'hover' | 'focus' | 'touch' | 'error' | 'status' | 'welcome';
export type SpeechCardPhase = 'hidden' | 'visible' | 'exiting';

export interface SpeechRelevanceInput {
  bindingMode: SpeechBindingMode;
  sourceConnected: boolean;
  isHoveringSource: boolean;
  isFocusingSource: boolean;
  isInteractingWithSpeechCard: boolean;
}

export function shouldKeepContextualBubbleVisible(input: SpeechRelevanceInput): boolean {
  if (input.isInteractingWithSpeechCard) {
    return true;
  }

  if (input.bindingMode === 'status' || input.bindingMode === 'welcome') {
    return true;
  }

  if (!input.sourceConnected) {
    return false;
  }

  if (input.bindingMode === 'touch') {
    return true;
  }

  return input.isHoveringSource || input.isFocusingSource;
}

export function shouldCancelPendingHide(
  currentSourceKey: string | null,
  incomingKey: string | null,
  isEngagedWithCard: boolean,
): boolean {
  if (isEngagedWithCard) {
    return true;
  }
  return Boolean(currentSourceKey && incomingKey && currentSourceKey === incomingKey);
}

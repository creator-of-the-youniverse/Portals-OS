/**
 * Speech bubble utilities for the voice assistant overlay
 */


export interface InteractiveTourBubble {
    id: string;
    speaker?: string;
    text: string;
    nextLabel: string;
    stepIndex: number;
    totalSteps: number;
    onNext: () => void;
    onSkip: () => void;
}

const listeners = new Set<(text: string) => void>();
const tourBubbleListeners = new Set<(bubble: InteractiveTourBubble | null) => void>();
let currentTourBubble: InteractiveTourBubble | null = null;

/**
 * Register callback for adding speech bubbles
 * Returns a cleanup function
 */
export const registerBubbleCallback = (callback: (text: string) => void) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
};

export const registerTourBubbleCallback = (
    callback: (bubble: InteractiveTourBubble | null) => void
) => {
    tourBubbleListeners.add(callback);
    callback(currentTourBubble);
    return () => tourBubbleListeners.delete(callback);
};

export const setInteractiveTourBubble = (bubble: InteractiveTourBubble | null) => {
    currentTourBubble = bubble;
    tourBubbleListeners.forEach(callback => callback(bubble));
};

/**
 * Unregister bubble callback
 * @deprecated Use the return value of registerBubbleCallback instead
 */
export const unregisterBubbleCallback = (callback?: (text: string) => void) => {
    if (callback) {
        listeners.delete(callback);
    } else {
        listeners.clear();
    }
};

/**
 * Add a speech bubble to the overlay
 */
export const showSpeechBubble = (text: string) => {
    listeners.forEach(callback => callback(text));
};

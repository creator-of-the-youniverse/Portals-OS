/**
 * Speech bubble event bus for Atom's visual observer orb
 */

const listeners = new Set<(text: string) => void>();

export const registerBubbleCallback = (callback: (text: string) => void) => {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
};

export const unregisterBubbleCallback = (callback?: (text: string) => void) => {
  if (callback) {
    listeners.delete(callback);
  } else {
    listeners.clear();
  }
};

export const showSpeechBubble = (text: string) => {
  listeners.forEach((callback) => callback(text));
};

import type { AtomCommentaryFrequency } from './atomInteractionState';

export interface AtomPreferences {
  enabled: boolean;
  showSpeechBox: boolean;
  voiceMuted: boolean;
  movementPaused: boolean;
  reducedMotion: boolean;
  contextualAssistance: boolean;
  frequency: AtomCommentaryFrequency;
}

export const ATOM_PREFERENCES_STORAGE_KEY = 'portals_atom_accessibility_prefs_v1';

export const DEFAULT_ATOM_PREFERENCES: AtomPreferences = {
  enabled: true,
  showSpeechBox: true,
  voiceMuted: true,
  movementPaused: false,
  reducedMotion: false,
  contextualAssistance: true,
  frequency: 'balanced',
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const prefListeners = new Set<(prefs: AtomPreferences) => void>();

export function detectSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function sanitizeAtomPreferences(raw: unknown): AtomPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const freq =
    obj.frequency === 'minimal' || obj.frequency === 'balanced' || obj.frequency === 'detailed'
      ? obj.frequency
      : DEFAULT_ATOM_PREFERENCES.frequency;

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_ATOM_PREFERENCES.enabled,
    showSpeechBox:
      typeof obj.showSpeechBox === 'boolean'
        ? obj.showSpeechBox
        : DEFAULT_ATOM_PREFERENCES.showSpeechBox,
    voiceMuted:
      typeof obj.voiceMuted === 'boolean' ? obj.voiceMuted : DEFAULT_ATOM_PREFERENCES.voiceMuted,
    movementPaused:
      typeof obj.movementPaused === 'boolean'
        ? obj.movementPaused
        : DEFAULT_ATOM_PREFERENCES.movementPaused,
    reducedMotion:
      typeof obj.reducedMotion === 'boolean'
        ? obj.reducedMotion
        : DEFAULT_ATOM_PREFERENCES.reducedMotion,
    contextualAssistance:
      typeof obj.contextualAssistance === 'boolean'
        ? obj.contextualAssistance
        : DEFAULT_ATOM_PREFERENCES.contextualAssistance,
    frequency: freq,
  };
}

export function loadAtomPreferences(storage?: StorageLike | null): AtomPreferences {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const sysReduced = detectSystemReducedMotion();
  if (!target) {
    return { ...DEFAULT_ATOM_PREFERENCES, reducedMotion: sysReduced };
  }
  try {
    const saved = target.getItem(ATOM_PREFERENCES_STORAGE_KEY);
    if (!saved) {
      return { ...DEFAULT_ATOM_PREFERENCES, reducedMotion: sysReduced };
    }
    const parsed = sanitizeAtomPreferences(JSON.parse(saved));
    // Preserve explicit user preference when saved, while respecting OS preference by default
    const hasExplicitReduced = Object.prototype.hasOwnProperty.call(
      JSON.parse(saved) as object,
      'reducedMotion',
    );
    return {
      ...parsed,
      reducedMotion: hasExplicitReduced ? parsed.reducedMotion : sysReduced,
    };
  } catch {
    return { ...DEFAULT_ATOM_PREFERENCES, reducedMotion: sysReduced };
  }
}

export function getEffectiveReducedMotion(prefs: AtomPreferences): boolean {
  return prefs.reducedMotion || detectSystemReducedMotion();
}

export function saveAtomPreferences(
  prefs: AtomPreferences,
  storage?: StorageLike | null,
): AtomPreferences {
  const sanitized = sanitizeAtomPreferences(prefs);
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (target) {
    try {
      target.setItem(ATOM_PREFERENCES_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota / privacy mode failures cleanly.
    }
  }
  prefListeners.forEach((listener) => listener(sanitized));
  return sanitized;
}

export function subscribeAtomPreferences(
  listener: (prefs: AtomPreferences) => void,
): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

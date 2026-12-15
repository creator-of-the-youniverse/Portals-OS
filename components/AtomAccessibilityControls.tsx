import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Eye,
  EyeOff,
  RotateCcw,
  HelpCircle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  detectSystemReducedMotion,
  loadAtomPreferences,
  saveAtomPreferences,
  subscribeAtomPreferences,
  type AtomPreferences,
} from '../lib/atomPreferences';
import type { AtomCommentaryFrequency } from '../lib/atomInteractionState';
import { requestAtomExplainCurrent, requestAtomReplay } from './speechBubbleUtils';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';

export const AtomAccessibilityControls: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [prefs, setPrefs] = useState<AtomPreferences>(() => loadAtomPreferences());
  const [sysReducedMotion, setSysReducedMotion] = useState(() => detectSystemReducedMotion());
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const lastExternalFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const unsub = subscribeAtomPreferences(setPrefs);
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMqChange = () => setSysReducedMotion(detectSystemReducedMotion());
    mq?.addEventListener?.('change', onMqChange);

    // Track last non-dialog interactive element so "Explain Control" explains page controls, not the A11y button.
    const onFocusIn = (e: FocusEvent) => {
      if (isOpen) return;
      const el = e.target;
      if (
        el instanceof HTMLElement &&
        el !== triggerRef.current &&
        !el.closest('[data-testid="atom-controls-panel"]')
      ) {
        lastExternalFocusRef.current = el;
      }
    };
    document.addEventListener('focusin', onFocusIn, true);

    return () => {
      unsub();
      mq?.removeEventListener?.('change', onMqChange);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [isOpen]);

  useAccessibleDialog({
    isOpen,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
    onClose: () => setIsOpen(false),
  });

  const updatePref = <K extends keyof AtomPreferences>(key: K, value: AtomPreferences[K]) => {
    const next = saveAtomPreferences({ ...prefs, [key]: value });
    setPrefs(next);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-atom-id="atom-accessibility-trigger"
        data-testid="atom-accessibility-trigger"
        onPointerDown={() => {
          if (!isOpen && document.activeElement instanceof HTMLElement && document.activeElement !== triggerRef.current) {
            lastExternalFocusRef.current = document.activeElement;
          }
        }}
        onClick={() => {
          if (!isOpen && document.activeElement instanceof HTMLElement && document.activeElement !== triggerRef.current) {
            lastExternalFocusRef.current = document.activeElement;
          }
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        aria-controls="atom-accessibility-dialog"
        aria-label="ATOM and Accessibility Controls"
        title="ATOM & Accessibility Controls (Alt+Shift+A to explain focus)"
        className="fixed top-16 left-3 z-[9980] inline-flex min-h-[44px] items-center gap-2 rounded-full border border-cyan-400/40 bg-slate-950/90 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-[0_10px_30px_rgba(0,0,0,0.65)] backdrop-blur-md hover:border-cyan-300/70 hover:bg-slate-900 transition-colors cursor-pointer"
      >
        <SlidersHorizontal className="h-4 w-4 text-cyan-300 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">ATOM &amp; Accessibility</span>
        <span className="sm:hidden">A11y</span>
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-[9985] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            id="atom-accessibility-dialog"
            data-atom-id="atom-controls-panel"
            data-testid="atom-controls-panel"
            data-scrollable="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby="atom-controls-heading"
            className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl border border-cyan-400/35 bg-slate-950/95 p-5 text-slate-100 shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h2
                  id="atom-controls-heading"
                  className="flex items-center gap-2 text-sm font-semibold text-white"
                >
                  <Sparkles className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                  ATOM &amp; Accessibility Controls
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  Control ATOM&apos;s guidance, voice, and motion. Application keyboard and screen-reader accessibility always stays active.
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close ATOM and accessibility controls"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <ToggleRow
                label="ATOM Companion"
                description="Show ATOM presence and guided tour prompts."
                checked={prefs.enabled}
                testId="atom-toggle-enabled"
                onToggle={() => updatePref('enabled', !prefs.enabled)}
              />

              <ToggleRow
                label="Translucent Speech Box"
                description="Display spoken and contextual guidance next to ATOM."
                checked={prefs.showSpeechBox}
                testId="atom-toggle-speech-box"
                disabled={!prefs.enabled}
                icon={prefs.showSpeechBox ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                onToggle={() => updatePref('showSpeechBox', !prefs.showSpeechBox)}
              />

              <ToggleRow
                label="Contextual Explanations"
                description="Explain hovered, focused, or errored elements automatically."
                checked={prefs.contextualAssistance}
                testId="atom-toggle-contextual"
                disabled={!prefs.enabled}
                onToggle={() => updatePref('contextualAssistance', !prefs.contextualAssistance)}
              />

              <ToggleRow
                label="Mute Voice Synthesis"
                description="Keep browser text-to-speech silent (screen readers remain supported)."
                checked={prefs.voiceMuted}
                testId="atom-toggle-voice-muted"
                icon={prefs.voiceMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                onToggle={() => updatePref('voiceMuted', !prefs.voiceMuted)}
              />

              <ToggleRow
                label="Pause ATOM Movement"
                description="Hold ATOM stationary instead of tracking targets."
                checked={prefs.movementPaused}
                testId="atom-toggle-movement-paused"
                disabled={!prefs.enabled}
                icon={prefs.movementPaused ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                onToggle={() => updatePref('movementPaused', !prefs.movementPaused)}
              />

              <ToggleRow
                label="Reduce Motion"
                description={
                  sysReducedMotion
                    ? 'System prefers-reduced-motion is active (enforced across app).'
                    : 'Suppress particle swirl, smooth-scroll, and decorative animations.'
                }
                checked={prefs.reducedMotion || sysReducedMotion}
                badgeText={sysReducedMotion && !prefs.reducedMotion ? 'OS On' : undefined}
                testId="atom-toggle-reduced-motion"
                onToggle={() => updatePref('reducedMotion', !prefs.reducedMotion)}
              />
            </div>

            <fieldset className="mt-4 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <legend className="px-1 text-xs font-semibold text-slate-200">
                Commentary Frequency
              </legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['minimal', 'balanced', 'detailed'] as AtomCommentaryFrequency[]).map((mode) => {
                  const active = prefs.frequency === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`atom-frequency-${mode}`}
                      aria-pressed={active}
                      onClick={() => updatePref('frequency', mode)}
                      className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500 hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="atom-action-replay"
                disabled={!prefs.enabled}
                onClick={() => {
                  setIsOpen(false);
                  window.setTimeout(() => requestAtomReplay(), 30);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                Replay Last
              </button>

              <button
                type="button"
                data-testid="atom-action-explain"
                disabled={!prefs.enabled}
                onClick={() => {
                  const targetToExplain = lastExternalFocusRef.current;
                  setIsOpen(false);
                  window.setTimeout(() => requestAtomExplainCurrent(targetToExplain), 40);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-50 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer"
              >
                <HelpCircle className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                Explain Control
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  badgeText?: string;
  testId: string;
  onToggle: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  disabled = false,
  icon,
  badgeText,
  testId,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    data-testid={testId}
    onClick={onToggle}
    className="flex w-full min-h-[48px] items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-left hover:border-slate-700 disabled:opacity-45 transition-colors cursor-pointer"
  >
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-xs font-semibold text-white">
        {icon && <span className="text-cyan-300" aria-hidden="true">{icon}</span>}
        <span>{label}</span>
      </div>
      <p className="mt-0.5 text-[11px] text-slate-300 leading-snug">{description}</p>
    </div>
    <span
      aria-hidden="true"
      className={`shrink-0 inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider ${
        checked
          ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400/50'
          : 'bg-slate-800 text-slate-300 border border-slate-700'
      }`}
    >
      {badgeText || (checked ? 'On' : 'Off')}
    </span>
  </button>
);

export default AtomAccessibilityControls;

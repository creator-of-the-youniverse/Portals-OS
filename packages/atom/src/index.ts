/**
 * @package @youniverse/atom
 * Atom — The First ONE AI.
 * Sovereign personal companion, observer orb, and 80-year continuity engine.
 */

// Core Manifest & Directives
export * from "./core/types";
export * from "./core/prompt";
export * from "./core/manifest";

// AI Runtime & Prompts
export * from "./ai/atomAi";
export * from "./ai/atomService";

// Visual Presence & Components
export { FlowingLight } from "./components/FlowingLight";
export { AtomWelcome } from "./components/AtomWelcome";
export { SpeakerPill, SPEAKER_CONFIG } from "./components/SpeakerPills";
export { DialogueOverlay } from "./components/DialogueOverlay";
export {
  registerBubbleCallback,
  unregisterBubbleCallback,
  showSpeechBubble,
} from "./components/speechBubbleUtils";

// Sovereign Desktop Application
export { AtomApp } from "./apps/AtomApp";

// BRE State & Biometric Observer
export { useAtomBREStore } from "./state/breStore";
export { useAtomDiagnosticObserver } from "./state/diagnosticObserver";

// Utilities
export { cn } from "./utils/cn";

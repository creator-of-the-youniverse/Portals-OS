export type AtomProvider = "local-llm" | "google-gemini" | "anthropic" | "byok";

export type AtomStatus = "ONLINE" | "STANDBY" | "LOCAL_OFFLINE";

export type DialogueSender = "ATOM" | "ORACLE" | "WEAVER" | "NEXUS" | "USER";

export interface DialogueEntry {
  sender: DialogueSender;
  content: string;
  timestamp: number;
}

export interface AtomState {
  id: string;
  youniverseId: string;
  connectionId: "#0001";
  name: "Atom";
  status: AtomStatus;
  provider: AtomProvider;
  dialogueHistory: DialogueEntry[];
}

export interface ChatMessage {
  id: string;
  text: string;
  x: number;
  y: number;
  opacity: number;
  life: number;
}

export interface LightParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

export interface FlowingLightProps {
  className?: string;
  lightIntensity?: number;
  fogDensity?: number;
  particleCount?: number;
  lockTarget?: { x: number; y: number };
}

export interface AtomDialogueLine {
  id: string;
  speaker?: DialogueSender;
  text: string;
  delay: number;
  duration: number;
}

export interface CalibrationData {
  clickLatency: number;
  motorStability: number;
  readingSpeed: number;
  impulsivity: number;
  isCalibrated: boolean;
}

export interface AlignmentState {
  score: number;
  integrity: number;
  status: "OPTIMAL" | "STABLE" | "DISRUPTED";
}

export interface DiagnosticEvent {
  type: "CHAOS" | "ORDER" | "DISSONANCE";
  source: string;
  magnitude: number;
  timestamp: number;
}

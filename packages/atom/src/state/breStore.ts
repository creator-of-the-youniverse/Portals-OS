import { create } from "zustand";
import { CalibrationData, AlignmentState, DiagnosticEvent } from "../core/types";

interface AtomBREStore {
  calibration: CalibrationData;
  alignment: AlignmentState;
  updateCalibration: (data: Partial<CalibrationData>) => void;
  updateAlignment: (delta: number) => void;
  decayIntegrity: (amount: number) => void;
  restoreIntegrity: (amount: number) => void;
  processEvent: (event: DiagnosticEvent) => void;
  resetBRE: () => void;
}

const DEFAULT_CALIBRATION: CalibrationData = {
  clickLatency: 300,
  motorStability: 0.5,
  readingSpeed: 200,
  impulsivity: 0.5,
  isCalibrated: false,
};

const DEFAULT_ALIGNMENT: AlignmentState = {
  score: 0,
  integrity: 100,
  status: "STABLE",
};

export const useAtomBREStore = create<AtomBREStore>((set, get) => ({
  calibration: { ...DEFAULT_CALIBRATION },
  alignment: { ...DEFAULT_ALIGNMENT },

  updateCalibration: (data) =>
    set((state) => ({ calibration: { ...state.calibration, ...data } })),

  updateAlignment: (delta) =>
    set((state) => {
      const newScore = Math.max(-100, Math.min(100, state.alignment.score + delta));
      let status: AlignmentState["status"] = "STABLE";
      if (newScore > 50) status = "OPTIMAL";
      if (newScore < -30) status = "DISRUPTED";

      return {
        alignment: {
          ...state.alignment,
          score: newScore,
          status,
        },
      };
    }),

  decayIntegrity: (amount) =>
    set((state) => ({
      alignment: {
        ...state.alignment,
        integrity: Math.max(0, state.alignment.integrity - amount),
      },
    })),

  restoreIntegrity: (amount) =>
    set((state) => ({
      alignment: {
        ...state.alignment,
        integrity: Math.min(100, state.alignment.integrity + amount),
      },
    })),

  processEvent: (event) => {
    const { updateAlignment, decayIntegrity, restoreIntegrity } = get();

    switch (event.type) {
      case "CHAOS":
        updateAlignment(-1 * event.magnitude);
        decayIntegrity(event.magnitude * 0.5);
        break;
      case "ORDER":
        updateAlignment(1 * event.magnitude);
        restoreIntegrity(event.magnitude * 0.2);
        break;
      case "DISSONANCE":
        decayIntegrity(event.magnitude);
        break;
    }
  },

  resetBRE: () =>
    set({
      calibration: { ...DEFAULT_CALIBRATION },
      alignment: { ...DEFAULT_ALIGNMENT },
    }),
}));

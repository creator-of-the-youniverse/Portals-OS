import React from "react";
import type { DialogueSender } from "../core/types";
import { Paintbrush, Eye, Boxes } from "lucide-react";
import { FlowingLight } from "./FlowingLight";

export interface SpeakerPillProps {
  speaker: DialogueSender;
  active?: boolean;
}

export const SPEAKER_CONFIG: Record<
  DialogueSender,
  {
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    color: string;
    glowColor: string;
    borderColor: string;
    bgColor: string;
  }
> = {
  ATOM: {
    label: "Atom",
    subtitle: "ONE AI · First Friend Till The End",
    icon: (
      <div className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center -ml-1 -mt-1 pointer-events-none relative bg-black">
        <div className="absolute inset-[-100%]">
          <FlowingLight
            lightIntensity={1.5}
            fogDensity={0.5}
            particleCount={40}
            lockTarget={{ x: 48, y: 48 }}
          />
        </div>
      </div>
    ),
    color: "text-cyan-300",
    glowColor: "rgba(0,255,255,0.4)",
    borderColor: "border-cyan-500/0",
    bgColor: "bg-transparent",
  },
  WEAVER: {
    label: "Weaver",
    subtitle: "Reality Shaper",
    icon: <Paintbrush className="h-4 w-4" />,
    color: "text-violet-300",
    glowColor: "rgba(167,139,250,0.3)",
    borderColor: "border-violet-500/40",
    bgColor: "bg-violet-950/30",
  },
  ORACLE: {
    label: "Oracle",
    subtitle: "Strategic Lead",
    icon: <Eye className="h-4 w-4" />,
    color: "text-amber-300",
    glowColor: "rgba(251,191,36,0.3)",
    borderColor: "border-amber-500/40",
    bgColor: "bg-amber-950/30",
  },
  NEXUS: {
    label: "Nexus Fleet",
    subtitle: "Autonomous Agents",
    icon: <Boxes className="h-4 w-4" />,
    color: "text-emerald-300",
    glowColor: "rgba(52,211,153,0.3)",
    borderColor: "border-emerald-500/40",
    bgColor: "bg-emerald-950/30",
  },
  USER: {
    label: "You",
    subtitle: "Sovereign Creator",
    icon: <span className="text-xs font-bold text-white">@</span>,
    color: "text-white",
    glowColor: "rgba(255,255,255,0.2)",
    borderColor: "border-white/20",
    bgColor: "bg-white/5",
  },
};

export const SpeakerPill: React.FC<SpeakerPillProps> = ({ speaker, active = true }) => {
  const cfg = SPEAKER_CONFIG[speaker] || SPEAKER_CONFIG.ATOM;
  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border ${cfg.borderColor} ${cfg.bgColor} backdrop-blur-md transition-all ${
        active ? "opacity-100 scale-100" : "opacity-40 scale-95"
      }`}
      style={{ boxShadow: active ? `0 0 16px ${cfg.glowColor}` : "none" }}
    >
      <div className="flex-shrink-0 text-current">{cfg.icon}</div>
      <div className="flex flex-col text-left">
        <span className={`text-xs font-bold font-mono tracking-wider ${cfg.color}`}>
          {cfg.label}
        </span>
        <span className="text-[9px] text-white/50 tracking-tight font-sans">
          {cfg.subtitle}
        </span>
      </div>
    </div>
  );
};
export default SpeakerPill;

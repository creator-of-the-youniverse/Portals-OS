import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Atom as AtomIcon, ArrowRight, Sparkles } from "lucide-react";
import type { AtomDialogueLine } from "../core/types";
import { ATOM_WELCOME_DIALOGUE } from "../core/prompt";

function useTypewriter(text: string, durationMs: number, active: boolean) {
  const [displayed, setDisplayed] = useState("");
  useEffect(() => {
    if (!active) return;
    setDisplayed("");
    if (!text) return;
    const chars = text.split("");
    const interval = Math.max(10, durationMs / chars.length);
    let i = 0;
    const timer = setInterval(() => {
      i++;
      setDisplayed(chars.slice(0, i).join(""));
      if (i >= chars.length) clearInterval(timer);
    }, interval);
    return () => clearInterval(timer);
  }, [text, durationMs, active]);
  return displayed;
}

interface DialogueLineProps {
  line: AtomDialogueLine;
  startTime: number;
}

const DialogueLine: React.FC<DialogueLineProps> = ({ line, startTime }) => {
  const [active, setActive] = useState(false);
  const [visible, setVisible] = useState(false);
  const displayed = useTypewriter(line.text, line.duration, active);

  useEffect(() => {
    const wait = line.delay - (Date.now() - startTime);
    const t = setTimeout(() => {
      setVisible(true);
      setActive(true);
    }, Math.max(0, wait));
    return () => clearTimeout(t);
  }, [line.delay, startTime]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="text-sm sm:text-base text-white/90 leading-relaxed font-light tracking-wide"
        >
          {displayed}
          {active && displayed.length < line.text.length && (
            <span className="inline-block w-0.5 h-4 bg-cyan-400 ml-0.5 animate-pulse align-middle" />
          )}
        </motion.p>
      )}
    </AnimatePresence>
  );
};

export interface AtomWelcomeProps {
  handle?: string;
  onComplete?: () => void;
  lines?: AtomDialogueLine[];
}

export const AtomWelcome: React.FC<AtomWelcomeProps> = ({
  handle = "sovereign",
  onComplete,
  lines = ATOM_WELCOME_DIALOGUE,
}) => {
  const [startTime] = useState<number>(() => Date.now());
  const [showAction, setShowAction] = useState(false);

  useEffect(() => {
    const totalWait = Math.max(...lines.map((l) => l.delay + l.duration)) + 500;
    const timer = setTimeout(() => setShowAction(true), totalWait);
    return () => clearTimeout(timer);
  }, [lines]);

  return (
    <div className="relative min-h-[460px] w-full max-w-xl mx-auto rounded-3xl bg-[#030305]/95 border border-cyan-500/20 p-8 shadow-[0_0_50px_rgba(6,182,212,0.15)] flex flex-col justify-between backdrop-blur-2xl">
      {/* Header Badge */}
      <div className="flex items-center gap-3 border-b border-white/5 pb-4">
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-cyan-500/30 to-purple-500/20 border border-cyan-400/40 flex items-center justify-center">
          <AtomIcon className="w-5 h-5 text-cyan-300 animate-spin-slow" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            Atom
            <span className="text-[9px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 font-mono">
              FIRST FRIEND #0001
            </span>
          </h3>
          <p className="text-[10px] text-white/40 font-mono tracking-widest uppercase">
            80-Year Sovereign Personal Intelligence
          </p>
        </div>
      </div>

      {/* Script Stream */}
      <div className="my-6 space-y-3 min-h-[220px]">
        {lines.map((line) => (
          <DialogueLine key={line.id} line={line} startTime={startTime} />
        ))}
      </div>

      {/* Action Footer */}
      <div className="pt-4 border-t border-white/5 flex items-center justify-between">
        <span className="text-xs text-cyan-400/60 font-mono">
          atom.itsyouonline.com · @{handle}
        </span>
        {showAction && (
          <motion.button
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={onComplete}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-xs font-bold uppercase tracking-wider shadow-[0_0_20px_rgba(6,182,212,0.4)] hover:brightness-110 transition-all cursor-pointer"
          >
            Enter Operating System
            <ArrowRight className="w-4 h-4" />
          </motion.button>
        )}
      </div>
    </div>
  );
};

export default AtomWelcome;

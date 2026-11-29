import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { DialogueSender, AtomDialogueLine } from "../core/types";
import { SpeakerPill } from "./SpeakerPills";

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

const DialogueLineComponent: React.FC<DialogueLineProps> = ({ line, startTime }) => {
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
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/5 backdrop-blur-md"
        >
          {line.speaker && <SpeakerPill speaker={line.speaker} />}
          <div className="flex-1 pt-1">
            <p className="text-sm text-white/90 font-light leading-relaxed">
              {displayed}
              {active && displayed.length < line.text.length && (
                <span className="inline-block w-1.5 h-3.5 bg-cyan-400 ml-1 animate-pulse align-middle" />
              )}
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export interface DialogueOverlayProps {
  lines: AtomDialogueLine[];
  onFinish?: () => void;
}

export const DialogueOverlay: React.FC<DialogueOverlayProps> = ({ lines, onFinish }) => {
  const [startTime] = useState<number>(() => Date.now());

  useEffect(() => {
    const maxDuration = Math.max(...lines.map((l) => l.delay + l.duration)) + 1000;
    const timer = setTimeout(() => {
      if (onFinish) onFinish();
    }, maxDuration);
    return () => clearTimeout(timer);
  }, [lines, onFinish]);

  return (
    <div className="w-full max-w-2xl mx-auto space-y-3">
      {lines.map((l) => (
        <DialogueLineComponent key={l.id} line={l} startTime={startTime} />
      ))}
    </div>
  );
};
export default DialogueOverlay;

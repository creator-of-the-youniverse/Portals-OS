import React, { useEffect, useRef, useState } from "react";

interface TagPopoutProps {
  label: string;
  icon: React.ReactNode;
  /** Positions the closed button, e.g. "fixed top-3 right-3 z-40". */
  className: string;
  align?: "left" | "center" | "right";
  children: React.ReactNode;
  testId?: string;
}

/** Drag to move; a press without movement still counts as a tap. The position is remembered. */
export function useDraggable(label: string) {
  // Drag the button to move it; a press without movement still opens the popout.
  const storeKey = `tag-popout-offset:${label}`;
  const [offset, setOffset] = useState<{ x: number; y: number }>(() => {
    try {
      return JSON.parse(localStorage.getItem(storeKey) || "") as { x: number; y: number };
    } catch {
      return { x: 0, y: 0 };
    }
  });
  const moved = useRef(false);

  const startDrag = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const from = { x: e.clientX, y: e.clientY };
    let next = offset;
    moved.current = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      if (!moved.current && Math.hypot(dx, dy) < 5) return;
      moved.current = true;
      next = {
        x: offset.x + Math.min(Math.max(dx, -box.left), window.innerWidth - box.right),
        y: offset.y + Math.min(Math.max(dy, -box.top), window.innerHeight - box.bottom),
      };
      setOffset(next);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (moved.current) localStorage.setItem(storeKey, JSON.stringify(next));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  // `transform` composes with Tailwind's `translate` centring classes instead of replacing them.
  return { moved, startDrag, style: { transform: `translate(${offset.x}px, ${offset.y}px)` } };
}

/** A floating tag kept to one small button until tapped, so it does not cover the page. */
export function TagPopout({ label, icon, className, align = "left", children, testId }: TagPopoutProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { moved, startDrag, style } = useDraggable(label);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const side = align === "right" ? "right-0" : align === "center" ? "left-1/2 -translate-x-1/2" : "left-0";

  return (
    <div ref={ref} className={`${className} pointer-events-auto`} style={style} data-tag-popout>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        data-testid={testId}
        onPointerDown={startDrag}
        onClick={(e) => {
          e.stopPropagation();
          if (moved.current) return;
          setOpen((v) => !v);
        }}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white/80 backdrop-blur-md hover:text-white hover:border-white/40 cursor-grab active:cursor-grabbing touch-none"
      >
        {icon}
      </button>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-11 ${side} ${open ? "flex" : "hidden"} w-max max-w-[88vw] flex-wrap items-center gap-2 rounded-2xl border border-white/15 bg-black/90 px-3 py-2 text-[11px] font-mono text-white/85 shadow-[0_10px_32px_rgba(0,0,0,0.7)] backdrop-blur-md`}
      >
        {children}
      </div>
    </div>
  );
}

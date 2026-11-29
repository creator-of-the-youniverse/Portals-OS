import { useRef, useEffect } from "react";
import { useAtomBREStore } from "./breStore";

export const useAtomDiagnosticObserver = () => {
  const processEvent = useAtomBREStore((state) => state.processEvent);
  const mouseBuffer = useRef<{ x: number; y: number; t: number }[]>([]);
  const lastActivity = useRef<number>(Date.now());

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const now = Date.now();
      lastActivity.current = now;
      mouseBuffer.current.push({ x: e.clientX, y: e.clientY, t: now });
      mouseBuffer.current = mouseBuffer.current.filter((p) => now - p.t < 2000);
    };

    const interval = setInterval(() => {
      if (mouseBuffer.current.length < 10) return;
      const pts = mouseBuffer.current;
      let totalDistance = 0;
      for (let i = 1; i < pts.length; i++) {
        totalDistance += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      }
      const straightLine = Math.hypot(
        pts[pts.length - 1].x - pts[0].x,
        pts[pts.length - 1].y - pts[0].y
      );

      if (straightLine > 0 && totalDistance / straightLine > 2.5) {
        processEvent({
          type: "CHAOS",
          source: "mouse_erratic_trajectory",
          magnitude: 2,
          timestamp: Date.now(),
        });
      }
    }, 500);

    window.addEventListener("mousemove", handleMouseMove);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      clearInterval(interval);
    };
  }, [processEvent]);
};

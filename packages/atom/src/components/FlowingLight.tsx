"use client";

import React, { useRef, useState, useEffect, useCallback } from "react";
import { MessageSquareText } from "lucide-react";
import { cn } from "../utils/cn";
import { registerBubbleCallback, showSpeechBubble } from "./speechBubbleUtils";
import { useAtomDiagnosticObserver } from "../state/diagnosticObserver";
import { useAtomBREStore } from "../state/breStore";
import { generateAtomAiHint } from "../ai/atomAi";
import type { LightParticle, FlowingLightProps, ChatMessage } from "../core/types";

interface CachedInteractiveElement {
  rect: DOMRect;
  center: { x: number; y: number };
  element: HTMLElement;
}

export const FlowingLight: React.FC<FlowingLightProps> = ({
  className = "",
  lightIntensity = 1,
  fogDensity = 1,
  particleCount = 50,
  lockTarget,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mouseRef = useRef({ x: 400, y: 300 });
  const lightRef = useRef({ x: 400, y: 300 });
  const particlesRef = useRef<LightParticle[]>([]);
  const [isHovered, setIsHovered] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const lastChatTimeRef = useRef(0);
  const currentElementRef = useRef<HTMLElement | null>(null);

  // Global Hover Context Logic for Atom
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastHoveredElementRef = useRef<HTMLElement | null>(null);
  const explainedContextsRef = useRef<Set<string>>(new Set());
  const isProcessingRef = useRef(false);
  const lastTappedElementRef = useRef<HTMLElement | null>(null);
  const tapTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      // Skip if hovering over canvas or chat container
      if (target.closest("canvas") || target.closest(".bg-primary")) return;

      let context = "";
      let el: HTMLElement | null = target;
      for (let i = 0; i < 5 && el; i++) {
        if (el.dataset.atom || el.dataset.one) {
          context = el.dataset.atom || el.dataset.one!;
          break;
        }
        if (el.title) {
          context = el.title;
          break;
        }
        if (el.getAttribute("aria-label")) {
          context = el.getAttribute("aria-label")!;
          break;
        }
        if (el.tagName === "BUTTON" || el.tagName === "A") {
          const text = el.innerText?.trim();
          if (text && text.length < 50) {
            context = text;
            break;
          }
        }
        el = el.parentElement;
      }

      if (!context) {
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
        lastHoveredElementRef.current = null;
        return;
      }

      if (lastHoveredElementRef.current === target) return;
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      lastHoveredElementRef.current = target;

      hoverTimerRef.current = setTimeout(async () => {
        if (!isProcessingRef.current && lastHoveredElementRef.current === target) {
          isProcessingRef.current = true;
          try {
            if (explainedContextsRef.current.has(context)) {
              isProcessingRef.current = false;
              return;
            }

            const aiHint = await generateAtomAiHint(context);
            explainedContextsRef.current.add(context);
            if (explainedContextsRef.current.size > 50) {
              const firstItem = explainedContextsRef.current.values().next().value;
              if (firstItem) explainedContextsRef.current.delete(firstItem);
            }

            const rect = target.getBoundingClientRect();
            const containerRect = containerRef.current?.getBoundingClientRect();

            if (containerRect) {
              const chatX = rect.left - containerRect.left + rect.width / 2;
              const chatY = rect.top - containerRect.top - 40;

              setChatMessages((prev) => [
                ...prev,
                {
                  id: `atom-ctx-${Date.now()}`,
                  text: aiHint,
                  x: chatX,
                  y: chatY,
                  opacity: 0.95,
                  life: 180,
                },
              ]);
            }
          } catch (err) {
            console.error("Failed to generate Atom hover context:", err);
          } finally {
            isProcessingRef.current = false;
          }
        }
      }, 800);
    };

    window.addEventListener("mouseover", handleMouseOver, { passive: true });
    return () => {
      window.removeEventListener("mouseover", handleMouseOver);
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // Mobile Tap Hint Interception
  useEffect(() => {
    const handleTouchStart = async (e: TouchEvent) => {
      if (typeof window === "undefined" || window.innerWidth >= 768) return;
      const target = e.target as HTMLElement;
      let interactiveEl: HTMLElement | null = null;
      let el: HTMLElement | null = target;
      for (let i = 0; i < 5 && el; i++) {
        if (
          el.dataset.atom ||
          el.dataset.one ||
          el.tagName === "BUTTON" ||
          el.tagName === "A" ||
          el.classList.contains("cursor-pointer") ||
          el.getAttribute("role") === "button"
        ) {
          interactiveEl = el;
          break;
        }
        el = el.parentElement;
      }

      if (!interactiveEl) return;
      if (lastTappedElementRef.current === interactiveEl) {
        lastTappedElementRef.current = null;
        if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      lastTappedElementRef.current = interactiveEl;
      if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
      tapTimeoutRef.current = setTimeout(() => {
        lastTappedElementRef.current = null;
      }, 3000);

      const touch = e.touches[0];
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect && touch) {
        mouseRef.current = { x: touch.clientX, y: touch.clientY };
        lightRef.current = { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
      }

      let context =
        interactiveEl.dataset.atom ||
        interactiveEl.dataset.one ||
        interactiveEl.title ||
        interactiveEl.getAttribute("aria-label") ||
        interactiveEl.innerText?.trim() ||
        "";
      if (context) {
        try {
          if (explainedContextsRef.current.has(context)) return;
          const aiHint = await generateAtomAiHint(context);
          explainedContextsRef.current.add(context);
          showSpeechBubble(aiHint);
        } catch (err) {
          console.error("Mobile hint error:", err);
        }
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { capture: true, passive: false });
    return () => {
      window.removeEventListener("touchstart", handleTouchStart, { capture: true });
      if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
    };
  }, []);

  useAtomDiagnosticObserver();
  const alignment = useAtomBREStore((state) => state.alignment);

  // Initialize Particles
  useEffect(() => {
    particlesRef.current = Array.from({ length: particleCount }, () => ({
      x: lightRef.current.x,
      y: lightRef.current.y,
      vx: (Math.random() - 0.5) * 2,
      vy: (Math.random() - 0.5) * 2,
      life: Math.random() * 100,
      maxLife: 100,
      size: Math.random() * 2 + 1,
    }));
  }, [particleCount]);

  // Handle Resize
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Speech Bubble Registration
  useEffect(() => {
    return registerBubbleCallback((text: string) => {
      const containerRect = containerRef.current?.getBoundingClientRect();
      const x = containerRect ? lightRef.current.x : window.innerWidth / 2;
      const y = containerRect ? lightRef.current.y - 40 : window.innerHeight / 2 - 40;

      setChatMessages((prev) => [
        ...prev,
        {
          id: `bubble-${Date.now()}`,
          text,
          x,
          y,
          opacity: 0.95,
          life: 200,
        },
      ]);
    });
  }, []);

  // Atom's Welcome Message on Mount
  useEffect(() => {
    const timer = setTimeout(() => {
      setChatMessages([
        {
          id: "welcome",
          text: "I am Atom. Welcome to your OS.",
          x: window.innerWidth / 2,
          y: window.innerHeight / 2 - 100,
          opacity: 0.8,
          life: 300,
        },
      ]);
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  // Main Render Loop
  useEffect(() => {
    let animationId: number;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Target Tracking
      const target = lockTarget || mouseRef.current;
      lightRef.current.x += (target.x - lightRef.current.x) * 0.08;
      lightRef.current.y += (target.y - lightRef.current.y) * 0.08;

      const lx = lightRef.current.x;
      const ly = lightRef.current.y;

      // Sentient Radial Fog / Halo
      const fogRadius = 140 * fogDensity;
      const fogGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, fogRadius);
      fogGrad.addColorStop(0, `rgba(6, 182, 212, ${0.35 * lightIntensity})`);
      fogGrad.addColorStop(0.3, `rgba(147, 51, 234, ${0.18 * lightIntensity})`);
      fogGrad.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.fillStyle = fogGrad;
      ctx.beginPath();
      ctx.arc(lx, ly, fogRadius, 0, Math.PI * 2);
      ctx.fill();

      // Core Orb
      const coreGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, 18);
      coreGrad.addColorStop(0, "#ffffff");
      coreGrad.addColorStop(0.4, "#38bdf8");
      coreGrad.addColorStop(1, "rgba(56, 189, 248, 0)");

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(lx, ly, 18, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting Sentient Particles
      particlesRef.current.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.8;

        if (p.life <= 0) {
          p.x = lx;
          p.y = ly;
          p.vx = (Math.random() - 0.5) * 2;
          p.vy = (Math.random() - 0.5) * 2;
          p.life = p.maxLife;
        }

        const alpha = (p.life / p.maxLife) * 0.6;
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      });

      // Decay Active Chat Messages
      setChatMessages((prev) =>
        prev
          .map((m) => ({ ...m, life: m.life - 1 }))
          .filter((m) => m.life > 0)
      );

      animationId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animationId);
  }, [fogDensity, lightIntensity, lockTarget]);

  return (
    <div
      ref={containerRef}
      className={cn("pointer-events-none fixed inset-0 z-[10001] overflow-hidden", className)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block" />

      {/* Dynamic Floating Speech Bubbles */}
      {chatMessages.map((msg) => (
        <div
          key={msg.id}
          style={{
            transform: `translate3d(${msg.x}px, ${msg.y}px, 0) translate(-50%, -100%)`,
            opacity: Math.min(1, msg.life / 20),
          }}
          className="absolute pointer-events-none transition-transform duration-75 ease-out"
        >
          <div className="relative max-w-xs rounded-xl bg-black/80 px-3.5 py-2 border border-cyan-500/40 shadow-[0_0_20px_rgba(6,182,212,0.3)] backdrop-blur-md">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              <span className="text-[10px] font-mono tracking-widest uppercase text-cyan-300 font-bold">
                Atom
              </span>
            </div>
            <p className="text-xs text-white/95 font-sans leading-relaxed tracking-wide">
              {msg.text}
            </p>
            <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-black/80 border-r border-b border-cyan-500/40 rotate-45" />
          </div>
        </div>
      ))}
    </div>
  );
};
export default FlowingLight;

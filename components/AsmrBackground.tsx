import React, { useEffect, useRef } from 'react';
import {
  detectSystemReducedMotion,
  loadAtomPreferences,
  subscribeAtomPreferences,
} from '../lib/atomPreferences';

/**
 * ASMRStaticBackground Component
 * 
 * Features:
 * - High-density particle system using HTML5 Canvas.
 * - Reactive "magnetic vortex" effect on mouse hover.
 * - Visual "friction glow" when particles accelerate.
 * - Glass-shard and charcoal-dust aesthetic.
 * - Easter egg: Collect all 550 particles inside the portal!
 */
interface AsmrBackgroundProps {
    onParticleAchievement?: () => void;
}

export const AsmrBackground: React.FC<AsmrBackgroundProps> = ({ onParticleAchievement }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let width = 0;
        let height = 0;
        let animationFrameId: number;
        let particles: Particle[] = [];
        const mouse = { x: -1000, y: -1000 };

        const PARTICLE_COUNT = (typeof window !== 'undefined' && window.innerWidth < 768) ? 150 : 300;

        // These get calculated after init() sets width/height
        let MAGNETIC_RADIUS = 0; // Medium vortex radius around cursor (~18% min dim, max 155px)
        const VORTEX_STRENGTH = 0.07; // Tangential vortex fling for swirling elements
        const PULL_STRENGTH = 0.15; // Pull to keep particles flowing around

        // Extended zone: FULL SCREEN - but VERY slow attraction for easter egg
        const EXTENDED_PULL_STRENGTH = 0.002; // Super slow pull from anywhere on screen

        // Track particles for Easter egg achievement
        let particlesInVortex = 0;
        let achievementTriggered = false;

        class Particle {
            x: number = 0;
            y: number = 0;
            vx: number = 0;
            vy: number = 0;
            size: number = 0;
            alpha: number = 0;
            color: string = '';
            rotation: number = 0;
            rotationSpeed: number = 0;
            frictionGlow: number = 0;

            constructor() {
                this.reset();
            }

            reset() {
                this.x = Math.random() * width;
                this.y = Math.random() * height;
                this.size = Math.random() * 1.5 + 0.5;
                this.vx = (Math.random() - 0.5) * 0.2;
                this.vy = (Math.random() - 0.5) * 0.2;
                // 70% Charcoal, 30% Glass
                const isGlass = Math.random() > 0.7;
                this.color = isGlass ? '240, 245, 255' : '80, 80, 85';
                this.alpha = Math.random() * 0.4 + 0.1;
                this.rotation = Math.random() * Math.PI * 2;
                this.rotationSpeed = (Math.random() - 0.5) * 0.05;
            }

            update() {
                const dx = mouse.x - this.x;
                const dy = mouse.y - this.y;
                const distSq = dx * dx + dy * dy;
                const magRadSq = MAGNETIC_RADIUS * MAGNETIC_RADIUS;

                if (distSq < magRadSq && distSq > 0.0001) {
                    const dist = Math.sqrt(distSq);
                    // INSIDE THE CIRCLE: Magnetic vortex with pull + swirl
                    const force = (MAGNETIC_RADIUS - dist) / MAGNETIC_RADIUS;

                    // Magnetic center pull
                    this.vx += (dx / dist) * force * PULL_STRENGTH;
                    this.vy += (dy / dist) * force * PULL_STRENGTH;

                    // Swirl vortex motion (Perpendicular to radius - makes them flow around)
                    this.vx += (dy / dist) * force * VORTEX_STRENGTH * 10;
                    this.vy -= (dx / dist) * force * VORTEX_STRENGTH * 10;

                    // Glow based on proximity and velocity
                    this.frictionGlow = force * 0.7;
                } else if (distSq > 0.0001) {
                    // OUTSIDE THE CIRCLE: Full screen - VERY slow attraction for easter egg
                    const dist = Math.sqrt(distSq);
                    const maxDist = Math.sqrt(width * width + height * height);
                    const falloffForce = 1 - (dist / maxDist);

                    // Super slow pull from anywhere on screen
                    this.vx += (dx / dist) * EXTENDED_PULL_STRENGTH * falloffForce;
                    this.vy += (dy / dist) * EXTENDED_PULL_STRENGTH * falloffForce;

                    this.frictionGlow *= 0.92;
                }

                // Physics application
                this.x += this.vx;
                this.y += this.vy;

                // Friction / Damping
                this.vx *= 0.95;
                this.vy *= 0.95;

                // Background jitter (frozen static feel)
                this.vx += (Math.random() - 0.5) * 0.04;
                this.vy += (Math.random() - 0.5) * 0.04;

                this.rotation += this.rotationSpeed + (Math.abs(this.vx) + Math.abs(this.vy)) * 0.05;

                // Screen wrap
                if (this.x < -20) this.x = width + 20;
                if (this.x > width + 20) this.x = -20;
                if (this.y < -20) this.y = height + 20;
                if (this.y > height + 20) this.y = -20;
            }

            draw() {
                if (!ctx) return;
                
                const finalAlpha = Math.min(this.alpha + this.frictionGlow, 0.9);
                ctx.fillStyle = `rgba(${this.color}, ${finalAlpha})`;

                // Optimization: Avoid shadowBlur unless extremely necessary (very expensive)
                if (this.frictionGlow > 0.7) {
                    ctx.shadowBlur = 4;
                    ctx.shadowColor = `rgba(180, 220, 255, ${this.frictionGlow})`;
                } else {
                    ctx.shadowBlur = 0;
                }

                // Sharp shard geometry - using translate only once if needed, or absolute coords
                ctx.save();
                ctx.translate(this.x, this.y);
                ctx.rotate(this.rotation);
                
                ctx.beginPath();
                ctx.moveTo(0, -this.size * 2.5);
                ctx.lineTo(this.size, 0);
                ctx.lineTo(0, this.size * 2.5);
                ctx.lineTo(-this.size, 0);
                ctx.closePath();
                ctx.fill();
                
                ctx.restore();
            }
        }

        const init = () => {
            width = canvas.width = window.innerWidth;
            height = canvas.height = window.innerHeight;

            // Slightly larger vortex radius while keeping cursor zone tighter than full 30%
            MAGNETIC_RADIUS = Math.min(155, Math.min(width, height) * 0.18);

            particles = [];
            for (let i = 0; i < PARTICLE_COUNT; i++) {
                particles.push(new Particle());
            }
        };

        let isReducedMotion =
            loadAtomPreferences().reducedMotion || detectSystemReducedMotion();

        const render = () => {
            // Create slight motion blur effect
            ctx.fillStyle = isReducedMotion ? 'rgb(10, 10, 12)' : 'rgba(10, 10, 12, 0.25)';
            ctx.fillRect(0, 0, width, height);

            // Reset counter for this frame
            particlesInVortex = 0;

            particles.forEach(p => {
                if (!isReducedMotion) {
                    p.update();
                }
                p.draw();

                // Count particles inside the core vortex
                const dx = mouse.x - p.x;
                const dy = mouse.y - p.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < MAGNETIC_RADIUS) {
                    particlesInVortex++;
                }
            });

            // Easter egg detection - unlock ship when all particles are captured!
            if (particlesInVortex === PARTICLE_COUNT && mouse.x !== -1000 && !achievementTriggered) {
                achievementTriggered = true;
                if (onParticleAchievement) {
                    onParticleAchievement();
                }
                console.log('🎉 INTERCEPTOR UNLOCKED: All particles captured!');
            }

            if (!isReducedMotion) {
                animationFrameId = requestAnimationFrame(render);
            } else {
                animationFrameId = 0;
            }
        };

        const handleMouseMove = (e: MouseEvent) => {
            mouse.x = e.clientX;
            mouse.y = e.clientY;
        };

        const handleTouchMove = (e: TouchEvent) => {
            if (e.touches[0]) {
                mouse.x = e.touches[0].clientX;
                mouse.y = e.touches[0].clientY;
            }
        };

        const syncReducedState = (nextVal: boolean) => {
            const changed = nextVal !== isReducedMotion;
            isReducedMotion = nextVal;
            if (changed) {
                if (!isReducedMotion && animationFrameId === 0) {
                    render();
                } else if (isReducedMotion) {
                    if (animationFrameId) {
                        cancelAnimationFrame(animationFrameId);
                        animationFrameId = 0;
                    }
                    render();
                }
            }
        };

        const updateReducedMotion = () => {
            syncReducedState(loadAtomPreferences().reducedMotion || detectSystemReducedMotion());
        };
        const unsubPrefs = subscribeAtomPreferences((next) => {
            syncReducedState(next.reducedMotion || detectSystemReducedMotion());
        });
        const mediaQuery =
            typeof window.matchMedia === 'function'
                ? window.matchMedia('(prefers-reduced-motion: reduce)')
                : null;
        mediaQuery?.addEventListener?.('change', updateReducedMotion);

        window.addEventListener('resize', init);
        window.addEventListener('mousemove', handleMouseMove, { passive: true });
        window.addEventListener('touchmove', handleTouchMove, { passive: true });

        init();
        render();

        return () => {
            unsubPrefs();
            mediaQuery?.removeEventListener?.('change', updateReducedMotion);
            window.removeEventListener('resize', init);
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('touchmove', handleTouchMove);
            cancelAnimationFrame(animationFrameId);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full"
            style={{ pointerEvents: 'auto' }}
        />
    );
};

export default AsmrBackground;

/* 
  ASMR Background Easter Egg:
  - 550 particles scattered across the full screen
  - Inner circle (30% of screen): Strong vortex attraction - particles swirl around
  - Outer zone (full screen): Very slow attraction - particles drift in from edges
  - Easter egg: Get all 550 particles inside the portal by sitting in the center and waiting!
*/

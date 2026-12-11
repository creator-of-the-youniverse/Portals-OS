import React, { useEffect, useState } from "react";
import { AsmrBackground } from "./AsmrBackground";
import { computePortalLayout, type PortalLayoutMetrics } from "../lib/portalGeometry";
import "./WelcomeScreen.css";

interface PortalBackdropProps {
  children: React.ReactNode;
  overlay?: React.ReactNode;
  portalCenterContent?: React.ReactNode;
  passthroughContentContainer?: boolean;
  gatewayMode?: boolean;
  mobileExpanded?: boolean;
  onPortalLayoutChange?: (layout: PortalLayoutMetrics) => void;
}

export const PortalBackdrop: React.FC<PortalBackdropProps> = ({
  children,
  overlay,
  portalCenterContent,
  passthroughContentContainer = false,
  gatewayMode = false,
  mobileExpanded = false,
  onPortalLayoutChange,
}) => {
  const [layout, setLayout] = useState<PortalLayoutMetrics>(() =>
    computePortalLayout({
      viewportWidth: typeof window !== "undefined" ? window.innerWidth : 1280,
      viewportHeight: typeof window !== "undefined" ? window.innerHeight : 720,
      expanded: mobileExpanded,
    })
  );

  useEffect(() => {
    if (!gatewayMode || typeof window === "undefined") return;
    const update = () => {
      const next = computePortalLayout({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        expanded: mobileExpanded,
      });
      setLayout(next);
      onPortalLayoutChange?.(next);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [gatewayMode, mobileExpanded, onPortalLayoutChange]);

  const maskDiameter = Math.max(220, layout.portalRingRadius * 4.4);

  return (
    <div className="fixed inset-0 w-screen h-screen bg-black overflow-hidden">
      {/* ASMR particle background running full-screen underneath */}
      <div className="absolute inset-0" style={{ pointerEvents: 'none', zIndex: 1 }}>
        <AsmrBackground />
      </div>

      {/* Blackout mask: hides moving particles around the outer screen while keeping them visible inside the portal */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 5 }}
      >
        {gatewayMode ? (
          <div
            data-testid="portal-particle-mask"
            className="absolute transition-all duration-300 ease-out"
            style={{
              left: layout.portalCenterX - maskDiameter / 2,
              top: layout.portalCenterY - maskDiameter / 2,
              width: maskDiameter,
              height: maskDiameter,
              background:
                'radial-gradient(circle at 50% 50%, transparent 0%, transparent 24%, rgba(0, 0, 0, 0.72) 38%, #000000 50%)',
              boxShadow: '0 0 0 100vmax #000000',
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div
              data-testid="portal-particle-mask"
              className="aspect-video w-full max-w-[177.78vh] max-h-full"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, transparent 0%, transparent 20%, rgba(0, 0, 0, 0.72) 28%, #000000 35%)',
                boxShadow: '0 0 0 100vmax #000000',
              }}
            />
          </div>
        )}
      </div>

      {/* Portal artwork sized & anchored precisely */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 10 }}
      >
        {gatewayMode ? (
          <img
            src="/assets/images/you.png"
            alt=""
            data-testid="portal-backdrop-image"
            data-portal-mode={layout.mode}
            className="absolute max-w-none max-h-none transition-all duration-300 ease-out"
            style={{
              left: layout.imgLeft,
              top: layout.imgTop,
              width: layout.imgWidth,
              height: layout.imgHeight,
              mixBlendMode: 'screen',
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <img
              src="/assets/images/you.png"
              alt=""
              data-testid="portal-backdrop-image"
              className="w-full h-full object-contain"
              style={{ mixBlendMode: 'screen' }}
            />
          </div>
        )}
      </div>

      {overlay}

      {gatewayMode && portalCenterContent && (
        <div
          data-testid="portal-center-anchor"
          className="fixed z-20 pointer-events-none transition-all duration-300 ease-out"
          style={{
            left: layout.portalCenterX,
            top: layout.portalCenterY,
            transform: 'translate(-50%, -50%)',
          }}
        >
          {portalCenterContent}
        </div>
      )}

      <div
        className={`relative z-20 w-full h-full flex flex-col items-center justify-center ${
          passthroughContentContainer ? "pointer-events-none" : ""
        }`}
      >
        {children}
      </div>
    </div>
  );
};

import React from "react";
import { AsmrBackground } from "./AsmrBackground";
import "./WelcomeScreen.css";

interface PortalBackdropProps {
  children: React.ReactNode;
  overlay?: React.ReactNode;
  passthroughContentContainer?: boolean;
}

export const PortalBackdrop: React.FC<PortalBackdropProps> = ({
  children,
  overlay,
  passthroughContentContainer = false,
}) => {
  return (
    <div className="fixed inset-0 w-screen h-screen bg-black overflow-hidden">
      {/* ASMR particle background running full-screen underneath */}
      <div className="absolute inset-0" style={{ pointerEvents: 'none', zIndex: 1 }}>
        <AsmrBackground />
      </div>

      {/* Blackout mask: hides moving particles around the outer screen while keeping them visible inside the portal */}
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ pointerEvents: 'none', zIndex: 5 }}
      >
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

      {/* Portal artwork sized to hit the screen sides */}
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ pointerEvents: 'none', zIndex: 10 }}
      >
        <img
          src="/assets/images/you.png"
          alt=""
          data-testid="portal-backdrop-image"
          className="w-full h-full object-contain"
          style={{ mixBlendMode: 'screen' }}
        />
      </div>
      {overlay}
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

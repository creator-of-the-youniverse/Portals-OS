/**
 * @file AtLineGateway
 *
 * The minimal gateway interaction: a single horizontal rule with an @ symbol.
 * Two-step flow per spec:
 *   Step 1A: User types handle → live availability feedback
 *   Step 1B: Email prompt slides open → user claims domain
 *
 * Pitch black canvas. Zero navigation. Zero marketing banners.
 */

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import SubdomainAvailability from "./SubdomainAvailability";
import { normalizeHandle, isValidHandle } from "../../types/onboarding";
import { checkHandleAvailability } from "../../services/identityService";

interface AtLineGatewayProps {
  onClaim: (handle: string, email: string) => void;
  onOwnerSignIn?: () => void;
  isLoading?: boolean;
  claimError?: string | null;
  onSecretSignInTrigger?: () => void;
  demoHandleValue?: string | null;
  onUserInteractionSkip?: () => void;
  compactMobile?: boolean;
  isMobileExpanded?: boolean;
  atLineWidthPx?: number;
  onExpandMobile?: () => void;
  onCollapseMobile?: () => void;
}

const AtLineGateway: React.FC<AtLineGatewayProps> = ({
  onClaim,
  isLoading = false,
  claimError = null,
  demoHandleValue = null,
  onUserInteractionSkip,
  compactMobile = false,
  isMobileExpanded = false,
  atLineWidthPx,
  onExpandMobile,
  onCollapseMobile,
}) => {
  const [handleInput, setHandleInput] = useState("");
  const [email, setEmail] = useState("");
  const [showEmailField, setShowEmailField] = useState(false);
  const [handleLocked, setHandleLocked] = useState(false);

  const handleRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (typeof demoHandleValue === "string") {
      setHandleInput(demoHandleValue);
    } else if (demoHandleValue === null) {
      setHandleInput((prev) => (prev === "atom" ? "" : prev));
    }
  }, [demoHandleValue]);

  const handleAtSymbolPointerDown = useCallback(
    (_e: React.PointerEvent<HTMLSpanElement>) => {
      if (compactMobile && !isMobileExpanded) {
        onExpandMobile?.();
      }
      setTimeout(() => handleRef.current?.focus(), 20);
    },
    [compactMobile, isMobileExpanded, onExpandMobile]
  );

  // Guarded auto-focus on @ line only if focus has not already moved (never hijack Skip-to-Main)
  useEffect(() => {
    if (compactMobile && !isMobileExpanded) return;
    const t = setTimeout(() => {
      if (
        typeof document !== "undefined" &&
        (document.activeElement === null ||
          document.activeElement === document.body ||
          document.activeElement === document.documentElement)
      ) {
        handleRef.current?.focus();
      }
    }, 800);
    return () => clearTimeout(t);
  }, [compactMobile, isMobileExpanded]);

  // Focus email field when it appears
  useEffect(() => {
    if (showEmailField && emailRef.current) {
      emailRef.current.focus();
    }
  }, [showEmailField]);

  // ── HANDLERS ──

  const onHandleKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const normalized = normalizeHandle(handleInput);
      if (normalized && isValidHandle(normalized)) {
        setHandleInput(normalized);
        setHandleLocked(true);
        
        // Check if it's already taken
        const result = await checkHandleAvailability(normalized);
        
        if (result.status === "taken") {
          // ── DIRECT ROUTING LOGIC ──
          // If taken, they aren't claiming it — warp them straight to it!
          const currentHost = window.location.hostname;
          if (currentHost === "localhost" || currentHost === "127.0.0.1" || currentHost.includes("vercel.app")) {
            window.location.href = `/?@=${normalized}`;
          } else {
            window.location.href = `https://${normalized}.itsyouonline.com`;
          }
        } else if (result.status === "available") {
          // Only proceed to email collection when definitively available
          setShowEmailField(true);
        } else {
          // "error" or "invalid" — unlock handle so user can retry or correct
          // SubdomainAvailability will show the appropriate inline feedback
          setHandleLocked(false);
        }
      }
    }
  };

  const onHandleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (handleLocked) return;
    onUserInteractionSkip?.();
    const raw = e.target.value.replace(/^@+/, "").replace(/\s/g, "");
    setHandleInput(raw);
  };

  const onEmailKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitClaim();
    }
    if (e.key === "Backspace" && email === "") {
      setShowEmailField(false);
      setHandleLocked(false);
      setTimeout(() => handleRef.current?.focus(), 50);
    }
  };

  const submitClaim = () => {
    const normalized = normalizeHandle(handleInput);
    const emailTrimmed = email.trim();
    if (!normalized || !isValidHandle(normalized)) return;
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) return;
    onClaim(normalized, emailTrimmed);
  };

  const normalized = normalizeHandle(handleInput);
  const isCompactCollapsed = compactMobile && !isMobileExpanded;

  return (
    <div className="relative flex flex-col items-center justify-center pointer-events-none">

      {/* ── THE @ LINE (stays anchored exactly to portal center) ── */}
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
        className="relative flex flex-col items-center justify-center z-20 pointer-events-auto"
      >
        {/* Centered @ line container */}
        <div
          className={`relative transition-all duration-300 ease-out ${atLineWidthPx ? "" : "w-64 sm:w-72"}`}
          style={{ width: atLineWidthPx ? `${atLineWidthPx}px` : undefined }}
          data-atom-container="true"
          data-atom="Type any @handle to enter or claim yours"
          data-testid="at-line-container"
          data-starfield-gesture="true"
          onClick={() => {
            if (isCompactCollapsed) {
              onExpandMobile?.();
              setTimeout(() => handleRef.current?.focus(), 120);
            }
          }}
        >

          {/* Background tracker for @ symbol */}
          <div
            className={`absolute inset-0 flex items-center justify-center pointer-events-none font-mono tracking-wide ${
              isCompactCollapsed ? "text-base" : "text-xl"
            }`}
          >
            {/* The pulsing @ symbol (triple-tap on mobile opens Owner Sign In) */}
            <motion.span
              data-at-symbol="true"
              data-starfield-gesture="true"
              onPointerDown={handleAtSymbolPointerDown}
              className="text-white/60 select-none mr-2 pointer-events-auto cursor-pointer relative z-20 px-1 py-1"
              animate={
                prefersReducedMotion
                  ? { opacity: handleInput.length > 0 ? 1 : 0.7 }
                  : {
                      opacity: handleInput.length > 0 ? 1 : [0.4, 0.8, 0.4],
                      textShadow:
                        handleInput.length > 0
                          ? "0 0 8px rgba(255,255,255,0.3)"
                          : [
                              "0 0 4px rgba(255,255,255,0.1)",
                              "0 0 15px rgba(255,255,255,0.5)",
                              "0 0 4px rgba(255,255,255,0.1)",
                            ],
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      duration: handleInput.length > 0 ? 0.3 : 2.5,
                      repeat: handleInput.length > 0 ? 0 : Infinity,
                      ease: "easeInOut",
                    }
              }
            >
              @
            </motion.span>

            {/* Invisible mirror of the input to push the @ symbol to the left */}
            <span className="text-transparent whitespace-pre">{handleInput || (showEmailField ? " " : "")}</span>
          </div>

          {/* Actual Input */}
          <input
            ref={handleRef}
            id="gateway-handle-input"
            name="handle"
            type="text"
            value={handleInput}
            onChange={onHandleChange}
            onFocus={() => {
              if (isCompactCollapsed) onExpandMobile?.();
            }}
            onKeyDown={onHandleKeyDown}
            disabled={handleLocked || isLoading}
            data-atom-id="gateway-at-line"
            aria-label="Enter @handle to enter or claim your Youniverse"
            aria-invalid={Boolean(claimError)}
            aria-errormessage={claimError ? "gateway-claim-error" : undefined}
            aria-describedby={claimError ? "gateway-claim-error" : undefined}
            placeholder={handleInput === "" ? "      " : ""}
            autoComplete="off"
            spellCheck={false}
            className={`w-full bg-transparent border-none px-0 text-white font-mono tracking-wide focus:outline-none placeholder:text-transparent text-center caret-cyan-400 selection:bg-cyan-900/50 ${
              isCompactCollapsed ? "text-base py-1.5" : "text-xl py-3"
            }`}
            style={{ caretColor: "#22d3ee" }}
          />

          {/* The white line */}
          <div className="absolute bottom-0 left-0 right-0 h-[1px] bg-white/30" />
          <motion.div
            className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[1px] bg-white/80"
            style={{ boxShadow: "0 0 10px rgba(255,255,255,0.4)" }}
            animate={{ width: handleInput.length > 0 ? "100%" : "0%" }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          />
        </div>

        {/* Sub-line controls positioned cleanly below the @ line so the @ line never drifts off portal center */}
        <div className="absolute top-full left-1/2 -translate-x-1/2 flex flex-col items-center w-[min(90vw,24rem)]">
          {!isCompactCollapsed && (
            <>
              {/* ── AVAILABILITY INDICATOR ── */}
              <AnimatePresence>
                {handleInput.length >= 3 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: "auto", marginTop: 12 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <SubdomainAvailability rawInput={handleInput} />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* ── EMAIL COLLECTION (Step 1B) ── */}
              <AnimatePresence>
                {showEmailField && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -8, height: 0 }}
                    transition={{ duration: 0.4, ease: "easeOut" }}
                    className="w-full max-w-md mt-6"
                  >
                    <label
                      htmlFor="gateway-email-input"
                      className="block text-xs text-slate-300 font-mono tracking-wide mb-2 text-center"
                    >
                      enter your email to claim your domain
                    </label>
                    <div className="relative">
                      <input
                        id="gateway-email-input"
                        ref={emailRef}
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onKeyDown={onEmailKeyDown}
                        disabled={isLoading}
                        placeholder="email@address.com"
                        autoComplete="email"
                        aria-invalid={Boolean(claimError)}
                        className="w-full bg-transparent border-none text-white font-mono text-sm tracking-wide px-4 py-2.5 focus:outline-none placeholder:text-slate-400/60 caret-cyan-400 text-center selection:bg-cyan-900/50"
                        style={{ caretColor: "#22d3ee" }}
                      />
                      <div className="absolute bottom-0 left-0 right-0 h-[1px] bg-white/20" />
                    </div>

                    {/* Claim Button */}
                    <AnimatePresence>
                      {email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{ duration: 0.3 }}
                          className="flex justify-center mt-5"
                        >
                          <button
                            type="button"
                            data-atom-id="gateway-auth-submit"
                            onClick={submitClaim}
                            disabled={isLoading}
                            className="group flex min-h-[44px] items-center gap-2 px-6 py-2 rounded-full border border-white/25 bg-white/10 text-white text-xs font-mono tracking-widest uppercase hover:bg-white/15 hover:border-white/40 transition-all disabled:opacity-50 backdrop-blur-sm cursor-pointer"
                          >
                            {isLoading ? (
                              <>
                                <motion.div
                                  animate={{ rotate: 360 }}
                                  transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                                  className="w-3 h-3 border border-white/40 border-t-white rounded-full"
                                />
                                <span>claiming...</span>
                              </>
                            ) : (
                              <>
                                <span>Claim</span>
                                <span className="text-cyan-400 group-hover:text-cyan-300 transition-colors">
                                  {normalized}.itsyouonline.com
                                </span>
                              </>
                            )}
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* ── CLAIM ERROR FEEDBACK ── */}
              <AnimatePresence>
                {claimError && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.3 }}
                    id="gateway-claim-error"
                    className="flex justify-center mt-4"
                    role="alert"
                    aria-live="assertive"
                  >
                    <div className="flex items-center gap-2 py-1.5 px-4 rounded-full border border-amber-400/40 bg-amber-950/75 backdrop-blur-sm">
                      <span className="text-xs font-mono text-amber-200 tracking-wide">
                        {claimError}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}

          {compactMobile && isMobileExpanded && onCollapseMobile && (
            <button
              type="button"
              data-testid="mobile-gateway-collapse-btn"
              data-starfield-gesture="true"
              onClick={onCollapseMobile}
              className="mt-4 min-h-[36px] rounded-full border border-white/20 bg-black/75 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              Collapse Portal
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default AtLineGateway;

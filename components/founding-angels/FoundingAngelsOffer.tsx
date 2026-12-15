import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkles,
  ShieldCheck,
  Award,
  Crown,
  Star,
  Lock,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronRight,
  Check,
} from "lucide-react";
import { PortalBackdrop } from "../PortalBackdrop";
import { OwnerLoginModal } from "../gateway/OwnerLoginModal";
import {
  FOUNDING_TIERS_DISPLAY,
  type FoundingTierKey,
  getFoundingTierDisplay,
  isFoundingTierKey,
} from "../../lib/foundingTiersCatalog";

interface FoundingAngelsOfferProps {
  onNavigate?: (path: string) => void;
}

interface CurrentMembershipState {
  isMember: boolean;
  tier: FoundingTierKey;
  tierLabel: string;
  rankLevel: 1 | 2 | 3;
  memberNumber: number | null;
  status: string;
  grantedAt: string | null;
  upgradesAvailable: boolean;
}

const TIER_VISUALS: Record<
  FoundingTierKey,
  {
    borderClass: string;
    selectedBorderClass: string;
    badgeBgClass: string;
    badgeTextClass: string;
    priceGradientClass: string;
    ctaClass: string;
    glowBgClass: string;
    iconBgClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  founding_angel: {
    borderClass: "border-amber-300/20 hover:border-amber-300/45",
    selectedBorderClass: "border-amber-300/75 shadow-[0_0_40px_rgba(251,191,36,0.18)]",
    badgeBgClass: "bg-amber-400/12 border-amber-300/35",
    badgeTextClass: "text-amber-200",
    priceGradientClass: "from-white via-amber-50 to-amber-300",
    ctaClass:
      "bg-linear-to-b from-amber-300 via-amber-400 to-amber-500 text-[#090704] border-amber-200/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_10px_28px_rgba(245,158,11,0.28)]",
    glowBgClass: "bg-amber-400/10",
    iconBgClass: "bg-amber-400/12 border-amber-300/30 text-amber-300",
    Icon: Award,
  },
  founding_archangel: {
    borderClass: "border-sky-400/25 hover:border-sky-400/50",
    selectedBorderClass: "border-sky-400/80 shadow-[0_0_40px_rgba(96,165,250,0.2)]",
    badgeBgClass: "bg-sky-400/12 border-sky-300/35",
    badgeTextClass: "text-sky-200",
    priceGradientClass: "from-white via-sky-50 to-sky-300",
    ctaClass:
      "bg-linear-to-b from-sky-300 via-sky-400 to-blue-500 text-[#040a14] border-sky-200/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_10px_28px_rgba(59,130,246,0.3)]",
    glowBgClass: "bg-sky-400/10",
    iconBgClass: "bg-sky-400/12 border-sky-300/30 text-sky-300",
    Icon: Star,
  },
  founding_cherubim: {
    borderClass: "border-fuchsia-400/25 hover:border-fuchsia-400/55",
    selectedBorderClass: "border-fuchsia-400/85 shadow-[0_0_44px_rgba(232,121,249,0.22)]",
    badgeBgClass: "bg-fuchsia-400/12 border-fuchsia-300/35",
    badgeTextClass: "text-fuchsia-200",
    priceGradientClass: "from-white via-fuchsia-50 to-fuchsia-300",
    ctaClass:
      "bg-linear-to-b from-fuchsia-300 via-fuchsia-400 to-purple-500 text-[#120418] border-fuchsia-200/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_10px_28px_rgba(217,70,239,0.3)]",
    glowBgClass: "bg-fuchsia-400/10",
    iconBgClass: "bg-fuchsia-400/12 border-fuchsia-300/30 text-fuchsia-300",
    Icon: Crown,
  },
};

export const FoundingAngelsOffer: React.FC<FoundingAngelsOfferProps> = ({ onNavigate }) => {
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [handle, setHandle] = useState<string | null>(null);
  const [selectedTier, setSelectedTier] = useState<FoundingTierKey>("founding_angel");
  const [currentMembership, setCurrentMembership] = useState<CurrentMembershipState | null>(null);
  const [isLoadingMembership, setIsLoadingMembership] = useState<boolean>(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(false);
  const [loadingTier, setLoadingTier] = useState<FoundingTierKey | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const resolveCachedHandle = (): string | null => {
    if (typeof window === "undefined") return null;
    const direct = localStorage.getItem("active_youniverse_handle");
    if (direct && direct.trim()) return direct.trim();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("youniverse_os_active_")) {
        return key.replace("youniverse_os_active_", "");
      }
    }
    return null;
  };

  const fetchServerStatus = useCallback(async (tokenOverride?: string | null) => {
    setIsLoadingMembership(true);
    try {
      const headers: Record<string, string> = {};
      if (tokenOverride) {
        headers.Authorization = `Bearer ${tokenOverride}`;
      }
      const res = await fetch("/api/stripe/founding-angels-status", {
        method: "GET",
        credentials: "include",
        headers,
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        setCurrentMembership(null);
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.status === "ok" && data?.authenticated) {
        setIsAuthenticated(true);
        if (data.handle) setHandle(String(data.handle));
        if (data.membership) {
          const mem = data.membership as CurrentMembershipState;
          setCurrentMembership(mem);
          if (isFoundingTierKey(mem.tier)) {
            setSelectedTier(mem.tier);
          }
        } else {
          setCurrentMembership(null);
        }
      }
    } catch {
      // Ignore network failure during background hydration
    } finally {
      setIsLoadingMembership(false);
    }
  }, []);

  // Check authentication & server-verified membership on mount (supports HttpOnly cookie and Bearer token)
  useEffect(() => {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("youniverse_session_token") || localStorage.getItem("weaver_jwt")
        : null;
    const cachedHandle = resolveCachedHandle();
    if (cachedHandle) setHandle(cachedHandle);

    if (token) {
      setSessionToken(token);
      setIsAuthenticated(true);
    }

    void fetchServerStatus(token);
  }, [fetchServerStatus]);

  const handleLoginSuccess = (token: string) => {
    const nextToken = token || null;
    if (nextToken) {
      setSessionToken(nextToken);
    }
    setIsAuthenticated(true);
    setIsLoginModalOpen(false);
    setCheckoutError(null);
    const cachedHandle = resolveCachedHandle();
    if (cachedHandle) setHandle(cachedHandle);
    void fetchServerStatus(nextToken);
  };

  const hasExistingFoundingMembership = Boolean(
    currentMembership &&
      (currentMembership.isMember ||
        currentMembership.status === "active" ||
        currentMembership.status === "suspended")
  );

  const handleInitiateCheckout = async (tierKey: FoundingTierKey) => {
    setSelectedTier(tierKey);

    if (!isAuthenticated && !sessionToken) {
      setIsLoginModalOpen(true);
      return;
    }

    if (hasExistingFoundingMembership) {
      const tierInfo = getFoundingTierDisplay(currentMembership!.tier);
      setCheckoutError(
        `You already hold a ${tierInfo.name} membership. Upgrades are not yet available and duplicate purchases are disabled.`
      );
      return;
    }

    if (loadingTier) return;

    setLoadingTier(tierKey);
    setCheckoutError(null);

    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://itsyouonline.com";
    const returnUrl = `${origin}/founding-angels`;

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Portals-Request": "1",
      };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }

      const res = await fetch("/api/stripe/founding-angels-checkout", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ tier: tierKey, returnUrl }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 200 && data.url) {
        window.location.href = data.url;
        return;
      }

      if (res.status === 409 && data.status === "already-member") {
        const existingTier: FoundingTierKey = isFoundingTierKey(data.currentTier)
          ? data.currentTier
          : "founding_angel";
        const display = getFoundingTierDisplay(existingTier);
        setCurrentMembership({
          isMember: true,
          tier: existingTier,
          tierLabel: display.name,
          rankLevel: display.rankLevel,
          memberNumber: typeof data.memberNumber === "number" ? data.memberNumber : null,
          status: "active",
          grantedAt: null,
          upgradesAvailable: false,
        });
        setSelectedTier(existingTier);
        setCheckoutError(
          data.message ||
            `You already hold a ${display.name} membership. Upgrades are not yet available.`
        );
      } else if (res.status === 409 && data.status === "active-checkout-exists") {
        setCheckoutError(
          data.message ||
            "An active Founding checkout session already exists for this identity. Please complete it or retry after it expires."
        );
      } else if (res.status === 401) {
        setSessionToken(null);
        setIsAuthenticated(false);
        setCurrentMembership(null);
        setCheckoutError("Your session has expired. Please sign in again to continue.");
        setIsLoginModalOpen(true);
      } else if (res.status === 403) {
        setCheckoutError(
          data.message ||
            "Email verification is required before joining a Founding tier. Please check your verification link."
        );
      } else if (res.status === 503) {
        setCheckoutError(data.message || "Founding membership enrollment is temporarily paused.");
      } else {
        setCheckoutError(data.message || "Failed to initiate checkout. Please try again.");
      }
    } catch (err: any) {
      console.error("[FoundingAngelsOffer] Checkout error:", err);
      setCheckoutError(
        "Network error connecting to payment gateway. Please check your connection and retry."
      );
    } finally {
      setLoadingTier(null);
    }
  };

  const navigateTo = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  };

  return (
    <PortalBackdrop>
      <div data-scrollable="true" className="w-full h-full overflow-y-auto overflow-x-hidden overscroll-y-contain z-20 relative">
        {/* Soft atmospheric edge vignette preserving the luminous center portal */}
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_38%,rgba(4,6,12,0.18)_0%,rgba(4,6,12,0.68)_70%,rgba(3,4,9,0.9)_100%)]"
        />

        <div className="relative min-h-full w-full max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-7 flex flex-col">
          <div className="my-auto w-full flex flex-col gap-5 sm:gap-6">
            {/* Top Utility Bar */}
            <header className="w-full flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => navigateTo("/")}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#05070d]/75 border border-white/12 backdrop-blur-md text-[11px] font-mono text-white/75 hover:text-white hover:border-white/25 transition-colors uppercase tracking-[0.14em]"
              >
                <ChevronRight className="w-3.5 h-3.5 rotate-180" />
                <span>Return to Youniverse</span>
              </button>

              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#05070d]/80 border border-white/15 backdrop-blur-md shadow-[0_6px_24px_rgba(0,0,0,0.55)]">
                {(isAuthenticated || sessionToken) ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span className="text-[11px] font-mono font-semibold tracking-[0.12em] text-white/85 uppercase">
                      {handle ? `Authenticated · @${handle}` : "Authenticated Session"}
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-amber-300" />
                    <span className="text-[11px] font-mono font-semibold tracking-[0.12em] text-white/75 uppercase">
                      Free Homeverse Intact · Sign In to Claim
                    </span>
                  </>
                )}
              </div>
            </header>

            {/* Hero Section */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="relative mx-auto w-full max-w-3xl text-center px-3 py-3 sm:px-6 sm:py-4 rounded-3xl bg-[radial-gradient(ellipse_at_center,rgba(5,7,14,0.84)_0%,rgba(5,7,14,0.55)_60%,transparent_100%)]"
            >
              <div className="inline-flex items-center gap-2 px-3 py-1 mb-2.5 rounded-full bg-[#070a12]/80 border border-amber-300/30 backdrop-blur-md text-amber-200 shadow-[0_4px_20px_rgba(0,0,0,0.5)]">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                <span className="text-[10px] sm:text-[11px] font-mono font-semibold uppercase tracking-[0.16em]">
                  Be Part of What We&apos;re Building
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-[-0.02em] uppercase bg-linear-to-b from-white via-white to-amber-100/85 bg-clip-text text-transparent drop-shadow-[0_4px_24px_rgba(0,0,0,0.9)] mb-2">
                Founding Memberships
              </h1>

              <p className="text-xs sm:text-sm md:text-[15px] text-white/85 max-w-2xl mx-auto leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                ItsYouOnline gives people a place to establish their identity, build their Youniverse, and take ownership of their digital world. Founding Memberships recognize the people who choose to support and become part of that beginning.
              </p>
            </motion.section>

            {/* Existing Member Status Banner */}
            {hasExistingFoundingMembership && currentMembership && (
              <motion.section
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                data-testid="existing-founding-member-banner"
                className="w-full rounded-2xl border border-emerald-400/35 bg-[#061013]/88 backdrop-blur-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_14px_40px_rgba(0,0,0,0.65)]"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 border border-emerald-400/35 text-emerald-300">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-mono font-bold uppercase tracking-[0.18em] text-emerald-300">
                      Current Server-Verified Founding Membership
                    </p>
                    <p className="text-sm sm:text-base font-bold text-white mt-0.5">
                      {currentMembership.tierLabel}
                      {currentMembership.memberNumber
                        ? ` · Member #${String(currentMembership.memberNumber).padStart(3, "0")}`
                        : ""}
                      {currentMembership.status === "suspended" ? " (Suspended — Dispute Active)" : ""}
                    </p>
                    <p className="text-xs text-white/75 mt-1">
                      Duplicate purchases are disabled so you will not be charged again. Tier upgrades are not yet available.
                    </p>
                  </div>
                </div>
                <span className="self-start sm:self-center shrink-0 px-3 py-1 rounded-full bg-white/8 border border-white/15 text-[11px] font-mono uppercase tracking-wider text-white/80">
                  Upgrades Unavailable
                </span>
              </motion.section>
            )}

            {/* Global Checkout Error Banner */}
            <AnimatePresence>
              {checkoutError && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="w-full p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-100 text-xs sm:text-sm flex items-start gap-2.5 backdrop-blur-xl"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{checkoutError}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Three Founding Tier Cards */}
            <section
              aria-label="Founding Membership Tiers"
              className="w-full grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-stretch"
            >
              {FOUNDING_TIERS_DISPLAY.map((tier, index) => {
                const visual = TIER_VISUALS[tier.key];
                const TierIcon = visual.Icon;
                const isSelected = selectedTier === tier.key;
                const isCurrentTier =
                  hasExistingFoundingMembership && currentMembership?.tier === tier.key;
                const isPurchasingThis = loadingTier === tier.key;
                const isDisabled =
                  isLoadingMembership ||
                  loadingTier !== null ||
                  hasExistingFoundingMembership;

                return (
                  <motion.div
                    key={tier.key}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.05 * index }}
                    data-atom-container="true"
                    onClick={() => {
                      if (!hasExistingFoundingMembership) {
                        setSelectedTier(tier.key);
                      }
                    }}
                    data-testid={`tier-card-${tier.key}`}
                    data-selected={isSelected ? "true" : "false"}
                    className={`relative rounded-2xl bg-[#060811]/86 backdrop-blur-2xl border transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between cursor-pointer ${
                      isSelected ? visual.selectedBorderClass : visual.borderClass
                    }`}
                  >
                    {/* Top decorative glow */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none"
                    >
                      <div
                        className={`absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl ${visual.glowBgClass}`}
                      />
                    </div>

                    <div className="relative z-10">
                      {/* Header Row: Rank Badge + Selected/Current Indicator */}
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="inline-flex items-center gap-2">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-xl border ${visual.iconBgClass}`}
                          >
                            <TierIcon className="w-4 h-4" />
                          </span>
                          <span
                            className={`text-[10px] font-mono font-semibold uppercase tracking-[0.16em] px-2.5 py-0.5 rounded-full border ${visual.badgeBgClass} ${visual.badgeTextClass}`}
                          >
                            Level {tier.rankLevel}
                          </span>
                        </div>

                        {isCurrentTier ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider">
                            <Check className="w-3 h-3" />
                            Current Membership
                          </span>
                        ) : isSelected ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase tracking-wider ${visual.badgeBgClass} ${visual.badgeTextClass}`}
                          >
                            <Check className="w-3 h-3" />
                            Selected
                          </span>
                        ) : null}
                      </div>

                      {/* Tier Name & Tagline */}
                      <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                        {tier.name}
                      </h2>
                      <p className="text-xs text-white/70 mt-1 leading-relaxed min-h-[2.25rem]">
                        {tier.tagline}
                      </p>

                      {/* One-Time Price */}
                      <div className="my-4 py-3.5 border-y border-white/10">
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`text-4xl sm:text-[42px] font-black tracking-tight tabular-nums bg-linear-to-b ${visual.priceGradientClass} bg-clip-text text-transparent`}
                          >
                            {tier.priceDisplay}
                          </span>
                          <span className="text-xs font-mono font-semibold tracking-[0.14em] text-white/55 uppercase">
                            USD
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-white/75 mt-1">
                          {tier.billingLabel}
                        </p>
                      </div>

                      {/* Verified Benefits */}
                      <ul className="space-y-2.5 mb-6">
                        {tier.benefits.map((benefit, bIdx) => (
                          <li
                            key={bIdx}
                            className="flex items-start gap-2.5 text-xs sm:text-[13px] text-white/85 leading-relaxed"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                            <span>{benefit}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Action Area */}
                    <div className="relative z-10 pt-2">
                      <button
                        type="button"
                        disabled={isDisabled}
                        data-testid={`purchase-btn-${tier.key}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleInitiateCheckout(tier.key);
                        }}
                        className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl font-bold uppercase tracking-[0.05em] text-xs border transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${visual.ctaClass}`}
                      >
                        {isPurchasingThis ? (
                          <>
                            <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                            <span>Preparing Checkout...</span>
                          </>
                        ) : hasExistingFoundingMembership ? (
                          <span>
                            {isCurrentTier ? "Current Tier Active" : "Already a Founding Member"}
                          </span>
                        ) : (isAuthenticated || sessionToken) ? (
                          <>
                            <span>
                              Claim {tier.shortName} — {tier.priceDisplay}
                            </span>
                            <ArrowRight className="w-4 h-4 shrink-0" />
                          </>
                        ) : (
                          <>
                            <Lock className="w-4 h-4 shrink-0" />
                            <span>
                              Sign In to Claim — {tier.priceDisplay}
                            </span>
                          </>
                        )}
                      </button>

                      <p className="mt-2.5 text-[10px] font-mono text-white/50 text-center">
                        {tier.disclaimerNote}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </section>

            {/* Honest Disclosures */}
            <section className="w-full grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
              <div className="p-4 sm:p-5 rounded-xl bg-[#05070e]/84 border border-white/12 backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.75)]">
                <div className="w-8 h-px bg-amber-300/55 mb-2.5" />
                <h3 className="font-semibold text-white/95 tracking-wide mb-1.5">
                  Not An Investment
                </h3>
                <p className="text-white/80 leading-relaxed">
                  Each Founding tier is a one-time membership purchase for software and identity recognition. It conveys no equity, ownership interest, dividends, or financial return. Active privileges remain subject to published dispute and refund terms.
                </p>
              </div>
              <div className="p-4 sm:p-5 rounded-xl bg-[#05070e]/84 border border-white/12 backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.75)]">
                <div className="w-8 h-px bg-sky-300/55 mb-2.5" />
                <h3 className="font-semibold text-white/95 tracking-wide mb-1.5">
                  Server-Verified Checkout
                </h3>
                <p className="text-white/80 leading-relaxed">
                  Only verified, live capabilities are included. Each membership tier is durably recorded in your server-verified account entitlements and checkout status.
                </p>
              </div>
              <div className="p-4 sm:p-5 rounded-xl bg-[#05070e]/84 border border-white/12 backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.75)]">
                <div className="w-8 h-px bg-fuchsia-300/55 mb-2.5" />
                <h3 className="font-semibold text-white/95 tracking-wide mb-1.5">
                  Free Homeverse & Genesis 001
                </h3>
                <p className="text-white/80 leading-relaxed">
                  Your Free Homeverse / Citizen identity requires no purchase. Genesis 001 remains non-purchasable, non-transferable, and separate from paid Founding tiers.
                </p>
              </div>
            </section>

            {/* Closing Statement & Non-Member Return */}
            <footer className="w-full text-center pt-1 pb-2 space-y-2">
              <p className="text-xs sm:text-sm font-mono font-semibold tracking-[0.16em] uppercase text-white/85">
                Your identity. Your Youniverse. Your rules.
              </p>
              <p className="text-[11px] sm:text-xs text-white/60">
                Not ready?{" "}
                <button
                  type="button"
                  onClick={() => navigateTo("/")}
                  className="text-amber-200/90 hover:text-amber-100 underline underline-offset-4 transition-colors cursor-pointer"
                >
                  Continue building your Youniverse
                </button>
                . You can explore Founding Memberships at any time.
              </p>
            </footer>
          </div>
        </div>

        {/* Authentication Modal */}
        <OwnerLoginModal
          isOpen={isLoginModalOpen}
          onClose={() => setIsLoginModalOpen(false)}
          handle={handle || ""}
          onLoginSuccess={handleLoginSuccess}
        />
      </div>
    </PortalBackdrop>
  );
};

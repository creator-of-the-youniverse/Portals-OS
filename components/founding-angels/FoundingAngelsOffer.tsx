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
  FOUNDING_PROGRAM,
  FOUNDING_TIERS_DISPLAY,
  STANDARD_FREE_CLAIMS,
  type FoundingTierKey,
  getFoundingTierDisplay,
  isFoundingTierKey,
} from "../../lib/foundingTiersCatalog";

interface TierInventoryState {
  seatCap: number;
  seatsTaken: number;
  seatsRemaining: number;
  seatsAvailableNow: number;
  soldOut: boolean;
}

type InventoryState = Partial<Record<FoundingTierKey, TierInventoryState>>;

const MEMBERSHIP_TERMS: string[] = [
  "Founding Angel: $99, 700 places. Founding Archangel: $249, 200 places. Founding Cherubim: $999, 100 places. 1,000 places in total.",
  "One payment. No automatic renewal.",
  "Angel and Archangel include one year of core membership from the date of purchase. Afterwards membership is optional, at 50% off eligible future membership pricing for life. That future price has not been set.",
  "Cherubim includes lifetime core membership: access to the core membership for as long as ItsYouOnline operates it.",
  "Founding recognition and your founding number are permanent, whether or not you continue a membership.",
  "Optional services, add-ons, paid upgrades and third-party costs are not included.",
  "Youniverse name claims are subject to claim terms and availability. A claim does not automatically create a Youniverse.",
  "Places and designations are non-transferable. Upgrades are not currently offered.",
  "Homeverse remains free for everyone.",
  "Future undisclosed benefits are discretionary and subject to availability and official program announcements.",
  "Membership does not grant company equity, profit-sharing, financial returns, employment or administrative ownership.",
];

const RIGHT_HAND_AREAS = [
  "Youniverse mentorship and owner support",
  "Technical expertise and troubleshooting",
  "Creative and design assistance",
  "Community support and administration",
  "Constellation specialist groups",
  "Marketplace development and operations",
  "eCoverse development",
  "Commerce and affiliate initiatives",
  "Ecosystem operations and other designated projects",
];

const RIGHT_HAND_PRINCIPLES = [
  "Invitation only. It cannot be bought.",
  "All 1,000 founding members have equal eligibility for consideration.",
  "Your founding tier does not determine eligibility, and Cherubim does not guarantee selection.",
  "Skills, interests, contribution, trust, character and demonstrated ability matter.",
  "Opportunities depend on real ecosystem needs and available roles.",
  "Paid assignments, where offered, require a separate agreement.",
];

const FUTURE_CONCEPTS: Array<[string, string]> = [
  ["Constellations", "Specialist groups working together on areas of the ecosystem."],
  ["Youniverse mentorship", "Helping owners build and run their digital worlds."],
  ["Marketplace", "Buying, selling and trading Youniverses."],
  ["eCoverse", "Future experiences and participation."],
  ["Commerce and affiliate", "Ways for owners to take part in commercial relationships."],
  ["Summoned Angels", "Trusted specialists invited into a Youniverse under the owner's control."],
];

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
  const [inventory, setInventory] = useState<InventoryState>({});

  const fetchInventory = useCallback(async () => {
    try {
      const res = await fetch("/api/stripe/founding-inventory", { method: "GET" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.status === "ok" && data.tiers && typeof data.tiers === "object") {
        setInventory(data.tiers as InventoryState);
      }
    } catch {
      // Inventory is advisory in the UI; checkout re-verifies server-side.
    }
  }, []);

  useEffect(() => {
    void fetchInventory();
  }, [fetchInventory]);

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
      } else if (res.status === 409 && (data.status === "sold-out" || data.status === "all-held")) {
        setCheckoutError(data.message || "This founding tier is no longer available.");
        void fetchInventory();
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

  const renderTier = (tier: (typeof FOUNDING_TIERS_DISPLAY)[number], index: number) => {
                const visual = TIER_VISUALS[tier.key];
                const TierIcon = visual.Icon;
                const isSelected = selectedTier === tier.key;
                const isCurrentTier =
                  hasExistingFoundingMembership && currentMembership?.tier === tier.key;
                const isPurchasingThis = loadingTier === tier.key;
                const tierInventory = inventory[tier.key];
                const isSoldOut = Boolean(tierInventory?.soldOut);
                const isAllHeld = Boolean(
                  tierInventory && !tierInventory.soldOut && tierInventory.seatsAvailableNow <= 0
                );
                const isDisabled =
                  isLoadingMembership ||
                  loadingTier !== null ||
                  hasExistingFoundingMembership ||
                  isSoldOut;

                const purchaseButton = (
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
                        ) : isSoldOut ? (
                          <span>All {tier.seatCap} Places Claimed</span>
                        ) : (isAuthenticated || sessionToken) ? (
                          <>
                            <span>
                              Become {tier.shortName} — {tier.priceDisplay}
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
                );

                if (tier.key === "founding_cherubim") {
                  return (
                    <section
                      key={tier.key}
                      aria-labelledby="founding-circle-heading"
                      data-testid={`tier-card-${tier.key}`}
                      className="relative w-full mt-8 sm:mt-12 overflow-hidden rounded-[2rem] border border-fuchsia-300/30 bg-[radial-gradient(ellipse_at_top,#2a0f45_0%,#0d0620_55%,#05030c_100%)] px-6 py-9 sm:px-12 sm:py-12 shadow-[0_30px_90px_rgba(88,28,135,0.45)]"
                    >
                      <div aria-hidden="true" className="absolute -top-40 left-1/2 -translate-x-1/2 h-[30rem] w-[30rem] rounded-full border border-fuchsia-200/10" />
                      <div aria-hidden="true" className="absolute -top-56 left-1/2 -translate-x-1/2 h-[42rem] w-[42rem] rounded-full border border-fuchsia-200/5" />
                      <div className="relative text-center mb-8">
                        <p className="text-[11px] font-mono font-bold uppercase tracking-[0.3em] text-fuchsia-300 mb-3">The Founding Circle</p>
                        <h2 id="founding-circle-heading" className="font-serif text-3xl sm:text-5xl text-white">Cherubim</h2>
                        <p className="font-serif italic text-lg sm:text-xl text-fuchsia-100/90 mt-1">{tier.eyebrow}</p>
                        <p className="mt-4 text-sm font-mono uppercase tracking-[0.18em] text-white/70">
                          {tier.priceDisplay} USD · {tier.seatCap} places
                          {tierInventory ? ` · ${tierInventory.seatsRemaining} remaining` : ""}
                        </p>
                      </div>
                      <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
                        <div className="font-serif text-base sm:text-lg text-white/85 leading-relaxed space-y-4">
                          <p>{tier.tagline}</p>
                          <p className="font-sans text-xs text-white/55">Cherubim does not include platform administrator rights, employment, financial returns, equity or ownership of the company. Feedback is welcomed; no suggestion is guaranteed to be built.</p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-fuchsia-200 mb-3">{tier.inheritsFrom}</p>
                          {tier.benefitSections.map((section) => (
                            <div key={section.title} className="mb-5">
                              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-fuchsia-300 mb-2">{section.title}</p>
                              <ul className="space-y-2.5">
                                {section.items.map((benefit) => (
                                  <li key={benefit} className="flex items-start gap-2.5 text-sm text-white/90">
                                    <Crown className="w-4 h-4 shrink-0 mt-0.5 text-fuchsia-300" />
                                    <span>{benefit}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                          <p className="text-sm font-semibold italic text-white/80 mb-4">{tier.closingLine}</p>
                          {purchaseButton}
                          <p className="mt-2.5 text-[10px] font-mono text-white/50 text-center">{tier.disclaimerNote}</p>
                        </div>
                      </div>
                    </section>
                  );
                }

                return (
                  <motion.div
                    key={tier.key}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.05 * index }}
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
                      <p
                        className={`text-[10px] font-mono font-bold uppercase tracking-[0.18em] mb-1 ${visual.badgeTextClass}`}
                      >
                        {tier.eyebrow}
                      </p>
                      <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                        {tier.name}
                      </h2>
                      <p className="text-xs text-white/70 mt-1 leading-relaxed min-h-[2.25rem]">
                        {tier.tagline}
                      </p>

                      {/* Scarcity */}
                      <div
                        data-testid={`tier-inventory-${tier.key}`}
                        className="mt-3 flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-[0.12em]"
                      >
                        <span className="font-bold text-white/90">
                          Only {tier.seatCap.toLocaleString()} places
                        </span>
                        <span
                          className={
                            isSoldOut ? "text-rose-300 font-bold" : isAllHeld ? "text-amber-300" : "text-white/60"
                          }
                        >
                          {isSoldOut
                            ? "Sold out"
                            : tierInventory
                              ? `${tierInventory.seatsRemaining.toLocaleString()} remaining`
                              : ""}
                        </span>
                      </div>
                      {tierInventory && (
                        <div className="mt-1.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, (tierInventory.seatsTaken / Math.max(1, tierInventory.seatCap)) * 100)}%`,
                              backgroundColor: tier.accentHex,
                            }}
                          />
                        </div>
                      )}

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

                      {/* Benefits */}
                      {tier.inheritsFrom && (
                        <p className="text-[11px] font-semibold text-white/80 mb-2.5">{tier.inheritsFrom}</p>
                      )}
                      <div className="space-y-4 mb-5">
                        {tier.benefitSections.map((section, sIdx) => (
                          <div key={sIdx}>
                            {section.title && (
                              <p
                                className={`text-[10px] font-mono font-bold uppercase tracking-[0.16em] mb-2 ${visual.badgeTextClass}`}
                              >
                                {section.title}
                              </p>
                            )}
                            <ul className="space-y-2">
                              {section.items.map((benefit, bIdx) => (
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
                        ))}
                      </div>
                      <p className="text-xs font-semibold italic text-white/75 mb-5">{tier.closingLine}</p>
                    </div>

                    {/* Action Area */}
                    <div className="relative z-10 pt-2">
                      {purchaseButton}

                      <p className="mt-2.5 text-[10px] font-mono text-white/50 text-center">
                        {tier.disclaimerNote}
                      </p>
                    </div>
                  </motion.div>
                );
  };

  return (
    <PortalBackdrop>
      <div className="w-full h-full overflow-y-auto overflow-x-hidden overscroll-y-contain z-20 relative">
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
                  1,000 Founding Members · Three Exclusive Tiers · One Extraordinary Beginning
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-[-0.02em] uppercase bg-linear-to-b from-white via-white to-amber-100/85 bg-clip-text text-transparent drop-shadow-[0_4px_24px_rgba(0,0,0,0.9)] mb-2">
                Become a Founding Angel of the Youniverse
              </h1>

              <p className="text-sm sm:text-base font-semibold text-amber-100/90 mb-2 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                Before there was a Youniverse, there were the ones who believed.
              </p>

              <p className="text-xs sm:text-sm md:text-[15px] text-white/85 max-w-2xl mx-auto leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                The internet gave us places to visit, platforms to use, and accounts to maintain. The Youniverse is a place of your own — built around your identity, under your control, where you establish the rules and become the CEO of your own digital existence. We&apos;re opening the doors to an exclusive founding generation of just {FOUNDING_PROGRAM.totalSeats.toLocaleString()} members.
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

            {/* Section One: The Founding Invitation */}
            <section aria-label="The Founding Invitation" className="w-full">
              <div className="text-center mb-4">
                <h2 className="text-xl sm:text-2xl font-black uppercase text-white">The Founding Invitation</h2>
                <p className="text-xs sm:text-sm text-white/70 mt-1">Join as an Angel or Archangel, or step into the Founding Circle below. Every tier is a single payment.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-stretch">
                {FOUNDING_TIERS_DISPLAY.filter((tier) => tier.key !== "founding_cherubim").map(renderTier)}
              </div>
            </section>

            {/* Section Two: The Founding Circle */}
            {FOUNDING_TIERS_DISPLAY.filter((tier) => tier.key === "founding_cherubim").map(renderTier)}

            {/* Right Hand Angel: earned, never sold */}
            <section aria-labelledby="right-hand-heading" className="w-full mt-8 rounded-3xl border border-emerald-300/30 bg-[#04120f]/90 p-6 sm:p-9">
              <div className="text-center max-w-2xl mx-auto mb-6">
                <h2 id="right-hand-heading" className="text-2xl sm:text-3xl font-black uppercase tracking-[0.08em] text-emerald-200">Right Hand Angel</h2>
                <p className="text-sm sm:text-base text-white mt-2">A place earned through trust, talent, and contribution.</p>
                <p className="text-xs sm:text-sm text-white/70 mt-3 leading-relaxed">Right Hand Angels are selected by invitation, based on demonstrated ability, interests, participation, reliability, character, initiative and contribution to the ecosystem.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs sm:text-sm text-white/80">
                <div>
                  <h3 className="font-bold text-white mb-2">Where you may contribute</h3>
                  <ul className="space-y-1.5 list-disc pl-4">{RIGHT_HAND_AREAS.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
                <div>
                  <h3 className="font-bold text-white mb-2">How selection works</h3>
                  <ul className="space-y-1.5 list-disc pl-4">{RIGHT_HAND_PRINCIPLES.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              </div>
              <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <h3 className="text-sm font-bold text-white mb-1">The Summoned Angel <span className="text-[10px] font-mono uppercase text-amber-300">· Not yet available</span></h3>
                <p className="text-xs text-white/70 leading-relaxed">One day, a Youniverse owner with a need may discover or request a trusted specialist and invite a Right Hand Angel into their Youniverse. Access would be explicitly authorised, limited to the invitation, recorded and revocable. The owner keeps control. An invited Angel never becomes the owner, the owner's ONE identity, or ATOM.</p>
              </div>
              <p className="mt-6 text-center text-sm sm:text-base font-bold text-emerald-100">The founding tier is purchased. The Right Hand Angel distinction is earned.</p>
            </section>

            {/* Future direction: clearly not current benefits */}
            <section aria-labelledby="heading-future" className="w-full rounded-2xl border border-white/12 bg-[#060811]/86 p-5 sm:p-7">
              <h2 id="heading-future" className="text-lg sm:text-xl font-black text-white">Where the Youniverse is heading</h2>
              <p className="text-[11px] font-mono uppercase tracking-wider text-amber-300 mt-1 mb-4">In development or envisioned · not available today · not part of your purchase</p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs sm:text-sm">
                {FUTURE_CONCEPTS.map(([term, text]) => (
                  <div key={term}>
                    <dt className="font-bold text-white">{term}</dt>
                    <dd className="text-white/70 mt-0.5">{text}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {/* Your Youniverse. Your Rules. — Claims Matrix */}
            <section
              aria-labelledby="youniverse-claims-heading"
              className="w-full rounded-2xl border border-white/12 bg-[#060811]/86 backdrop-blur-2xl p-5 sm:p-7 shadow-[0_14px_40px_rgba(0,0,0,0.65)]"
            >
              <div className="max-w-2xl mb-5">
                <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-amber-300 mb-1">
                  Your Youniverse. Your Rules.
                </p>
                <h3
                  id="youniverse-claims-heading"
                  className="text-xl sm:text-2xl font-black text-white tracking-tight mb-2"
                >
                  More room to build your own Youniverses
                </h3>
                <p className="text-xs sm:text-sm text-white/75 leading-relaxed">
                  Every eligible person can claim {STANDARD_FREE_CLAIMS} free Youniverse. Founding totals below include that one. Homeverse remains free for everyone — no founding membership is required to participate in Homeverse.
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-white/[0.04] border-b border-white/10 text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.14em] text-white/60">
                      <th className="py-3 px-4">Founding tier</th>
                      <th className="py-3 px-4 text-right">Additional claims</th>
                      <th className="py-3 px-4 text-right">Total potential claims</th>
                      <th className="py-3 px-4 text-right">Places</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {FOUNDING_TIERS_DISPLAY.map((tier) => (
                      <tr key={tier.key} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4 font-semibold text-white flex items-center gap-2">
                          <span
                            className="inline-block h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: tier.accentHex }}
                          />
                          <span>{tier.shortName}</span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white/80">
                          {tier.bonusClaims}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-white">
                          {tier.totalClaims}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white/65">
                          {tier.seatCap.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* The Founding Wall & The Undisclosed Benefits */}
            <section className="w-full grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              <div className="rounded-2xl border border-white/12 bg-[#060811]/86 backdrop-blur-2xl p-5 sm:p-6 shadow-[0_12px_32px_rgba(0,0,0,0.7)] flex flex-col justify-between">
                <div>
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-amber-300 mb-1">
                    The Founding Wall
                  </p>
                  <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mb-2">
                    A permanent place in history
                  </h3>
                  <p className="text-xs sm:text-sm text-white/75 leading-relaxed mb-3">
                    Every founding member deserves a place in history. The Youniverse Founding Wall will recognize the original {FOUNDING_PROGRAM.totalSeats.toLocaleString()} members who helped establish the first generation. Your founding designation and historical recognition will remain associated with your original membership.
                  </p>
                </div>
                <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-white/60 pt-3 border-t border-white/10">
                  700 Angels · 200 Archangels · 100 Cherubim · One founding generation
                </p>
              </div>

              <div className="rounded-2xl border border-fuchsia-300/20 bg-[#070712]/88 backdrop-blur-2xl p-5 sm:p-6 shadow-[0_12px_32px_rgba(0,0,0,0.7)] flex flex-col justify-between">
                <div>
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-fuchsia-300 mb-1">
                    The Undisclosed Benefits
                  </p>
                  <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mb-2">
                    Creator of the Youniverse works in mysterious ways.
                  </h3>
                  <p className="text-xs sm:text-sm text-white/75 leading-relaxed mb-3">
                    Not everything about the Youniverse has been revealed. Not every experience has been imagined. Not every opportunity has been created. Not every privilege has been introduced. Throughout the natural progression of the build, additional founding-generation benefits, surprises, privileges, and experiences may be introduced. Some will be announced. Others may arrive when you least expect them.
                  </p>
                </div>
                <p className="text-xs font-semibold text-fuchsia-200/90 pt-3 border-t border-white/10">
                  In faith, you will be rewarded.
                </p>
              </div>
            </section>

            {/* Important Membership Information */}
            <section
              aria-labelledby="membership-terms-heading"
              className="w-full rounded-2xl border border-white/12 bg-[#05070e]/86 backdrop-blur-xl p-5 sm:p-6 shadow-[0_12px_32px_rgba(0,0,0,0.75)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-sky-300 mb-1">
                    Important Membership Information
                  </p>
                  <h3
                    id="membership-terms-heading"
                    className="text-base sm:text-lg font-bold text-white tracking-tight"
                  >
                    Terms &amp; Program Disclosures
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/12 text-[10px] font-mono uppercase tracking-wider text-white/70">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Server-Verified Checkout
                </span>
              </div>

              <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs text-white/75 leading-relaxed mb-5">
                {MEMBERSHIP_TERMS.map((term, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 rounded-full bg-white/45 shrink-0" />
                    <span>{term}</span>
                  </li>
                ))}
              </ul>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-4 border-t border-white/10 text-xs">
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/8">
                  <h4 className="font-semibold text-white/90 tracking-wide mb-1">
                    Not An Investment
                  </h4>
                  <p className="text-white/65 leading-relaxed">
                    Each Founding tier is a single payment. It conveys no equity, ownership interest, dividends, or financial return. Active privileges remain subject to published dispute and refund terms.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/8">
                  <h4 className="font-semibold text-white/90 tracking-wide mb-1">
                    Free Homeverse &amp; Genesis 001
                  </h4>
                  <p className="text-white/65 leading-relaxed">
                    Your Free Homeverse / Citizen identity requires no purchase. Genesis 001 remains non-purchasable, non-transferable, and separate from paid Founding tiers.
                  </p>
                </div>
                <div id="refund-policy" className="md:col-span-2 p-3.5 rounded-xl bg-white/[0.03] border border-white/8">
                  <h4 className="font-semibold text-white/90 tracking-wide mb-1">
                    Refund Policy
                  </h4>
                  <p className="text-white/65 leading-relaxed">
                    You may request a full refund within 14 days of purchase by emailing{" "}
                    <a href="mailto:accounts@itsyouonline.com?subject=Founding%20refund%20request" className="underline text-white/85">accounts@itsyouonline.com</a>{" "}
                    from your account email. A refund ends the Founding membership and its benefits, including any unused name claims, and its founding number is not reissued. After 14 days, payments are non-refundable except where the law requires otherwise. Nothing here limits your legal rights.
                  </p>
                </div>
              </div>
            </section>

            {/* Closing Manifesto & Non-Member Return */}
            <footer className="w-full text-center pt-2 pb-4 space-y-3">
              <p className="text-[10px] font-mono font-bold tracking-[0.2em] uppercase text-amber-300/90">
                The Beginning Belongs to Those Who Believe
              </p>
              <p className="text-lg sm:text-2xl font-black tracking-tight uppercase text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]">
                BE THE CEO OF YOUR YOUNIVERSE.
              </p>
              <p className="text-[11px] sm:text-xs font-mono uppercase tracking-[0.14em] text-white/75">
                700 Founding Angels · 200 Founding Archangels · 100 Founding Cherubim · 1,000 founding members
              </p>
              <p className="text-xs italic text-white/55">
                Creator of the Youniverse works in mysterious ways.
              </p>
              <p className="text-[11px] sm:text-xs text-white/60 pt-1">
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

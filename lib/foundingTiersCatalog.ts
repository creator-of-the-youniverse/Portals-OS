/**
 * lib/foundingTiersCatalog.ts
 *
 * Browser-safe display catalog + commercial terms for the three paid Founding
 * membership tiers above the Free Homeverse / Citizen experience.
 *
 * COMMERCIAL TERMS (mirrored by Migration 021):
 *   Angel      $99 once  · 1 year core membership · 700 places · 1 claim total
 *   Archangel  $249 once · 1 year core membership · 200 places · 3 claims total
 *   Cherubim   $999 once · lifetime core membership · 100 places · 10 claims total
 *   Program total: 1,000. No automatic renewals. Non-transferable.
 *   Totals include the one standard free Youniverse claim.
 *
 * SECURITY BOUNDARY:
 *  - Contains ONLY public display metadata and public commercial terms.
 *  - Never imports Stripe SDK or process.env.
 *  - Never stores or exposes Stripe Product IDs, Price IDs, or secret keys.
 */

export const FOUNDING_TIER_KEYS = [
  "founding_angel",
  "founding_archangel",
  "founding_cherubim",
] as const;

export type FoundingTierKey = (typeof FOUNDING_TIER_KEYS)[number];

/** Every eligible person receives exactly one standard free Youniverse claim. */
export const STANDARD_FREE_CLAIMS = 1;

/** Founding program-wide commercial invariants. */
export const FOUNDING_PROGRAM = {
  totalSeats: 1000,
  renewals: false,
  transferable: false,
  homeverseFreeForEveryone: true,
  historicalRecognitionPermanent: true,
} as const;

export interface FoundingBenefitSection {
  title: string | null;
  items: string[];
}

export interface FoundingTierDisplay {
  key: FoundingTierKey;
  name: string;
  shortName: string;
  rankLevel: 1 | 2 | 3;
  priceDollars: number;
  priceCents: number;
  priceDisplay: string;
  billingLabel: string;
  /** Hard inventory cap for this tier. */
  seatCap: number;
  /** Youniverse claims granted beyond the standard free claim. */
  bonusClaims: number;
  /** STANDARD_FREE_CLAIMS + bonusClaims. */
  totalClaims: number;
  accentHex: string;
  eyebrow: string;
  tagline: string;
  inheritsFrom: string | null;
  benefitSections: FoundingBenefitSection[];
  /** Flattened benefit list (all sections). */
  benefits: string[];
  closingLine: string;
  disclaimerNote: string;
}

function defineTier(
  tier: Omit<FoundingTierDisplay, "benefits" | "totalClaims" | "priceCents">
): FoundingTierDisplay {
  return {
    ...tier,
    priceCents: tier.priceDollars * 100,
    totalClaims: STANDARD_FREE_CLAIMS + tier.bonusClaims,
    benefits: tier.benefitSections.flatMap((s) => s.items),
  };
}

export const FOUNDING_TIERS_DISPLAY: readonly FoundingTierDisplay[] = [
  defineTier({
    key: "founding_angel",
    name: "Founding Angel",
    shortName: "Angel",
    rankLevel: 1,
    priceDollars: 99,
    priceDisplay: "$99",
    billingLabel: "One-time payment · 1 year of membership included",
    seatCap: 700,
    bonusClaims: 0,
    accentHex: "#fbbf24",
    eyebrow: "The First Believers",
    tagline:
      "Every movement begins with people willing to believe before the rest of the world catches on.",
    inheritsFrom: null,
    benefitSections: [
      {
        title: null,
        items: [
          "Lifetime Founding Angel designation",
          "Unique founding identification number",
          "Permanent recognition on the Youniverse Founding Wall",
          "One year of core membership included",
          "50% off eligible future membership pricing, for life",
          "Exclusive Founding Angel digital badge",
          "Elevated Angel status in the official Youniverse Discord",
          "Access to the private Angels community channel",
          "One standard free Youniverse claim",
          "Homeverse access at no charge",
          "Access to designated founding-generation announcements",
          "Invitations to selected community experiences and product discussions",
          "Additional privileges, surprises, and opportunities as the ecosystem develops",
        ],
      },
    ],
    closingLine: "You believed at the beginning. Your place in the founding history is permanent.",
    disclaimerNote: "One-time payment. No equity, no recurring billing, non-transferable.",
  }),
  defineTier({
    key: "founding_archangel",
    name: "Founding Archangel",
    shortName: "Archangel",
    rankLevel: 2,
    priceDollars: 249,
    priceDisplay: "$249",
    billingLabel: "One-time payment · 1 year of membership included",
    seatCap: 200,
    bonusClaims: 2,
    accentHex: "#60a5fa",
    eyebrow: "The Elevated Circle",
    tagline:
      "Some people believe in a vision. Others want to get closer to the work of bringing it to life.",
    inheritsFrom: "Everything included in Founding Angel, plus:",
    benefitSections: [
      {
        title: null,
        items: [
          "Distinguished Founding Archangel designation",
          "Exclusive Archangel digital badge and visual identity",
          "Elevated recognition on the Founding Wall",
          "One year of core membership included",
          "50% off eligible future membership pricing, for life",
          "Higher-tier Archangel Discord status",
          "Access to the private Archangel community channel",
          "Three Youniverse claims in total, including the standard free claim",
          "Early access to designated new features and releases",
          "Invitations to selected product demonstrations and previews",
          "Opportunities to participate in selected development discussions",
          "Priority consideration for selected feedback and community initiatives",
          "Additional Archangel privileges, surprises, and experiences as the ecosystem develops",
        ],
      },
    ],
    closingLine: "More access. More creation. A greater place in the founding generation.",
    disclaimerNote: "One-time payment. No equity, no recurring billing, non-transferable.",
  }),
  defineTier({
    key: "founding_cherubim",
    name: "Founding Cherubim",
    shortName: "Cherubim",
    rankLevel: 3,
    priceDollars: 999,
    priceDisplay: "$999",
    billingLabel: "One-time payment · Lifetime core membership",
    seatCap: 100,
    bonusClaims: 9,
    accentHex: "#e879f9",
    eyebrow: "The Inner Circle · Highest Founding Designation",
    tagline:
      "There are believers. There are builders. And then there are those who choose to become part of something at its deepest level.",
    inheritsFrom: "Everything included in Founding Angel and Archangel, plus:",
    benefitSections: [
      {
        title: "The Inner Circle",
        items: [
          "Permanent Founding Cherubim designation",
          "Lifetime core membership",
          "Exclusive Cherubim digital insignia",
          "Highest-tier recognition on the Founding Wall",
          "Elevated Cherubim Discord status",
          "Access to the private Cherubim community channel",
          "Ten Youniverse claims in total, including the standard free claim",
          "Exclusive access to the Creator Circle",
          "Invitations to private Creator Circle discussions and experiences",
          "Opportunities for direct conversations with the Creator of the Youniverse",
        ],
      },
      {
        title: "The Architects",
        items: [
          "First access opportunities to selected new products and features",
          "Invitations to selected private beta programs",
          "Deeper participation in selected ecosystem development discussions",
          "Opportunities to submit ideas and proposals through designated channels",
          "Priority consideration for selected feedback and development initiatives",
          "Early insight into selected future ecosystem developments",
        ],
      },
      {
        title: "The Royal Experience",
        items: [
          "Personalized white-glove onboarding",
          "Exclusive Cherubim recognition and digital memorabilia as released",
          "Invitations to special founding events and experiences",
          "Personalized recognition at selected Youniverse milestones",
          "Additional exclusive privileges and surprises as the ecosystem expands",
        ],
      },
    ],
    closingLine: "One payment. Lifetime membership. The highest founding designation.",
    disclaimerNote: "One-time payment. No equity, no recurring billing, non-transferable.",
  }),
] as const;

const DISPLAY_BY_KEY: Record<FoundingTierKey, FoundingTierDisplay> = {
  founding_angel: FOUNDING_TIERS_DISPLAY[0],
  founding_archangel: FOUNDING_TIERS_DISPLAY[1],
  founding_cherubim: FOUNDING_TIERS_DISPLAY[2],
};

/** Canonical per-tier inventory caps (must equal Migration 020 seat caps). */
export const FOUNDING_TIER_SEAT_CAPS: Readonly<Record<FoundingTierKey, number>> = {
  founding_angel: 700,
  founding_archangel: 200,
  founding_cherubim: 100,
};

/** Canonical bonus claims beyond the standard free claim. */
export const FOUNDING_TIER_BONUS_CLAIMS: Readonly<Record<FoundingTierKey, number>> = {
  founding_angel: 0,
  founding_archangel: 2,
  founding_cherubim: 9,
};

/**
 * Buyers under the earlier terms keep the claims they bought. Their orders are
 * recognisable by the amount paid (new amounts are 9900 / 24900 / 99900).
 */
const EARLIER_TERMS_BONUS_CLAIMS: Readonly<Record<number, number>> = {
  25000: 3,
  50000: 10,
};

export function isFoundingTierKey(value: unknown): value is FoundingTierKey {
  return (
    typeof value === "string" &&
    (value === "founding_angel" ||
      value === "founding_archangel" ||
      value === "founding_cherubim")
  );
}

export function getFoundingTierDisplay(tier: FoundingTierKey): FoundingTierDisplay {
  return DISPLAY_BY_KEY[tier];
}

/**
 * Total Youniverse claims an identity may hold:
 * 1 standard free claim + bonus claims for an ACTIVE founding membership.
 */
export function resolveYouniverseClaimAllowance(
  activeTier: FoundingTierKey | null | undefined,
  paidAmountCents?: number | null
): number {
  if (!activeTier || !isFoundingTierKey(activeTier)) return STANDARD_FREE_CLAIMS;
  const earlier = paidAmountCents != null ? EARLIER_TERMS_BONUS_CLAIMS[paidAmountCents] : undefined;
  return STANDARD_FREE_CLAIMS + (earlier ?? FOUNDING_TIER_BONUS_CLAIMS[activeTier]);
}

/**
 * Resolves the canonical URL for Founding Membership screens.
 * When accessed from a tenant subdomain (e.g. handle.itsyouonline.com),
 * routes back to apex https://itsyouonline.com/founding-angels so Stripe
 * origin checks and shared .itsyouonline.com session cookies align cleanly.
 */
export function resolveFoundingMembershipsUrl(path: string = "/founding-angels"): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (typeof window === "undefined") {
    return `https://itsyouonline.com${cleanPath}`;
  }
  const host = window.location.hostname.toLowerCase();
  const isApexOrLocal =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "itsyouonline.com" ||
    host === "www.itsyouonline.com" ||
    host.endsWith(".vercel.app");
  if (isApexOrLocal) {
    return cleanPath;
  }
  return `https://itsyouonline.com${cleanPath}`;
}

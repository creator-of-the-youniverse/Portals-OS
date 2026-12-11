/**
 * lib/foundingTiersCatalog.ts
 *
 * Browser-safe display catalog for the three paid Founding membership tiers
 * above the Free Homeverse / Citizen experience.
 *
 * SECURITY BOUNDARY:
 *  - Contains ONLY public display metadata (names, prices, colors, verified benefits).
 *  - Never imports Stripe SDK or process.env.
 *  - Never stores or exposes Stripe Product IDs, Price IDs, or secret keys.
 */

export const FOUNDING_TIER_KEYS = [
  "founding_angel",
  "founding_archangel",
  "founding_cherubim",
] as const;

export type FoundingTierKey = (typeof FOUNDING_TIER_KEYS)[number];

export interface FoundingTierDisplay {
  key: FoundingTierKey;
  name: string;
  shortName: string;
  rankLevel: 1 | 2 | 3;
  priceDollars: number;
  priceDisplay: string;
  billingLabel: string;
  accentHex: string;
  tagline: string;
  benefits: string[];
  disclaimerNote: string;
}

export const FOUNDING_TIERS_DISPLAY: readonly FoundingTierDisplay[] = [
  {
    key: "founding_angel",
    name: "Founding Angel",
    shortName: "Angel",
    rankLevel: 1,
    priceDollars: 100,
    priceDisplay: "$100",
    billingLabel: "One-time purchase · No subscriptions or monthly fees",
    accentHex: "#fbbf24",
    tagline: "Establish your place among the Founding Members of ItsYouOnline.",
    benefits: [
      "Permanent Founding Angel designation associated with your verified account",
      "Unique sequential Founding member number recorded in the membership registry",
      "Verified membership status reflected in Account Settings and checkout confirmation",
      "Claimed personal Youniverse handle and working Portals OS access",
    ],
    disclaimerNote: "One-time membership purchase. No equity or recurring billing.",
  },
  {
    key: "founding_archangel",
    name: "Founding Archangel",
    shortName: "Archangel",
    rankLevel: 2,
    priceDollars: 250,
    priceDisplay: "$250",
    billingLabel: "One-time purchase · No subscriptions or monthly fees",
    accentHex: "#60a5fa",
    tagline: "The second founding membership level in ItsYouOnline.",
    benefits: [
      "Everything in Founding Angel",
      "Founding Archangel designation (Level 2) recorded in your verified account entitlements",
      "Distinct Archangel tier status displayed in Account Settings and checkout confirmation",
    ],
    disclaimerNote: "One-time membership purchase. Upgrades from existing tiers are not yet enabled.",
  },
  {
    key: "founding_cherubim",
    name: "Founding Cherubim",
    shortName: "Cherubim",
    rankLevel: 3,
    priceDollars: 500,
    priceDisplay: "$500",
    billingLabel: "One-time purchase · No subscriptions or monthly fees",
    accentHex: "#e879f9",
    tagline: "Choose the highest founding membership level currently offered.",
    benefits: [
      "Everything in Founding Archangel",
      "Founding Cherubim designation (Level 3) recorded in your verified account entitlements",
      "Distinct Cherubim tier status displayed in Account Settings and checkout confirmation",
    ],
    disclaimerNote: "One-time membership purchase. Subject to published dispute and refund terms.",
  },
] as const;

const DISPLAY_BY_KEY: Record<FoundingTierKey, FoundingTierDisplay> = {
  founding_angel: FOUNDING_TIERS_DISPLAY[0],
  founding_archangel: FOUNDING_TIERS_DISPLAY[1],
  founding_cherubim: FOUNDING_TIERS_DISPLAY[2],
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

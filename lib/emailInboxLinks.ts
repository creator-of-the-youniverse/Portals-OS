/**
 * lib/emailInboxLinks.ts
 *
 * Pure, dependency-free email provider inbox resolver & Youniverse redirect helpers.
 * Never returns `mailto:` URIs (which open a desktop compose window instead of
 * the user's webmail inbox).
 *
 * Erasable TypeScript only (direct Node ESM test execution + Vite bundle).
 */

export interface EmailInboxLink {
  providerId: string;
  providerName: string;
  label: string;
  url: string;
}

export interface ResolvedEmailInbox extends EmailInboxLink {
  email: string;
  isCustomDomain: boolean;
  alternateLinks: EmailInboxLink[];
}

const VERIFICATION_EMAIL_SEARCH = "Verify your Youniverse handle";

/**
 * Resolves a user's signup email address into a direct webmail inbox URL
 * pre-targeted to their exact account (e.g. Gmail `authuser=<email>`) and
 * pre-filtered to the verification email when the provider supports it.
 */
export function resolveEmailInbox(rawEmail: string): ResolvedEmailInbox {
  const email = String(rawEmail ?? "").trim();
  const atIndex = email.lastIndexOf("@");
  const domain = atIndex >= 0 ? email.slice(atIndex + 1).toLowerCase() : "";

  if (!email || !domain) {
    return {
      email,
      providerId: "gmail",
      providerName: "Gmail",
      label: "Open Gmail",
      url: "https://mail.google.com",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  const encodedEmail = encodeURIComponent(email);
  const encodedSearch = encodeURIComponent(VERIFICATION_EMAIL_SEARCH);

  if (domain === "gmail.com" || domain === "googlemail.com") {
    return {
      email,
      providerId: "gmail",
      providerName: "Gmail",
      label: "Open Gmail",
      url: `https://mail.google.com/mail/u/?authuser=${encodedEmail}#search/${encodedSearch}`,
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (
    domain === "outlook.com" ||
    domain === "hotmail.com" ||
    domain === "live.com" ||
    domain === "msn.com" ||
    /^(outlook|hotmail|live)\.[a-z.]+$/.test(domain)
  ) {
    return {
      email,
      providerId: "outlook",
      providerName: "Outlook",
      label: "Open Outlook",
      url: `https://outlook.live.com/mail/0/?login_hint=${encodedEmail}`,
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (
    domain === "yahoo.com" ||
    domain === "ymail.com" ||
    domain === "rocketmail.com" ||
    /^yahoo\.[a-z.]+$/.test(domain)
  ) {
    return {
      email,
      providerId: "yahoo",
      providerName: "Yahoo Mail",
      label: "Open Yahoo Mail",
      url: "https://mail.yahoo.com/d/search/keyword=Verify%2520your%2520Youniverse",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (domain === "icloud.com" || domain === "me.com" || domain === "mac.com") {
    return {
      email,
      providerId: "icloud",
      providerName: "iCloud Mail",
      label: "Open iCloud Mail",
      url: "https://www.icloud.com/mail",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (
    domain === "proton.me" ||
    domain === "protonmail.com" ||
    domain === "protonmail.ch" ||
    domain === "pm.me"
  ) {
    return {
      email,
      providerId: "proton",
      providerName: "Proton Mail",
      label: "Open Proton Mail",
      url: "https://mail.proton.me/u/0/inbox",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (
    domain === "fastmail.com" ||
    domain === "fastmail.fm" ||
    domain === "fastmail.org"
  ) {
    return {
      email,
      providerId: "fastmail",
      providerName: "Fastmail",
      label: "Open Fastmail",
      url: "https://app.fastmail.com/mail/search:Verify+your+Youniverse",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (domain === "aol.com" || domain === "aim.com") {
    return {
      email,
      providerId: "aol",
      providerName: "AOL Mail",
      label: "Open AOL Mail",
      url: "https://mail.aol.com",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  if (domain === "zoho.com" || domain === "zohomail.com") {
    return {
      email,
      providerId: "zoho",
      providerName: "Zoho Mail",
      label: "Open Zoho Mail",
      url: "https://mail.zoho.com",
      isCustomDomain: false,
      alternateLinks: [],
    };
  }

  // Custom / Google Workspace / Microsoft 365 domains: default to Gmail Workspace
  // (exact authuser login) with a quick Outlook 365 alternate link.
  return {
    email,
    providerId: "custom",
    providerName: "Gmail / Workspace",
    label: "Open in Gmail",
    url: `https://mail.google.com/mail/u/?authuser=${encodedEmail}#search/${encodedSearch}`,
    isCustomDomain: true,
    alternateLinks: [
      {
        providerId: "outlook_365",
        providerName: "Outlook 365",
        label: "Outlook",
        url: `https://outlook.office.com/mail/?login_hint=${encodedEmail}`,
      },
    ],
  };
}

/**
 * Computes the destination URL for entering an owner's Youniverse across
 * local dev, Vercel previews, and production subdomains.
 */
export function buildYouniverseDestinationUrl(
  handle: string,
  currentHost: string
): string {
  const cleanHandle = String(handle ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "");
  const host = String(currentHost ?? "").toLowerCase();

  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.includes("vercel.app")
  ) {
    return `/?@=${encodeURIComponent(cleanHandle)}`;
  }

  return `https://${cleanHandle}.itsyouonline.com`;
}

import React, { lazy, Suspense, useEffect, useRef, useCallback, useState } from "react";
import "./index.css";
import { useKernel } from "./store/kernel";
import Desktop from "./components/Desktop";
import Window from "./components/Window";
import PublicYouniverse from "./components/PublicYouniverse";
import ClaimYouniverse from "./components/ClaimYouniverse";
import { useYouniverse } from "./components/YouniverseProvider";
import Sidebar from "./components/Sidebar";
import VoiceAssistant from "./components/VoiceAssistant";
import VoiceAssistantOverlay from "./components/VoiceAssistantOverlay";
import { CheckoutHandler } from "./components/CheckoutHandler";

import ErrorBoundary from "./components/ErrorBoundary";
import { getAllApps } from "./apps.config";
import {
  usePerformanceMonitor,
  performanceMonitor,
  PerformanceMetrics,
} from "./lib/performanceUtils";
import { playRandomWelcomeMessage } from "./lib/audioUtils";

import { motion, AnimatePresence } from "framer-motion";
import { Analytics } from "@vercel/analytics/react";
import { PwaInstallPrompt } from "./components/PwaInstallPrompt";
import YouuniverseRadioBar from "./components/YouuniverseRadioBar";
import { FlowingLight } from "./components/FlowingLight";
import { AtomAccessibilityControls } from "./components/AtomAccessibilityControls";
import { loadAtomPreferences } from "./lib/atomPreferences";

// First-Touch Onboarding System
import AtLineGateway from "./components/gateway/AtLineGateway";
import AtomOnboardingTour from "./components/gateway/AtomOnboardingTour";
import VerificationBanner from "./components/onboarding/VerificationBanner";
import { PortalBackdrop } from "./components/PortalBackdrop";
import { claimHandle } from "./services/identityService";
import { OwnerLoginModal } from "./components/gateway/OwnerLoginModal";
import ArrivalCeremony from "./components/ArrivalCeremony";
import {
  FoundingAngelsOffer,
  FoundingAngelsSuccess,
  FoundingAngelsCancel,
} from "./components/founding-angels";
import { resolveFoundingMembershipsUrl } from "./lib/foundingTiersCatalog";
import {
  createGatewayDesktopGestureTracker,
  createGatewayMobileGestureCoordinator,
} from "./lib/gatewaySignInGesture";
import { ensureBigBangStorageEpoch } from "./lib/storageEpoch";
import { GenesisBadge, GenesisCeremonyModal, GenesisRegistryModal, GenesisRegistryPage } from "./components/genesis";
import {
  buildAllowedPortalMessageOrigins,
  isTrustedAgentIframeSrc,
  validatePortalWindowMessage,
} from "./lib/windowMessageSecurity";
import { buildYouniverseDestinationUrl } from "./lib/emailInboxLinks";
import { YouniverseStarfield } from "./components/landing/YouniverseStarfield";
import {
  buildPublicYouniverseUrl,
  createDesktopSignInChordDetector,
  ATOM_POST_SIGNIN_MESSAGE,
} from "./lib/starfieldPhysics";
import { showSpeechBubble } from "./components/speechBubbleUtils";
import type {
  PublicStarDTO,
  ConstellationCollectionRecord,
  ConstellationRecord,
  StarOverrideRecord,
} from "./lib/starfieldConstellations";
import { computePortalLayout, type PortalLayoutMetrics } from "./lib/portalGeometry";

const ClubYouniverseApp = lazy(() => import("./apps/ClubYouniverse"));

const App: React.FC = () => {
  const windows = useKernel((state) => state.windows);
  const { identity } = useYouniverse();
  const isYouniverseRoute = identity?.kind === "identity";
  const projectFolders = useKernel((state) => state.projectFolders);
  const weavedWidgets = useKernel((state) => state.weavedWidgets);

  const isClaimRoute = identity?.kind === "claim";
  const serverEntitlements = useKernel((state) => state.serverEntitlements);
  const hydrateServerEntitlements = useKernel((state) => state.hydrateServerEntitlements);
  const markGenesisCeremonySeen = useKernel((state) => state.markGenesisCeremonySeen);
  const isGenesisReplayOpen = useKernel((state) => state.isGenesisReplayOpen);
  const setGenesisReplayOpen = useKernel((state) => state.setGenesisReplayOpen);
  const isGenesisRegistryOpen = useKernel((state) => state.isGenesisRegistryOpen);
  const setGenesisRegistryOpen = useKernel((state) => state.setGenesisRegistryOpen);

  // Subdomain Portals OS active state.
  // Determined by a server-verified ownership check — NOT a client-side flag.
  const [subdomainOsActive, setSubdomainOsActive] = useState<boolean>(false);
  const [ownerGateChecked, setOwnerGateChecked] = useState<boolean>(false);
  const [ownedYouniverses, setOwnedYouniverses] = useState<
    Array<{
      identityId: string;
      handle: string;
      subdomain: string;
      displayName: string;
      plan: string;
      claimSource: string;
    }>
  >([]);
  const [isSwitchingYouniverse, setIsSwitchingYouniverse] = useState<boolean>(false);
  const [ownerHasPassword, setOwnerHasPassword] = useState<boolean | null>(null);
  const [ownerLoginInitialMode, setOwnerLoginInitialMode] = useState<'password' | 'passkey' | 'recover' | 'enroll' | undefined>(undefined);
  const [loginFromSubdomain, setLoginFromSubdomain] = useState<string | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState<string>('');
  const [resetSubmitting, setResetSubmitting] = useState<boolean>(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [resetTokenFromUrl, setResetTokenFromUrl] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const p = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    if (p !== "/reset-password") return "";
    return (new URLSearchParams(window.location.search).get("token") || "").trim();
  });
  const [showArrivalCeremony, setShowArrivalCeremony] = useState<boolean>(true);
  const [handoffPending, setHandoffPending] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return /(?:^|#|&)handoff_token=/.test(window.location.hash);
  });
  const handoffReconciledRef = useRef<boolean>(false);

  // Landing Starfield & User Constellations state
  const [starfieldStars, setStarfieldStars] = useState<PublicStarDTO[]>([]);
  const [newlyClaimedStarHandle, setNewlyClaimedStarHandle] = useState<string | null>(null);
  const [landingSignedIn, setLandingSignedIn] = useState<boolean>(false);
  const [ownedHandles, setOwnedHandles] = useState<string[]>([]);
  const [homeverseHandle, setHomeverseHandle] = useState<string | null>(null);
  const [userConstellations, setUserConstellations] = useState<ConstellationRecord[]>([]);
  const [userStarOverrides, setUserStarOverrides] = useState<Record<string, StarOverrideRecord>>({});
  const [userCollections, setUserCollections] = useState<ConstellationCollectionRecord[]>([]);
  const saveSeqRef = useRef<number>(0);
  const latestCommittedRef = useRef<{
    constellations: ConstellationRecord[];
    starOverrides: Record<string, StarOverrideRecord>;
    collections: ConstellationCollectionRecord[];
  }>({ constellations: [], starOverrides: {}, collections: [] });
  const [mobileGatewayExpanded, setMobileGatewayExpanded] = useState<boolean>(false);
  const [portalLayout, setPortalLayout] = useState<PortalLayoutMetrics | null>(() =>
    typeof window !== "undefined"
      ? computePortalLayout({
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          expanded: false,
        })
      : null
  );

  const fetchStarfieldStars = useCallback(async () => {
    try {
      const res = await fetch("/api/youniverse/stars", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.stars)) {
        setStarfieldStars(data.stars);
      }
    } catch {
      // Non-fatal: starfield will retry on next claim or refresh
    }
  }, []);

  const hydrateLandingConstellations = useCallback(async (explicitToken?: string) => {
    try {
      const token =
        explicitToken ||
        (typeof localStorage !== "undefined"
          ? localStorage.getItem("youniverse_session_token") ||
            localStorage.getItem("weaver_jwt")
          : null);
      const res = await fetch("/api/youniverse/constellations", {
        credentials: "include",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.success) {
          setLandingSignedIn(true);
          setOwnedHandles(Array.isArray(data.ownedHandles) ? data.ownedHandles : []);
          setHomeverseHandle(
            typeof data.homeverseHandle === "string" ? data.homeverseHandle : null
          );
          const nextConstellations = Array.isArray(data.constellations) ? data.constellations : [];
          const nextOverrides =
            data.starOverrides && typeof data.starOverrides === "object"
              ? data.starOverrides
              : {};
          const nextCollections = Array.isArray(data.collections) ? data.collections : [];
          latestCommittedRef.current = {
            constellations: nextConstellations,
            starOverrides: nextOverrides,
            collections: nextCollections,
          };
          setUserConstellations(nextConstellations);
          setUserStarOverrides(nextOverrides);
          setUserCollections(nextCollections);
          return;
        }
      }
      if (res.status === 401 || res.status === 403) {
        latestCommittedRef.current = { constellations: [], starOverrides: {}, collections: [] };
        setLandingSignedIn(false);
        setOwnedHandles([]);
        setHomeverseHandle(null);
        setUserConstellations([]);
        setUserStarOverrides({});
        setUserCollections([]);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const handleConstellationsChange = useCallback(
    async (next: {
      constellations: ConstellationRecord[];
      starOverrides: Record<string, StarOverrideRecord>;
      collections?: ConstellationCollectionRecord[];
    }): Promise<{ ok: boolean; error?: string }> => {
      const mySeq = ++saveSeqRef.current;

      setUserConstellations(next.constellations);
      setUserStarOverrides(next.starOverrides);
      if (next.collections !== undefined) {
        setUserCollections(next.collections);
      }

      try {
        const token =
          typeof localStorage !== "undefined"
            ? localStorage.getItem("youniverse_session_token") ||
              localStorage.getItem("weaver_jwt")
            : null;
        const res = await fetch("/api/youniverse/constellations", {
          method: "PUT",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-Portals-Request": "1",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(next),
        });
        if (res.status === 401) {
          latestCommittedRef.current = { constellations: [], starOverrides: {}, collections: [] };
          setLandingSignedIn(false);
          setOwnedHandles([]);
          setHomeverseHandle(null);
          setUserConstellations([]);
          setUserStarOverrides({});
          setUserCollections([]);
          return { ok: false, error: "Session expired. Please sign in again." };
        }
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          if (mySeq === saveSeqRef.current) {
            setUserConstellations(latestCommittedRef.current.constellations);
            setUserStarOverrides(latestCommittedRef.current.starOverrides);
            setUserCollections(latestCommittedRef.current.collections);
          }
          return {
            ok: false,
            error: errData?.message || errData?.error || `Save failed (${res.status}).`,
          };
        }
        const savedData = await res.json().catch(() => null);
        if (mySeq >= saveSeqRef.current) {
          latestCommittedRef.current = {
            constellations: Array.isArray(savedData?.constellations)
              ? savedData.constellations
              : next.constellations,
            starOverrides:
              savedData?.starOverrides && typeof savedData.starOverrides === "object"
                ? savedData.starOverrides
                : next.starOverrides,
            collections: Array.isArray(savedData?.collections)
              ? savedData.collections
              : next.collections ?? latestCommittedRef.current.collections,
          };
        }
        return { ok: true };
      } catch {
        if (mySeq === saveSeqRef.current) {
          setUserConstellations(latestCommittedRef.current.constellations);
          setUserStarOverrides(latestCommittedRef.current.starOverrides);
          setUserCollections(latestCommittedRef.current.collections);
        }
        return { ok: false, error: "Network error saving constellation changes." };
      }
    },
    []
  );

  const handleLandingSignOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Portals-Request": "1" },
      });
    } catch {
      // Ignore network errors on logout
    }
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("youniverse_session_token");
      localStorage.removeItem("weaver_jwt");
    }
    latestCommittedRef.current = { constellations: [], starOverrides: {}, collections: [] };
    setLandingSignedIn(false);
    setOwnedHandles([]);
    setHomeverseHandle(null);
    setUserConstellations([]);
    setUserStarOverrides({});
    setUserCollections([]);
  }, []);

  const handleStarSelect = useCallback((handle: string) => {
    if (typeof window === "undefined") return;
    const url = buildPublicYouniverseUrl(handle, window.location.hostname);
    if (url) {
      window.location.href = url;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStarClaimed = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const cleanHandle =
        typeof detail?.handle === "string"
          ? detail.handle.trim().toLowerCase().replace(/^@+/, "")
          : "";
      if (!cleanHandle) return;
      const status = detail?.status === "verified" ? "verified" : "pending";
      const displayName =
        typeof detail?.displayName === "string" && detail.displayName.trim()
          ? detail.displayName.trim()
          : cleanHandle;

      setNewlyClaimedStarHandle(cleanHandle);
      setStarfieldStars((prev) => {
        const exists = prev.some((s) => s.handle.toLowerCase() === cleanHandle);
        if (exists) {
          return prev.map((s) =>
            s.handle.toLowerCase() === cleanHandle ? { ...s, status } : s
          );
        }
        return [
          ...prev,
          {
            id: `star_${cleanHandle}`,
            handle: cleanHandle,
            displayName,
            identityType: "person",
            claimedAt: new Date().toISOString(),
            status,
            publishedWidgetCount: 0,
            collectionPointCount: 0,
          },
        ];
      });
      void fetchStarfieldStars();
    };
    window.addEventListener("youniverse:star-claimed", onStarClaimed);
    return () => window.removeEventListener("youniverse:star-claimed", onStarClaimed);
  }, [fetchStarfieldStars]);

  useEffect(() => {
    ensureBigBangStorageEpoch();
  }, []);

  // Client-side route tracking for direct path navigation
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window === "undefined") return "/";
    return window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  });

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (
      isYouniverseRoute ||
      currentPath === "/club" ||
      currentPath === "/founding-angels" ||
      currentPath === "/founding-angels/success" ||
      currentPath === "/founding-angels/cancel" ||
      currentPath === "/genesis" ||
      currentPath === "/reset-password"
    ) {
      return;
    }
    void fetchStarfieldStars();
    void hydrateLandingConstellations();
  }, [isYouniverseRoute, currentPath, fetchStarfieldStars, hydrateLandingConstellations]);

  const handleVerifiedArrival = useCallback(
    (_sessionToken: string, _workspaceConfig?: any, entitlements?: any) => {
      if (handoffReconciledRef.current) return;
      handoffReconciledRef.current = true;
      setHandoffPending(false);
      setSubdomainOsActive(true);
      setOwnerGateChecked(true);
      if (entitlements) {
        hydrateServerEntitlements(entitlements);
      }
    },
    [hydrateServerEntitlements]
  );

  const handleHandoffError = useCallback((err: any) => {
    if (handoffReconciledRef.current) return;
    handoffReconciledRef.current = true;
    console.warn("[OwnerGate] Handoff exchange failed:", err);
    setHandoffPending(false);
    setSubdomainOsActive(false);
    setOwnerGateChecked(true);
  }, []);

  // Open Owner Sign-In modal automatically when redirected from a standalone subdomain (?owner_login=1)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("owner_login") !== "1") return;
    const from = (params.get("from") || "").trim().toLowerCase().replace(/^@+/, "");
    setLoginFromSubdomain(from || null);
    setOwnerLoginInitialMode("password");
    setIsLoginModalOpen(true);

    params.delete("owner_login");
    params.delete("from");
    const qs = params.toString();
    const cleanUrl =
      window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
    window.history.replaceState({}, "", cleanUrl);
  }, []);

  useEffect(() => {
    if (!identity?.username) return;

    const handle = identity.username;
    const params = new URLSearchParams(window.location.search);

    // Dev-only fast path: explicit ?mode=os or ?enter=true query params skip the gate
    // check on localhost. NEVER skip on production domains — that would be a security
    // bypass allowing any visitor to access the private owner OS.
    const hostname = window.location.hostname;
    const isLocalDev = hostname === "localhost" || hostname === "127.0.0.1";
    if (isLocalDev && (params.get("mode") === "os" || params.get("enter") === "true")) {
      setSubdomainOsActive(true);
      setOwnerGateChecked(true);
      return;
    }

    if (handoffPending) {
      return;
    }

    if (params.get("view") === "public") {
      setSubdomainOsActive(false);
      setOwnerGateChecked(true);
      return;
    }

    // ── Server-verified owner gate ──────────────────────────────────────────
    // Attempt to verify ownership via Bearer token or HttpOnly session cookie.
    // If the user is not the owner, fall through to the Public Youniverse view.
    const verifyOwnership = async () => {
      const token =
        localStorage.getItem("youniverse_session_token") ||
        localStorage.getItem("weaver_jwt");

      try {
        const res = await fetch(`/api/youniverse/${encodeURIComponent(handle)}/context`, {
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });

        if (!res.ok) {
          // 401 / 403 / 404 — not owner or token is stale.
          if (res.status === 401) {
            localStorage.removeItem("youniverse_session_token");
            localStorage.removeItem("weaver_jwt");
            localStorage.removeItem(`youniverse_os_active_${handle}`);
          }
          setSubdomainOsActive(false);
          setOwnedYouniverses([]);
          setOwnerHasPassword(null);
          setOwnerGateChecked(true);
          return;
        }

        const data = await res.json();

        if (data.success && data.isOwner === true) {
          setSubdomainOsActive(true);
          setOwnerHasPassword(typeof data.hasPassword === "boolean" ? data.hasPassword : null);
          hydrateServerEntitlements(data.entitlements ?? null);
          setOwnedYouniverses(
            Array.isArray(data.ownedYouniverses) ? data.ownedYouniverses : []
          );
          // Cache confirmation so the gate only hits the server once per session.
          localStorage.setItem(`youniverse_os_active_${handle}`, "true");
        } else {
          // Valid token but different owner — show public view.
          setSubdomainOsActive(false);
          setOwnedYouniverses([]);
          setOwnerHasPassword(null);
          hydrateServerEntitlements(null);
          localStorage.removeItem(`youniverse_os_active_${handle}`);
        }
      } catch (_err) {
        // Network failure — fail safe: show public view.
        console.warn("[OwnerGate] Network error, defaulting to public view.");
        setSubdomainOsActive(false);
        setOwnedYouniverses([]);
        setOwnerHasPassword(null);
      } finally {
        setOwnerGateChecked(true);
      }
    };

    verifyOwnership();
  }, [identity?.username, handoffPending]);

  // Load custom sovereign widgets from NotNotes when OS boots
  useEffect(() => {
    const activeHandle = identity?.username;
    if (subdomainOsActive && activeHandle) {
      useKernel.getState().setWeavedWidgets([]);
      const fetchWidgets = async () => {
        try {
          const token = localStorage.getItem("youniverse_session_token") || localStorage.getItem("weaver_jwt");
          const widgetHeaders: Record<string, string> = {
            "X-Youniverse-Handle": activeHandle,
          };
          if (token) {
            widgetHeaders.Authorization = `Bearer ${token}`;
          }
          const response = await fetch("/api/not-notes/widgets", {
            credentials: "same-origin",
            headers: widgetHeaders,
          });
          const data = await response.json();
          if (data.success && data.widgets) {
            useKernel.getState().setWeavedWidgets(data.widgets);
          }
        } catch (error) {
          console.error("Failed to fetch sovereign widgets:", error);
        }
      };
      fetchWidgets();
    }
  }, [subdomainOsActive, identity?.username]);

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  const enterSubdomainOs = useCallback(async () => {
    const activeHandle = identity?.username;
    if (!activeHandle) {
      setOwnerLoginInitialMode(undefined);
      setIsLoginModalOpen(true);
      return;
    }

    const token =
      localStorage.getItem("youniverse_session_token") ||
      localStorage.getItem("weaver_jwt");

    try {
      const res = await fetch(`/api/youniverse/${encodeURIComponent(activeHandle)}/context`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (res.ok && data?.success && data.isOwner === true) {
        setIsLoginModalOpen(false);
        setSubdomainOsActive(true);
        setOwnerGateChecked(true);
        setOwnerHasPassword(typeof data.hasPassword === "boolean" ? data.hasPassword : null);
        hydrateServerEntitlements(data.entitlements ?? null);
        setOwnedYouniverses(
          Array.isArray(data.ownedYouniverses) ? data.ownedYouniverses : []
        );
        return;
      }
    } catch {
      // Fail closed to login prompt on network error
    }

    setSubdomainOsActive(false);
    setOwnedYouniverses([]);
    setOwnerHasPassword(null);
    hydrateServerEntitlements(null);
    setOwnerLoginInitialMode(undefined);
    setIsLoginModalOpen(true);
  }, [hydrateServerEntitlements, identity?.username]);

  const handleLoginSuccess = useCallback(
    async (token: string, meta?: { homeverseHandle?: string }) => {
      if (!identity?.username) {
        setIsLoginModalOpen(false);
        setLandingSignedIn(true);
        if (meta?.homeverseHandle) {
          setHomeverseHandle(meta.homeverseHandle.toLowerCase());
        }
        await hydrateLandingConstellations(token);
        showSpeechBubble(ATOM_POST_SIGNIN_MESSAGE);
        return;
      }
      try {
        const res = await fetch(`/api/youniverse/${encodeURIComponent(identity.username)}/context`, {
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (res.ok && data?.success && data.isOwner === true) {
          setIsLoginModalOpen(false);
          setSubdomainOsActive(true);
          setOwnerGateChecked(true);
          setOwnerHasPassword(typeof data.hasPassword === "boolean" ? data.hasPassword : null);
          if (data.entitlements) {
            hydrateServerEntitlements(data.entitlements);
          }
          if (Array.isArray(data.ownedYouniverses)) {
            setOwnedYouniverses(data.ownedYouniverses);
          }
          return;
        }
      } catch {
        // Fail closed on network error
      }
      setSubdomainOsActive(false);
      setOwnedYouniverses([]);
      setOwnerHasPassword(null);
    },
    [hydrateLandingConstellations, hydrateServerEntitlements, identity?.username]
  );

  const handleSwitchYouniverse = useCallback(
    async (targetHandle: string) => {
      if (!targetHandle || targetHandle === identity?.username || isSwitchingYouniverse) {
        return;
      }
      setIsSwitchingYouniverse(true);
      try {
        const token =
          localStorage.getItem("youniverse_session_token") ||
          localStorage.getItem("weaver_jwt");
        const res = await fetch(
          `/api/youniverse/${encodeURIComponent(targetHandle)}/context?handoff=1`,
          {
            credentials: "include",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && data.isOwner && data.destinationUrl) {
          window.location.href = data.destinationUrl;
        }
      } catch (err) {
        console.warn("[OwnerGate] Failed to switch Youniverse:", err);
      } finally {
        setIsSwitchingYouniverse(false);
      }
    },
    [identity?.username, isSwitchingYouniverse]
  );

  const viewPublicShowcase = useCallback(() => {
    setSubdomainOsActive(false);
  }, []);

  const theme = useKernel((state) => state.theme);
  const lastPerformanceLogTime = useRef(0);

  // Performance monitoring callback - memoized to prevent multiple subscriptions
  const performanceCallback = useCallback((metrics: PerformanceMetrics) => {
    // Throttle logging to reduce console spam
    const now = performance.now();
    if (now - lastPerformanceLogTime.current > 5000) {
      if (metrics.fps < 30) {
        console.warn(`Performance warning: ${metrics.fps}fps`);
      }
      if (metrics.memoryUsage && metrics.memoryUsage > 150) {
        console.warn(`Memory usage high: ${metrics.memoryUsage}MB`);
      }
      lastPerformanceLogTime.current = now;
    }
  }, []);

  usePerformanceMonitor(performanceCallback);



  useEffect(() => {
    // Start performance monitoring
    performanceMonitor.start();

    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }

    // Cleanup performance monitoring on unmount
    return () => {
      performanceMonitor.stop();
    };
  }, [theme]);

  const addDeliverable = useKernel((state) => state.addDeliverable);
  const setAgentStatus = useKernel((state) => state.setAgentStatus);
  const setIsMobile = useKernel((state) => state.setIsMobile);
  const openWindow = useKernel((state) => state.openWindow);
  const initialGreetingSpoken = useKernel((state) => state.initialGreetingSpoken);
  const setInitialGreetingSpoken = useKernel((state) => state.setInitialGreetingSpoken);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [setIsMobile]);

  useEffect(() => {
    if (subdomainOsActive && !initialGreetingSpoken) {
      if (!loadAtomPreferences().voiceMuted) {
        const welcomeAudios = Array.from({ length: 25 }, (_, i) => `/assets/audio/welcome_${i + 1}.mp3`);
        const randomAudio = welcomeAudios[Math.floor(Math.random() * welcomeAudios.length)];
        import('./lib/audioUtils').then(({ playAudio }) => {
          playAudio(randomAudio, undefined, 0.3);
        });
      }
      setInitialGreetingSpoken(true);
    }
  }, [subdomainOsActive, initialGreetingSpoken, setInitialGreetingSpoken]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
      const allowedOrigins = buildAllowedPortalMessageOrigins(currentOrigin);
      const allowedSources = new Set<unknown>();
      if (typeof document !== "undefined") {
        document.querySelectorAll("iframe").forEach((frame) => {
          const src = frame.getAttribute("src");
          if (frame.contentWindow && isTrustedAgentIframeSrc(src)) {
            allowedSources.add(frame.contentWindow);
          }
        });
      }

      const validated = validatePortalWindowMessage(event, {
        currentOrigin,
        allowedOrigins,
        allowedSources,
        selfWindow: typeof window !== "undefined" ? window : undefined,
      });

      if (!validated.ok) {
        return;
      }

      const { type, agentId, agentName, content, timestamp } = validated.message;

      switch (type) {
        case "SUBMIT_DELIVERABLE":
          if (content) {
            addDeliverable({
              id: Math.random().toString(36).substr(2, 9),
              agentId,
              agentName: agentName || "Agent",
              content,
              timestamp: timestamp || new Date().toISOString(),
              status: "pending",
            });
            console.log(`[KERNEL] Received deliverable from ${agentName || agentId}`);
          }
          break;

        case "AGENT_READY":
          console.log(`[KERNEL] Uplink Established: ${agentName || agentId} is online.`);
          setAgentStatus(agentId, "online");
          break;

        case "AGENT_HEARTBEAT":
          setAgentStatus(agentId, "online");
          break;

        case "AGENT_ERROR":
          console.error(`[KERNEL] Connection Error: ${agentId} reported a failure.`);
          setAgentStatus(agentId, "error");
          break;
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [addDeliverable, setAgentStatus]);

  // ────────────────────────────────────────────────────────────
  // FIRST-TOUCH ONBOARDING STATE
  // ────────────────────────────────────────────────────────────
  const onboarding = useKernel((state) => state.onboarding);
  const setOnboardingPhase = useKernel((state) => state.setOnboardingPhase);
  const setOnboardingHandle = useKernel((state) => state.setOnboardingHandle);
  const setOnboardingEmail = useKernel((state) => state.setOnboardingEmail);
  const setOwnerRole = useKernel((state) => state.setOwnerRole);
  const startOnboardingDialogue = useKernel((state) => state.startOnboardingDialogue);
  const completeOnboardingDialogue = useKernel((state) => state.completeOnboardingDialogue);
  const upgradeToVerified = useKernel((state) => state.upgradeToVerified);
  const [isClaimLoading, setIsClaimLoading] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [atomSkipSignal, setAtomSkipSignal] = useState<number>(0);
  const [atomDemoHandle, setAtomDemoHandle] = useState<string | null>(null);

  // Handle gateway claim submission
  const handleGatewayClaim = useCallback(async (handle: string, email: string) => {
    setIsClaimLoading(true);
    setClaimError(null);
    setOnboardingHandle(handle);
    setOnboardingEmail(email);
    setOnboardingPhase('CLAIMING');

    try {
      const result = await claimHandle({ handle, email });

      if (result.success) {
        localStorage.setItem('active_youniverse_handle', handle);
        localStorage.setItem('youniverse_owner_email', email);
        if (result.subdomain) {
          localStorage.setItem('active_youniverse_subdomain', result.subdomain);
        }
        if (result.sessionToken) {
          localStorage.setItem('youniverse_session_token', result.sessionToken);
        }

        // Immediately spawn the claimed pending/verified star in the sky
        const spawnedStatus =
          result.status === "verified_creator_claim" ? "verified" : "pending";
        setNewlyClaimedStarHandle(handle);
        setStarfieldStars((prev) => {
          const exists = prev.some((s) => s.handle.toLowerCase() === handle);
          if (exists) {
            return prev.map((s) =>
              s.handle.toLowerCase() === handle ? { ...s, status: spawnedStatus } : s
            );
          }
          return [
            ...prev,
            {
              id: `star_${handle}`,
              handle,
              displayName: handle,
              identityType: "person",
              claimedAt: new Date().toISOString(),
              status: spawnedStatus,
              publishedWidgetCount: 0,
              collectionPointCount: 0,
            },
          ];
        });
        void fetchStarfieldStars();

        if (result.destinationUrl) {
          window.location.href = result.destinationUrl;
          return;
        }

        // Transition through portal animation straight to provisional Homeverse (4-act post-claim dialogue removed)
        setOwnerRole('PROVISIONAL_OWNER');
        setOnboardingPhase('PORTAL_TRANSITION');
        if (!loadAtomPreferences().voiceMuted) {
          playRandomWelcomeMessage();
        }

        setTimeout(() => {
          completeOnboardingDialogue();
        }, 1500);
      } else if (result.error === 'payment_required') {
        // Email has already claimed a free Youniverse — redirect to Pay Screen
        setIsClaimLoading(false);
        window.location.href = `/?claim=${encodeURIComponent(handle)}&email=${encodeURIComponent(email)}`;
        return;
      } else {
        // Claim failed (taken, network error, etc.) — do NOT grant owner access.
        console.warn('[ONBOARDING] Claim failed:', result.error);
        if (result.error === 'taken' || result.error === 'username-taken') {
          setClaimError("That handle has already been claimed. Please choose another.");
        } else if (result.error === 'creator_authorization_denied' || result.error === 'creator_privilege_environment_blocked') {
          setClaimError("Creator authorization could not be verified for this request.");
        } else if (result.error === 'network_error') {
          setClaimError("We couldn\u2019t connect to the service. Please try again.");
        } else {
          setClaimError("We couldn\u2019t claim that handle. Please try again.");
        }
        // Reset gateway so user can try a different handle
        setOnboardingPhase('GATEWAY');
      }
    } catch (e) {
      // Claim threw unexpectedly — do NOT grant owner access on failure.
      console.error('[ONBOARDING] Unexpected claim error:', e);
      setClaimError("We couldn\u2019t connect to the service. Please try again.");
      setOnboardingPhase('GATEWAY');
    } finally {
      setIsClaimLoading(false);
    }
  }, [setOnboardingHandle, setOnboardingEmail, setOnboardingPhase, setOwnerRole, startOnboardingDialogue]);

  // Handle onboarding dialogue completion
  const handleOnboardingComplete = useCallback(() => {
    completeOnboardingDialogue();
  }, [completeOnboardingDialogue]);

  // Check for verification token in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify_token');
    if (!verifyToken) return;

    // Clean verify_token from URL while preserving other params and hash.
    const cleanUrl = () => {
      const cleaned = new URLSearchParams(window.location.search);
      cleaned.delete('verify_token');
      const qs = cleaned.toString();
      const newUrl =
        window.location.pathname +
        (qs ? `?${qs}` : '') +
        window.location.hash;
      window.history.replaceState({}, '', newUrl);
    };

    import('./services/identityService')
      .then(({ verifyEmail }) => verifyEmail(verifyToken))
      .then((result) => {
        if (result.success) {
          if (result.sessionToken) {
            localStorage.setItem('youniverse_session_token', result.sessionToken);
            if (result.handle) {
              localStorage.setItem(`youniverse_os_active_${result.handle}`, 'true');
            }
          }
          upgradeToVerified();
          setSubdomainOsActive(true);
          setVerificationError(null);
          if (result.handle) {
            const verifiedHandle = result.handle.toLowerCase().replace(/^@+/, "");
            setStarfieldStars((prev) =>
              prev.map((s) =>
                s.handle.toLowerCase() === verifiedHandle ? { ...s, status: "verified" } : s
              )
            );
          }
          void fetchStarfieldStars();

          if (result.destinationUrl) {
            cleanUrl();
            window.location.href = result.destinationUrl;
            return;
          }
        } else {
          setVerificationError(
            "We couldn\u2019t verify your email. Verification is not complete. Please try again later."
          );
        }
        cleanUrl();
      })
      .catch(() => {
        setVerificationError(
          "We couldn\u2019t verify your email. Verification is not complete. Please try again later."
        );
        cleanUrl();
      });
  }, [upgradeToVerified]);

  // ────────────────────────────────────────────────────────────
  // ROUTING LOGIC
  // ────────────────────────────────────────────────────────────
  const isFoundingAngelsSuccess = currentPath === "/founding-angels/success";
  const isFoundingAngelsCancel =
    currentPath === "/founding-angels/cancel" ||
    (currentPath === "/founding-angels" &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("canceled") === "true");
  const isFoundingAngelsOffer = currentPath === "/founding-angels" && !isFoundingAngelsCancel;
  const isGenesisRegistryRoute = currentPath === "/genesis";
  const isClubRoute = currentPath === "/club";
  const isResetPasswordRoute = currentPath === "/reset-password";
  useEffect(() => {
    if (!isResetPasswordRoute || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tok = (params.get("token") || "").trim();
    if (tok) {
      setResetTokenFromUrl(tok);
      window.history.replaceState(null, "", "/reset-password");
    }
  }, [isResetPasswordRoute]);

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTokenFromUrl) {
      setResetError("Missing reset token. Please request a new password reset link.");
      return;
    }
    setResetSubmitting(true);
    setResetError(null);
    setResetSuccess(null);
    try {
      const res = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetTokenFromUrl, newPassword: resetNewPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setResetSuccess(data.message || "Password reset successfully. You may now sign in.");
        setResetNewPassword("");
      } else {
        setResetError(data?.message || "Unable to reset password. Request a fresh link.");
      }
    } catch {
      setResetError("Could not reach password reset service. Please try again.");
    } finally {
      setResetSubmitting(false);
    }
  };

  const showClaimRoute = isClaimRoute;

  // On a Youniverse subdomain, hold rendering until the async owner-gate check
  // resolves so we never flash the public view while the fetch is in-flight.
  const gateStillPending = isYouniverseRoute && (!ownerGateChecked || handoffPending);
  const showPublicYouniverse = isYouniverseRoute && ownerGateChecked && !handoffPending && !subdomainOsActive;
  // First-Touch Onboarding overrides
  const showGateway =
    !isYouniverseRoute &&
    !isClaimRoute &&
    !subdomainOsActive &&
    (onboarding.phase === 'GATEWAY' ||
      onboarding.phase === 'HANDLE_ENTERED' ||
      onboarding.phase === 'CLAIMING');
  const showPortalTransition = onboarding.phase === 'PORTAL_TRANSITION';
  const showOnboardingDialogue = onboarding.phase === 'DIALOGUE';
  const showProvisionalDesktop = onboarding.phase === 'EXPLORING' || onboarding.phase === 'VERIFIED';
  const isProvisionalOwner = onboarding.ownerRole === 'PROVISIONAL_OWNER' && !onboarding.isVerified;

  const openGatewayOwnerSignIn = useCallback(() => {
    setLoginFromSubdomain(null);
    setOwnerLoginInitialMode("password");
    setIsLoginModalOpen(true);
  }, []);

  const isGatewayGestureActive =
    showGateway &&
    !isFoundingAngelsSuccess &&
    !isFoundingAngelsCancel &&
    !isFoundingAngelsOffer &&
    !isGenesisRegistryRoute &&
    !isClubRoute &&
    !isResetPasswordRoute &&
    !isLoginModalOpen;

  // Desktop Owner Sign-In gesture: LEFT-CLICK-AND-HOLD + RIGHT-CLICK at the same time.
  // Never suppresses normal right-click contextmenu when left button is not held.
  useEffect(() => {
    if (!isGatewayGestureActive || typeof window === "undefined") return;

    const tracker = createGatewayDesktopGestureTracker();
    const mobileCoordinator = createGatewayMobileGestureCoordinator({
      onAtLineDoubleTap: () => {
        setAtomSkipSignal((s) => s + 1);
        const input = document.querySelector(
          '[data-testid="at-line-container"] input'
        ) as HTMLInputElement | null;
        input?.focus();
      },
    });
    let touchStart: { x: number; y: number } | null = null;

    const handleMouseDown = (e: MouseEvent) => {
      const result = tracker.onMouseDown(e.button, Date.now());
      if (result.trigger) {
        e.preventDefault();
        setAtomSkipSignal((s) => s + 1);
        openGatewayOwnerSignIn();
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      tracker.onMouseUp(e.button);
    };

    const handleContextMenu = (e: MouseEvent) => {
      const result = tracker.onContextMenu(e.buttons, Date.now());
      if (result.preventDefault) {
        e.preventDefault();
      }
      if (result.trigger) {
        setAtomSkipSignal((s) => s + 1);
        openGatewayOwnerSignIn();
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      } else {
        touchStart = null;
        mobileCoordinator.reset();
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.changedTouches.length !== 1) {
        touchStart = null;
        return;
      }
      const touch = e.changedTouches[0];
      const movementPx = touchStart
        ? Math.hypot(touch.clientX - touchStart.x, touch.clientY - touchStart.y)
        : 0;
      touchStart = null;
      const targetEl = e.target;
      const targetIsAtLine = Boolean(
        targetEl instanceof Element && targetEl.closest('[data-testid="at-line-container"]')
      );
      const outcome = mobileCoordinator.recordTap({
        targetIsAtLine,
        now: Date.now(),
        movementPx,
      });
      if (outcome === "triple_tap_signin") {
        setAtomSkipSignal((s) => s + 1);
        openGatewayOwnerSignIn();
      }
    };

    const handleTouchCancel = () => {
      touchStart = null;
      mobileCoordinator.reset();
    };

    const handleWindowBlur = () => {
      tracker.reset();
      mobileCoordinator.reset();
    };

    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("mouseup", handleMouseUp, true);
    window.addEventListener("contextmenu", handleContextMenu, true);
    window.addEventListener("touchstart", handleTouchStart, { passive: true, capture: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true, capture: true });
    window.addEventListener("touchcancel", handleTouchCancel, { passive: true, capture: true });
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      tracker.reset();
      mobileCoordinator.reset();
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("mouseup", handleMouseUp, true);
      window.removeEventListener("contextmenu", handleContextMenu, true);
      window.removeEventListener("touchstart", handleTouchStart, true);
      window.removeEventListener("touchend", handleTouchEnd, true);
      window.removeEventListener("touchcancel", handleTouchCancel, true);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [isGatewayGestureActive, openGatewayOwnerSignIn]);

  return (
    <>
      <a href="#main-content" className="skip-to-main">
        Skip to main content
      </a>
      <main id="main-content" tabIndex={-1} className="relative h-full w-full">
      <AnimatePresence mode="sync">
        {/* Founding Angels dedicated routes */}
        {isFoundingAngelsSuccess ? (
          <FoundingAngelsSuccess
            key="fa-success"
            onNavigate={(path: string) => {
              window.history.pushState({}, "", path);
              setCurrentPath(path.split("?")[0].toLowerCase().replace(/\/+$/, "") || "/");
            }}
          />
        ) : isFoundingAngelsCancel ? (
          <FoundingAngelsCancel
            key="fa-cancel"
            onNavigate={(path: string) => {
              window.history.pushState({}, "", path);
              setCurrentPath(path.split("?")[0].toLowerCase().replace(/\/+$/, "") || "/");
            }}
          />
        ) : isFoundingAngelsOffer ? (
          <FoundingAngelsOffer
            key="fa-offer"
            onNavigate={(path: string) => {
              window.history.pushState({}, "", path);
              setCurrentPath(path.split("?")[0].toLowerCase().replace(/\/+$/, "") || "/");
            }}
          />
        ) : isGenesisRegistryRoute ? (
          <GenesisRegistryPage
            key="genesis-registry"
            onNavigate={(path: string) => {
              window.history.pushState({}, "", path);
              setCurrentPath(path.split("?")[0].toLowerCase().replace(/\/+$/, "") || "/");
            }}
          />
        ) : isClubRoute ? (
          <div key="club-route" className="fixed inset-0 z-20 flex flex-col bg-zinc-950">
            <nav
              aria-label="Club Youniverse navigation"
              className="border-b border-white/10 bg-black/80 px-4 py-2 flex items-center justify-between text-xs font-mono"
            >
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, "", "/");
                  setCurrentPath("/");
                }}
                className="min-h-[36px] inline-flex items-center px-2 text-slate-200 hover:text-white transition-colors cursor-pointer"
              >
                ← Gateway
              </button>
              <div className="flex items-center gap-3">
                <a
                  href={resolveFoundingMembershipsUrl("/founding-angels")}
                  onClick={(e) => {
                    const target = resolveFoundingMembershipsUrl("/founding-angels");
                    if (target.startsWith("/")) {
                      e.preventDefault();
                      window.history.pushState({}, "", target);
                      setCurrentPath(target);
                    }
                  }}
                  className="text-amber-200/90 hover:text-amber-100 transition-colors"
                >
                  Founding Memberships
                </a>
                {landingSignedIn ? (
                  <a
                    href={
                      homeverseHandle && typeof window !== "undefined"
                        ? buildYouniverseDestinationUrl(homeverseHandle, window.location.hostname)
                        : "/"
                    }
                    className="rounded-full border border-sky-400/35 bg-sky-500/10 px-2.5 py-0.5 text-sky-200 hover:bg-sky-500/20 transition-colors"
                  >
                    @{homeverseHandle || ownedHandles[0] || "owner"}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={openGatewayOwnerSignIn}
                    title="Sign in to your Youniverse"
                    className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-slate-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Sign In
                  </button>
                )}
              </div>
            </nav>
            <div className="flex-1 min-h-0">
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-zinc-950 text-xs font-mono text-white/60">
                    Loading Club Youniverse...
                  </div>
                }
              >
                <ClubYouniverseApp />
              </Suspense>
            </div>
          </div>
        ) : isResetPasswordRoute ? (
          <PortalBackdrop key="reset-password">
            <div className="relative z-20 w-full max-w-md mx-auto bg-zinc-900/90 border border-zinc-700/60 rounded-2xl p-6 text-zinc-100 font-mono backdrop-blur-xl shadow-2xl">
              <h1 className="text-lg font-semibold text-white mb-2">Reset Password</h1>
              <p className="text-xs text-zinc-400 mb-5">
                Set a new password for your human continuity identity. All prior sessions will be revoked.
              </p>
              {resetError && (
                <div role="alert" className="mb-4 p-3 rounded-lg bg-amber-950/60 border border-amber-400/40 text-amber-200 text-xs">
                  {resetError}
                </div>
              )}
              {resetSuccess ? (
                <div role="status" className="space-y-4">
                  <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 text-xs">
                    {resetSuccess}
                  </div>
                  <a
                    href="/"
                    className="block w-full text-center py-2.5 px-4 bg-emerald-700 hover:bg-emerald-600 text-white text-xs rounded-lg"
                  >
                    Return to Gateway
                  </a>
                </div>
              ) : (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="reset-new-password" className="block text-xs text-zinc-200 mb-1.5">
                      New Password
                    </label>
                    <input
                      id="reset-new-password"
                      type="password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="Min 10 chars, upper + lower + number"
                      required
                      className="w-full px-3 py-2 bg-zinc-950/80 border border-zinc-700 focus:border-emerald-400 rounded-lg text-sm text-zinc-100 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetSubmitting || !resetTokenFromUrl}
                    className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs rounded-lg cursor-pointer"
                  >
                    {resetSubmitting ? "Updating Password..." : "Update Password"}
                  </button>
                </form>
              )}
            </div>
          </PortalBackdrop>
        ) : gateStillPending ? (
          <motion.div
            key="gate-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0 }}
            className="fixed inset-0 bg-black"
          />
        ) : showClaimRoute ? (
          <ClaimYouniverse key="claim" />
        ) : showPublicYouniverse ? (
          <PublicYouniverse key="youniverse" handle={identity?.username || ''} onOpenLoginModal={enterSubdomainOs} />
        ) : showGateway || showPortalTransition ? (
          /* ── FIRST-TOUCH GATEWAY WRAPPED IN PORTAL ── */
          <PortalBackdrop
            key="onboarding-portal"
            gatewayMode={true}
            mobileExpanded={mobileGatewayExpanded}
            onPortalLayoutChange={setPortalLayout}
            passthroughContentContainer={showGateway}
            overlay={
              <YouniverseStarfield
                stars={starfieldStars}
                isSignedIn={landingSignedIn}
                ownedHandles={ownedHandles}
                homeverseHandle={homeverseHandle}
                constellations={userConstellations}
                starOverrides={userStarOverrides}
                collections={userCollections}
                newlyClaimedHandle={newlyClaimedStarHandle}
                portalExclusionOverride={
                  portalLayout
                    ? {
                        centerX: portalLayout.portalCenterX,
                        centerY: portalLayout.portalCenterY,
                        portalRadius: portalLayout.portalRingRadius,
                        exclusionRadius: portalLayout.exclusionRadius,
                      }
                    : null
                }
                onSelectStar={handleStarSelect}
                onRequestSignIn={openGatewayOwnerSignIn}
                onStarInsight={(star) => {
                  const portfolioCount = star.purchasedYouniverses?.length || 1;
                  showSpeechBubble(
                    `@${star.handle} is ${star.displayName}'s Homeverse (${portfolioCount} Youniverse${portfolioCount === 1 ? "" : "s"}, ${star.publishedWidgetCount} published widget${star.publishedWidgetCount === 1 ? "" : "s"}). Hold to open their Younique Stat Card.`
                  );
                }}
                onConstellationsChange={handleConstellationsChange}
              />
            }
            portalCenterContent={
              showGateway ? (
                <AtLineGateway
                  onClaim={handleGatewayClaim}
                  onOwnerSignIn={openGatewayOwnerSignIn}
                  isLoading={isClaimLoading}
                  claimError={claimError}
                  demoHandleValue={atomDemoHandle}
                  onUserInteractionSkip={() => setAtomSkipSignal((s) => s + 1)}
                  onSecretSignInTrigger={() => {
                    setLoginFromSubdomain(null);
                    setOwnerLoginInitialMode("password");
                    setIsLoginModalOpen(true);
                  }}
                  compactMobile={portalLayout ? portalLayout.mode !== "desktop" : false}
                  isMobileExpanded={mobileGatewayExpanded}
                  atLineWidthPx={portalLayout?.atLineWidth}
                  onExpandMobile={() => setMobileGatewayExpanded(true)}
                  onCollapseMobile={() => setMobileGatewayExpanded(false)}
                />
              ) : null
            }
          >
            <AnimatePresence mode="wait">
              {showGateway && (
                <motion.div
                  key="gateway"
                  className="w-full h-full pointer-events-none"
                  exit={{ opacity: 0, scale: 1.05 }}
                  transition={{ duration: 0.8, ease: "easeInOut" }}
                >
                  <h1 className="sr-only">ItsYouOnline — The Youniverse Portal Gateway</h1>
                  {landingSignedIn && (
                    <div className="fixed bottom-6 right-6 z-30 pointer-events-auto flex items-center gap-2 rounded-full border border-sky-400/35 bg-black/75 px-3.5 py-1.5 text-[11px] font-mono text-sky-200 backdrop-blur-md shadow-[0_0_20px_rgba(56,189,248,0.2)]">
                      <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
                      <span>
                        @{homeverseHandle || ownedHandles[0] || "owner"}
                      </span>
                      <button
                        type="button"
                        onClick={handleLandingSignOut}
                        className="ml-1 min-h-[28px] px-1 text-slate-200 hover:text-white transition-colors cursor-pointer"
                      >
                        Sign Out
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {showPortalTransition && (
                <motion.div
                  key="portal-transition"
                  initial={{ opacity: 1 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 1.5, ease: "easeInOut" }}
                  className="w-full flex flex-col items-center justify-center"
                >
                  <motion.div
                    initial={{ scale: 1, opacity: 1 }}
                    animate={{ scale: 1.3, opacity: 0 }}
                    transition={{ duration: 1.5, ease: "easeIn" }}
                    className="text-center"
                  >
                    <p className="text-white/60 font-mono text-sm tracking-widest">
                      @{onboarding.handle}
                    </p>
                    <motion.p
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.3, duration: 0.6 }}
                      className="text-cyan-400/80 font-mono text-xs tracking-wider mt-1"
                    >
                      {onboarding.handle}.itsyouonline.com
                    </motion.p>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </PortalBackdrop>
        ) : showProvisionalDesktop ? (
          <PortalBackdrop
            key="provisional-success"
            overlay={
              <YouniverseStarfield
                stars={starfieldStars}
                isSignedIn={landingSignedIn}
                ownedHandles={ownedHandles}
                homeverseHandle={homeverseHandle}
                constellations={userConstellations}
                starOverrides={userStarOverrides}
                collections={userCollections}
                newlyClaimedHandle={newlyClaimedStarHandle}
                onSelectStar={handleStarSelect}
                onRequestSignIn={openGatewayOwnerSignIn}
                onConstellationsChange={handleConstellationsChange}
              />
            }
          >
            <div className="absolute inset-0 flex flex-col items-center justify-center relative z-20">
              {isProvisionalOwner ? (
                <VerificationBanner
                  email={onboarding.email}
                  handle={onboarding.handle}
                  isVerified={onboarding.isVerified}
                  onDismiss={() => setOnboardingPhase('GATEWAY')}
                  onVerified={() => {
                    upgradeToVerified();
                    if (onboarding.handle) {
                      const verifiedHandle = onboarding.handle.toLowerCase().replace(/^@+/, "");
                      setStarfieldStars((prev) =>
                        prev.map((s) =>
                          s.handle.toLowerCase() === verifiedHandle
                            ? { ...s, status: "verified" }
                            : s
                        )
                      );
                      void fetchStarfieldStars();
                      window.location.href = buildYouniverseDestinationUrl(
                        onboarding.handle,
                        window.location.hostname
                      );
                    }
                  }}
                />
              ) : (
                <div className="text-emerald-400 font-mono mb-4 text-center mt-8">
                  Email verified successfully!
                </div>
              )}
              <div className="text-center mt-16 font-mono text-zinc-400 text-sm">
                <p>Your Youniverse is initializing.</p>
                <button
                  onClick={() => setOnboardingPhase('GATEWAY')}
                  className="mt-4 px-4 py-2 border border-zinc-700 rounded-md hover:bg-zinc-800 transition-colors"
                >
                  Return to Gateway
                </button>
                {!isProvisionalOwner && onboarding.handle && (
                  <a
                    href={`https://${onboarding.handle}.itsyouonline.com`}
                    className="block mt-4 text-cyan-400 hover:underline"
                  >
                    Go to your Youniverse →
                  </a>
                )}
              </div>
            </div>
          </PortalBackdrop>
        ) : subdomainOsActive ? (
          <motion.div
            key="main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1.5 }}
            className="fixed inset-0 overflow-hidden bg-black font-sans"
          >
            <h1 className="sr-only">@{identity?.username || "Owner"} Portals OS Desktop</h1>
            <Desktop>
              {windows.map((win) => {
                const allApps = getAllApps(projectFolders, weavedWidgets);
                const appDef = allApps.find((app) => app.id === win.appId);
                const App = appDef?.component;
                if (!App) return null;
                return (
                  <Window key={win.id || `window-${win.appId}-${Math.random()}`} {...win}>
                    <ErrorBoundary>
                      <Suspense
                        fallback={
                          <div className="h-full flex items-center justify-center bg-[hsl(var(--window-bg-hsl))] text-[hsl(var(--foreground-hsl))]">
                            <div className="text-center">
                              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500 mb-4"></div>
                              <p>Loading App...</p>
                            </div>
                          </div>
                        }
                      >
                        <App metadata={win.metadata} />
                      </Suspense>
                    </ErrorBoundary>
                  </Window>
                );
              })}
            </Desktop>

            {/* Subdomain Mode Indicator / Public Toggle */}
            {isYouniverseRoute && (
              <div className="fixed top-2.5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full border border-purple-500/40 bg-black/70 px-3.5 py-1 text-xs text-purple-200 backdrop-blur-md shadow-[0_0_20px_rgba(168,85,247,0.3)]">
                <span className="flex h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
                <span className="font-mono font-medium">@{identity?.username} Portals OS</span>
                {ownedYouniverses.length > 1 && (
                  <select
                    aria-label="Switch owned Youniverse"
                    value={identity?.username || ""}
                    disabled={isSwitchingYouniverse}
                    onChange={(e) => handleSwitchYouniverse(e.target.value)}
                    className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-mono text-cyan-200 border border-white/15 focus:outline-none hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {ownedYouniverses.map((owned) => (
                      <option key={owned.identityId} value={owned.handle} className="bg-zinc-900 text-white">
                        @{owned.handle}
                      </option>
                    ))}
                  </select>
                )}
                {serverEntitlements?.genesis?.isWinner && (
                  <GenesisBadge
                    variant="pill"
                    onClick={() => setGenesisRegistryOpen(true)}
                    className="py-0.5 px-2.5 text-[10px]"
                  />
                )}
                {ownerHasPassword === false && (
                  <button
                    onClick={() => {
                      setOwnerLoginInitialMode("enroll");
                      setIsLoginModalOpen(true);
                    }}
                    className="ml-1 rounded-md bg-indigo-500/25 border border-indigo-400/40 px-2 py-0.5 text-[10px] text-indigo-200 hover:bg-indigo-500/40 transition-colors"
                    title="Establish a permanent password for your Human Continuity identity"
                  >
                    Set Password
                  </button>
                )}
                <button
                  onClick={viewPublicShowcase}
                  className="ml-2 rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-white/70 hover:bg-white/20 hover:text-white transition-colors"
                  title="Switch to Public Showcase Page"
                >
                  Public Page
                </button>
                <a
                  href="https://itsyouonline.com"
                  className="ml-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-cyan-200/80 hover:bg-white/20 hover:text-white transition-colors"
                  title="Go to Portals Gateway"
                >
                  Portals
                </a>
                {serverEntitlements?.foundingAngel?.isMember !== true && (
                  <a
                    href={resolveFoundingMembershipsUrl("/founding-angels")}
                    data-testid="os-founding-memberships-link"
                    className="ml-1 rounded-md bg-amber-400/15 border border-amber-300/30 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-400/25 hover:text-amber-100 transition-colors"
                    title="Explore Founding Memberships"
                  >
                    Founding
                  </a>
                )}
              </div>
            )}

            <Sidebar />
            <VoiceAssistant />
            <VoiceAssistantOverlay />
            <YouuniverseRadioBar />
            <CheckoutHandler />

          </motion.div>
        ) : null}
      </AnimatePresence>
      </main>
      {showGateway && !isFoundingAngelsOffer && !isFoundingAngelsSuccess && !isFoundingAngelsCancel && !isGenesisRegistryRoute && !isClubRoute && !isResetPasswordRoute && !showClaimRoute && !showPublicYouniverse && !showPortalTransition && !subdomainOsActive && (
        <motion.footer
          aria-label="Platform footer links"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.6, duration: 1.2 }}
          className="fixed bottom-6 inset-x-4 z-30 pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[11px] font-mono tracking-[0.2em] uppercase"
        >
          <span className="text-slate-300">The Youniverse · ItsYouOnline.com</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <a
            href={resolveFoundingMembershipsUrl("/founding-angels")}
            onClick={(e) => {
              const target = resolveFoundingMembershipsUrl("/founding-angels");
              if (target.startsWith("/")) {
                e.preventDefault();
                window.history.pushState({}, "", target);
                setCurrentPath(target);
              }
            }}
            data-atom-id="gateway-founding-link"
            data-testid="gateway-founding-memberships-link"
            className="inline-flex min-h-[36px] items-center text-slate-200 hover:text-amber-200 transition-colors whitespace-nowrap py-1 px-1.5 touch-manipulation"
          >
            Founding Memberships
          </a>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <a
            href="https://discord.gg/9WyB8n6jM4"
            target="_blank"
            rel="noopener noreferrer"
            data-atom-id="gateway-discord-link"
            data-testid="gateway-discord-link"
            className="inline-flex min-h-[36px] items-center text-slate-200 hover:text-indigo-200 transition-colors whitespace-nowrap py-1 px-1.5 touch-manipulation"
          >
            Discord
          </a>
        </motion.footer>
      )}
      {/* Verification failure banner — rendered outside the routing AnimatePresence
          so it is visible regardless of current route. */}
      <AnimatePresence>
        {verificationError && (
          <motion.div
            key="verification-error"
            role="alert"
            initial={{ opacity: 0, y: -32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -32 }}
            transition={{ duration: 0.4, ease: "easeOut" }}
            className="fixed top-0 left-0 right-0 z-[60] flex items-center justify-center gap-3 px-4 py-2.5 bg-amber-950/90 border-b border-amber-500/20 backdrop-blur-md"
          >
            <span className="text-xs font-mono tracking-wide text-amber-200">
              {verificationError}
            </span>
            <button
              type="button"
              onClick={() => setVerificationError(null)}
              className="ml-2 inline-flex min-h-[28px] min-w-[28px] items-center justify-center p-1 rounded-md hover:bg-white/10 transition-colors text-amber-200 hover:text-white cursor-pointer"
              aria-label="Dismiss verification warning"
            >
              ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <OwnerLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => {
          setIsLoginModalOpen(false);
          setOwnerLoginInitialMode(undefined);
          setLoginFromSubdomain(null);
        }}
        handle={identity?.username || ''}
        fromSubdomain={loginFromSubdomain}
        onLoginSuccess={handleLoginSuccess}
        initialMode={ownerLoginInitialMode}
      />
      {showArrivalCeremony && identity?.username && (subdomainOsActive || handoffPending) && (
        <ArrivalCeremony
          handle={identity.username}
          onDismiss={() => {
            setShowArrivalCeremony(false);
            if (subdomainOsActive && identity?.username && ownerHasPassword === null) {
              const token = localStorage.getItem("youniverse_session_token") || localStorage.getItem("weaver_jwt");
              fetch(`/api/youniverse/${encodeURIComponent(identity.username)}/context`, {
                credentials: "include",
                headers: token ? { Authorization: `Bearer ${token}` } : {},
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => {
                  if (d?.success && d?.isOwner) {
                    setOwnerHasPassword(typeof d.hasPassword === "boolean" ? d.hasPassword : false);
                    if (Array.isArray(d.ownedYouniverses)) setOwnedYouniverses(d.ownedYouniverses);
                  }
                })
                .catch(() => { });
            }
          }}
          onVerified={handleVerifiedArrival}
          onError={handleHandoffError}
        />
      )}
      {subdomainOsActive &&
        serverEntitlements?.genesis?.isWinner &&
        !showArrivalCeremony &&
        (serverEntitlements.genesis.ceremonyPending || isGenesisReplayOpen) && (
          <GenesisCeremonyModal
            isOpen={true}
            handle={identity?.username || ""}
            mode={isGenesisReplayOpen && !serverEntitlements.genesis.ceremonyPending ? "replay" : "claim"}
            onAcknowledgeComplete={() => {
              markGenesisCeremonySeen();
              setGenesisReplayOpen(false);
            }}
            onCloseReplay={() => setGenesisReplayOpen(false)}
          />
        )}
      <GenesisRegistryModal
        isOpen={isGenesisRegistryOpen}
        onClose={() => setGenesisRegistryOpen(false)}
      />
      <AtomOnboardingTour
        isGatewayActive={showGateway && !isGenesisRegistryRoute && !isClubRoute && !isResetPasswordRoute}
        isFoundingOfferRoute={isFoundingAngelsOffer}
        isSignedIn={landingSignedIn}
        externalSkipSignal={atomSkipSignal}
        onNavigate={(path) => {
          window.history.pushState({}, "", path);
          setCurrentPath(path.split("?")[0].toLowerCase().replace(/\/+$/, "") || "/");
        }}
        onSkip={() => setAtomDemoHandle(null)}
        onDemoInputChange={setAtomDemoHandle}
      />
      <FlowingLight
        isThinking={isClaimLoading}
        particleCount={typeof window !== "undefined" && window.innerWidth < 768 ? 40 : 80}
      />
      <AtomAccessibilityControls />
      <Analytics />
      {!(showGateway || isClubRoute || isFoundingAngelsSuccess || isFoundingAngelsCancel || isFoundingAngelsOffer || isGenesisRegistryRoute) && (
        <PwaInstallPrompt />
      )}
    </>
  );
};

export default App;

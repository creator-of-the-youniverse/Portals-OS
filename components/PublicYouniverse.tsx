import React, { useEffect, useState } from 'react';
import { Globe, Lock, ShieldCheck, Terminal, Cpu, ArrowUpRight } from 'lucide-react';
import { GenesisBadge, GenesisRegistryModal } from './genesis';
import WeaverSandbox from './weaver/WeaverSandbox';
import SovereignBridgeOrb, { type OwnerHomeverseInfo } from './SovereignBridgeOrb';

interface PublicYouniverseProps {
  handle: string;
  onOpenLoginModal: () => void;
}

interface PublicWidget {
  id: string;
  title: string;
  code?: string;
  dependencies?: string[];
  entryFile?: string;
  files?: Record<string, { path: string; content: string; language?: string }>;
  publishedAt?: string | null;
  content?: {
    type: string;
    code?: string;
    dependencies?: string[];
  };
  updatedAt: string;
}

interface PublicErrorState {
  kind: 'unverified' | 'not_found' | 'network';
  message: string;
}

export default function PublicYouniverse({ handle, onOpenLoginModal }: PublicYouniverseProps) {
  const [profile, setProfile] = useState<any>(null);
  const [ownerHomeverse, setOwnerHomeverse] = useState<OwnerHomeverseInfo | null>(null);
  const [widgets, setWidgets] = useState<PublicWidget[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<PublicErrorState | null>(null);
  const [isRegistryOpen, setIsRegistryOpen] = useState(false);
  const [isAtomTourDemo, setIsAtomTourDemo] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('atom_tour') === '1';
  });

  const returnToGatewayUrl = (() => {
    if (typeof window === 'undefined') return 'https://itsyouonline.com/?atom_tour=return';
    const host = window.location.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.vercel.app')) {
      return '/?atom_tour=return';
    }
    return 'https://itsyouonline.com/?atom_tour=return';
  })();

  const genesisBadge = Array.isArray(profile?.badges)
    ? profile.badges.find((b: any) => b?.key === 'genesis_001')
    : null;

  useEffect(() => {
    async function fetchPublicData() {
      try {
        const res = await fetch(`/api/youniverse/${handle}/public`);
        const data = await res.json().catch(() => ({}));

        if (res.ok && data?.success === true && data?.youniverse) {
          setProfile(data.youniverse);
          setOwnerHomeverse(
            data.ownerHomeverse && data.ownerHomeverse.handle
              ? data.ownerHomeverse
              : { handle: data.youniverse.handle, displayName: data.youniverse.displayName }
          );
          setWidgets(Array.isArray(data.publicWidgets) ? data.publicWidgets : []);
          setErrorState(null);
        } else if (
          res.status === 403 ||
          data?.error === 'youniverse_unverified' ||
          data?.status === 'unverified'
        ) {
          setProfile(null);
          setWidgets([]);
          setErrorState({
            kind: 'unverified',
            message: 'This Youniverse is pending identity verification and is not publicly available yet.',
          });
        } else {
          setProfile(null);
          setWidgets([]);
          setErrorState({
            kind: 'not_found',
            message: 'This Youniverse could not be found or is currently unavailable.',
          });
        }
      } catch (err) {
        console.error("Failed to load public profile", err);
        setProfile(null);
        setWidgets([]);
        setErrorState({
          kind: 'network',
          message: 'Network error connecting to sovereign node.',
        });
      } finally {
        setLoading(false);
      }
    }
    fetchPublicData();
  }, [handle]);

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center font-mono">
        <div className="animate-pulse flex items-center gap-2">
          <Terminal className="w-5 h-5 text-emerald-500" />
          <span>Booting sovereign node @{handle}...</span>
        </div>
      </div>
    );
  }

  if (errorState?.kind === 'unverified') {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-200 flex flex-col items-center justify-center p-6 font-mono text-center">
        <div className="max-w-md bg-zinc-900 border border-amber-500/30 rounded-xl p-8 shadow-xl">
          <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold text-white mb-2">Verification Pending</h2>
          <p className="text-zinc-400 text-xs mb-6 leading-relaxed">
            @{handle}.itsyouonline.com has not completed identity verification and is not publicly available yet.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href="https://itsyouonline.com"
              className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs px-4 py-2 rounded-md transition-colors"
            >
              Return to Gateway <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <button
              onClick={onOpenLoginModal}
              className="inline-flex items-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs px-4 py-2 rounded-md transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              Owner Access
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (errorState || !profile) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-200 flex flex-col items-center justify-center p-6 font-mono text-center">
        <div className="max-w-md bg-zinc-900 border border-zinc-800 rounded-xl p-8 shadow-xl">
          <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-4 font-bold text-lg">
            !
          </div>
          <h2 className="text-lg font-semibold text-white mb-2">Node Unreachable</h2>
          <p className="text-zinc-400 text-xs mb-6 leading-relaxed">
            {errorState?.message || 'This Youniverse is currently unavailable.'}
          </p>
          <a
            href="https://itsyouonline.com"
            className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs px-4 py-2 rounded-md transition-colors"
          >
            Return to Gateway <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-zinc-950">
      {/* Top Sovereign Navigation Header */}
      <header className="border-b border-zinc-800/80 px-6 py-4 flex items-center justify-between bg-zinc-900/40 backdrop-blur-md sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-600 flex items-center justify-center text-zinc-950 font-bold shadow-lg shadow-emerald-950/50 font-mono">
            {handle.charAt(0).toUpperCase()}
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-200">@{profile?.handle || handle}.itsyouonline.com</h1>
            <p className="text-xs text-zinc-500 font-mono">Sovereign Decentralized Node</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <a 
            href="https://itsyouonline.com" 
            className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 transition-colors font-mono"
          >
            <Globe className="w-3.5 h-3.5 text-zinc-500" />
            Gateway
          </a>
          <button
            onClick={onOpenLoginModal}
            className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-3.5 py-1.5 rounded-md border border-zinc-700 flex items-center gap-1.5 transition-all font-mono shadow-sm"
          >
            <Lock className="w-3 h-3 text-emerald-400" />
            Owner Access
          </button>
        </div>
      </header>

      {/* Main Hero Section */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-16">
        <section className="text-center max-w-2xl mx-auto mb-16">
          <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-mono shadow-inner">
              <ShieldCheck className="w-3.5 h-3.5" /> Verified Sovereign Instance • {profile?.type || 'STANDARD'}
            </div>
            {genesisBadge && (
              <GenesisBadge
                variant="pill"
                awardedAt={genesisBadge.awardedAt}
                onClick={() => setIsRegistryOpen(true)}
              />
            )}
          </div>
          {genesisBadge && (
            <div className="mb-6 text-left max-w-lg mx-auto">
              <GenesisBadge
                variant="card"
                handle={profile?.handle || handle}
                awardedAt={genesisBadge.awardedAt}
                onClick={() => setIsRegistryOpen(true)}
              />
            </div>
          )}
          <h2 className="text-4xl font-extrabold tracking-tight text-white mb-4">
            Welcome to @{handle}'s Digital Domain
          </h2>
          <p className="text-zinc-400 text-sm leading-relaxed">
            An independent autonomous node powered by Portals OS and intelligent micro-utilities. Operating securely on the itsyouonline.com network.
          </p>
        </section>

        {/* Public Applets & Artifacts Showcase */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-zinc-800 pb-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-emerald-500" /> Published Public Applets ({widgets.length})
            </h3>
            <span className="text-xs text-zinc-600 font-mono">Read-Only View</span>
          </div>

          {widgets.length === 0 ? (
            <div className="text-center py-16 border border-dashed border-zinc-800/80 rounded-xl bg-zinc-900/20">
              <p className="text-zinc-500 text-xs font-mono">No public applets published to this node yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {widgets.map((widget) => {
                const widgetCode = widget.code ?? widget.content?.code ?? null;
                return (
                  <div 
                    key={widget.id}
                    className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-5 hover:border-zinc-700 transition-all flex flex-col justify-between shadow-lg"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h4 className="font-semibold text-sm text-zinc-200 truncate">{widget.title}</h4>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                          Published
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 font-mono mb-3">
                        {widget.content?.type || 'REACT_WIDGET'} • ID: {widget.id.slice(0, 8)}
                      </p>
                      <div className="h-56 w-full rounded-lg overflow-hidden border border-zinc-800/90 bg-zinc-950/90">
                        <WeaverSandbox
                          code={widgetCode}
                          componentName={widget.title}
                          files={widget.files ?? null}
                          entryFile={widget.entryFile}
                        />
                      </div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400 font-mono">
                      <span className="text-emerald-500/80">● Live</span>
                      <span className="text-zinc-500">{new Date(widget.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-900/80 py-6 text-center text-xs text-zinc-600 font-mono bg-zinc-950">
        Powered by Portals OS • Secure Sovereign Architecture
      </footer>

      <GenesisRegistryModal
        isOpen={isRegistryOpen}
        onClose={() => setIsRegistryOpen(false)}
      />

      <SovereignBridgeOrb
        currentHandle={profile?.handle || handle}
        ownerHomeverse={ownerHomeverse}
        onOpenOwnerLogin={onOpenLoginModal}
      />

      {isAtomTourDemo && (
        <div
          data-testid="atom-youniverse-tour-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] w-[92vw] max-w-lg rounded-2xl border border-cyan-400/35 bg-[#060913]/95 p-4 backdrop-blur-xl shadow-[0_16px_50px_rgba(0,0,0,0.85)]"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">
                Atom · Back of House Preview
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsAtomTourDemo(false)}
              className="text-[10px] font-mono uppercase tracking-wider text-white/45 hover:text-white transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs leading-relaxed text-white/85">
            This is the Public Face of <span className="font-mono text-cyan-200">@{handle}.itsyouonline.com</span>. When you own a Youniverse, use the Sovereign Bridge Orb in the corner to enter Back of House / Owner Face — where Weaver, Oracle, Nexus, NotNotes, and Younique Archives live.
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <a
              href={returnToGatewayUrl}
              data-testid="atom-tour-return-gateway"
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-cyan-100 hover:bg-cyan-500/25 transition-colors"
            >
              Return to Portals Gateway -&gt;
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

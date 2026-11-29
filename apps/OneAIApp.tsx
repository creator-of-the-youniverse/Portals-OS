import React, { useState, useEffect, useCallback, useRef } from "react";
import { AppProps } from "../types";
import {
  Brain,
  HardDrive,
  Shield,
  Radio,
  MessageSquare,
  ExternalLink,
  BookOpen,
  RotateCw,
  CheckCircle2,
  Send,
} from "lucide-react";
import { motion } from "framer-motion";
import { CLUB_YOUNIVERSE_URL } from "../lib/clubYouniverse";
import { BOOKS_OS_HOST, buildBooksOsAppUrl } from "../lib/booksOsApp";
import { useKernel } from "../store/kernel";
import { useYouniverse } from "../components/YouniverseProvider";
import { chatWithAtom, type AtomChatTurn } from "../lib/oneai";
import {
  createAtomArchiveSession,
  getActiveAtomSession,
  setActiveAtomSession,
  type AtomArchivedMemory,
} from "../lib/atomArchiveObserver";

function getChatStorageKey(handle?: string): string {
  const clean = String(handle ?? "guest")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_-]/g, "");
  return `atom_chat_v1:${clean || "guest"}`;
}

function buildInitialGreeting(handle?: string, archives: AtomArchivedMemory[] = []): AtomChatTurn {
  const prefix = handle ? `@${handle}` : "your Youniverse";
  if (archives.length > 0) {
    const latest = archives[0];
    return {
      role: "atom",
      text: `Hey. I'm Atom — pinned #0001 on ${prefix}. I remember your latest Books OS entry "${latest.title}" (${latest.bookId}). What are we building next?`,
    };
  }
  return {
    role: "atom",
    text: `Hey. I'm Atom — pinned #0001 on ${prefix}. Everything we explore and create here writes into your own Books OS vault across your 80-year arc.`,
  };
}

const OneAIApp: React.FC<AppProps> = () => {
  const { identity } = useYouniverse();
  const openWindow = useKernel((s) => s.openWindow);
  const handle = identity?.username || undefined;
  const chatStorageKey = getChatStorageKey(handle);

  const openBooksOs = useCallback(
    (params?: {
      towerId?: string;
      shelfId?: string;
      bookId?: string;
      pageId?: string;
      recordId?: string;
    }) => {
      openWindow("booksOs", { width: 1180, height: 760 }, { handle, ...params });
    },
    [handle, openWindow]
  );

  const [archives, setArchives] = useState<AtomArchivedMemory[]>([]);
  const [loadingVault, setLoadingVault] = useState(false);
  const [messages, setMessages] = useState<AtomChatTurn[]>(() => {
    try {
      const saved = localStorage.getItem(chatStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [buildInitialGreeting(handle)];
  });
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [archiveStatus, setArchiveStatus] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const ensureSession = useCallback(() => {
    const scope = (handle || "guest").toLowerCase();
    let session = getActiveAtomSession();
    if (!session || session.scopeKey !== scope) {
      session = createAtomArchiveSession({ scopeKey: scope });
      setActiveAtomSession(session);
    }
    return session;
  }, [handle]);

  const loadVault = useCallback(async () => {
    setLoadingVault(true);
    try {
      const session = ensureSession();
      session.resetAuthBackoff();
      const res = await session.hydrateFromArchive({ limit: 15 });
      if (res.ok) {
        setArchives(res.archives);
      } else {
        setArchives(session.getHydratedArchives());
      }
    } finally {
      setLoadingVault(false);
    }
  }, [ensureSession]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  useEffect(() => {
    try {
      localStorage.setItem(chatStorageKey, JSON.stringify(messages.slice(-40)));
    } catch {
      // Ignore storage errors
    }
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatStorageKey]);

  const commitConversationToBooksOs = useCallback(
    async (turns: AtomChatTurn[], force = true) => {
      const session = ensureSession();
      const lastUser = [...turns].reverse().find((t) => t.role === "user");
      const lastAtom = [...turns].reverse().find((t) => t.role === "atom");
      if (lastUser) {
        session.record({
          kind: "interaction",
          label: `Asked Atom: ${lastUser.text}`,
        });
      }
      if (lastAtom) {
        session.record({
          kind: "atom_hint",
          label: `Atom replied: ${lastAtom.text}`,
        });
      }
      session.resetAuthBackoff();
      const result = await session.flush({ force, handle });
      if (result.ok) {
        const badge = result.badge as { bookId?: string } | undefined;
        setArchiveStatus(
          badge?.bookId
            ? `Saved to Books OS (${badge.bookId})`
            : "Saved to Books OS"
        );
        void loadVault();
      }
    },
    [ensureSession, handle, loadVault]
  );

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isSending) return;

    const nextHistory: AtomChatTurn[] = [...messages, { role: "user", text }];
    setMessages(nextHistory);
    setInput("");
    setIsSending(true);
    setArchiveStatus(null);

    try {
      const session = ensureSession();
      const memoryContext = session.getMemoryContextSummary(handle);
      const { reply } = await chatWithAtom({
        message: text,
        history: nextHistory,
        handle,
        memoryContext,
      });

      const updated: AtomChatTurn[] = [...nextHistory, { role: "atom", text: reply }];
      setMessages(updated);
      void commitConversationToBooksOs(updated, true);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#030305] text-white font-sans selection:bg-purple-900/50">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row items-center justify-between px-6 py-4 border-b border-white/5 bg-black/40 gap-3">
        <div className="flex items-center gap-4">
          <div className="relative">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center shadow-[0_0_20px_rgba(147,51,234,0.3)]">
              <Brain className="w-6 h-6 text-white" />
            </div>
            <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 rounded-full border-2 border-[#030305]" />
          </div>
          <div>
            <h2 className="text-xl font-black tracking-widest uppercase">Atom</h2>
            <div className="flex items-center gap-2 text-[10px] font-mono text-purple-400">
              <span>{handle ? `@${handle} · ONE AI` : "80-YEAR SOVEREIGN ONEAI"}</span>
              <span className="w-1 h-1 rounded-full bg-white/30" />
              <span className="text-emerald-400">CONTINUITY ACTIVE</span>
            </div>
          </div>
        </div>

        {/* Core Pillars + Manual Commit */}
        <div className="flex flex-wrap items-center gap-2.5">
          {archiveStatus && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{archiveStatus}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => void commitConversationToBooksOs(messages, true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[10px] font-bold tracking-wider text-cyan-300 transition-colors cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>ARCHIVE TO BOOKS OS</span>
          </button>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10">
            <Shield className="w-4 h-4 text-amber-400" />
            <span className="text-[10px] font-bold tracking-wider text-amber-400">YOUR KEYS</span>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Chat / Interaction Area */}
        <div className="flex-1 flex flex-col border-r border-white/5 min-w-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
            {messages.map((msg, i) => (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key={i}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl p-4 ${
                    msg.role === "user"
                      ? "bg-purple-600/20 border border-purple-500/30 text-purple-100"
                      : "bg-white/5 border border-white/10 text-white/85"
                  }`}
                >
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                </div>
              </motion.div>
            ))}
            {isSending && (
              <div className="flex justify-start">
                <div className="rounded-2xl px-4 py-3 bg-white/5 border border-white/10 text-xs font-mono text-cyan-300/70 animate-pulse">
                  Atom is thinking across your Books OS memory...
                </div>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          <div className="p-4 border-t border-white/5 bg-black/20">
            <div className="relative flex items-center gap-2">
              <div className="relative flex-1 flex items-center">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void handleSend()}
                  disabled={isSending}
                  placeholder={`Speak with Atom${handle ? ` on @${handle}` : ""}...`}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 pl-12 text-sm text-white placeholder-white/30 focus:outline-none focus:border-purple-500/50 transition-colors"
                />
                <MessageSquare className="absolute left-4 w-5 h-5 text-white/30" />
              </div>
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={isSending || !input.trim()}
                className="p-3 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-600 hover:from-purple-500 hover:to-cyan-500 disabled:opacity-40 text-white transition-all cursor-pointer"
                title="Send to Atom"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Sidebar Context — Live Books OS Memory Vault */}
        <div className="w-80 bg-black/30 p-5 flex flex-col gap-4 overflow-y-auto">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-900/40 to-purple-900/40 border border-purple-500/20 shadow-lg">
            <h3 className="text-xs font-black tracking-[0.2em] uppercase text-purple-300 mb-1.5">
              The Long Game
            </h3>
            <p className="text-xs text-purple-100/70 leading-relaxed mb-3">
              Every conversation, build, and milestone stays sealed inside{" "}
              <span className="text-cyan-300 font-mono">{handle ? `@${handle}` : "your"}</span>{" "}
              sovereign Books OS vault.
            </p>
            <div className="h-1.5 w-full bg-black/50 rounded-full overflow-hidden">
              <div className="h-full w-1/4 bg-purple-500 rounded-full shadow-[0_0_10px_rgba(168,85,247,1)]" />
            </div>
            <div className="mt-1.5 text-[9px] font-mono text-purple-400 text-right">
              YEAR 1 OF 80
            </div>
          </div>

          {/* Books OS Vault */}
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold tracking-[0.18em] uppercase text-cyan-300/80 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Books OS Memory ({archives.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => void loadVault()}
                disabled={loadingVault}
                className="p-1 rounded hover:bg-white/10 text-white/40 hover:text-white transition-colors cursor-pointer"
                title="Refresh Books OS archives"
              >
                <RotateCw className={`w-3 h-3 ${loadingVault ? "animate-spin" : ""}`} />
              </button>
            </div>

            <div className="flex items-center gap-2 mb-3">
              <button
                type="button"
                onClick={() => openBooksOs()}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/20 to-cyan-500/20 border border-amber-400/35 hover:border-amber-300/60 hover:from-amber-500/30 hover:to-cyan-500/30 text-xs font-semibold text-amber-200 transition-all cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-300" />
                <span>Enter Books OS</span>
              </button>
              <a
                href={buildBooksOsAppUrl({ handle })}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open full app at ${BOOKS_OS_HOST}`}
                className="p-2 rounded-xl bg-white/5 border border-white/10 hover:border-cyan-400/40 text-white/60 hover:text-cyan-300 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {archives.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] text-[11px] text-white/40 font-mono leading-relaxed">
                No archived chronicles loaded yet. Keep building or click{" "}
                <span className="text-cyan-300">Archive to Books OS</span> to write your first entry.
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto pr-1 max-h-60">
                {archives.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() =>
                      openBooksOs({
                        towerId: entry.towerId,
                        shelfId: entry.shelfId,
                        bookId: entry.bookId,
                        pageId: entry.pageId ?? undefined,
                        recordId: entry.id,
                      })
                    }
                    title={`Open ${entry.bookId || entry.shelfId} in Books OS`}
                    className="w-full text-left p-3 rounded-xl bg-white/5 border border-white/10 hover:border-amber-400/40 hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/20">
                        {entry.bookId || entry.shelfId}
                      </span>
                      <span className="text-[9px] font-mono text-white/35">
                        {entry.createdAt ? entry.createdAt.slice(0, 10) : ""}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-white/90 truncate">
                      {entry.title}
                    </div>
                    {entry.summary && (
                      <div className="text-[10px] text-white/50 mt-0.5 line-clamp-2">
                        {entry.summary}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Club Youniverse Link */}
          <div>
            <h3 className="text-xs font-bold tracking-[0.2em] uppercase text-white/40 mb-2">
              Live Connection
            </h3>
            <a
              href={CLUB_YOUNIVERSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group relative flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 hover:border-cyan-500/40 transition-all overflow-hidden"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-cyan-500/0 via-cyan-500/10 to-purple-500/10 opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="relative z-10 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-black border border-white/20 flex items-center justify-center">
                  <Radio className="w-4 h-4 text-cyan-400 group-hover:animate-pulse" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Club Youniverse</div>
                  <div className="text-[10px] text-white/50 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />{" "}
                    clubyouniverse.itsyouonline.com
                  </div>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-white/30 group-hover:text-cyan-400 relative z-10 transition-colors" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OneAIApp;

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, FolderPlus, Lock, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useAccessibleDialog } from "../../hooks/useAccessibleDialog";
import type {
  ConstellationCollectionRecord,
  ConstellationLayoutMode,
  ConstellationRecord,
  PublicStarDTO,
  StarOverrideRecord,
} from "../../lib/starfieldConstellations";

const COLOR_SWATCHES = ["#38bdf8", "#a855f7", "#34d399", "#fbbf24", "#f472b6", "#f87171"];
const ICON_CHOICES = ["✦", "★", "◈", "◇", "✧", "⬡"];

export interface ConstellationManagerModalProps {
  isOpen: boolean;
  stars: PublicStarDTO[];
  constellations: ConstellationRecord[];
  collections: ConstellationCollectionRecord[];
  initialTab?: "constellations" | "collections";
  initialConstellationId?: string | null;
  initialStarHandle?: string | null;
  activeCollectionFilter: string | null;
  onSelectCollectionFilter: (collectionId: string | null) => void;
  onClose: () => void;
  onCreateConstellation: (input: {
    name?: string;
    description?: string;
    color?: string;
    icon?: string;
    collectionId?: string;
    starHandles?: string[];
  }) => Promise<{ ok: boolean; error?: string; createdId?: string }>;
  onUpdateConstellationMeta: (
    constellationId: string,
    patch: {
      name?: string | null;
      description?: string | null;
      color?: string | null;
      icon?: string | null;
      visibility?: "private";
      collectionId?: string | null;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteConstellation: (constellationId: string) => Promise<{ ok: boolean; error?: string }>;
  onReorderStars: (
    constellationId: string,
    orderedHandles: string[]
  ) => Promise<{ ok: boolean; error?: string }>;
  onReleaseStar: (handle: string) => Promise<{ ok: boolean; error?: string }>;
  onAssignStar: (
    handle: string,
    constellationId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onApplyLayout: (
    constellationId: string,
    layout: ConstellationLayoutMode
  ) => Promise<{ ok: boolean; error?: string }>;
  onStartShaping: (constellationId: string) => void;
  onCreateCollection: (input: {
    name: string;
    description?: string;
    color?: string;
    icon?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateCollection: (
    collectionId: string,
    patch: { name?: string; description?: string | null; color?: string | null; icon?: string | null }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEmptyCollection: (collectionId: string) => Promise<{ ok: boolean; error?: string }>;
}

export const ConstellationManagerModal: React.FC<ConstellationManagerModalProps> = ({
  isOpen,
  stars,
  constellations,
  collections,
  initialTab = "constellations",
  initialConstellationId = null,
  initialStarHandle = null,
  activeCollectionFilter,
  onSelectCollectionFilter,
  onClose,
  onCreateConstellation,
  onUpdateConstellationMeta,
  onDeleteConstellation,
  onReorderStars,
  onReleaseStar,
  onAssignStar,
  onApplyLayout,
  onStartShaping,
  onCreateCollection,
  onUpdateCollection,
  onDeleteEmptyCollection,
}) => {
  const [tab, setTab] = useState<"constellations" | "collections">(initialTab);
  const [selectedId, setSelectedId] = useState<string | null>(initialConstellationId);
  const [creatingNew, setCreatingNew] = useState(Boolean(initialStarHandle && !initialConstellationId));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Constellation form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("#38bdf8");
  const [icon, setIcon] = useState("✦");
  const [collectionId, setCollectionId] = useState("");
  const [starToAdd, setStarToAdd] = useState("");

  // Collection form state
  const [newColName, setNewColName] = useState("");
  const [newColDesc, setNewColDesc] = useState("");
  const [newColColor, setNewColColor] = useState("#38bdf8");
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editColName, setEditColName] = useState("");
  const [editColDesc, setEditColDesc] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setSelectedId(initialConstellationId ?? constellations[0]?.id ?? null);
    setCreatingNew(Boolean(initialStarHandle && !initialConstellationId));
    setErrorMsg(null);
    setConfirmDeleteId(null);
    if (initialStarHandle && !initialConstellationId) {
      setName("");
      setDescription("");
      setColor("#38bdf8");
      setIcon("✦");
      setCollectionId("");
    }
  }, [isOpen, initialTab, initialConstellationId, initialStarHandle]);

  const selectedConstellation = useMemo(
    () => constellations.find((c) => c.id === selectedId) ?? null,
    [constellations, selectedId]
  );

  useEffect(() => {
    if (!isOpen || creatingNew || !selectedConstellation) return;
    setName(selectedConstellation.name ?? "");
    setDescription(selectedConstellation.description ?? "");
    setColor(selectedConstellation.color ?? "#38bdf8");
    setIcon(selectedConstellation.icon ?? "✦");
    setCollectionId(selectedConstellation.collectionId ?? "");
    setConfirmDeleteId(null);
  }, [isOpen, creatingNew, selectedConstellation]);

  const managerDialogRef = useRef<HTMLDivElement>(null);

  useAccessibleDialog({
    isOpen,
    containerRef: managerDialogRef,
    onClose,
  });

  const filteredConstellations = useMemo(() => {
    if (!activeCollectionFilter) return constellations;
    if (activeCollectionFilter === "__unorganized__") {
      return constellations.filter((c) => !c.collectionId);
    }
    return constellations.filter((c) => c.collectionId === activeCollectionFilter);
  }, [constellations, activeCollectionFilter]);

  const unassignedStars = useMemo(() => {
    const assigned = new Set<string>();
    for (const c of constellations) {
      for (const h of c.starHandles) assigned.add(h.toLowerCase());
    }
    return stars.filter((s) => !assigned.has(s.handle.toLowerCase()));
  }, [stars, constellations]);

  if (!isOpen) return null;

  const handleSaveConstellation = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (creatingNew) {
      const res = await onCreateConstellation({
        name: name || "My Ideas",
        description,
        color,
        icon,
        collectionId: collectionId || undefined,
        starHandles: initialStarHandle ? [initialStarHandle] : [],
      });
      if (!res.ok) {
        setErrorMsg(res.error || "Could not save constellation.");
        return;
      }
      setCreatingNew(false);
      if (res.createdId) setSelectedId(res.createdId);
      return;
    }
    if (!selectedConstellation) return;
    const res = await onUpdateConstellationMeta(selectedConstellation.id, {
      name,
      description,
      color,
      icon,
      visibility: "private",
      collectionId: collectionId || null,
    });
    if (!res.ok) {
      setErrorMsg(res.error || "Could not update constellation.");
    }
  };

  const moveStar = async (index: number, delta: -1 | 1) => {
    if (!selectedConstellation) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= selectedConstellation.starHandles.length) return;
    const next = [...selectedConstellation.starHandles];
    const [item] = next.splice(index, 1);
    next.splice(nextIdx, 0, item);
    const res = await onReorderStars(selectedConstellation.id, next);
    if (!res.ok) setErrorMsg(res.error || "Could not reorder stars.");
  };

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={managerDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="constellation-manager-heading"
        data-atom-id="constellation-manager"
        data-atom-container="true"
        data-testid="constellation-manager-modal"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#060a15]/95 text-white shadow-[0_24px_80px_rgba(0,0,0,0.9)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-300" aria-hidden="true" />
            <h2 id="constellation-manager-heading" className="font-mono text-sm font-bold tracking-wide text-white">
              Starfield · Collections &amp; Constellations
            </h2>
          </div>
          <div role="tablist" aria-label="Manager sections" className="flex items-center gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "constellations"}
              onClick={() => setTab("constellations")}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 font-mono text-xs cursor-pointer ${
                tab === "constellations"
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Constellations ({constellations.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "collections"}
              onClick={() => setTab("collections")}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 font-mono text-xs cursor-pointer ${
                tab === "collections"
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Collections ({collections.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close manager"
              className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="border-b border-rose-500/30 bg-rose-950/50 px-4 py-2 font-mono text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {tab === "constellations" ? (
          <div className="flex flex-1 min-h-0 flex-col sm:flex-row overflow-hidden">
            {/* Sidebar list */}
            <div data-scrollable="true" className="w-full sm:w-60 shrink-0 border-b sm:border-b-0 sm:border-r border-white/10 p-3 flex flex-col gap-2 overflow-y-auto max-h-48 sm:max-h-none">
              <div className="flex items-center justify-between gap-2">
                <select
                  aria-label="Filter by collection"
                  value={activeCollectionFilter ?? ""}
                  onChange={(e) => onSelectCollectionFilter(e.target.value || null)}
                  className="w-full rounded-lg border border-white/15 bg-black/50 px-2 py-1.5 font-mono text-[11px] text-white/85"
                >
                  <option value="">All Starfield</option>
                  <option value="__unorganized__">Unorganized</option>
                  {collections.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.icon ? `${col.icon} ` : ""}{col.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="new-constellation-btn"
                  onClick={() => {
                    setCreatingNew(true);
                    setName("");
                    setDescription("");
                    setColor("#38bdf8");
                    setIcon("✦");
                    setCollectionId(
                      activeCollectionFilter && activeCollectionFilter !== "__unorganized__"
                        ? activeCollectionFilter
                        : ""
                    );
                  }}
                  title="New constellation"
                  aria-label="Create new constellation"
                  className="shrink-0 inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 p-1.5 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {filteredConstellations.length === 0 ? (
                <p className="py-4 text-center font-mono text-[11px] text-slate-300">
                  No constellations in this view yet.
                </p>
              ) : (
                <div className="space-y-1">
                  {filteredConstellations.map((c) => {
                    const active = !creatingNew && c.id === selectedId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCreatingNew(false);
                          setSelectedId(c.id);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left font-mono text-xs cursor-pointer ${
                          active
                            ? "border border-cyan-400/40 bg-cyan-500/15 text-white"
                            : "border border-transparent hover:bg-white/5 text-white/75"
                        }`}
                      >
                        <span className="truncate flex items-center gap-1.5">
                          <span style={{ color: c.color || "#38bdf8" }}>{c.icon || "✦"}</span>
                          <span className="truncate">{c.name || "Untitled"}</span>
                        </span>
                        <span className="text-[10px] text-white/45">{c.starHandles.length}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Editor Pane */}
            <div data-scrollable="true" className="flex-1 overflow-y-auto p-4 space-y-4">
              {!creatingNew && !selectedConstellation ? (
                <div className="py-10 text-center font-mono text-xs text-white/50">
                  Select a constellation or click + to create one (e.g. My Ideas, Family, Dreams, Business, Projects).
                </div>
              ) : (
                <form onSubmit={handleSaveConstellation} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-200">
                      {creatingNew ? "Create Constellation" : "Constellation Identity"}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-white/60">
                      <Lock className="h-2.5 w-2.5" /> Private (Owner Only)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="constellation-name-input" className="block font-mono text-[10px] uppercase text-slate-300 mb-1">
                        Name
                      </label>
                      <input
                        id="constellation-name-input"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="My Ideas, Family, Dreams, Business, Projects"
                        maxLength={80}
                        className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-400/60 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="constellation-collection-select" className="block font-mono text-[10px] uppercase text-slate-300 mb-1">
                        Collection
                      </label>
                      <select
                        id="constellation-collection-select"
                        value={collectionId}
                        onChange={(e) => setCollectionId(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-white"
                      >
                        <option value="">Unorganized (Starfield)</option>
                        {collections.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.icon ? `${col.icon} ` : ""}{col.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="constellation-description-input" className="block font-mono text-[10px] uppercase text-slate-300 mb-1">
                      Description
                    </label>
                    <input
                      id="constellation-description-input"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Optional note about this constellation"
                      maxLength={280}
                      className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-400/60 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase text-slate-300 mr-1">Color</span>
                      {COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setColor(swatch)}
                          aria-label={`Color ${swatch}`}
                          aria-pressed={color === swatch}
                          className={`h-6 w-6 rounded-full border cursor-pointer ${
                            color === swatch ? "border-white scale-110" : "border-white/25"
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[10px] uppercase text-white/55 mr-1">Symbol</span>
                      {ICON_CHOICES.map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => setIcon(sym)}
                          className={`rounded-md px-2 py-0.5 text-xs cursor-pointer ${
                            icon === sym
                              ? "border border-cyan-400/50 bg-cyan-500/20 text-cyan-100"
                              : "border border-white/10 text-white/60 hover:text-white"
                          }`}
                        >
                          {sym}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      data-testid="save-constellation-meta-btn"
                      className="rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3.5 py-1.5 font-mono text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                    >
                      {creatingNew ? "Create Constellation" : "Save Details"}
                    </button>

                    {!creatingNew && selectedConstellation && (
                      <>
                        <button
                          type="button"
                          data-testid="open-shaper-btn"
                          onClick={() => {
                            onStartShaping(selectedConstellation.id);
                            onClose();
                          }}
                          className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 font-mono text-xs text-sky-100 hover:bg-sky-500/25 cursor-pointer"
                        >
                          Shape on Sky
                        </button>

                        {confirmDeleteId === selectedConstellation.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await onDeleteConstellation(selectedConstellation.id);
                              if (!res.ok) setErrorMsg(res.error || "Delete failed.");
                              setConfirmDeleteId(null);
                            }}
                            className="rounded-lg border border-rose-400/50 bg-rose-500/25 px-3 py-1.5 font-mono text-xs text-rose-100 cursor-pointer"
                          >
                            Confirm Delete (Keeps Stars)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedConstellation.id)}
                            className="rounded-lg border border-white/10 px-3 py-1.5 font-mono text-xs text-rose-300/80 hover:bg-rose-500/15 cursor-pointer"
                          >
                            Delete Constellation
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </form>
              )}

              {/* Layout & Members */}
              {!creatingNew && selectedConstellation && (
                <div className="border-t border-white/10 pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-white/55">
                      Layout ({selectedConstellation.layout || "freeform"})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(["freeform", "circular", "spiral", "grid"] as ConstellationLayoutMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`modal-layout-${mode}`}
                          onClick={async () => {
                            const res = await onApplyLayout(selectedConstellation.id, mode);
                            if (!res.ok) setErrorMsg(res.error || "Layout update failed.");
                          }}
                          className={`rounded-md border px-2.5 py-1 font-mono text-[11px] capitalize cursor-pointer ${
                            (selectedConstellation.layout || "freeform") === mode
                              ? "border-cyan-400/50 bg-cyan-500/20 text-cyan-100"
                              : "border-white/10 bg-white/5 text-white/70 hover:text-white"
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-white/55">
                        Member Stars ({selectedConstellation.starHandles.length})
                      </span>
                      {unassignedStars.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label="Add star to constellation"
                            value={starToAdd}
                            onChange={(e) => setStarToAdd(e.target.value)}
                            className="rounded-md border border-white/15 bg-black/60 px-2 py-1 font-mono text-[11px] text-white"
                          >
                            <option value="">Add unassigned star...</option>
                            {unassignedStars.map((s) => (
                              <option key={s.handle} value={s.handle}>
                                @{s.handle}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!starToAdd}
                            onClick={async () => {
                              if (!starToAdd) return;
                              const res = await onAssignStar(starToAdd, selectedConstellation.id);
                              if (!res.ok) setErrorMsg(res.error || "Assign failed.");
                              setStarToAdd("");
                            }}
                            className="rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 py-1 font-mono text-[11px] text-cyan-200 disabled:opacity-40 cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </div>

                    {selectedConstellation.starHandles.length === 0 ? (
                      <p className="font-mono text-xs text-white/45">No stars in this constellation yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedConstellation.starHandles.map((h, i) => (
                          <div
                            key={h}
                            className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-xs"
                          >
                            <span className="truncate text-white">@{h}</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={i === 0}
                                onClick={() => void moveStar(i, -1)}
                                aria-label={`Move @${h} up`}
                                className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={i === selectedConstellation.starHandles.length - 1}
                                onClick={() => void moveStar(i, 1)}
                                aria-label={`Move @${h} down`}
                                className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await onReleaseStar(h);
                                  if (!res.ok) setErrorMsg(res.error || "Release failed.");
                                }}
                                className="ml-1 min-h-[28px] rounded-md border border-white/15 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/15 cursor-pointer"
                              >
                                Release
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Collections Tab */
          <div data-scrollable="true" className="flex-1 overflow-y-auto p-4 space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErrorMsg(null);
                if (!newColName.trim()) {
                  setErrorMsg("Collection name is required.");
                  return;
                }
                const res = await onCreateCollection({
                  name: newColName.trim(),
                  description: newColDesc.trim() || undefined,
                  color: newColColor,
                });
                if (!res.ok) {
                  setErrorMsg(res.error || "Could not create collection.");
                  return;
                }
                setNewColName("");
                setNewColDesc("");
              }}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5"
            >
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-cyan-200">
                <FolderPlus className="h-4 w-4" /> Create Collection
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label="New collection name"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Collection name (e.g. Creative Worlds)"
                  maxLength={80}
                  className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white"
                />
                <input
                  type="text"
                  aria-label="New collection description"
                  value={newColDesc}
                  onChange={(e) => setNewColDesc(e.target.value)}
                  placeholder="Optional description"
                  maxLength={280}
                  className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={`Collection color ${swatch}`}
                      aria-pressed={newColColor === swatch}
                      onClick={() => setNewColColor(swatch)}
                      className={`h-6 w-6 rounded-full border cursor-pointer ${
                        newColColor === swatch ? "border-white scale-110" : "border-white/25"
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  data-testid="create-collection-btn"
                  className="rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 py-1 font-mono text-xs text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  Create Collection
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {collections.length === 0 ? (
                <p className="py-6 text-center font-mono text-xs text-white/45">
                  No collections yet. Existing unorganized constellations stay safe in the main Starfield.
                </p>
              ) : (
                collections.map((col) => {
                  const memberConstellations = constellations.filter((c) => c.collectionId === col.id);
                  const isEditing = editingColId === col.id;
                  return (
                    <div
                      key={col.id}
                      className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2"
                    >
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            aria-label="Edit collection name"
                            value={editColName}
                            onChange={(e) => setEditColName(e.target.value)}
                            className="flex-1 min-w-[140px] rounded-md border border-white/15 bg-black/60 px-2.5 py-1 font-mono text-xs text-white"
                          />
                          <input
                            type="text"
                            aria-label="Edit collection description"
                            value={editColDesc}
                            onChange={(e) => setEditColDesc(e.target.value)}
                            placeholder="Description"
                            className="flex-1 min-w-[160px] rounded-md border border-white/15 bg-black/60 px-2.5 py-1 font-mono text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await onUpdateCollection(col.id, {
                                name: editColName,
                                description: editColDesc,
                              });
                              if (!res.ok) setErrorMsg(res.error || "Update failed.");
                              setEditingColId(null);
                            }}
                            className="rounded-md bg-cyan-500/20 border border-cyan-400/40 px-2.5 py-1 font-mono text-xs text-cyan-100 cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-white">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: col.color || "#38bdf8" }}
                              />
                              <span>{col.name}</span>
                              <span className="text-[10px] text-white/45">
                                ({memberConstellations.length} constellation{memberConstellations.length === 1 ? "" : "s"})
                              </span>
                            </div>
                            {col.description && (
                              <p className="mt-0.5 text-[11px] text-white/60">{col.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCollectionFilter(col.id);
                                setTab("constellations");
                              }}
                              className="rounded-md border border-white/10 px-2 py-1 font-mono text-[10px] text-cyan-200 hover:bg-white/5 cursor-pointer"
                            >
                              Filter Sky
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingColId(col.id);
                                setEditColName(col.name);
                                setEditColDesc(col.description ?? "");
                              }}
                              className="rounded-md border border-white/10 px-2 py-1 font-mono text-[10px] text-white/75 hover:bg-white/5 cursor-pointer"
                            >
                              Rename
                            </button>
                              <button
                              type="button"
                              disabled={memberConstellations.length > 0}
                              aria-label={`Delete empty collection ${col.name}`}
                              title={
                                memberConstellations.length > 0
                                  ? "Remove constellations from this collection before deleting"
                                  : "Delete empty collection"
                              }
                              onClick={async () => {
                                const res = await onDeleteEmptyCollection(col.id);
                                if (!res.ok) setErrorMsg(res.error || "Cannot delete non-empty collection.");
                              }}
                              className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md border border-white/15 p-1 text-rose-300 hover:bg-rose-500/15 disabled:opacity-35 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const StarDetailsModal: React.FC<{
  star: PublicStarDTO | null;
  override?: StarOverrideRecord;
  onClose: () => void;
  onSave: (
    handle: string,
    details: { label?: string | null; note?: string | null; accentColor?: string | null }
  ) => Promise<{ ok: boolean; error?: string }>;
}> = ({ star, override, onClose, onSave }) => {
  const [label, setLabel] = useState(override?.label ?? "");
  const [note, setNote] = useState(override?.note ?? "");
  const [accentColor, setAccentColor] = useState(override?.accentColor ?? "");
  const [err, setErr] = useState<string | null>(null);
  const detailsDialogRef = useRef<HTMLFormElement>(null);

  useAccessibleDialog({
    isOpen: Boolean(star),
    containerRef: detailsDialogRef,
    onClose,
  });

  useEffect(() => {
    setLabel(override?.label ?? "");
    setNote(override?.note ?? "");
    setAccentColor(override?.accentColor ?? "");
    setErr(null);
  }, [star?.handle, override]);

  if (!star) return null;

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        ref={detailsDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="star-details-heading"
        data-atom-container="true"
        data-testid="star-details-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await onSave(star.handle, {
            label: label.trim() || null,
            note: note.trim() || null,
            accentColor: accentColor.trim() || null,
          });
          if (!res.ok) {
            setErr(res.error || "Failed to save star details.");
            return;
          }
          onClose();
        }}
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#060a15]/95 p-5 text-white shadow-2xl space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 id="star-details-heading" className="font-mono text-sm font-bold text-white">
            Star Details · @{star.handle}
          </h2>
          <button
            type="button"
            aria-label="Close star details"
            onClick={onClose}
            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[11px] text-slate-300">
          Personalize your local Starfield label, note, and highlight color for @{star.handle}. Canonical star identity stays unchanged.
        </p>

        {err && <div role="alert" className="font-mono text-xs text-rose-300">{err}</div>}

        <div>
          <label htmlFor="star-personal-label" className="block font-mono text-[10px] uppercase text-slate-300 mb-1">Personal Label</label>
          <input
            id="star-personal-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={60}
            placeholder="e.g. Collaborator, Inspiration"
            className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white"
          />
        </div>

        <div>
          <label htmlFor="star-personal-note" className="block font-mono text-[10px] uppercase text-slate-300 mb-1">Personal Note</label>
          <textarea
            id="star-personal-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={240}
            rows={3}
            placeholder="Why this Youniverse belongs in your sky..."
            className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 font-mono text-xs text-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] uppercase text-slate-300">Highlight</span>
          {["", ...COLOR_SWATCHES].map((swatch) => (
            <button
              key={swatch || "default"}
              type="button"
              aria-label={`Highlight color ${swatch || "default"}`}
              aria-pressed={accentColor === swatch}
              onClick={() => setAccentColor(swatch)}
              className={`h-6 w-6 rounded-full border cursor-pointer ${
                accentColor === swatch ? "border-white scale-110" : "border-white/30"
              }`}
              style={{ backgroundColor: swatch || "transparent" }}
              title={swatch || "Default"}
            />
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 px-3 py-1.5 font-mono text-xs text-white/70 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3.5 py-1.5 font-mono text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
          >
            Save Details
          </button>
        </div>
      </form>
    </div>
  );
};

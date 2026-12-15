import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useAccessibleDialog } from "../../hooks/useAccessibleDialog";

export interface ContextMenuTargetOption {
  id: string;
  name: string;
}

export interface ContextMenuItemDescriptor {
  id: string;
  label: string;
  targets?: ContextMenuTargetOption[];
  allowCreateTarget?: boolean;
}

export interface StarfieldContextMenuProps {
  x: number;
  y: number;
  title?: string;
  items: ContextMenuItemDescriptor[];
  onSelect: (actionId: string, targetConstellationId?: string) => void;
  onClose: () => void;
}

export const StarfieldContextMenu: React.FC<StarfieldContextMenuProps> = ({
  x,
  y,
  title,
  items,
  onSelect,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useAccessibleDialog({
    isOpen: true,
    containerRef: menuRef,
    onClose,
    trapFocus: true,
    restoreFocus: true,
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const left = Math.max(pad, Math.min(window.innerWidth - rect.width - pad, x));
    const top = Math.max(pad, Math.min(window.innerHeight - rect.height - pad, y));
    setPos({ left, top });
  }, [x, y, expandedId, items.length]);

  useEffect(() => {
    const focusTimer = window.setTimeout(() => {
      const firstItem = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
      firstItem?.focus();
    }, 20);

    const onKeyDown = (e: KeyboardEvent) => {
      const menu = menuRef.current;
      if (!menu) return;
      const focusableItems = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      if (focusableItems.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const currentIdx = active ? focusableItems.indexOf(active) : -1;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % focusableItems.length;
        focusableItems[nextIdx]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prevIdx =
          currentIdx <= 0 ? focusableItems.length - 1 : currentIdx - 1;
        focusableItems[prevIdx]?.focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        focusableItems[0]?.focus();
      } else if (e.key === "End") {
        e.preventDefault();
        focusableItems[focusableItems.length - 1]?.focus();
      } else if (e.key === "ArrowRight" && active) {
        const itemId = active.getAttribute("data-menu-id");
        const hasSub = active.getAttribute("aria-haspopup") === "menu";
        if (itemId && hasSub) {
          e.preventDefault();
          setExpandedId(itemId);
        }
      } else if (e.key === "ArrowLeft" && expandedId) {
        e.preventDefault();
        const parentBtn = menu.querySelector<HTMLElement>(`[data-menu-id="${expandedId}"]`);
        setExpandedId(null);
        parentBtn?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [expandedId]);

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto"
      onClick={() => onCloseRef.current()}
      onContextMenu={(e) => {
        e.preventDefault();
        onCloseRef.current();
      }}
    >
      <div
        ref={menuRef}
        role="menu"
        aria-label={title || "Starfield context menu"}
        data-atom-container="true"
        data-testid="starfield-context-menu"
        onClick={(e) => e.stopPropagation()}
        style={{ left: pos.left, top: pos.top }}
        className="fixed min-w-[248px] max-w-[300px] rounded-xl border border-white/20 bg-[#070b16]/95 p-1.5 text-left text-xs text-slate-100 shadow-[0_18px_50px_rgba(0,0,0,0.85)] backdrop-blur-xl"
      >
        {title && (
          <div className="border-b border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-cyan-200 truncate">
            {title}
          </div>
        )}

        <div className="py-1 space-y-0.5">
          {items.map((item) => {
            const hasSubTargets =
              Array.isArray(item.targets) || Boolean(item.allowCreateTarget);
            const isExpanded = expandedId === item.id;

            return (
              <div key={item.id}>
                <button
                  type="button"
                  role="menuitem"
                  data-menu-id={item.id}
                  data-testid={`ctx-action-${item.id}`}
                  aria-haspopup={hasSubTargets ? "menu" : undefined}
                  aria-expanded={hasSubTargets ? isExpanded : undefined}
                  onClick={() => {
                    if (hasSubTargets) {
                      setExpandedId((prev) => (prev === item.id ? null : item.id));
                    } else {
                      onSelect(item.id);
                    }
                  }}
                  className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-mono text-slate-100 hover:bg-cyan-500/20 hover:text-cyan-50 transition-colors cursor-pointer"
                >
                  <span className="truncate">{item.label}</span>
                  {hasSubTargets && (
                    <ChevronRight
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform ${
                        isExpanded ? "rotate-90 text-cyan-300" : ""
                      }`}
                    />
                  )}
                </button>

                {hasSubTargets && isExpanded && (
                  <div
                    role="menu"
                    aria-label={item.label}
                    data-scrollable="true"
                    className="ml-2 mt-0.5 mb-1 border-l border-white/15 pl-2 space-y-0.5 max-h-40 overflow-y-auto"
                  >
                    {(item.targets ?? []).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="menuitem"
                        data-testid={`ctx-target-${t.id}`}
                        onClick={() => onSelect(item.id, t.id)}
                        className="block min-h-[32px] w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] font-mono text-slate-200 hover:bg-sky-500/20 hover:text-sky-100 cursor-pointer"
                      >
                        {t.name}
                      </button>
                    ))}
                    {item.allowCreateTarget && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid={`ctx-target-new-${item.id}`}
                        onClick={() => onSelect(item.id, "__new__")}
                        className="block min-h-[32px] w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] font-mono text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                      >
                        + New constellation...
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default StarfieldContextMenu;

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";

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
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      const menu = menuRef.current;
      if (!menu) return;
      const focusableItems = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      if (focusableItems.length === 0) return;
      const currentIdx = focusableItems.indexOf(document.activeElement as HTMLElement);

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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        ref={menuRef}
        role="menu"
        aria-label={title || "Starfield context menu"}
        data-testid="starfield-context-menu"
        onClick={(e) => e.stopPropagation()}
        style={{ left: pos.left, top: pos.top }}
        className="fixed min-w-[248px] max-w-[300px] rounded-xl border border-white/15 bg-[#070b16]/95 p-1.5 text-left text-xs text-white shadow-[0_18px_50px_rgba(0,0,0,0.85)] backdrop-blur-xl"
      >
        {title && (
          <div className="border-b border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-cyan-200/80 truncate">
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
                  data-testid={`ctx-action-${item.id}`}
                  onClick={() => {
                    if (hasSubTargets) {
                      setExpandedId((prev) => (prev === item.id ? null : item.id));
                    } else {
                      onSelect(item.id);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-mono text-white/90 hover:bg-cyan-500/15 hover:text-cyan-100 transition-colors cursor-pointer"
                >
                  <span className="truncate">{item.label}</span>
                  {hasSubTargets && (
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 text-white/45 transition-transform ${
                        isExpanded ? "rotate-90 text-cyan-300" : ""
                      }`}
                    />
                  )}
                </button>

                {hasSubTargets && isExpanded && (
                  <div className="ml-2 mt-0.5 mb-1 border-l border-white/10 pl-2 space-y-0.5 max-h-40 overflow-y-auto">
                    {(item.targets ?? []).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="menuitem"
                        data-testid={`ctx-target-${t.id}`}
                        onClick={() => onSelect(item.id, t.id)}
                        className="block w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] font-mono text-white/75 hover:bg-sky-500/20 hover:text-sky-100 cursor-pointer"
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
                        className="block w-full truncate rounded-md px-2 py-1.5 text-left text-[11px] font-mono text-cyan-300 hover:bg-cyan-500/20 cursor-pointer"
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

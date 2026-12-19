"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { ALL_NAV_ITEMS, isNavAllowed } from "@/lib/nav";
import { fetchAll } from "@/lib/storage";
import { emitTags } from "@/lib/rfid";
import type { Asset } from "@/lib/types";
import { Search, Package, CornerDownLeft } from "lucide-react";

type Result =
  | { kind: "page"; key: string; label: string; group: string; icon: React.ComponentType<{ className?: string }>; tab: string; navKey?: string }
  | { kind: "asset"; key: string; label: string; group: string; asset: Asset };

/** Ctrl/⌘-K palette: jump to any screen, or open an asset by part number. */
export default function CommandPalette({ open, onClose, onNavigate }: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string, navKey?: string) => void;
}) {
  const { allowedTabs } = useAuth();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    if (assets === null && allowedTabs.includes("assets")) fetchAll<Asset>("assets").then(setAssets).catch(() => setAssets([]));
    return () => clearTimeout(t);
  }, [open, assets, allowedTabs]);

  const results = useMemo<Result[]>(() => {
    const allowed = new Set(allowedTabs);
    const term = q.trim().toLowerCase();
    const pages: Result[] = ALL_NAV_ITEMS
      .filter((i) => isNavAllowed(i, allowed))
      .filter((i) => !term || `${i.label} ${i.group} ${i.keywords ?? ""}`.toLowerCase().includes(term))
      .map((i) => ({ kind: "page", key: `p-${i.navKey ?? i.tabId}`, label: i.label, group: i.group || "Go to", icon: i.icon, tab: i.tabId, navKey: i.navKey }));
    const found: Result[] = term.length >= 2 && assets
      ? assets.filter((a) => a.uuid.toLowerCase().includes(term) || a.rfidTag?.toLowerCase().includes(term))
          .slice(0, 6)
          .map((a) => ({ kind: "asset", key: `a-${a.id}`, label: a.uuid, group: "Assets", asset: a }))
      : [];
    return [...found, ...pages].slice(0, 14);
  }, [q, assets, allowedTabs]);

  if (!open) return null;

  function choose(r: Result | undefined) {
    if (!r) return;
    if (r.kind === "page") onNavigate(r.tab, r.navKey);
    else {
      onNavigate("assets");
      // Inventory listens to the tag stream and opens the asset's details
      setTimeout(() => emitTags([r.asset.uuid], "manual"), 700);
    }
    setQ(""); setSel(0); onClose();
  }

  const active = Math.min(sel, Math.max(0, results.length - 1));

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-950/50 p-3 pt-[10vh] backdrop-blur-sm animate-backdrop-in" onClick={onClose}>
      <div role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-dialog-in">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4">
          <Search className="h-5 w-5 text-slate-400" />
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); choose(results[active]); }
              else if (e.key === "Escape") onClose();
            }}
            placeholder="Search screens or part numbers…" autoComplete="off" spellCheck={false}
            className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400" />
          <kbd className="hidden sm:inline rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500">Esc</kbd>
        </div>
        <ul className="max-h-[55vh] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-8 text-center text-sm text-slate-500">No matches</li>}
          {results.map((r, i) => (
            <li key={r.key}>
              <button onMouseEnter={() => setSel(i)} onClick={() => choose(r)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${i === active ? "bg-slate-100" : ""}`}>
                {r.kind === "page"
                  ? <r.icon className="h-4 w-4 text-slate-500" />
                  : <Package className="h-4 w-4 text-indigo-600" />}
                <span className="flex-1 min-w-0">
                  <span className="font-medium text-slate-900">{r.label}</span>
                  {r.kind === "asset" && <span className="ml-2 text-xs text-slate-500">{r.asset.name} · {r.asset.location}</span>}
                </span>
                <span className="text-[11px] text-slate-400">{r.group}</span>
                {i === active && <CornerDownLeft className="h-3.5 w-3.5 text-slate-400" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

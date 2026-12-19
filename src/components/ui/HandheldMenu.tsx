"use client";

import { useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { useHandheld, type HandheldSettings } from "@/lib/rfid";

/** Top-bar button for per-device handheld RFID settings (stored in this browser only). */
export default function HandheldMenu() {
  const hh = useHandheld();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [open]);

  const set = (patch: Partial<HandheldSettings>) => hh.update({ ...hh.settings, ...patch });

  return (
    <div className="relative" ref={wrap}>
      <button onClick={() => setOpen((v) => !v)} title="Handheld reader settings"
        aria-label="Handheld reader settings"
        className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${hh.enabled ? "bg-violet-50 text-violet-700" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}>
        <Smartphone className="h-4 w-4" />
        {hh.native && <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />}
      </button>

      {open && (
        <div className="animate-fade-up absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-4">
          <div>
            <p className="text-sm font-semibold text-slate-800">Handheld RFID reader</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {hh.native ? "Native reader connected (Android app)"
                : hh.device.isHandheld ? `Detected ${hh.device.model} · keyboard-wedge mode`
                : "No handheld detected on this device"}
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Handheld mode</p>
            <div className="grid grid-cols-3 rounded-lg border border-slate-200 overflow-hidden text-xs font-medium">
              {(["auto", "on", "off"] as const).map((m) => (
                <button key={m} onClick={() => set({ mode: m })}
                  className={`py-2 capitalize ${hh.settings.mode === m ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>{m}</button>
              ))}
            </div>
            <p className="mt-1 text-[10px] text-slate-400">
              On: scan boxes stay focused and the on-screen keyboard stays hidden so trigger reads always land.
            </p>
          </div>

          <label className="flex items-center justify-between gap-3 text-xs text-slate-700">
            Beep / vibrate on read
            <input type="checkbox" checked={hh.settings.feedback} onChange={(e) => set({ feedback: e.target.checked })} className="h-4 w-4 rounded" />
          </label>

          <label className="flex items-center justify-between gap-3 text-xs text-slate-700">
            <span>Reader sends no Enter after each tag
              <span className="block text-[10px] text-slate-400">Submit EPCs automatically after a short pause</span>
            </span>
            <input type="checkbox" checked={hh.settings.idleSubmitMs > 0}
              onChange={(e) => set({ idleSubmitMs: e.target.checked ? 120 : 0 })} className="h-4 w-4 rounded" />
          </label>

          <p className="text-[10px] text-slate-400">Settings are saved on this device only.</p>
        </div>
      )}
    </div>
  );
}

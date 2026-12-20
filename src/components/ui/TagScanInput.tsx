"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Keyboard, Radio, Smartphone, Square } from "lucide-react";
import {
  TagSource, looksLikeEpc, useHandheld, useNativeInventory, useTagStream, useWedgeCapture,
} from "@/lib/rfid";

export interface TagScanInputHandle { focus(): void }

/**
 * Scan box that works with:
 *  - Chainway / Zebra handhelds in keyboard-wedge mode (EPCs typed + Enter, or no suffix)
 *  - the native Android wrapper (window.__rfidOnTags) with an on-screen Start/Stop
 *  - USB / Bluetooth barcode scanners and plain typing
 *
 * Reads are batched (~120 ms) so a trigger pull that reports 50 tags produces one
 * onCodes() call instead of 50 separate updates.
 */
const TagScanInput = forwardRef<TagScanInputHandle, {
  onCodes: (codes: string[], source: TagSource) => void;
  placeholder?: string;
  /** Extra buttons shown to the right of the input (e.g. camera) */
  actions?: React.ReactNode;
  /** Show the handheld status / Start-Stop row (default true) */
  showStatus?: boolean;
  /** Pause listening (e.g. while a dialog is open) */
  paused?: boolean;
  autoFocus?: boolean;
  className?: string;
}>(function TagScanInput({ onCodes, placeholder, actions, showStatus = true, paused = false, autoFocus, className }, ref) {
  const hh = useHandheld();
  const inv = useNativeInventory();
  const [value, setValue] = useState("");
  const [typing, setTyping] = useState(false);       // allow soft keyboard in handheld mode
  const [lastBatch, setLastBatch] = useState<{ n: number; at: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<{ codes: Set<string>; source: TagSource; timer: ReturnType<typeof setTimeout> | null }>({ codes: new Set(), source: "wedge", timer: null });
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCodesRef = useRef(onCodes);
  useEffect(() => { onCodesRef.current = onCodes; });

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));

  const active = !paused;
  const handheld = hh.enabled;

  function deliver(codes: string[], source: TagSource) {
    if (!codes.length || !active) return;
    setLastBatch({ n: codes.length, at: Date.now() });
    onCodesRef.current(codes, source);
  }

  /** Queue one code from the keyboard path; flush as a batch shortly after. */
  function push(code: string, source: TagSource) {
    const c = code.trim();
    if (!c) return;
    const p = pending.current;
    if (p.source !== source && p.codes.size) flush();
    p.source = source;
    p.codes.add(c);
    if (source === "manual") { flush(); return; }
    if (p.timer) clearTimeout(p.timer);
    p.timer = setTimeout(flush, 120);
  }

  function flush() {
    const p = pending.current;
    if (p.timer) { clearTimeout(p.timer); p.timer = null; }
    const codes = [...p.codes];
    p.codes.clear();
    deliver(codes, p.source);
  }

  function submit(raw: string) {
    if (idleTimer.current) { clearTimeout(idleTimer.current); idleTimer.current = null; }
    const parts = raw.split(/[\r\n\t]+/).map((s) => s.trim()).filter(Boolean);
    // Fast multi-part input or EPC-looking values come from a reader, anything else was typed
    const source: TagSource = handheld && !typing ? "wedge" : parts.length > 1 || parts.every(looksLikeEpc) ? "wedge" : "manual";
    parts.forEach((p) => push(p, source));
    setValue("");
  }

  function onChange(v: string) {
    // Some wedge apps "paste" several EPCs separated by newlines in one go
    if (/[\r\n]/.test(v)) { submit(v); return; }
    setValue(v);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    // Wedge configured without an Enter suffix: submit EPC-looking values after a short pause
    if (handheld && hh.settings.idleSubmitMs > 0 && looksLikeEpc(v)) {
      idleTimer.current = setTimeout(() => submit(v), hh.settings.idleSubmitMs);
    }
  }

  // Native wrapper reads + anything emitted with emitTags()
  useTagStream((codes, source) => deliver(codes, source), { enabled: active });
  // Wedge bursts while nothing has focus
  useWedgeCapture((code) => push(code, "wedge"), active && handheld);

  // Keep focus on the scan box on handhelds so trigger reads always land here
  useEffect(() => {
    if (!active || !handheld) return;
    const el = inputRef.current;
    if (!el) return;
    if (autoFocus !== false) el.focus({ preventScroll: true });
    const onBlur = () => setTimeout(() => {
      const ae = document.activeElement;
      if (!ae || ae === document.body) el.focus({ preventScroll: true });
    }, 150);
    el.addEventListener("blur", onBlur);
    return () => el.removeEventListener("blur", onBlur);
  }, [active, handheld, autoFocus]);

  useEffect(() => () => {
    if (pending.current.timer) clearTimeout(pending.current.timer);
    if (idleTimer.current) clearTimeout(idleTimer.current);
  }, []);

  const recent = lastBatch && Date.now() - lastBatch.at < 4000;

  return (
    <div className={className}>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          {handheld && (
            <span className={`absolute left-2.5 top-1/2 -translate-y-1/2 h-2 w-2 rounded-full ${inv.running ? "bg-emerald-500 animate-pulse" : "bg-violet-500"}`} />
          )}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || (e.key === "Tab" && value.trim())) {
                e.preventDefault();
                if (value.trim()) submit(value);
              }
            }}
            inputMode={handheld && !typing ? "none" : "text"}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            enterKeyHint="done"
            placeholder={placeholder ?? (handheld ? "Pull the trigger to read tags…" : "Scan or type tag / UUID and press Enter…")}
            aria-label="Scan tag"
            className={`w-full rounded-lg border bg-white py-2.5 pr-3 text-base sm:text-sm font-mono outline-none focus:border-slate-500 ${handheld ? "pl-7 border-violet-300 focus:ring-1 focus:ring-violet-400" : "pl-3 border-slate-300"}`}
          />
        </div>
        {handheld && (
          <button type="button" onClick={() => { setTyping((t) => !t); setTimeout(() => inputRef.current?.focus(), 0); }}
            title={typing ? "Hide keyboard" : "Type manually"}
            className={`shrink-0 rounded-lg border px-3 ${typing ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-500"}`}>
            <Keyboard className="h-4 w-4" />
          </button>
        )}
        {actions}
        <button type="button" onClick={() => value.trim() && submit(value)}
          className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-50">
          Add
        </button>
      </div>

      {showStatus && (handheld || hh.native) && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-800">
          <span className="flex items-center gap-1.5 min-w-0">
            <Smartphone className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {hh.native ? "Handheld reader connected" : `Handheld mode${hh.device.model ? ` · ${hh.device.model}` : ""}`}
              {recent ? ` · ${lastBatch!.n} read${lastBatch!.n > 1 ? "s" : ""}` : hh.native ? "" : " · pull trigger to read"}
            </span>
          </span>
          {hh.native && (
            <button type="button" onClick={() => inv.toggle()}
              className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold text-white ${inv.running ? "bg-red-600" : "bg-violet-600"}`}>
              {inv.running ? <><Square className="h-3 w-3" /> Stop</> : <><Radio className="h-3 w-3" /> Start reading</>}
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default TagScanInput;

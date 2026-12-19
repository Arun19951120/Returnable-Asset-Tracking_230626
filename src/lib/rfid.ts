"use client";

/**
 * Unified tag-input layer for handheld RFID readers (Chainway C72 / C66 / R6 …),
 * keyboard-wedge scanners, and a future native Android wrapper.
 *
 * Three ways a tag can reach the app:
 *
 *  1. Keyboard wedge — Chainway's "Keyboard Emulator" (or any HID scanner)
 *     types the EPC into the focused field, usually followed by Enter.
 *     Handled by <TagScanInput> and useWedgeCapture().
 *
 *  2. Native bridge — an Android WebView wrapper that uses the Chainway
 *     DeviceAPI calls  window.__rfidOnTags(["E200…", …])  for every batch of
 *     reads and exposes  window.RsplNativeRfid  (start/stop inventory, power).
 *     See docs/HANDHELD.md for the full contract.
 *
 *  3. Anything else (camera QR, manual entry, LLRP fixed reader) can call
 *     emitTags(codes, source) to join the same stream.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Asset } from "./types";

// ─── Events ──────────────────────────────────────────────────────────────────

export type TagSource = "wedge" | "native" | "manual" | "camera" | "llrp" | "ble";
export interface TagBatchDetail { codes: string[]; source: TagSource }

export const RFID_TAGS_EVENT    = "rfid:tags";
export const RFID_TRIGGER_EVENT = "rfid:trigger";
export const RFID_STATE_EVENT   = "rfid:state";

export function emitTags(codes: string[], source: TagSource) {
  if (typeof window === "undefined") return;
  const clean = codes.map((c) => String(c ?? "").trim()).filter(Boolean);
  if (!clean.length) return;
  window.dispatchEvent(new CustomEvent<TagBatchDetail>(RFID_TAGS_EVENT, { detail: { codes: clean, source } }));
}

// ─── Native bridge (Android WebView wrapper) ─────────────────────────────────

/** Object injected by the Android wrapper via addJavascriptInterface(…, "RsplNativeRfid"). */
export interface NativeRfid {
  isAvailable(): boolean;
  startInventory(): void;
  stopInventory(): void;
  setPower?(dbm: number): void;
  getPower?(): number;
  /** JSON: {"vendor":"Chainway","model":"C72","sdk":"…"} */
  getInfo?(): string;
  /**
   * Write `epcHex` into the EPC bank of the single tag in front of the reader.
   * Returns JSON: {"ok":true,"epc":"…"} or {"ok":false,"error":"…"}.
   * Runs on the WebView's JS-bridge thread, so it may block until the write finishes.
   */
  writeEpc?(epcHex: string): string;
}

declare global {
  interface Window {
    RsplNativeRfid?: NativeRfid;
    __rfidOnTags?: (codes: string[] | string) => void;
    __rfidOnTrigger?: (down: boolean) => void;
    __rfidOnState?: (state: string) => void;
  }
}

let bridgeInstalled = false;

/** Defines the window.__rfidOn* callbacks the native wrapper calls. Idempotent. */
export function installNativeBridge() {
  if (typeof window === "undefined" || bridgeInstalled) return;
  bridgeInstalled = true;
  window.__rfidOnTags = (codes) => {
    let list: string[] = [];
    if (Array.isArray(codes)) list = codes;
    else if (typeof codes === "string") {
      try { const parsed = JSON.parse(codes); list = Array.isArray(parsed) ? parsed : [codes]; }
      catch { list = codes.split(/[\s,;]+/); }
    }
    emitTags(list, "native");
  };
  window.__rfidOnTrigger = (down) => {
    window.dispatchEvent(new CustomEvent(RFID_TRIGGER_EVENT, { detail: { down: !!down } }));
  };
  window.__rfidOnState = (state) => {
    window.dispatchEvent(new CustomEvent(RFID_STATE_EVENT, { detail: { state } }));
  };
}

export function getNativeRfid(): NativeRfid | null {
  if (typeof window === "undefined") return null;
  try {
    const n = window.RsplNativeRfid;
    return n && typeof n.isAvailable === "function" && n.isAvailable() ? n : null;
  } catch { return null; }
}

// ─── Device detection & settings ─────────────────────────────────────────────

const HANDHELD_UA = /\b(C72|C71|C66|C61|C60|C6000|C5|C50|R6|R5|P80|MC3300|MC33|TC2\d|TC5\d|RFD40|RFD90)\b/i;

export function detectHandheld(): { isHandheld: boolean; model?: string } {
  if (typeof navigator === "undefined") return { isHandheld: false };
  const m = navigator.userAgent.match(HANDHELD_UA);
  return m ? { isHandheld: true, model: m[1].toUpperCase() } : { isHandheld: false };
}

export interface HandheldSettings {
  /** "auto" = on when a known handheld or the native bridge is detected */
  mode: "auto" | "on" | "off";
  /** Submit an EPC-looking value after this many ms of no typing (wedge without Enter suffix). 0 = off */
  idleSubmitMs: number;
  /** Vibrate / beep on each accepted read */
  feedback: boolean;
}

const SETTINGS_KEY = "rspl_handheld_settings_v1";
const DEFAULT_SETTINGS: HandheldSettings = { mode: "auto", idleSubmitMs: 120, feedback: true };
const SETTINGS_EVENT = "rspl:handheld-settings";

let cachedRaw: string | null | undefined;
let cachedSettings = DEFAULT_SETTINGS;

export function loadHandheldSettings(): HandheldSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  let raw: string | null = null;
  try { raw = localStorage.getItem(SETTINGS_KEY); } catch { /* private mode */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try { cachedSettings = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS; }
    catch { cachedSettings = DEFAULT_SETTINGS; }
  }
  return cachedSettings;
}

export function saveHandheldSettings(s: HandheldSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
}

function subscribeSettings(cb: () => void) {
  window.addEventListener(SETTINGS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(SETTINGS_EVENT, cb); window.removeEventListener("storage", cb); };
}

const NO_DEVICE = { isHandheld: false } as { isHandheld: boolean; model?: string };
let cachedDevice: { isHandheld: boolean; model?: string } | null = null;
const getDevice = () => (cachedDevice ??= detectHandheld());
const noopSubscribe = () => () => {};

// The wrapper may inject its interface a moment after first paint, so re-check briefly.
function subscribeNative(cb: () => void) {
  const timers = [500, 1500, 4000].map((ms) => setTimeout(cb, ms));
  window.addEventListener(RFID_STATE_EVENT, cb);
  return () => { timers.forEach(clearTimeout); window.removeEventListener(RFID_STATE_EVENT, cb); };
}

/** Current handheld state for components. Re-renders when settings change. */
export function useHandheld() {
  const settings = useSyncExternalStore(subscribeSettings, loadHandheldSettings, () => DEFAULT_SETTINGS);
  const device = useSyncExternalStore(noopSubscribe, getDevice, () => NO_DEVICE);
  const native = useSyncExternalStore(subscribeNative, () => !!getNativeRfid(), () => false);
  useEffect(() => { installNativeBridge(); }, []);

  const enabled = settings.mode === "on" || (settings.mode === "auto" && (device.isHandheld || native));
  return { enabled, settings, device, native, update: saveHandheldSettings };
}

// ─── Code normalisation & asset matching ─────────────────────────────────────

const HEX_RE = /^[0-9A-F]+$/;

/** Upper-case hex with separators removed, or null if the value isn't hex. */
export function compactHex(raw: string): string | null {
  const c = raw.replace(/[\s:-]/g, "").toUpperCase();
  return c.length >= 8 && c.length % 2 === 0 && HEX_RE.test(c) ? c : null;
}

function stripZeroBytes(hex: string): string {
  return hex.replace(/^(00)+/, "").replace(/(00)+$/, "");
}

/** Decode an EPC that holds ASCII text (e.g. the asset UUID written as text). */
export function hexToAscii(hex: string): string | null {
  const h = stripZeroBytes(hex);
  if (!h.length) return null;
  let out = "";
  for (let i = 0; i < h.length; i += 2) {
    const code = parseInt(h.slice(i, i + 2), 16);
    if (code < 0x20 || code > 0x7e) return null;
    out += String.fromCharCode(code);
  }
  return out;
}

export function asciiToHex(text: string): string {
  return Array.from(text).map((ch) => ch.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Characters a part number may contain to be written as text into a tag */
export const PART_NO_RE = /^[\x20-\x7E]+$/;

/**
 * EPC (hex) that stores a part number as ASCII text, e.g. "U546-01" → "553534362D30310000000000".
 * Up to 12 characters fit the standard 96-bit EPC; longer values are padded to a whole
 * 16-bit word and need tags with a larger EPC bank (128-bit+).
 */
export function epcForPartNumber(partNo: string): { epc: string; bits: number; fitsStandard: boolean } {
  const text = partNo.trim();
  if (!text || !PART_NO_RE.test(text)) throw new Error(`"${partNo}" can't be written to a tag (letters, digits and symbols only)`);
  const hex = asciiToHex(text);
  const len = Math.max(24, Math.ceil(hex.length / 4) * 4);
  return { epc: hex.padEnd(len, "0"), bits: len * 4, fitsStandard: len === 24 };
}

/** Same EPC regardless of case, spacing and zero padding */
export function sameEpc(a: string, b: string): boolean {
  const x = compactHex(a), y = compactHex(b);
  return !!x && !!y && stripZeroBytes(x) === stripZeroBytes(y);
}

export function canNativeWrite(): boolean {
  const n = getNativeRfid();
  return !!n && typeof n.writeEpc === "function";
}

export function nativeWriteEpc(epcHex: string): { ok: boolean; epc?: string; error?: string } {
  const n = getNativeRfid();
  if (!n?.writeEpc) return { ok: false, error: "This device's app can't write tags" };
  try {
    const r = JSON.parse(n.writeEpc(epcHex));
    return { ok: !!r.ok, epc: r.epc, error: r.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Write failed" };
  }
}

/** Looks like a raw EPC from a reader (≥ 64-bit hex). */
export function looksLikeEpc(raw: string): boolean {
  const c = compactHex(raw);
  return !!c && c.length >= 16;
}

export interface CodeIndex { resolve(raw: string): Asset | undefined }

/**
 * Builds a lookup that matches a scanned value to an asset by:
 * id, UUID, name, BLE tag, RFID tag (any case / spacing / zero padding),
 * or an EPC that is the UUID written as ASCII.
 */
export function buildCodeIndex(assets: Asset[]): CodeIndex {
  const text = new Map<string, Asset>();
  const epc  = new Map<string, Asset>();
  const put = (m: Map<string, Asset>, k: string | undefined | null, a: Asset) => {
    if (k && !m.has(k)) m.set(k, a);
  };
  for (const a of assets) {
    put(text, a.id?.toLowerCase(), a);
    put(text, a.uuid?.toLowerCase(), a);
    if (a.rfidTag) {
      put(text, a.rfidTag.trim().toLowerCase(), a);
      const h = compactHex(a.rfidTag);
      if (h) put(epc, stripZeroBytes(h), a);
    }
    if (a.bleTag) put(text, a.bleTag.trim().toLowerCase(), a);
    if (a.uuid) put(epc, asciiToHex(a.uuid), a);
  }
  // Names last so they never shadow a real identifier
  for (const a of assets) put(text, a.name?.toLowerCase(), a);

  return {
    resolve(raw: string) {
      const v = raw.trim();
      if (!v) return undefined;
      const hit = text.get(v.toLowerCase());
      if (hit) return hit;
      const h = compactHex(v);
      if (h) {
        const byEpc = epc.get(stripZeroBytes(h));
        if (byEpc) return byEpc;
        const ascii = hexToAscii(h);
        if (ascii) return text.get(ascii.toLowerCase());
      }
      return undefined;
    },
  };
}

export function useCodeIndex(assets: Asset[]): CodeIndex {
  return useMemo(() => buildCodeIndex(assets), [assets]);
}

// ─── Feedback ────────────────────────────────────────────────────────────────

let audioCtx: AudioContext | null = null;

export function scanFeedback(kind: "ok" | "warn" | "error") {
  if (typeof window === "undefined") return;
  if (!loadHandheldSettings().feedback) return;
  try { navigator.vibrate?.(kind === "ok" ? 30 : [60, 40, 60]); } catch { /* unsupported */ }
  try {
    type W = Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext ?? (window as W).webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = kind === "ok" ? 1800 : kind === "warn" ? 900 : 400;
    gain.gain.value = 0.06;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + (kind === "ok" ? 0.05 : 0.15));
  } catch { /* audio blocked until first user gesture */ }
}

// ─── Hooks ───────────────────────────────────────────────────────────────────

/**
 * Subscribe to tag batches from the native bridge / emitTags().
 * Reads are buffered for `flushMs` and de-duplicated so a reader that reports
 * the same tag 20×/second produces one callback entry.
 */
export function useTagStream(
  onBatch: (codes: string[], source: TagSource) => void,
  { enabled = true, flushMs = 150 }: { enabled?: boolean; flushMs?: number } = {},
) {
  const handler = useRef(onBatch);
  useEffect(() => { handler.current = onBatch; });

  useEffect(() => {
    if (!enabled) return;
    installNativeBridge();
    const buf = new Map<TagSource, Set<string>>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      for (const [src, set] of buf) if (set.size) handler.current([...set], src);
      buf.clear();
    };
    const onTags = (ev: Event) => {
      const { codes, source } = (ev as CustomEvent<TagBatchDetail>).detail;
      const set = buf.get(source) ?? new Set<string>();
      codes.forEach((c) => set.add(c));
      buf.set(source, set);
      timer ??= setTimeout(flush, flushMs);
    };
    window.addEventListener(RFID_TAGS_EVENT, onTags);
    return () => {
      window.removeEventListener(RFID_TAGS_EVENT, onTags);
      if (timer) clearTimeout(timer);
    };
  }, [enabled, flushMs]);
}

/**
 * Catches keyboard-wedge bursts typed while no text field has focus
 * (e.g. the user tapped elsewhere on the screen and then pulled the trigger).
 * Keys typed faster than `maxGapMs` apart and ending in Enter/Tab count as a scan.
 */
export function useWedgeCapture(onCode: (code: string) => void, enabled: boolean, maxGapMs = 50) {
  const handler = useRef(onCode);
  useEffect(() => { handler.current = onCode; });

  useEffect(() => {
    if (!enabled) return;
    let buf = "";
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const now = performance.now();
      if (now - last > maxGapMs * 4) buf = "";
      last = now;
      if (e.key === "Enter" || e.key === "Tab") {
        if (buf.length >= 4) { e.preventDefault(); handler.current(buf); }
        buf = "";
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buf += e.key;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled, maxGapMs]);
}

/** Tracks whether the native reader is currently running an inventory. */
export function useNativeInventory() {
  const [running, setRunningState] = useState(false);
  const runningRef = useRef(false);
  const setRunning = (v: boolean) => { runningRef.current = v; setRunningState(v); };

  useEffect(() => {
    const onState = (ev: Event) => {
      const s = (ev as CustomEvent<{ state: string }>).detail.state;
      if (s === "started") setRunning(true);
      if (s === "stopped" || s === "error") setRunning(false);
    };
    const onTrigger = (ev: Event) => setRunning((ev as CustomEvent<{ down: boolean }>).detail.down);
    window.addEventListener(RFID_STATE_EVENT, onState);
    window.addEventListener(RFID_TRIGGER_EVENT, onTrigger);
    return () => {
      window.removeEventListener(RFID_STATE_EVENT, onState);
      window.removeEventListener(RFID_TRIGGER_EVENT, onTrigger);
      // Never leave the radio running when the screen goes away
      if (runningRef.current) getNativeRfid()?.stopInventory();
    };
  }, []);

  function start() { const n = getNativeRfid(); if (!n) return false; n.startInventory(); setRunning(true); return true; }
  function stop()  { getNativeRfid()?.stopInventory(); setRunning(false); }
  return { running, start, stop, toggle: () => (running ? stop() : start()) };
}

export function useIsMobile(breakpoint = 640) {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const on = () => setMobile(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [breakpoint]);
  return mobile;
}

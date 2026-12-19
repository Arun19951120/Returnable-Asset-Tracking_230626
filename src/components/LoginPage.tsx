"use client";

import { useState } from "react";
import { useLoginAction } from "@/lib/auth-context";
import { UserProfile } from "@/lib/types";
import { Loader2, X, Send, MessageSquare, ScanLine, Radar, RefreshCw } from "lucide-react";

const PRODUCT_OPTIONS = [
  "Corrugation Box", "Wooden Crate / Pallet", "Foam Insert / Dunnage",
  "Custom Packaging", "Packing Accessories", "Other / Not Sure",
];

function EnquiryModal({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", productInterest: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await fetch("/api/data/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, status: "New", createdAt: new Date().toISOString() }),
      });
      setDone(true);
    } catch {
      // silent fallback
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between bg-slate-900 px-6 py-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-white" />
            <h2 className="text-base font-bold text-white">Sample Request / Enquiry</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-white/70 hover:text-white hover:bg-white/10 transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        {done ? (
          <div className="flex flex-col items-center gap-4 py-12 px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <Send className="h-7 w-7 text-emerald-600" />
            </div>
            <p className="text-lg font-bold text-slate-900">Request Sent!</p>
            <p className="text-sm text-slate-500">Our team will contact you within 24 hours.</p>
            <button onClick={onClose}
              className="mt-2 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors">
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name *</label>
                <input required type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Jane Smith"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email *</label>
                <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="you@company.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Company</label>
                <input type="text" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="ACME Corp."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Product Interest</label>
              <select value={form.productInterest} onChange={(e) => setForm({ ...form, productInterest: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100">
                <option value="">Select a product type…</option>
                {PRODUCT_OPTIONS.map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Message *</label>
              <textarea required rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })}
                placeholder="Describe your requirement, quantity, timeline…"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
            </div>
            <button type="submit" disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-200 disabled:opacity-60 transition-all hover:shadow-indigo-300">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {submitting ? "Sending…" : "Send Enquiry"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  const loginAction = useLoginAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const [showEnquiry, setShowEnquiry] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      if (mode === "forgot") {
        const res = await fetch("/api/auth/forgot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, phone, newPassword: password }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Request failed");
          return;
        }
        setInfo(data.message ?? "Password reset successfully. You can now sign in.");
        setMode("login");
        setPassword("");
        setPhone("");
        return;
      }

      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body =
        mode === "login"
          ? { email, password }
          : { email, password, displayName };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Authentication failed");
        return;
      }

      loginAction(data as UserProfile);
    } catch {
      setError("Network error — please try again");
    } finally {
      setLoading(false);
    }
  }

  const INPUT = "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-base sm:text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100";

  return (
    <div className="flex min-h-dvh bg-white">
      {showEnquiry && <EnquiryModal onClose={() => setShowEnquiry(false)} />}

      {/* ── Brand panel (desktop) ── */}
      <div className="on-dark relative hidden lg:flex lg:w-[44%] flex-col justify-between overflow-hidden bg-[#16181c] p-12">
        <div className="hazard-stripe absolute inset-x-0 top-0 h-1.5" aria-hidden />
        <div className="absolute inset-0 opacity-[0.06]" aria-hidden
          style={{ backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)", backgroundSize: "48px 48px" }} />

        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/Rustoppers_Logo.jpg" alt="Rustoppers" className="h-full w-full object-contain" />
            </div>
            <div>
              <p className="text-lg font-semibold leading-tight text-white">RSPL Assets</p>
              <p className="text-xs text-slate-400">Engineering Your Vision</p>
            </div>
          </div>

          <h1 className="mt-16 max-w-md text-[40px] font-semibold leading-[1.1] text-white">
            Every crate, pallet and kit —<span className="text-indigo-400"> accounted for.</span>
          </h1>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-slate-400">
            Track returnable packaging from dispatch to return with handheld RFID, QR and BLE — and see what&apos;s at risk before it&apos;s lost.
          </p>

          <ul className="mt-12 space-y-5">
            {[
              { icon: ScanLine, title: "Handheld RFID ready", desc: "Chainway trigger reads, stock counts, tag encoding" },
              { icon: Radar,    title: "Smart Insights",      desc: "Overdue, likely-lost and idle stock flagged automatically" },
              { icon: RefreshCw, title: "Full cycle visibility", desc: "Dispatch, receive, transfer and turnaround times" },
            ].map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex items-start gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-indigo-400">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="text-sm text-slate-400">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">© {new Date().getFullYear()} Rustoppers · RSPL Returnable Asset Tracking</p>
      </div>

      {/* ── Form ── */}
      <div className="flex flex-1 flex-col bg-slate-50">
        <div className="hazard-stripe h-1 lg:hidden" aria-hidden />
        <div className="flex flex-1 items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-[400px]">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/Rustoppers_Logo.jpg" alt="Rustoppers" className="h-full w-full object-contain" />
              </div>
              <div>
                <p className="text-lg font-semibold leading-tight text-slate-900">RSPL Assets</p>
                <p className="text-xs text-slate-500">Returnable asset tracking</p>
              </div>
            </div>

            <h2 className="text-2xl font-semibold text-slate-900">
              {mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Reset password"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {mode === "login" ? "Use your work email to continue."
                : mode === "register" ? "An administrator will assign your role and locations."
                : "Confirm your email and registered mobile number, then choose a new password."}
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              {mode === "register" && (
                <div>
                  <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-slate-700">Full name</label>
                  <input id="name" type="text" required autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                    className={INPUT} placeholder="Jane Smith" />
                </div>
              )}
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">Email</label>
                <input id="email" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  className={INPUT} placeholder="you@company.com" />
              </div>
              {mode === "forgot" && (
                <div>
                  <label htmlFor="phone" className="mb-1.5 block text-sm font-medium text-slate-700">Registered mobile number</label>
                  <input id="phone" type="tel" required autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                    className={INPUT} placeholder="+91 98765 43210" />
                </div>
              )}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                    {mode === "forgot" ? "New password" : "Password"}
                  </label>
                  {mode === "login" && (
                    <button type="button" onClick={() => { setMode("forgot"); setError(""); setInfo(""); }}
                      className="text-sm font-medium text-indigo-700 hover:text-indigo-800">
                      Forgot?
                    </button>
                  )}
                </div>
                <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  className={INPUT} placeholder={mode === "forgot" ? "At least 6 characters" : "••••••••"} />
              </div>

              {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</div>}
              {info && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{info}</div>}

              <button type="submit" disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Reset password"}
              </button>
            </form>

            <p className="mt-5 text-sm text-slate-600">
              {mode === "login" ? "New here?" : mode === "register" ? "Already have an account?" : "Remembered it?"}{" "}
              <button onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setInfo(""); }}
                className="font-semibold text-indigo-700 hover:text-indigo-800">
                {mode === "login" ? "Create an account" : "Sign in"}
              </button>
            </p>

            <div className="mt-8 border-t border-slate-200 pt-6">
              <button type="button" onClick={() => setShowEnquiry(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <MessageSquare className="h-4 w-4" />
                Request a sample or send an enquiry
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

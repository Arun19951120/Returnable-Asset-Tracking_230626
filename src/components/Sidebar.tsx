"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Notification } from "@/lib/types";
import { fetchAll } from "@/lib/storage";
import { NAV_GROUPS, isNavAllowed } from "@/lib/nav";
import { Bluetooth, Wifi, LogOut, Settings, X, Search, ChevronDown } from "lucide-react";
import UserProfileDialog from "@/components/dialogs/UserProfileDialog";

interface DeviceStatus { rfid: boolean; ble: boolean }

export default function Sidebar({
  activeTab, activeNavKey, onTabChange, isOpen, onClose, onSearch,
}: {
  activeTab: string;
  activeNavKey: string | null;
  onTabChange: (tab: string, navKey?: string) => void;
  isOpen: boolean;
  onClose: () => void;
  onSearch: () => void;
}) {
  const { profile, allowedTabs, logout } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [devices, setDevices] = useState<DeviceStatus>({ rfid: false, ble: false });
  const [showProfile, setShowProfile] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    async function refresh() {
      const ns = await fetchAll<Notification>("notifications");
      setUnreadCount(ns.filter((n) => !n.read).length);
      try {
        const res = await fetch("/api/hardware-config");
        if (res.ok) {
          const cfg = await res.json();
          setDevices({ rfid: cfg.rfid?.connected ?? false, ble: cfg.ble?.connected ?? false });
        }
      } catch { /* offline */ }
    }
    refresh();
    const id = setInterval(refresh, 20000);
    return () => clearInterval(id);
  }, []);

  const allowed = new Set(allowedTabs);

  return (
    <aside
      className={`on-dark fixed inset-y-0 left-0 z-50 flex h-full w-[17rem] flex-col bg-[#16181c] text-slate-300 transition-transform duration-300 ease-out lg:relative lg:z-auto lg:h-dvh lg:w-64 lg:translate-x-0 ${isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"}`}
    >
      <div className="hazard-stripe h-1 shrink-0" aria-hidden />

      {/* Brand */}
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/Rustoppers_Logo.jpg" alt="Rustoppers" className="h-full w-full object-contain" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-white">RSPL Assets</p>
          <p className="truncate text-[11px] text-slate-400">Returnable packaging tracking</p>
        </div>
        <button onClick={onClose} aria-label="Close menu"
          className="lg:hidden flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick search */}
      <div className="px-3 pb-2">
        <button onClick={() => { onSearch(); onClose(); }}
          className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-slate-400 hover:border-white/20 hover:text-slate-200">
          <Search className="h-4 w-4" />
          <span className="flex-1 text-left">Search or jump to…</span>
          <kbd className="hidden lg:inline rounded border border-white/10 px-1.5 text-[10px] font-medium text-slate-400">Ctrl K</kbd>
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => isNavAllowed(i, allowed));
          if (!items.length) return null;
          const isCollapsed = !!collapsed[group.id];
          return (
            <div key={group.id} className="mt-1">
              {group.label && (
                <button onClick={() => setCollapsed((p) => ({ ...p, [group.id]: !p[group.id] }))}
                  aria-expanded={!isCollapsed}
                  className="group flex w-full items-center justify-between px-2 pt-4 pb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 group-hover:text-slate-300">{group.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 text-slate-500 transition-transform ${isCollapsed ? "-rotate-90" : ""}`} />
                </button>
              )}
              {!isCollapsed && (
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const key = item.navKey ?? item.tabId;
                    const Icon = item.icon;
                    const active = item.navKey ? activeNavKey === item.navKey : activeNavKey === null && activeTab === item.tabId;
                    return (
                      <li key={key}>
                        <button
                          onClick={() => { onTabChange(item.tabId, item.navKey); onClose(); }}
                          aria-current={active ? "page" : undefined}
                          className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                            active ? "bg-white/[0.08] font-semibold text-white" : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                          }`}
                        >
                          {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-indigo-500" aria-hidden />}
                          <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-indigo-400" : "text-slate-400"}`} />
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          {item.tabId === "notifications" && unreadCount > 0 && (
                            <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{unreadCount}</span>
                          )}
                          {item.tabId === "insights" && (
                            <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-300">New</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Devices + user */}
      <div className="border-t border-white/[0.06] px-3 py-3 space-y-2">
        <div className="flex items-center gap-2 px-1 text-[11px]">
          <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${devices.rfid ? "bg-emerald-500/15 text-emerald-300" : "text-slate-500"}`}>
            <Wifi className="h-3 w-3" /> RFID {devices.rfid ? "online" : "off"}
          </span>
          <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${devices.ble ? "bg-emerald-500/15 text-emerald-300" : "text-slate-500"}`}>
            <Bluetooth className="h-3 w-3" /> BLE {devices.ble ? "online" : "off"}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setShowProfile(true)} title="Profile & settings"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-2 text-left hover:bg-white/[0.05]">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold uppercase text-white">
              {profile?.displayName?.[0] ?? "?"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-slate-100">{profile?.displayName ?? "—"}</p>
              <p className="truncate text-[11px] text-slate-400">{profile?.role}</p>
            </div>
            <Settings className="h-4 w-4 shrink-0 text-slate-500" />
          </button>
          <button onClick={logout} title="Sign out" aria-label="Sign out"
            className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-300">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {showProfile && <UserProfileDialog onClose={() => setShowProfile(false)} />}
    </aside>
  );
}

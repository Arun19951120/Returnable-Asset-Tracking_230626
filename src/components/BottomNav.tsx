"use client";

import { useAuth } from "@/lib/auth-context";
import { LayoutDashboard, LogOut, ScanLine, Radar, Menu, Camera, Package } from "lucide-react";

/**
 * Phone / handheld navigation: four most-used destinations plus "More"
 * (opens the full menu). The centre button is the scan action.
 */
export default function BottomNav({
  activeTab, activeNavKey, onTabChange, onMore,
}: {
  activeTab: string;
  activeNavKey: string | null;
  onTabChange: (tab: string, navKey?: string) => void;
  onMore: () => void;
}) {
  const { allowedTabs } = useAuth();
  const allowed = new Set(allowedTabs);

  const scan = allowed.has("stockcount")
    ? { tab: "stockcount", label: "Count", icon: ScanLine }
    : { tab: "scanner", label: "Scan", icon: Camera };
  const second = allowed.has("movements")
    ? { tab: "movements", navKey: "checkout", label: "Move", icon: LogOut }
    : { tab: "assets", label: "Assets", icon: Package };
  const fourth = allowed.has("insights")
    ? { tab: "insights", label: "Insights", icon: Radar }
    : { tab: "assets", label: "Assets", icon: Package };

  type Item = { tab: string; navKey?: string; label: string; icon: React.ComponentType<{ className?: string }>; primary?: boolean };
  const items: Item[] = ([
    { tab: "dashboard", label: "Home", icon: LayoutDashboard },
    second,
    { ...scan, primary: true },
    fourth,
  ] as Item[]).filter((i) => allowed.has(i.tab));

  const isActive = (tab: string, navKey?: string) => (navKey ? activeTab === tab : activeTab === tab && !activeNavKey);

  return (
    <nav aria-label="Quick navigation"
      className="lg:hidden shrink-0 border-t border-slate-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-md items-end justify-around px-2">
        {items.map((it) => {
          const Icon = it.icon;
          const active = isActive(it.tab, it.navKey);
          if (it.primary) {
            return (
              <li key={it.tab} className="-mt-5">
                <button onClick={() => onTabChange(it.tab)} aria-label={it.label}
                  className={`flex h-14 w-14 flex-col items-center justify-center rounded-2xl text-white shadow-lg shadow-indigo-900/25 ring-4 ring-white ${active ? "bg-slate-900" : "bg-indigo-600"}`}>
                  <Icon className="h-6 w-6" />
                </button>
                <p className={`mt-0.5 text-center text-[11px] font-semibold ${active ? "text-slate-900" : "text-slate-500"}`}>{it.label}</p>
              </li>
            );
          }
          return (
            <li key={`${it.tab}-${it.label}`}>
              <button onClick={() => onTabChange(it.tab, it.navKey)}
                aria-current={active ? "page" : undefined}
                className={`flex min-w-[3.75rem] flex-col items-center gap-0.5 px-2 pt-2 pb-1.5 text-[11px] font-semibold ${active ? "text-indigo-600" : "text-slate-500"}`}>
                <Icon className="h-[22px] w-[22px]" />
                {it.label}
              </button>
            </li>
          );
        })}
        <li>
          <button onClick={onMore}
            className="flex min-w-[3.75rem] flex-col items-center gap-0.5 px-2 pt-2 pb-1.5 text-[11px] font-semibold text-slate-500">
            <Menu className="h-[22px] w-[22px]" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

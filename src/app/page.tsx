"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import LoginPage from "@/components/LoginPage";
import Sidebar from "@/components/Sidebar";
import Dashboard from "@/components/views/Dashboard";
import AssetLedger from "@/components/views/AssetLedger";
import Scanner from "@/components/views/Scanner";
import Transfers from "@/components/views/Transfers";
import CycleReport from "@/components/views/CycleReport";
import AssetMovement from "@/components/views/AssetMovement";
import MoveByCount from "@/components/views/MoveByCount";
import Orders from "@/components/views/Orders";
import PickupRequests from "@/components/views/PickupRequests";
import Projects from "@/components/views/Projects";
import LocationManagement from "@/components/views/LocationManagement";
import HardwareConfig from "@/components/views/HardwareConfig";
import Forecasting from "@/components/views/Forecasting";
import InventoryChart from "@/components/views/InventoryChart";
import Reports from "@/components/views/Reports";
import Notifications from "@/components/views/Notifications";
import AuditLogs from "@/components/views/AuditLogs";
import Administration from "@/components/views/Administration";
import CustomerPortal from "@/components/views/CustomerPortal";
import Gallery from "@/components/views/Gallery";
import ProfitLoss from "@/components/views/ProfitLoss";
import Sustainability from "@/components/views/Sustainability";
import StockCount from "@/components/views/StockCount";
import TagEncoding from "@/components/views/TagEncoding";
import SmartInsights from "@/components/views/SmartInsights";
import BottomNav from "@/components/BottomNav";
import CommandPalette from "@/components/CommandPalette";
import { NAVIGATE_EVENT } from "@/lib/insights";
import { findNavItem } from "@/lib/nav";
import { ALL_TABS } from "@/lib/types";
import { Loader2 } from "lucide-react";
import TopBar from "@/components/TopBar";

const VIEWS: Record<string, React.ComponentType> = {
  dashboard: Dashboard,
  insights: SmartInsights,
  assets: AssetLedger,
  scanner: Scanner,
  stockcount: StockCount,
  encode: TagEncoding,
  movements: AssetMovement,
  movecount: MoveByCount,
  transfers: Transfers,
  cycles: CycleReport,
  orders: Orders,
  pickups: PickupRequests,
  projects:  Projects,
  locations: LocationManagement,
  hardware:  HardwareConfig,
  forecasting: Forecasting,
  inventory: InventoryChart,
  reports: Reports,
  notifications: Notifications,
  audit: AuditLogs,
  admin: Administration,
  gallery: Gallery,
  pl: ProfitLoss,
  sustainability: Sustainability,
};

export default function App() {
  const { user, loading, allowedTabs } = useAuth();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [activeNavKey, setActiveNavKey] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Views can ask to switch screens (e.g. an Insights recommendation → Pickup Requests)
  useEffect(() => {
    const onNav = (e: Event) => {
      const { tab, navKey } = (e as CustomEvent<{ tab: string; navKey?: string }>).detail;
      setActiveTab(tab); setActiveNavKey(navKey ?? null); setSidebarOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); }
    };
    window.addEventListener(NAVIGATE_EVENT, onNav);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(NAVIGATE_EVENT, onNav); window.removeEventListener("keydown", onKey); };
  }, []);

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!user) return <LoginPage />;

  const isCustomer = user?.role === "Customer";
  const resolvedTab = allowedTabs.includes(activeTab) ? activeTab : allowedTabs[0] ?? "dashboard";

  // Derive movement mode from nav key for pre-filling locations
  const movementMode: "checkout" | "checkin" | undefined =
    activeNavKey === "checkout" ? "checkout" :
    activeNavKey === "checkin"  ? "checkin"  : undefined;

  // Render the right component — movements gets a mode prop
  const ActiveView = (resolvedTab === "dashboard" && isCustomer)
    ? CustomerPortal
    : (VIEWS[resolvedTab] ?? Dashboard);

  const navLabels: Record<string, string> = {
    checkout: "Check Out", checkin: "Check In",
  };
  const pageTitle = activeNavKey && navLabels[activeNavKey]
    ? navLabels[activeNavKey]
    : (ALL_TABS.find(t => t.id === resolvedTab)?.label ?? "Dashboard");

  const section = findNavItem(resolvedTab, activeNavKey)?.group;
  const go = (tab: string, navKey?: string) => { setActiveTab(tab); setActiveNavKey(navKey ?? null); setSidebarOpen(false); };

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] lg:hidden animate-backdrop-in" onClick={() => setSidebarOpen(false)} />
      )}

      <Sidebar
        activeTab={resolvedTab}
        activeNavKey={activeNavKey}
        onTabChange={(tab, navKey) => go(tab, navKey)}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSearch={() => setPaletteOpen(true)}
      />

      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <TopBar
          onNotificationsClick={() => go("notifications")}
          onSearch={() => setPaletteOpen(true)}
          pageTitle={pageTitle}
          section={section}
        />
        <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 lg:px-8 lg:py-7">
          <div key={`${resolvedTab}-${activeNavKey ?? ""}`} className="mx-auto max-w-[1440px] animate-view-enter">
            {resolvedTab === "movements"
              ? <AssetMovement mode={movementMode} />
              : <ActiveView />
            }
          </div>
        </main>
        <BottomNav activeTab={resolvedTab} activeNavKey={activeNavKey} onTabChange={go} onMore={() => setSidebarOpen(true)} />
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={go} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import LoginPage from "@/components/LoginPage";
import Sidebar from "@/components/Sidebar";
import Dashboard from "@/components/views/Dashboard";
import AssetLedger from "@/components/views/AssetLedger";
import Scanner from "@/components/views/Scanner";
import Transfers from "@/components/views/Transfers";
import CycleReport from "@/components/views/CycleReport";
import AssetMovement from "@/components/views/AssetMovement";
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
import { ALL_TABS } from "@/lib/types";
import { Loader2 } from "lucide-react";
import TopBar from "@/components/TopBar";

const VIEWS: Record<string, React.ComponentType> = {
  dashboard: Dashboard,
  assets: AssetLedger,
  scanner: Scanner,
  stockcount: StockCount,
  encode: TagEncoding,
  movements: AssetMovement,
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

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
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

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <Sidebar
        activeTab={resolvedTab}
        activeNavKey={activeNavKey}
        onTabChange={(tab, navKey) => { setActiveTab(tab); setActiveNavKey(navKey ?? null); setSidebarOpen(false); }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <TopBar
          onNotificationsClick={() => { setActiveTab("notifications"); setActiveNavKey(null); }}
          onMenuClick={() => setSidebarOpen(true)}
          pageTitle={pageTitle}
        />
        <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 lg:px-8 lg:py-8">
          <div key={`${resolvedTab}-${activeNavKey ?? ""}`} className="animate-view-enter">
            {resolvedTab === "movements"
              ? <AssetMovement mode={movementMode} />
              : <ActiveView />
            }
          </div>
        </main>
      </div>
    </div>
  );
}

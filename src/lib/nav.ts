import {
  LayoutDashboard, Package, Camera, ArrowRightLeft, ClipboardList,
  Truck, MapPin, Brain, BarChart2, Bell, FileText,
  ShieldCheck, LogOut, Settings2, LogIn, RotateCcw, Images, Leaf,
  FolderKanban, IndianRupee, ScanLine, Tags, Radar, LineChart, Boxes,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Tab activated when this item is chosen */
  tabId: string;
  /** Permission key checked against allowedTabs (defaults to tabId) */
  permId?: string;
  /** Unique key when several items share a tab (Check Out / Check In) */
  navKey?: string;
  /** Extra words for quick search */
  keywords?: string;
}

export interface NavGroup { id: string; label: string | null; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "main", label: null,
    items: [
      { label: "Dashboard",      icon: LayoutDashboard, tabId: "dashboard", keywords: "home overview" },
      { label: "Smart Insights", icon: Radar,           tabId: "insights",  keywords: "risk overdue lost idle utilisation analysis" },
    ],
  },
  {
    id: "operate", label: "Operate",
    items: [
      { label: "Check Out",       icon: LogOut,         tabId: "movements", permId: "movements", navKey: "checkout", keywords: "dispatch send" },
      { label: "Check In",        icon: LogIn,          tabId: "movements", permId: "movements", navKey: "checkin",  keywords: "receive return" },
      { label: "Move by Count",   icon: Boxes,          tabId: "movecount", keywords: "quantity bulk dispatch receive count qty" },
      { label: "Transfer",        icon: ArrowRightLeft, tabId: "transfers", keywords: "move location" },
      { label: "Stock Count",     icon: ScanLine,       tabId: "stockcount", keywords: "audit cycle count rfid sweep" },
      { label: "Asset Scanner",   icon: Camera,         tabId: "scanner",   keywords: "qr ble rfid" },
      { label: "Orders",          icon: ClipboardList,  tabId: "orders" },
      { label: "Pickup Requests", icon: Truck,          tabId: "pickups",   keywords: "collect recover" },
    ],
  },
  {
    id: "assets", label: "Assets",
    items: [
      { label: "Inventory",       icon: Package,      tabId: "assets",   keywords: "ledger list stock" },
      { label: "Tag Encoding",    icon: Tags,         tabId: "encode",   keywords: "rfid write epc part number" },
      { label: "Projects",        icon: FolderKanban, tabId: "projects", keywords: "po customer" },
      { label: "Cycle Report",    icon: RotateCcw,    tabId: "cycles",   keywords: "trips turnaround" },
      { label: "Product Gallery", icon: Images,       tabId: "gallery" },
    ],
  },
  {
    id: "analytics", label: "Analytics",
    items: [
      { label: "Inventory Charts", icon: BarChart2,   tabId: "inventory" },
      { label: "Reports & KPI",    icon: LineChart,   tabId: "reports" },
      { label: "P&L Analysis",     icon: IndianRupee, tabId: "pl", keywords: "profit loss revenue" },
      { label: "Sustainability",   icon: Leaf,        tabId: "sustainability", keywords: "carbon co2 wood" },
      { label: "AI Forecasting",   icon: Brain,       tabId: "forecasting", keywords: "demand predict" },
    ],
  },
  {
    id: "admin", label: "Admin",
    items: [
      { label: "Customers & Locations", icon: MapPin,      tabId: "locations" },
      { label: "Hardware Config",       icon: Settings2,   tabId: "hardware", keywords: "reader llrp ble" },
      { label: "Notifications",         icon: Bell,        tabId: "notifications" },
      { label: "Audit Logs",            icon: FileText,    tabId: "audit", keywords: "history log" },
      { label: "Administration",        icon: ShieldCheck, tabId: "admin", keywords: "users roles" },
    ],
  },
];

export const ALL_NAV_ITEMS: (NavItem & { group: string })[] =
  NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label ?? "" })));

export function isNavAllowed(item: NavItem, allowed: Set<string>) {
  return allowed.has(item.permId ?? item.tabId);
}

export function findNavItem(tab: string, navKey: string | null) {
  return ALL_NAV_ITEMS.find((i) => (navKey ? i.navKey === navKey : i.tabId === tab && !i.navKey))
    ?? ALL_NAV_ITEMS.find((i) => i.tabId === tab);
}

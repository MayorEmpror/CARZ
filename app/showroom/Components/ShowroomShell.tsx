"use client";

import { useRouter, usePathname } from "next/navigation";
import {
  Car,
  MessageSquare,
  Settings,
  HandCoins,
  MapPinSearch,
  LayoutDashboard,
  Navigation,
  Route,
} from "lucide-react";
import Sidebar from "@/components/DashboardSideBar";
import { NavItem } from "@/lib/types";

type Tab =
  | "cars"
  | "chat"
  | "settings"
  | "hire"
  | "purchase"
  | "dashboard"
  | "driver"
  | "trips";

interface ShowroomUser {
  user_id?: number;
  full_name?: string;
  email?: string;
  role?: string;
}

const CUSTOMER_NAV_ITEMS: NavItem<Tab>[] = [
  { tab: "cars", label: "Cars", icon: Car },
  { tab: "hire", label: "Hire Driver", icon: MapPinSearch },
  { tab: "trips", label: "My Trips", icon: Navigation },
  { tab: "chat", label: "My Chat", icon: MessageSquare },
  { tab: "purchase", label: "Purchase Cars", icon: HandCoins },
  { tab: "settings", label: "Settings", icon: Settings },
];

const DRIVER_NAV_ITEMS: NavItem<Tab>[] = [
  { tab: "driver", label: "Driver Hub", icon: Route },
  { tab: "trips", label: "My Trips", icon: Navigation },
  { tab: "chat", label: "My Chat", icon: MessageSquare },
  { tab: "settings", label: "Settings", icon: Settings },
];

const OWNER_NAV_ITEMS: NavItem<Tab>[] = [
  { tab: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { tab: "cars", label: "Cars", icon: Car },
  { tab: "chat", label: "My Chat", icon: MessageSquare },
  { tab: "settings", label: "Settings", icon: Settings },
];

export default function ShowroomShell({
  activeTab,
  children,
  user,
}: {
  activeTab: Tab;
  children: React.ReactNode;
  user?: ShowroomUser | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const role = user?.role ?? null;

  const navItems =
    role === "driver"
      ? DRIVER_NAV_ITEMS
      : role === "owner"
        ? OWNER_NAV_ITEMS
        : CUSTOMER_NAV_ITEMS;

  const brandName =
    role === "driver"
      ? "Driver Panel"
      : role === "owner"
        ? "Owner Panel"
        : "Customer Panel";

  function setActiveTab(tab: Tab) {
    if (tab === "chat") {
      router.push("/chat");
      return;
    }
    if (tab === "trips") {
      router.push("/trips");
      return;
    }
    if (tab === "driver") {
      router.push("/driver");
      return;
    }
    if (tab === "dashboard") {
      router.push("/dashboard");
      return;
    }
    if (tab === "settings") {
      router.push("/settings");
      return;
    }
    router.push(`${pathname}?tab=${tab}`);
  }

  function handleLogout() {
    router.push("/login");
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        navItems={navItems}
        brandName={brandName}
        brandSubtitle={
          user?.role
            ? String(user.role).charAt(0).toUpperCase() + String(user.role).slice(1)
            : "Guest"
        }
        user={{
          name: user?.full_name ?? "Guest",
          email: user?.email ?? "",
        }}
        onSettingsClick={() => router.push("/settings")}
        onLogoutClick={handleLogout}
      />
      <div className="flex-1 flex flex-col overflow-hidden">{children}</div>
    </div>
  );
}

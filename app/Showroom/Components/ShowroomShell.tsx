"use client";

import { useRouter, usePathname } from "next/navigation";
import { Car, MessageSquare, Settings, HandCoins, MapPinSearch} from "lucide-react";
import Sidebar from "@/components/DashboardSideBar";
import { NavItem } from "@/lib/types";

type Tab = "cars" | "chat" | "settings" | "hire" | "purchase" ;

/**
 * The signed-in user, as getCurrentUser() returns it — or null when nobody is
 * signed in, which is a normal state here because the showroom's car listings
 * are public.
 *
 * Previously typed `any`, which is what allowed the null dereference below to
 * typecheck at all. Spelled out so the shell can't be handed a session shape it
 * doesn't expect, and so the `user.role` reads are checked.
 */
interface ShowroomUser {
  user_id?: number;
  full_name?: string;
  email?: string;
  role?: string;
}

const navItems: NavItem<Tab>[] = [
  { tab: "cars", label: "Cars", icon: Car },
  { tab: "hire", label: "Hire Driver", icon: MapPinSearch },
  { tab: "chat", label: "My Chat", icon: MessageSquare },
  { tab: "purchase", label: "Purchase Cars", icon: HandCoins },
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
  
  function setActiveTab(tab: Tab) {
    if (tab === "chat") {
      router.push("/chat");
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
        brandName="Customer Panel"
        // The showroom is reachable signed-out (the car listings are public), so
        // `user` can legitimately be null here. These two fields are read
        // unguarded further down, which 500'd the whole page for any anonymous
        // visitor — dereferencing null on `user.role`. Defaults keep the sidebar
        // rendering; the hire tab, which does require a session, is gated
        // separately by the page's own requireUser() call.
        brandSubtitle={
          user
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
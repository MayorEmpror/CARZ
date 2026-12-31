"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Car, LayoutDashboard, MapPin, MessageSquare, Navigation, Route } from "lucide-react";
import { hapticLight } from "@/lib/mobile/haptics";
import { useMobileNotifications } from "@/components/mobile/MobileBridgeProvider";

type TabDef = {
  label: string;
  href: string;
  icon: typeof Car;
};

const CUSTOMER_ITEMS: TabDef[] = [
  { label: "Cars", href: "/showroom", icon: Car },
  { label: "Hire", href: "/showroom?tab=hire", icon: MapPin },
  { label: "Trips", href: "/trips", icon: Navigation },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const DRIVER_ITEMS: TabDef[] = [
  { label: "Driver", href: "/driver", icon: Route },
  { label: "Trips", href: "/trips", icon: Navigation },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const OWNER_ITEMS: TabDef[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Cars", href: "/showroom", icon: Car },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const GUEST_ITEMS: TabDef[] = [
  { label: "Cars", href: "/showroom", icon: Car },
];

const HIDDEN_PREFIXES = ["/render", "/login", "/register", "/trips/share"];

function getItemsForRole(role: string | null, roleLoaded: boolean): TabDef[] {
  if (!roleLoaded) return GUEST_ITEMS;
  if (role === "driver") return DRIVER_ITEMS;
  if (role === "owner") return OWNER_ITEMS;
  if (role === "customer") return CUSTOMER_ITEMS;
  return GUEST_ITEMS;
}

export function MobileTabBar() {
  const pathname = usePathname();
  const { userRole, roleLoaded } = useMobileNotifications();

  if (!pathname) return null;
  if (HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null;
  // Active full-screen live trip map already has its own bottom drawer.
  if (/^\/trips\/\d+/.test(pathname)) return null;

  const items = getItemsForRole(userRole, roleLoaded);

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-[1200] flex items-center justify-around border-t border-white/10 bg-[#0b0b0f]/95 px-2 pt-2 backdrop-blur-xl md:hidden"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      {items.map(({ label, href, icon: Icon }) => {
        const baseHref = href.split("?")[0];
        const isActive =
          href === "/showroom"
            ? pathname === "/showroom"
            : pathname === baseHref || pathname.startsWith(`${baseHref}/`);

        return (
          <Link
            key={href}
            href={href}
            onClick={() => void hapticLight()}
            className={`flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[10px] font-medium transition ${
              isActive ? "text-emerald-400" : "text-neutral-400 hover:text-white"
            }`}
          >
            <Icon size={18} strokeWidth={isActive ? 2.4 : 1.9} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Car,
  Navigation,
  MessageSquare,
  LayoutDashboard,
  Route,
  Settings,
  LogOut,
} from "lucide-react";

type NavDef = {
  label: string;
  href: string;
  icon: typeof Home;
};

const CUSTOMER_ITEMS: NavDef[] = [
  { label: "Home", href: "/", icon: Home },
  { label: "Vehicles", href: "/showroom", icon: Car },
  { label: "My Trips", href: "/trips", icon: Navigation },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const DRIVER_ITEMS: NavDef[] = [
  { label: "Home", href: "/", icon: Home },
  { label: "Driver Hub", href: "/driver", icon: Route },
  { label: "My Trips", href: "/trips", icon: Navigation },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const OWNER_ITEMS: NavDef[] = [
  { label: "Home", href: "/", icon: Home },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Vehicles", href: "/showroom", icon: Car },
  { label: "Chat", href: "/chat", icon: MessageSquare },
];

const GUEST_ITEMS: NavDef[] = [
  { label: "Home", href: "/", icon: Home },
  { label: "Vehicles", href: "/showroom", icon: Car },
];

function getNavItemsForRole(role: string | null | undefined): NavDef[] {
  if (role === "driver") return DRIVER_ITEMS;
  if (role === "owner") return OWNER_ITEMS;
  if (role === "customer") return CUSTOMER_ITEMS;
  return GUEST_ITEMS;
}

export default function Sidebar({ role }: { role?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [resolvedRole, setResolvedRole] = useState<string | null>(role ?? null);

  useEffect(() => {
    if (role !== undefined) {
      setResolvedRole(role);
      return;
    }
    let active = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then(async (res) => {
        if (!active || !res.ok) return;
        const json = (await res.json()) as { user?: { role?: string } };
        setResolvedRole(json.user?.role ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [role]);

  async function handleLogout() {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    const result = await response.json();

    if (result.success) {
      router.push("/login");
      router.refresh();
    }
  }

  const navItems = getNavItemsForRole(resolvedRole);

  return (
    <aside className="flex h-full w-48 shrink-0 flex-col justify-between border-r border-white/10 bg-[#131318] py-4">
      <nav className="flex flex-col gap-0.5 px-3">
        {navItems.map(({ label, href, icon: Icon }) => {
          const isActive =
            href === "/"
              ? pathname === "/"
              : pathname === href || pathname.startsWith(`${href}/`);

          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                isActive
                  ? "bg-white/10 font-medium text-white"
                  : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={isActive ? 2.5 : 2} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <nav className="flex flex-col gap-0.5 px-3">
        <Link
          href="/settings"
          className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
            pathname === "/settings"
              ? "bg-white/10 font-medium text-white"
              : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Settings</span>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-neutral-400 transition-colors hover:bg-white/5 hover:text-neutral-200"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Logout</span>
        </button>
      </nav>
    </aside>
  );
}

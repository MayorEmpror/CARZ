"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SessionUser } from "@/lib/IAM/session";
import { Crown, MapPin, Building2, Navigation, LayoutDashboard, Route } from "lucide-react";
import { NotificationBell } from "@/components/mobile/NotificationBell";

interface Data {
  user: SessionUser;
}

export default function TopBar({ user }: Data) {
  const router = useRouter();
  const [time, setTime] = useState<string>("");
  const [hasOwnerAccount, setHasOwnerAccount] = useState(false);
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    const update = () =>
      setTime(
        new Date().toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
        })
      );
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function checkOwnerAccount() {
      try {
        const res = await fetch("/api/isOwner");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setHasOwnerAccount(Boolean(data.hasOwnerAccount));
      } catch {
        // Non-critical check; leave the switch button hidden on error.
      }
    }

    checkOwnerAccount();
    return () => {
      cancelled = true;
    };
  }, [user.user_id]);

  async function handleSwitchToOwner() {
    if (switching) return;
    setSwitching(true);

    try {
      const res = await fetch("/api/switchUser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole: "owner" }),
      });

      const result = await res.json();

      if (!res.ok || !result.success) {
        console.error(result?.message ?? "Failed to switch to owner mode.");
        setSwitching(false);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      console.error(err);
      setSwitching(false);
    }
  }
  return (
    <header className="flex h-14 items-center justify-between border-b border-neutral-800 bg-neutral-950 px-5">

      <div className="flex items-center gap-6 text-xs text-neutral-400">
        <span>{time || "--:--"}</span>
        <span className="flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" />
          {user.full_name}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <NotificationBell />
        {user.role === "owner" ? (
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
          >
            <LayoutDashboard className="h-3.5 w-3.5 text-emerald-400" />
            Dashboard
          </Link>
        ) : (
          <>
            {user.role === "driver" && (
              <Link
                href="/driver"
                className="flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
              >
                <Route className="h-3.5 w-3.5 text-emerald-400" />
                Driver Hub
              </Link>
            )}
            <Link
              href="/trips"
              className="flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
            >
              <Navigation className="h-3.5 w-3.5 text-emerald-400" />
              My Trips
            </Link>
          </>
        )}

        {hasOwnerAccount && user.role !== "owner" && (
          <button
            onClick={handleSwitchToOwner}
            disabled={switching}
            className="flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-800/50 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Building2 className="h-3.5 w-3.5" />
            {switching ? "Switching..." : "Switch to Owner mode"}
          </button>
        )}

        <button className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-neutral-950 hover:bg-neutral-200">
          <Crown className="h-3.5 w-3.5" />
          PRO features
        </button>

        <div className="h-8 w-8 overflow-hidden rounded-full bg-neutral-800 flex items-center justify-center">
          <span>
            {user.full_name[0]}

          </span>
        </div>
      </div>
    </header>
  );
}

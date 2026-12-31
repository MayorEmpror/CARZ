"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, BellRing, Car, CheckCheck, Clock, Send } from "lucide-react";
import { useMobileNotifications } from "./MobileBridgeProvider";
import { getNotificationTargetRoute } from "@/lib/notifications/types";
import { formatCurrency } from "@/lib/format";

interface BellRental {
  rentalId: number;
  carId: number;
  make: string;
  model: string;
  totalAmount: number;
  status: string;
  holdExpiresAt: string | null;
}

function formatRelativeTime(value: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatCountdown(expiresIso: string | null, nowMs: number): {
  label: string;
  urgent: boolean;
  expired: boolean;
} {
  if (!expiresIso) return { label: "Hold active", urgent: false, expired: false };
  const diffSec = Math.floor((new Date(expiresIso).getTime() - nowMs) / 1000);
  if (diffSec <= 0) {
    return { label: "Expired — releasing", urgent: true, expired: true };
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} left`,
    urgent: diffSec <= 120,
    expired: false,
  };
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [rentals, setRentals] = useState<BellRental[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const wrapperRef = useRef<HTMLDivElement>(null);

  const {
    notifications,
    unreadCount,
    permission,
    enableNotifications,
    markRead,
    markAllRead,
    sendTestNotification,
    refresh,
  } = useMobileNotifications();

  const loadRentals = useCallback(async () => {
    try {
      const res = await fetch("/api/rentals/mine", { credentials: "include" });
      if (!res.ok) return;
      const json = (await res.json()) as { rentals?: BellRental[] };
      setRentals(json.rentals ?? []);
    } catch {
      // Ignore transient errors inside popover.
    }
  }, []);

  useEffect(() => {
    void loadRentals();
  }, [loadRentals]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    void loadRentals();
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    const onOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("mousedown", onOutside);
    };
  }, [open, refresh, loadRentals]);

  const activeHoldCount = rentals.filter(
    (r) =>
      (r.status === "pending" || r.status === "payment_pending") &&
      (!r.holdExpiresAt || new Date(r.holdExpiresAt).getTime() > nowMs),
  ).length;

  const badgeCount = unreadCount + (activeHoldCount > 0 && unreadCount === 0 ? activeHoldCount : 0);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Trip and booking notifications"
        className="relative flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 text-neutral-200 transition hover:bg-neutral-800"
      >
        <Bell className="h-4 w-4" />
        {badgeCount > 0 && (
          <span
            className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-black ${
              unreadCount === 0 && activeHoldCount > 0 ? "bg-amber-400" : "bg-emerald-500"
            }`}
          >
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-[1500] overflow-hidden rounded-2xl border border-white/10 bg-[#111115] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-96">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-white">Bookings &amp; Alerts</p>
              <p className="text-[11px] text-neutral-400">
                {activeHoldCount > 0
                  ? `${activeHoldCount} active payment hold${activeHoldCount === 1 ? "" : "s"}`
                  : unreadCount > 0
                    ? `${unreadCount} unread`
                    : "All caught up"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-neutral-300 hover:bg-white/10"
                >
                  <CheckCheck size={12} />
                  Read all
                </button>
              )}
              <button
                type="button"
                disabled={testing}
                onClick={async () => {
                  setTesting(true);
                  await sendTestNotification().catch(() => {});
                  setTesting(false);
                }}
                title="Send test notification"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
              >
                <Send size={11} />
                Test
              </button>
            </div>
          </div>

          {/* Your booked cars + live hold timer & rebuttal note */}
          {rentals.length > 0 && (
            <div className="border-b border-white/10 bg-white/[0.02] px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-neutral-400">
                  <Car size={12} className="text-emerald-400" />
                  Your booked cars
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.push("/trips");
                  }}
                  className="cursor-pointer text-[11px] font-medium text-emerald-400 hover:underline"
                >
                  See all
                </button>
              </div>

              <div className="space-y-2">
                {rentals.slice(0, 3).map((r) => {
                  const isHold = r.status === "pending" || r.status === "payment_pending";
                  const isReleased = r.status === "expired" || r.status === "cancelled";
                  const countdown = isHold ? formatCountdown(r.holdExpiresAt, nowMs) : null;

                  return (
                    <button
                      key={r.rentalId}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        router.push(
                          isHold
                            ? `/rentals/${r.rentalId}/payment`
                            : isReleased
                              ? "/trips"
                              : `/showroom/${r.carId}`,
                        );
                      }}
                      className={`block w-full cursor-pointer rounded-xl border p-2.5 text-left transition hover:brightness-110 ${
                        isHold
                          ? countdown?.urgent
                            ? "border-red-500/35 bg-red-500/10"
                            : "border-amber-400/30 bg-amber-500/10"
                          : isReleased
                            ? "border-white/10 bg-white/[0.03]"
                            : "border-emerald-500/25 bg-emerald-500/[0.07]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-white">
                          {r.make} {r.model}
                        </p>
                        <span className="shrink-0 text-[11px] font-semibold text-white">
                          {formatCurrency(r.totalAmount, "€", 2)}
                        </span>
                      </div>

                      {isHold && countdown ? (
                        <div className="mt-1 space-y-1">
                          <p
                            className={`flex items-center gap-1 text-[11px] font-medium ${
                              countdown.urgent ? "text-red-300" : "text-amber-200"
                            }`}
                          >
                            <Clock size={11} />
                            {countdown.label} · Tap to pay now
                          </p>
                          <p className="text-[10px] leading-snug text-neutral-300">
                            Holds stay booked for 10 min and release automatically if unpaid. Charged
                            in error? Submit a rebuttal via Trips &amp; Rentals.
                          </p>
                        </div>
                      ) : isReleased ? (
                        <p className="mt-1 flex items-center gap-1 text-[10.5px] text-neutral-400">
                          <AlertTriangle size={11} className="shrink-0 text-amber-400" />
                          {r.status} · Tap to rebook or file a rebuttal
                        </p>
                      ) : (
                        <p className="mt-1 text-[10.5px] capitalize text-emerald-300">
                          {r.status.replace("_", " ")} · Tap to view booking
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {permission !== "granted" && permission !== "unsupported" && (
            <button
              type="button"
              onClick={() => void enableNotifications()}
              className="flex w-full cursor-pointer items-center gap-2 border-b border-white/10 bg-emerald-500/10 px-4 py-2.5 text-left text-xs text-emerald-300 hover:bg-emerald-500/15"
            >
              <BellRing size={14} className="shrink-0" />
              <span>Enable device alerts for holds, approaching &amp; arrived updates</span>
            </button>
          )}

          <div className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-neutral-500">
                No alerts yet.
              </p>
            ) : (
              notifications.slice(0, 20).map((item) => {
                const unread = !item.read_at;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (unread) void markRead(item.id);
                      setOpen(false);
                      router.push(getNotificationTargetRoute(item));
                    }}
                    className={`flex w-full cursor-pointer items-start gap-2.5 px-4 py-3 text-left transition hover:bg-white/[0.05] ${
                      unread ? "bg-emerald-500/[0.04]" : ""
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        unread ? "bg-emerald-400" : "bg-transparent"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-neutral-400">
                        {item.body}
                      </p>
                      <p className="mt-1 text-[10px] text-neutral-500">
                        {formatRelativeTime(item.created_at)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

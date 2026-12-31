"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, CheckCheck, Send } from "lucide-react";
import { useMobileNotifications } from "./MobileBridgeProvider";
import { getNotificationTargetRoute } from "@/lib/notifications/types";

function formatRelativeTime(value: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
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

  useEffect(() => {
    if (!open) return;
    void refresh();
    const onOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open, refresh]);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Trip notifications"
        className="relative flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 text-neutral-200 transition hover:bg-neutral-800"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-black">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-[1500] sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-80 rounded-2xl border border-white/10 bg-[#111115] shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-white">Trip alerts</p>
              <p className="text-[11px] text-neutral-400">
                {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-neutral-300 hover:bg-white/10"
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
                title="Send test trip notification"
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
              >
                <Send size={11} />
                Test
              </button>
            </div>
          </div>

          {permission !== "granted" && permission !== "unsupported" && (
            <button
              type="button"
              onClick={() => void enableNotifications()}
              className="flex w-full items-center gap-2 border-b border-white/10 bg-emerald-500/10 px-4 py-2.5 text-left text-xs text-emerald-300 hover:bg-emerald-500/15"
            >
              <BellRing size={14} className="shrink-0" />
              <span>Enable device alerts for approaching &amp; arrived updates</span>
            </button>
          )}

          <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
            {notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-neutral-500">
                No trip alerts yet.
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
                    className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-white/[0.05] ${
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

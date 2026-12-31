"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, WifiOff, X } from "lucide-react";
import { App as CapApp } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { connectSocket } from "@/lib/socket";
import { isNativeApp } from "@/lib/mobile/platform";
import { hapticLight, hapticSuccess } from "@/lib/mobile/haptics";
import {
  getNotificationPermissionState,
  requestNotificationPermissions,
  setupNotificationListeners,
  showNativeOrBrowserNotification,
  type NotificationPermissionState,
} from "@/lib/mobile/notifications";
import {
  getNotificationTargetRoute,
  type TripNotificationRecord,
} from "@/lib/notifications/types";

interface MobileNotificationContextValue {
  notifications: TripNotificationRecord[];
  unreadCount: number;
  permission: NotificationPermissionState;
  authenticated: boolean;
  userRole: string | null;
  roleLoaded: boolean;
  refresh: () => Promise<void>;
  enableNotifications: () => Promise<NotificationPermissionState>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  sendTestNotification: (orderId?: number) => Promise<void>;
}

const MobileNotificationContext = createContext<MobileNotificationContextValue>({
  notifications: [],
  unreadCount: 0,
  permission: "prompt",
  authenticated: false,
  userRole: null,
  roleLoaded: false,
  refresh: async () => {},
  enableNotifications: async () => "unsupported",
  markRead: async () => {},
  markAllRead: async () => {},
  sendTestNotification: async () => {},
});

export function useMobileNotifications() {
  return useContext(MobileNotificationContext);
}

export function MobileBridgeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [notifications, setNotifications] = useState<TripNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [permission, setPermission] = useState<NotificationPermissionState>("prompt");
  const [authenticated, setAuthenticated] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [toast, setToast] = useState<TripNotificationRecord | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((notification: TripNotificationRecord) => {
    setToast(notification);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 5500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { credentials: "include" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        notifications: TripNotificationRecord[];
        unreadCount: number;
      };
      setAuthenticated(true);
      setNotifications(json.notifications ?? []);
      setUnreadCount(json.unreadCount ?? 0);
    } catch {
      // Offline or transient error — keep last known list.
    }
  }, []);

  const enableNotifications = useCallback(async () => {
    const next = await requestNotificationPermissions();
    setPermission(next);
    if (next === "granted") {
      await hapticSuccess();
    }
    return next;
  }, []);

  const markRead = useCallback(async (id: number) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: new Date().toISOString() } : n)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    await fetch("/api/notifications", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  }, []);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) =>
      prev.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })),
    );
    setUnreadCount(0);
    await fetch("/api/notifications", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    }).catch(() => {});
  }, []);

  const sendTestNotification = useCallback(
    async (orderId?: number) => {
      await hapticLight();
      if (permission !== "granted") {
        const next = await requestNotificationPermissions();
        setPermission(next);
      }
      const res = await fetch("/api/notifications", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", orderId }),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { notification?: TripNotificationRecord };
      // Also surface immediately in case the standalone Socket.IO server isn't running.
      if (json.notification) {
        const n = json.notification;
        setNotifications((prev) => (prev.some((item) => item.id === n.id) ? prev : [n, ...prev]));
        setUnreadCount((prev) => prev + 1);
        showToast(n);
        void showNativeOrBrowserNotification({
          id: n.id,
          title: n.title,
          body: n.body,
          route: getNotificationTargetRoute(n),
        });
      }
    },
    [permission, showToast],
  );

  // Native Capacitor lifecycle setup (status bar, splash screen, back button, tap deep-links).
  useEffect(() => {
    let cleanupListeners: (() => void) | null = null;
    let backHandle: { remove: () => Promise<void> } | null = null;
    let netHandle: { remove: () => Promise<void> } | null = null;

    void getNotificationPermissionState().then(setPermission);

    if (isNativeApp()) {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      void StatusBar.setBackgroundColor({ color: "#09090b" }).catch(() => {});
      void SplashScreen.hide().catch(() => {});

      void setupNotificationListeners((route) => {
        router.push(route);
      }).then((fn) => {
        cleanupListeners = fn;
      });

      void CapApp.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) {
          router.back();
        } else {
          void CapApp.minimizeApp();
        }
      }).then((h) => {
        backHandle = h;
      });

      void Network.getStatus()
        .then((s) => setOffline(!s.connected))
        .catch(() => {});
      void Network.addListener("networkStatusChange", (s) => {
        setOffline(!s.connected);
      }).then((h) => {
        netHandle = h;
      });
    } else if (typeof window !== "undefined") {
      setOffline(!window.navigator.onLine);
      const onOnline = () => setOffline(false);
      const onOffline = () => setOffline(true);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      cleanupListeners = () => {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      };
    }

    return () => {
      cleanupListeners?.();
      if (backHandle) void backHandle.remove();
      if (netHandle) void netHandle.remove();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [router]);

  // Keep signed-in role fresh across login, logout, and role switches.
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setUserRole(null);
          setAuthenticated(false);
          return;
        }
        const json = (await res.json()) as { user?: { role?: string } };
        setUserRole(json.user?.role ?? null);
        setAuthenticated(Boolean(json.user));
      })
      .catch(() => {
        // Keep last known role on transient network issues.
      })
      .finally(() => {
        if (active) setRoleLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  // Load initial notifications and subscribe to real-time Socket.IO alerts when signed in.
  useEffect(() => {
    let active = true;
    let socketRef: Awaited<ReturnType<typeof connectSocket>> | null = null;

    const handleIncoming = (payload: TripNotificationRecord) => {
      if (!active || !payload?.id) return;
      setNotifications((prev) =>
        prev.some((item) => item.id === payload.id) ? prev : [payload, ...prev],
      );
      setUnreadCount((prev) => prev + 1);
      showToast(payload);
      void hapticSuccess();
      void showNativeOrBrowserNotification({
        id: payload.id,
        title: payload.title,
        body: payload.body,
        route: getNotificationTargetRoute(payload),
      });
    };

    void refresh().then(() => {
      if (!active) return;
      connectSocket()
        .then((s) => {
          if (!active) return;
          socketRef = s;
          s.on("notification:new", handleIncoming);
        })
        .catch(() => {
          // Guest or Socket.IO offline — silently skip.
        });
    });

    return () => {
      active = false;
      if (socketRef) socketRef.off("notification:new", handleIncoming);
    };
  }, [refresh, showToast]);

  return (
    <MobileNotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        permission,
        authenticated,
        userRole,
        roleLoaded,
        refresh,
        enableNotifications,
        markRead,
        markAllRead,
        sendTestNotification,
      }}
    >
      {offline && (
        <div className="fixed inset-x-0 top-0 z-[2000] flex items-center justify-center gap-2 bg-amber-500/95 px-4 py-1.5 text-xs font-medium text-black backdrop-blur">
          <WifiOff size={13} />
          You appear to be offline — live updates will resume automatically.
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed inset-x-3 top-3 z-[2100] mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-emerald-500/30 bg-[#101214]/95 p-3.5 text-white shadow-2xl backdrop-blur-xl"
          style={{ marginTop: "env(safe-area-inset-top)" }}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Bell size={16} />
          </div>
          <button
            type="button"
            onClick={() => {
              const target = getNotificationTargetRoute(toast);
              void markRead(toast.id);
              setToast(null);
              router.push(target);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <p className="truncate text-xs font-semibold text-white">{toast.title}</p>
            <p className="mt-0.5 line-clamp-2 text-[11.5px] text-neutral-300">{toast.body}</p>
          </button>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {children}
    </MobileNotificationContext.Provider>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Car, MapPin, Navigation, Route, WifiOff, X } from "lucide-react";
import { App as CapApp } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { apiRequest } from "./lib/api";
import {
  hapticLight,
  hapticSuccess,
  initNativeChrome,
  requestAlertsPermission,
  showLocalTripAlert,
} from "./lib/native";
import { disconnectMobileSocket, getOrConnectSocket } from "./lib/socket";
import {
  DEFAULT_SERVER_URL,
  getStoredServerUrl,
  getStoredSessionId,
  getStoredUser,
  setStoredServerUrl,
  setStoredSessionId,
  setStoredUser,
} from "./lib/storage";
import AuthScreen from "./components/AuthScreen";
import FleetTab from "./components/FleetTab";
import HireTab from "./components/HireTab";
import TripsTab from "./components/TripsTab";
import LiveTripScreen from "./components/LiveTripScreen";
import DriverTab from "./components/DriverTab";
import ProfileAlertsTab from "./components/ProfileAlertsTab";
import type { AppUser, Car as CarType, TripNotification } from "./types";

type Tab = "fleet" | "hire" | "trips" | "driver" | "profile";

function getTabsForRole(role: string): Tab[] {
  if (role === "driver") return ["driver", "trips", "profile"];
  if (role === "owner") return ["fleet", "profile"];
  return ["fleet", "hire", "trips", "profile"];
}

function defaultTabForRole(role: string): Tab {
  return role === "driver" ? "driver" : "fleet";
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);

  const [tab, setTab] = useState<Tab>("fleet");
  const [selectedCar, setSelectedCar] = useState<CarType | null>(null);
  const [activeTripId, setActiveTripId] = useState<number | null>(null);
  const [tripsRefreshTick, setTripsRefreshTick] = useState(0);

  const [notifications, setNotifications] = useState<TripNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [alertPerm, setAlertPerm] = useState<"granted" | "denied" | "prompt">("prompt");
  const [offline, setOffline] = useState(false);
  const [toast, setToast] = useState<TripNotification | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((n: TripNotification) => {
    setToast(n);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 5000);
  }, []);

  // Boot native chrome + restore saved server URL & session token
  useEffect(() => {
    void initNativeChrome();
    let netHandle: { remove: () => Promise<void> } | null = null;
    let backHandle: { remove: () => Promise<void> } | null = null;

    (async () => {
      try {
        const [url, token, cachedUser] = await Promise.all([
          getStoredServerUrl(),
          getStoredSessionId(),
          getStoredUser(),
        ]);
        setServerUrl(url);
        if (token) {
          setSessionId(token);
          if (cachedUser) {
            setUser(cachedUser);
            setTab(defaultTabForRole(cachedUser.role));
          }
          try {
            const me = await apiRequest<{ user: AppUser }>(url, "/api/auth/me", { token });
            setUser(me.user);
            setTab((prev) =>
              getTabsForRole(me.user.role).includes(prev) ? prev : defaultTabForRole(me.user.role),
            );
            await setStoredUser(me.user);
          } catch (err) {
            if (err && typeof err === "object" && "status" in err && (err as { status: number }).status === 401) {
              setSessionId(null);
              setUser(null);
              await setStoredSessionId(null);
              await setStoredUser(null);
            }
          }
        }
      } finally {
        setBooting(false);
      }
    })();

    void Network.getStatus()
      .then((s) => setOffline(!s.connected))
      .catch(() => {});
    void Network.addListener("networkStatusChange", (s) => setOffline(!s.connected))
      .then((h) => {
        netHandle = h;
      })
      .catch(() => {});
    void CapApp.addListener("backButton", () => {
      setActiveTripId((curr) => {
        if (curr != null) return null;
        void CapApp.minimizeApp();
        return null;
      });
    })
      .then((h) => {
        backHandle = h;
      })
      .catch(() => {});

    return () => {
      if (netHandle) void netHandle.remove();
      if (backHandle) void backHandle.remove();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadNotifications = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await apiRequest<{ notifications: TripNotification[]; unreadCount: number }>(
        serverUrl,
        "/api/notifications",
        { token: sessionId },
      );
      setNotifications(res.notifications ?? []);
      setUnreadCount(res.unreadCount ?? 0);
    } catch {
      // Ignore transient errors.
    }
  }, [serverUrl, sessionId]);

  // Connect Socket.IO for instant trip alerts
  useEffect(() => {
    if (!sessionId || !user) return;
    void loadNotifications();

    const socket = getOrConnectSocket(serverUrl, sessionId);
    const onNotification = (n: TripNotification) => {
      setNotifications((prev) => (prev.some((i) => i.id === n.id) ? prev : [n, ...prev]));
      setUnreadCount((c) => c + 1);
      showToast(n);
      void hapticSuccess();
      void showLocalTripAlert({
        id: n.id,
        title: n.title,
        body: n.body,
        orderId: n.order_id,
      });
      setTripsRefreshTick((t) => t + 1);
    };

    socket.on("notification:new", onNotification);
    return () => {
      socket.off("notification:new", onNotification);
    };
  }, [serverUrl, sessionId, user?.user_id, loadNotifications, showToast]);

  const handleEnableAlerts = useCallback(async () => {
    if (!sessionId) return;
    const perm = await requestAlertsPermission((token, platform) => {
      void apiRequest(serverUrl, "/api/devices/push-token", {
        method: "POST",
        token: sessionId,
        body: { token, platform, deviceLabel: `${platform}-standalone` },
      }).catch(() => {});
    });
    setAlertPerm(perm);
    if (perm === "granted") void hapticSuccess();
  }, [serverUrl, sessionId]);

  const handleTestAlert = useCallback(
    async (orderId?: number) => {
      if (!sessionId) return;
      if (alertPerm !== "granted") await handleEnableAlerts();
      try {
        const res = await apiRequest<{ notification?: TripNotification }>(
          serverUrl,
          "/api/notifications",
          {
            method: "POST",
            token: sessionId,
            body: { action: "test", orderId },
          },
        );
        if (res.notification) {
          const n = res.notification;
          setNotifications((prev) => (prev.some((i) => i.id === n.id) ? prev : [n, ...prev]));
          setUnreadCount((c) => c + 1);
          showToast(n);
          void showLocalTripAlert({ id: n.id, title: n.title, body: n.body, orderId: n.order_id });
        }
      } catch {
        // Fallback local banner if backend doesn't have /api/notifications migrated yet.
        const fallback: TripNotification = {
          id: Date.now(),
          order_id: orderId ?? null,
          rental_id: null,
          kind: "test",
          title: "AutoLink device alerts ready",
          body: "Local trip notifications are working on this phone!",
          data: {},
          read_at: null,
          created_at: new Date().toISOString(),
        };
        showToast(fallback);
        void showLocalTripAlert({
          id: fallback.id,
          title: fallback.title,
          body: fallback.body,
          orderId: orderId ?? null,
        });
      }
    },
    [serverUrl, sessionId, alertPerm, handleEnableAlerts, showToast],
  );

  const handleMarkRead = useCallback(
    async (id: number) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      if (!sessionId) return;
      await apiRequest(serverUrl, "/api/notifications", {
        method: "PATCH",
        token: sessionId,
        body: { id },
      }).catch(() => {});
    },
    [serverUrl, sessionId],
  );

  const handleMarkAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    setUnreadCount(0);
    if (!sessionId) return;
    await apiRequest(serverUrl, "/api/notifications", {
      method: "PATCH",
      token: sessionId,
      body: { markAll: true },
    }).catch(() => {});
  }, [serverUrl, sessionId]);

  async function handleChangeServerUrl(url: string) {
    setServerUrl(url);
    await setStoredServerUrl(url);
    disconnectMobileSocket();
  }

  async function handleAuthenticated(newToken: string, newUser: AppUser) {
    setSessionId(newToken);
    setUser(newUser);
    await setStoredSessionId(newToken);
    await setStoredUser(newUser);
    setTab(newUser.role === "driver" ? "driver" : "fleet");
    void requestAlertsPermission((pushToken, platform) => {
      void apiRequest(serverUrl, "/api/devices/push-token", {
        method: "POST",
        token: newToken,
        body: { token: pushToken, platform, deviceLabel: `${platform}-standalone` },
      }).catch(() => {});
    }).then(setAlertPerm);
  }

  async function handleLogout() {
    if (sessionId) {
      await apiRequest(serverUrl, "/api/auth/logout", {
        method: "POST",
        token: sessionId,
      }).catch(() => {});
    }
    disconnectMobileSocket();
    setSessionId(null);
    setUser(null);
    setActiveTripId(null);
    setNotifications([]);
    setUnreadCount(0);
    await setStoredSessionId(null);
    await setStoredUser(null);
  }

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center bg-[#09090b] text-sm text-neutral-400">
        Starting AutoLink…
      </div>
    );
  }

  if (!sessionId || !user) {
    return (
      <AuthScreen
        serverUrl={serverUrl}
        onChangeServerUrl={handleChangeServerUrl}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const allowedTabs = getTabsForRole(user.role);
  const effectiveTab: Tab = allowedTabs.includes(tab) ? tab : defaultTabForRole(user.role);

  const allNavItems: { id: Tab; label: string; icon: typeof Car; badge?: number }[] = [
    { id: "fleet", label: "Fleet", icon: Car },
    { id: "hire", label: "Hire", icon: MapPin },
    { id: "trips", label: "Trips", icon: Navigation },
    { id: "driver", label: "Driver", icon: Route },
    { id: "profile", label: "Alerts", icon: Bell, badge: unreadCount },
  ];
  const navItems = allNavItems.filter((item) => allowedTabs.includes(item.id));

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-[#09090b]">
      {offline && (
        <div
          className="z-[2000] flex items-center justify-center gap-1.5 bg-amber-500 px-3 py-1 text-[11px] font-semibold text-black"
          style={{ paddingTop: "max(0.25rem, env(safe-area-inset-top))" }}
        >
          <WifiOff size={12} />
          Offline — reconnecting when online
        </div>
      )}

      {toast && (
        <div
          className="fixed inset-x-3 top-3 z-[2100] flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-[#101316]/95 p-3 shadow-2xl backdrop-blur-xl"
          style={{ marginTop: "env(safe-area-inset-top)" }}
        >
          <Bell size={16} className="mt-0.5 shrink-0 text-emerald-400" />
          <button
            type="button"
            onClick={() => {
              void handleMarkRead(toast.id);
              if (toast.order_id) setActiveTripId(toast.order_id);
              setToast(null);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <p className="truncate text-xs font-bold text-white">{toast.title}</p>
            <p className="line-clamp-2 text-[11px] text-neutral-300">{toast.body}</p>
          </button>
          <button type="button" onClick={() => setToast(null)} className="text-neutral-400">
            <X size={14} />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTripId != null ? (
          <LiveTripScreen
            serverUrl={serverUrl}
            sessionId={sessionId}
            orderId={activeTripId}
            onBack={() => {
              setActiveTripId(null);
              setTripsRefreshTick((t) => t + 1);
            }}
            onTestAlert={(id) => handleTestAlert(id)}
          />
        ) : effectiveTab === "fleet" ? (
          <FleetTab
            serverUrl={serverUrl}
            sessionId={sessionId}
            canHire={user.role === "customer"}
            onHireCar={(car) => {
              setSelectedCar(car);
              setTab("hire");
            }}
            onRentalCreated={() => setTripsRefreshTick((t) => t + 1)}
          />
        ) : effectiveTab === "hire" ? (
          <HireTab
            serverUrl={serverUrl}
            sessionId={sessionId}
            selectedCar={selectedCar}
            onClearCar={() => setSelectedCar(null)}
            onOpenTrip={(id) => setActiveTripId(id)}
          />
        ) : effectiveTab === "trips" ? (
          <TripsTab
            serverUrl={serverUrl}
            sessionId={sessionId}
            userRole={user.role}
            refreshTick={tripsRefreshTick}
            onOpenTrip={(id) => setActiveTripId(id)}
            onGoHire={() => setTab("hire")}
            onGoFleet={() => setTab("fleet")}
          />
        ) : effectiveTab === "driver" ? (
          <DriverTab
            serverUrl={serverUrl}
            sessionId={sessionId}
            onOpenTrip={(id) => setActiveTripId(id)}
          />
        ) : (
          <ProfileAlertsTab
            serverUrl={serverUrl}
            sessionId={sessionId}
            user={user}
            notifications={notifications}
            unreadCount={unreadCount}
            alertPerm={alertPerm}
            onEnableAlerts={handleEnableAlerts}
            onTestAlert={() => handleTestAlert()}
            onMarkRead={handleMarkRead}
            onMarkAllRead={handleMarkAllRead}
            onOpenTrip={(id) => setActiveTripId(id)}
            onChangeServerUrl={handleChangeServerUrl}
            onRoleSwitched={async (newTok, newUser) => {
              setSessionId(newTok);
              setUser(newUser);
              setTab(defaultTabForRole(newUser.role));
              await setStoredSessionId(newTok);
              await setStoredUser(newUser);
            }}
            onLogout={handleLogout}
          />
        )}
      </div>

      {/* Bottom tab bar */}
      {activeTripId == null && (
        <nav
          className="flex shrink-0 items-center justify-around border-t border-white/10 bg-[#0b0b0f]/95 px-2 pt-2 backdrop-blur-xl"
          style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
        >
          {navItems.map(({ id, label, icon: Icon, badge }) => {
            const active = effectiveTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  void hapticLight();
                  setTab(id);
                }}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-medium transition ${
                  active ? "text-emerald-400" : "text-neutral-400"
                }`}
              >
                <Icon size={19} strokeWidth={active ? 2.4 : 1.9} />
                {badge != null && badge > 0 && (
                  <span className="absolute right-1.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-black">
                    {badge > 9 ? "9+" : badge}
                  </span>
                )}
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

import { Capacitor } from "@capacitor/core";
import { Geolocation, type Position } from "@capacitor/geolocation";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

export const TRIP_CHANNEL_ID = "autolink-trips";

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

export function getPlatform(): "ios" | "android" | "web" {
  const p = Capacitor.getPlatform();
  return p === "ios" || p === "android" ? p : "web";
}

export async function initNativeChrome(): Promise<void> {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: "#09090b" });
  } catch {
    // Ignore on unsupported devices.
  }
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore.
  }
  if (getPlatform() === "android") {
    try {
      await LocalNotifications.createChannel({
        id: TRIP_CHANNEL_ID,
        name: "AutoLink Trip Alerts",
        description: "Driver offers, assignment, approaching, arrival, and trip updates",
        importance: 5,
        visibility: 1,
        vibration: true,
        sound: "default",
      });
    } catch {
      // Ignore.
    }
  }
}

export async function hapticLight(): Promise<void> {
  if (!isNative()) return;
  await Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

export async function hapticSuccess(): Promise<void> {
  if (!isNative()) return;
  await Haptics.notification({ type: NotificationType.Success }).catch(() => {});
}

export async function hapticWarning(): Promise<void> {
  if (!isNative()) return;
  await Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
}

const ENABLE_FCM = import.meta.env.VITE_ENABLE_FCM === "true";

export async function requestAlertsPermission(
  onPushToken?: (token: string, platform: "ios" | "android") => void,
): Promise<"granted" | "denied" | "prompt"> {
  if (isNative()) {
    const local = await LocalNotifications.requestPermissions();
    const platform = getPlatform();
    // Only invoke Firebase PushNotifications.register() when FCM is explicitly configured;
    // calling it on Android without google-services.json throws an uncaught native
    // IllegalStateException on Capacitor's plugin thread and crashes the app.
    if (ENABLE_FCM && (platform === "ios" || platform === "android")) {
      try {
        const pushPerm = await PushNotifications.requestPermissions();
        if (pushPerm.receive === "granted") {
          if (onPushToken) {
            await PushNotifications.addListener("registration", (t) => {
              onPushToken(t.value, platform);
            });
          }
          await PushNotifications.register();
        }
      } catch {
        // Local notifications still work immediately without Firebase/APNs setup.
      }
    }
    return local.display === "granted"
      ? "granted"
      : local.display === "denied"
        ? "denied"
        : "prompt";
  }

  if (typeof window !== "undefined" && "Notification" in window) {
    const res = await Notification.requestPermission();
    return res === "granted" ? "granted" : res === "denied" ? "denied" : "prompt";
  }
  return "denied";
}

export async function showLocalTripAlert(params: {
  id: number;
  title: string;
  body: string;
  orderId?: number | null;
}): Promise<void> {
  if (isNative()) {
    try {
      const check = await LocalNotifications.checkPermissions();
      if (check.display !== "granted") return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.abs(Math.floor(params.id)) % 2_000_000_000 || Math.floor(Date.now() % 1e9),
            title: params.title,
            body: params.body,
            channelId: TRIP_CHANNEL_ID,
            isExactNotification: false,
            extra: { orderId: params.orderId ?? null },
            smallIcon: "ic_stat_autolink",
            sound: "default",
          },
        ],
      });
    } catch {
      // Non-fatal.
    }
    return;
  }

  if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(params.title, { body: params.body });
    } catch {
      // Ignore.
    }
  }
}

export async function watchPositionNative(
  onFix: (fix: { lat: number; lng: number; speed: number | null; heading: number | null }) => void,
  onError: (msg: string) => void,
): Promise<{ native: boolean; id: string | number }> {
  if (isNative()) {
    const perm = await Geolocation.checkPermissions();
    if (perm.location !== "granted") {
      const req = await Geolocation.requestPermissions({ permissions: ["location"] });
      if (req.location !== "granted") {
        throw new Error("Location permission denied");
      }
    }
    const id = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 },
      (pos: Position | null, err) => {
        if (err) {
          onError(err.message || "GPS error");
          return;
        }
        if (!pos) return;
        const speedMs = pos.coords.speed;
        onFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speed: speedMs != null && speedMs >= 0 ? Math.round(speedMs * 3.6 * 10) / 10 : null,
          heading: pos.coords.heading ?? null,
        });
      },
    );
    return { native: true, id };
  }

  if (!navigator.geolocation) {
    throw new Error("Geolocation unavailable on this device");
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      const speedMs = pos.coords.speed;
      onFix({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speed: speedMs != null && speedMs >= 0 ? Math.round(speedMs * 3.6 * 10) / 10 : null,
        heading: pos.coords.heading ?? null,
      });
    },
    (err) => onError(err.message || "GPS error"),
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
  );
  return { native: false, id };
}

export async function clearPositionWatch(handle: { native: boolean; id: string | number } | null) {
  if (!handle) return;
  try {
    if (handle.native) {
      await Geolocation.clearWatch({ id: String(handle.id) });
    } else {
      navigator.geolocation.clearWatch(Number(handle.id));
    }
  } catch {
    // Ignore.
  }
}

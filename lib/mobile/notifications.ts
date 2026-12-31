"use client";

import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { getAppPlatform, isNativeApp } from "./platform";

export const TRIP_NOTIFICATION_CHANNEL_ID = "autolink-trips";

export type NotificationPermissionState = "granted" | "denied" | "prompt" | "unsupported";

export async function ensureTripNotificationChannel(): Promise<void> {
  if (!isNativeApp() || getAppPlatform() !== "android") return;
  try {
    await LocalNotifications.createChannel({
      id: TRIP_NOTIFICATION_CHANNEL_ID,
      name: "Trip & Rental Alerts",
      description: "Live driver assignment, approaching, arrival, and trip updates",
      importance: 5,
      visibility: 1,
      vibration: true,
      sound: "default",
    });
  } catch {
    // Ignore on platforms where channels are unsupported.
  }
}

export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (typeof window === "undefined") return "unsupported";

  if (isNativeApp()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      return status.display as NotificationPermissionState;
    } catch {
      return "unsupported";
    }
  }

  if (!("Notification" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "prompt";
}

const ENABLE_FCM = process.env.NEXT_PUBLIC_ENABLE_FCM === "true";

export async function requestNotificationPermissions(): Promise<NotificationPermissionState> {
  if (typeof window === "undefined") return "unsupported";

  if (isNativeApp()) {
    await ensureTripNotificationChannel();
    const localRes = await LocalNotifications.requestPermissions();

    // Only register FCM/APNs when explicitly enabled; calling PushNotifications.register()
    // on Android without google-services.json crashes the native plugin thread.
    if (ENABLE_FCM) {
      try {
        const pushPerms = await PushNotifications.requestPermissions();
        if (pushPerms.receive === "granted") {
          await PushNotifications.register();
        }
      } catch {
        // Remote push requires native APNs/FCM config; local notifications still work immediately.
      }
    }

    return localRes.display as NotificationPermissionState;
  }

  if (!("Notification" in window)) return "unsupported";
  const result = await Notification.requestPermission();
  if (result === "granted") return "granted";
  if (result === "denied") return "denied";
  return "prompt";
}

let pushListenersBound = false;

export async function setupNotificationListeners(
  onNavigate: (route: string) => void,
): Promise<() => void> {
  if (!isNativeApp()) return () => {};

  await ensureTripNotificationChannel();

  const localTapHandle = await LocalNotifications.addListener(
    "localNotificationActionPerformed",
    (event) => {
      const route = event.notification?.extra?.route;
      if (typeof route === "string" && route.startsWith("/")) {
        onNavigate(route);
      } else {
        onNavigate("/trips");
      }
    },
  );

  let cleanupPush: (() => void) | null = null;
  if (ENABLE_FCM && !pushListenersBound) {
    pushListenersBound = true;
    try {
      const regHandle = await PushNotifications.addListener("registration", async (token) => {
        try {
          await fetch("/api/devices/push-token", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              token: token.value,
              platform: getAppPlatform(),
              deviceLabel: `${getAppPlatform()}-capacitor`,
            }),
          });
        } catch {
          // Will retry on next login / permission prompt.
        }
      });

      const tapHandle = await PushNotifications.addListener(
        "pushNotificationActionPerformed",
        (action) => {
          const route = action.notification?.data?.route;
          if (typeof route === "string" && route.startsWith("/")) {
            onNavigate(route);
          } else {
            onNavigate("/trips");
          }
        },
      );

      cleanupPush = () => {
        void regHandle.remove();
        void tapHandle.remove();
        pushListenersBound = false;
      };
    } catch {
      pushListenersBound = false;
    }
  }

  return () => {
    void localTapHandle.remove();
    cleanupPush?.();
  };
}

export async function showNativeOrBrowserNotification(params: {
  id?: number;
  title: string;
  body: string;
  route: string;
}): Promise<void> {
  if (typeof window === "undefined") return;

  const perm = await getNotificationPermissionState();
  if (perm !== "granted") return;

  if (isNativeApp()) {
    try {
      const numericId =
        params.id != null && Number.isFinite(params.id)
          ? Math.abs(Math.floor(params.id)) % 2_000_000_000
          : Math.floor(Date.now() % 2_000_000_000);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: numericId,
            title: params.title,
            body: params.body,
            channelId: TRIP_NOTIFICATION_CHANNEL_ID,
            isExactNotification: false,
            extra: { route: params.route },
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

  if ("Notification" in window) {
    try {
      const notif = new Notification(params.title, {
        body: params.body,
        icon: "/logo.png",
        tag: params.route,
      });
      notif.onclick = () => {
        window.focus();
        window.location.href = params.route;
      };
    } catch {
      // Some mobile browsers require ServiceWorkerRegistration.showNotification.
    }
  }
}

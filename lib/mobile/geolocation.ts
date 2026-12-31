"use client";

import { Geolocation, type Position } from "@capacitor/geolocation";
import { isNativeApp } from "./platform";

export interface GeoFix {
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  accuracy: number | null;
}

export type GeoWatchHandle = {
  native: boolean;
  id: string | number;
};

/**
 * Starts watching GPS position using Capacitor's native Geolocation plugin on
 * iOS/Android (with explicit runtime permission prompt) and falls back to the
 * browser's navigator.geolocation API on the web.
 */
export async function watchDriverPosition(
  onFix: (fix: GeoFix) => void,
  onError: (message: string) => void,
): Promise<GeoWatchHandle> {
  if (isNativeApp()) {
    const perms = await Geolocation.checkPermissions();
    if (perms.location !== "granted") {
      const requested = await Geolocation.requestPermissions({
        permissions: ["location"],
      });
      if (requested.location !== "granted") {
        throw new Error("Location permission was denied.");
      }
    }

    const id = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 },
      (position: Position | null, err) => {
        if (err) {
          onError(err.message || "GPS error");
          return;
        }
        if (!position) return;
        const speedMs = position.coords.speed;
        onFix({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          speed: speedMs != null && speedMs >= 0 ? Math.round(speedMs * 3.6 * 10) / 10 : null,
          heading: position.coords.heading ?? null,
          accuracy: position.coords.accuracy ?? null,
        });
      },
    );

    return { native: true, id };
  }

  if (typeof navigator === "undefined" || !navigator.geolocation) {
    throw new Error("Geolocation is not supported on this device.");
  }

  const id = navigator.geolocation.watchPosition(
    (position) => {
      const speedMs = position.coords.speed;
      onFix({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        speed: speedMs != null && speedMs >= 0 ? Math.round(speedMs * 3.6 * 10) / 10 : null,
        heading: position.coords.heading ?? null,
        accuracy: position.coords.accuracy ?? null,
      });
    },
    (geoErr) => onError(geoErr.message || "GPS error"),
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
  );

  return { native: false, id };
}

export async function stopWatchingPosition(handle: GeoWatchHandle | null): Promise<void> {
  if (!handle) return;
  try {
    if (handle.native) {
      await Geolocation.clearWatch({ id: String(handle.id) });
    } else if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(Number(handle.id));
    }
  } catch {
    // Best-effort cleanup.
  }
}

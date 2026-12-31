"use client";

import { Capacitor } from "@capacitor/core";

export type AppPlatform = "ios" | "android" | "web";

export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  return Capacitor.isNativePlatform();
}

export function getAppPlatform(): AppPlatform {
  if (typeof window === "undefined") return "web";
  const platform = Capacitor.getPlatform();
  if (platform === "ios" || platform === "android") return platform;
  return "web";
}

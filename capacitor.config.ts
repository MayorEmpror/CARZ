import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Standalone Capacitor 8 configuration for AutoLink mobile (iOS & Android).
 *
 * The entire React + Vite + Leaflet + Socket.IO app is bundled locally in
 * `mobile-app/dist/` inside the APK/IPA — no remote WebView shell!
 * All live data, auth, accounts, rides, trips, and real-time notifications
 * communicate directly with your backend API & Socket.IO server over HTTPS/WSS.
 */
const config: CapacitorConfig = {
  appId: "com.autolink.app",
  appName: "AutoLink",
  webDir: "mobile-app/dist",
  backgroundColor: "#09090b",
  server: {
    androidScheme: "https",
    cleartext: true,
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
    scheme: "AutoLink",
    backgroundColor: "#09090b",
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#09090b",
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1000,
      backgroundColor: "#09090b",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#09090b",
      overlaysWebView: false,
    },
    LocalNotifications: {
      smallIcon: "ic_stat_autolink",
      iconColor: "#10b981",
      sound: "default",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;

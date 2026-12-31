# AutoLink Mobile App (Capacitor — iOS & Android)

AutoLink uses **Capacitor 8** (compatible with Node 22+) to wrap the live Next.js App Router + Socket.IO platform with native device capabilities:

- **Native Trip Notifications** (`@capacitor/local-notifications` + `@capacitor/push-notifications` + Android notification channel `autolink-trips`), relayed in real time from PostgreSQL `LISTEN/NOTIFY` → Socket.IO → device banner + sound + haptics, with tap-to-open deep linking into `/trips/[orderId]`.
- **Live Trip Tracking & Geofencing** (`@capacitor/geolocation`): real GPS `watchPosition` on iOS/Android, breadcrumb route trail on OpenStreetMap, smoothed speed/ETA, follow-driver camera toggle, **Approaching (< 1 km)** and **Arrived (< 150 m)** automatic alerts, **Trip Timeline**, **Cancel trip**, **Post-trip Rating**, and **Public Share Links** (`/trips/share/[token]`).
- **Native Shell Polish**: `@capacitor/status-bar`, `@capacitor/splash-screen`, `@capacitor/haptics`, `@capacitor/network` (offline banner), `@capacitor/app` (Android back button), safe-area insets, and mobile bottom tab bar (`MobileTabBar`).
- **Vehicle-linked Trips & Rentals Hub**: `/showroom?tab=hire&carId=<id>` now persists `car_id` onto `hire_orders`, and `/trips` unifies both **Driver Trips** and **Car Rentals**.

## 1. Apply the database migration

```bash
psql "$DATABASE_URL" -f Database/mobile-trips.sql
```

*(Already applied to your local `car_rental` database if set up here.)*

## 2. Generate / sync native platforms

```bash
# Default mode: boots mobile-shell/index.html where you can type any server URL
pnpm exec cap sync

# Or bake in a fixed backend URL (Railway / Vercel / Codespaces / LAN IP):
CAPACITOR_SERVER_URL=https://your-autolink-host.com pnpm exec cap sync
# Same Wi-Fi dev example:
CAPACITOR_SERVER_URL=http://192.168.1.42:3000 pnpm exec cap sync
```

## 3. Run the servers for mobile testing

Terminal 1 (Next.js accessible over LAN):
```bash
pnpm dev:lan
```

Terminal 2 (Socket.IO realtime tracking & notifications):
```bash
pnpm socket
```

## 4. Build & open native projects

### Android
- Requires **Android Studio** + Android SDK (`~/Library/Android/sdk`).
- Open project: `pnpm cap:android`
- `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`, and `VIBRATE` are already added to `android/app/src/main/AndroidManifest.xml`.

### iOS
- Requires **Xcode** (full app from App Store) — plugins use **Swift Package Manager** (`Package.swift`), so CocoaPods isn't required.
- Open project: `pnpm cap:ios`
- `NSLocationWhenInUseUsageDescription` and `NSLocationAlwaysAndWhenInUseUsageDescription` are already added to `ios/App/App/Info.plist`.

## 5. Optional: Background Remote Push (when app is completely closed)

In-app and foreground/background-connected alerts work out of the box via Socket.IO + `@capacitor/local-notifications`. For true closed-app push via APNs/FCM:
1. Add Firebase `google-services.json` (Android) and APNs capability + `GoogleService-Info.plist` (iOS).
2. The app automatically registers device tokens via `POST /api/devices/push-token`.
3. Set `PUSH_WEBHOOK_URL` (and optional `PUSH_WEBHOOK_SECRET`) or `FCM_SERVER_KEY` in `.env.local` on your Next.js server.

## 6. Testing notifications & live tracking right away

1. Sign in on two clients (customer + driver) and open an assigned trip (e.g. `/trips/94`).
2. Tap the **Notification Bell** → **Enable device alerts** → **Test** to verify instant banner + sound + haptic.
3. On the driver view, tap **Simulate driving** (works indoors with no GPS!).
4. Watch the customer map move smoothly with a green breadcrumb trail, live speed/ETA/elapsed timer, and automatic **Approaching (< 1 km)** and **Arrived** notifications!
5. Tap **Share** to generate a no-login live tracking link (`/trips/share/<token>`).

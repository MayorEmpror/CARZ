import type {
  CreateHireOrderData,
  DriverInbox,
  DriverProfile,
  HireOffer,
  HireOrder,
  UpsertDriverProfileData,
} from "@/lib/types";

/**
 * Client-side helpers for the driver-hire API.
 *
 * Mirrors lib/api/carpool.ts exactly — same getBaseUrl/unwrap shape, same
 * reasons for both. Kept as a separate module rather than folded into carpool.ts
 * because the two features are separate flows (see the header comment in
 * Database/hire.sql); sharing the plumbing would invite the same file to grow
 * two unrelated sets of endpoints.
 */
function getBaseUrl(): string {
  if (typeof window !== "undefined") return "";

  const host = process.env.HOST;
  if (host) {
    if (host.startsWith("http://") || host.startsWith("https://")) {
      return host.replace(/\/$/, "");
    }
    const protocol = process.env.NODE_ENV === "development" ? "http" : "https";
    const hasPort = /:\d+$/.test(host);
    const withPort = hasPort ? host : `${host}:${process.env.PORT ?? 3000}`;
    return `${protocol}://${withPort}`;
  }

  return `http://localhost:${process.env.PORT ?? 3000}`;
}

/**
 * Parses a fetch Response into data, or throws an Error carrying the server's
 * message. Every helper funnels through this so a failure surfaces the API's
 * own wording ("This order has already been taken") rather than a bare status
 * code the UI can't explain.
 */
async function unwrap<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error || `Request failed (${response.status})`);
  }
  return result as T;
}

// ---------------------------------------------------------------------------
// Customer side
// ---------------------------------------------------------------------------

/** Orders published by the signed-in customer, newest first. */
export async function getHireOrders(): Promise<HireOrder[]> {
  const response = await fetch(`${getBaseUrl()}/api/hire/orders`, {
    cache: "no-store",
  });
  return unwrap<{ orders: HireOrder[] }>(response).then((r) => r.orders);
}

/**
 * Publish a ride request. The server prices the fare itself (from the distance
 * sent here) and fans a notification out to every driver whose service area
 * covers the pickup.
 *
 * Returns the order AND the driver count rather than just the order, because
 * that count can legitimately be zero — no driver covers the pickup area — and
 * the panel has to be able to say so instead of claiming the request was sent.
 */
export async function createHireOrder(
  data: CreateHireOrderData
): Promise<{ order: HireOrder; notifiedDrivers: number }> {
  const response = await fetch(`${getBaseUrl()}/api/hire/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return unwrap<{ order: HireOrder; notifiedDrivers: number }>(response);
}

/**
 * One order plus the drivers who have accepted it. Only readable by the
 * customer who published it — a driver reads the same order via
 * getDriverOrder, which deliberately omits the other drivers' details.
 */
export async function getHireOrderDetail(
  orderId: number
): Promise<{ order: HireOrder; offers: HireOffer[] }> {
  const response = await fetch(`${getBaseUrl()}/api/hire/orders/${orderId}`, {
    cache: "no-store",
  });
  return unwrap<{ order: HireOrder; offers: HireOffer[] }>(response);
}

/**
 * The customer picks one of the drivers who accepted. The server rejects every
 * other accepted offer in the same transaction, so this is the only call that
 * assigns a driver.
 */
export async function assignHireDriver(
  orderId: number,
  driverId: number
): Promise<HireOrder> {
  const response = await fetch(`${getBaseUrl()}/api/hire/orders/${orderId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ driver_id: driverId }),
  });
  return unwrap<{ order: HireOrder }>(response).then((r) => r.order);
}

// ---------------------------------------------------------------------------
// Driver side
// ---------------------------------------------------------------------------

/** A geocoded place the driver can pick as their home base. */
export interface GeocodedPlace {
  label: string;
  latitude: number;
  longitude: number;
}

/**
 * The driver's service area, or null if they haven't onboarded yet.
 *
 * Null is a normal, expected return — every driver starts here, and the
 * dashboard renders an onboarding form rather than an error. `unwrap` is reused
 * so a 401/403 surfaces the server's own wording.
 */
export async function getDriverProfile(): Promise<DriverProfile | null> {
  const response = await fetch(`${getBaseUrl()}/api/driver/profile`, {
    cache: "no-store",
  });
  return unwrap<{ profile: DriverProfile | null }>(response).then((r) => r.profile);
}

/**
 * Create or update the driver's service area. Idempotent — this is both the
 * first onboarding save and a later edit of the radius or availability.
 */
export async function saveDriverProfile(
  data: UpsertDriverProfileData
): Promise<DriverProfile> {
  const response = await fetch(`${getBaseUrl()}/api/driver/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return unwrap<{ profile: DriverProfile }>(response).then((r) => r.profile);
}

/** Look up a city for the onboarding form. Proxied server-side; see the route. */
export async function geocodePlace(query: string): Promise<GeocodedPlace[]> {
  const response = await fetch(
    `${getBaseUrl()}/api/driver/geocode?q=${encodeURIComponent(query)}`
  );
  return unwrap<{ places: GeocodedPlace[] }>(response).then((r) => r.places);
}

/** The driver's notification inbox and their unread badge count. */
export async function getDriverInbox(): Promise<DriverInbox> {
  const response = await fetch(`${getBaseUrl()}/api/hire/notifications`, {
    cache: "no-store",
  });
  return unwrap<DriverInbox>(response);
}

/** Mark one notification read. Idempotent — re-reading an already-read row is a no-op. */
export async function markNotificationRead(
  notificationId: number
): Promise<void> {
  const response = await fetch(
    `${getBaseUrl()}/api/hire/notifications/${notificationId}`,
    { method: "PATCH" }
  );
  await unwrap<{ ok: boolean }>(response);
}

/**
 * One order as a driver sees it: the route, the quoted fare, and this driver's
 * own accept/decline state. No other driver's identity is included.
 */
export async function getDriverOrder(orderId: number): Promise<HireOrder> {
  const response = await fetch(`${getBaseUrl()}/api/hire/orders/${orderId}`, {
    cache: "no-store",
  });
  return unwrap<{ order: HireOrder }>(response).then((r) => r.order);
}

/**
 * Accept or decline an order. Accepting records a hire_offers row so the
 * customer can choose from several drivers; it does not assign the order —
 * only the customer does that, via assignHireDriver above.
 */
export async function respondToHireOrder(
  orderId: number,
  decision: "accepted" | "rejected"
): Promise<HireOrder> {
  const response = await fetch(
    `${getBaseUrl()}/api/hire/orders/${orderId}/offers`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: decision }),
    }
  );
  return unwrap<{ order: HireOrder }>(response).then((r) => r.order);
}

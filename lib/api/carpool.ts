import type {
  CarpoolApplication,
  CarpoolRoute,
  CreateCarpoolRouteData,
} from "@/lib/types";

/**
 * Client-side helpers for the carpooling API.
 *
 * Mirrors lib/api/rentals.ts: a relative URL works in the browser (where this
 * is always called from — the carpool panel is a client component), but an
 * absolute one is required on the server, where fetch() has no
 * window.location to resolve against and would throw ERR_INVALID_URL.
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
 * message. Every helper below funnels through this so a failed request always
 * surfaces the API's own wording (e.g. "Not enough seats left") rather than a
 * bare status code the UI can't explain to the user.
 */
async function unwrap<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error || `Request failed (${response.status})`);
  }
  return result as T;
}

/** Carpool routes, optionally scoped to one car. */
export async function getCarpoolRoutes(carId?: number): Promise<CarpoolRoute[]> {
  const query = carId != null ? `?car_id=${encodeURIComponent(String(carId))}` : "";
  const response = await fetch(`${getBaseUrl()}/api/carpool/routes${query}`, {
    cache: "no-store",
  });
  return unwrap<{ routes: CarpoolRoute[] }>(response).then((r) => r.routes);
}

/** Publish a new carpool route for a car. */
export async function createCarpoolRoute(
  data: CreateCarpoolRouteData
): Promise<CarpoolRoute> {
  const response = await fetch(`${getBaseUrl()}/api/carpool/routes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return unwrap<{ route: CarpoolRoute }>(response).then((r) => r.route);
}

/**
 * One route plus its applicants. Only the route's owner (or the car's owner)
 * may read the applicant list — the handler enforces that, because applicant
 * contact details must not be public to every signed-in user.
 */
export async function getCarpoolRouteDetail(
  routeId: number
): Promise<{ route: CarpoolRoute; applications: CarpoolApplication[] }> {
  const response = await fetch(`${getBaseUrl()}/api/carpool/routes/${routeId}`, {
    cache: "no-store",
  });
  return unwrap<{ route: CarpoolRoute; applications: CarpoolApplication[] }>(
    response
  );
}

/** Apply to ride a route. One application per driver per route. */
export async function applyToCarpoolRoute(
  routeId: number,
  seats: number,
  message?: string
): Promise<CarpoolApplication> {
  const response = await fetch(`${getBaseUrl()}/api/carpool/routes/${routeId}/applications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seats, message }),
  });
  return unwrap<{ application: CarpoolApplication }>(response).then(
    (r) => r.application
  );
}

/**
 * Accept or reject an applicant. Accepting is the one action in this feature
 * that mutates other people's rows — the handler rejects every other pending
 * applicant on the route in the same transaction.
 */
export async function decideCarpoolApplication(
  applicationId: number,
  decision: "accepted" | "rejected"
): Promise<CarpoolApplication> {
  const response = await fetch(
    `${getBaseUrl()}/api/carpool/applications/${applicationId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: decision }),
    }
  );
  return unwrap<{ application: CarpoolApplication }>(response).then(
    (r) => r.application
  );
}
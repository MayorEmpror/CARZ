import type { LatLng } from "../types";
import { normalizeUrl } from "./storage";

export const HIRE_BASE_FARE = 15;
export const HIRE_RATE_PER_KM = 1.35;
export const HIRE_SERVICE_FEE_RATE = 0.1;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function calculateFare(distanceKm: number) {
  const km = Math.max(0.1, Number(distanceKm));
  const base_fare = round2(HIRE_BASE_FARE);
  const distance_charge = round2(km * HIRE_RATE_PER_KM);
  const service_fee = round2((base_fare + distance_charge) * HIRE_SERVICE_FEE_RATE);
  return {
    base_fare,
    distance_charge,
    service_fee,
    total_fare: round2(base_fare + distance_charge + service_fee),
  };
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sLat = Math.sin(dLat / 2);
  const sLng = Math.sin(dLng / 2);
  const h =
    sLat * sLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sLng * sLng;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function buildSimulatedRoute(start: LatLng, end: LatLng, steps = 40): LatLng[] {
  const pts: LatLng[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arc = Math.sin(t * Math.PI) * 0.004;
    pts.push({
      lat: start.lat + (end.lat - start.lat) * t + arc,
      lng: start.lng + (end.lng - start.lng) * t - arc * 0.5,
    });
  }
  return pts;
}

export async function fetchRoadRoute(
  start: LatLng,
  end: LatLng,
  signal?: AbortSignal,
): Promise<{
  points: LatLng[];
  distanceKm: number | null;
  durationMin: number | null;
  isRoadRoute: boolean;
}> {
  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${start.lng},${start.lat};${end.lng},${end.lat}` +
      `?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const route = data.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (data.code !== "Ok" || !coords || coords.length < 2) {
      throw new Error("No route");
    }
    const points = coords
      .map(([lng, lat]) => ({ lat, lng }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (points.length < 2) throw new Error("Empty geometry");
    return {
      points,
      distanceKm:
        route.distance != null ? Math.round((route.distance / 1000) * 10) / 10 : null,
      durationMin:
        route.duration != null ? Math.max(1, Math.round(route.duration / 60)) : null,
      isRoadRoute: true,
    };
  } catch {
    return {
      points: buildSimulatedRoute(start, end, 40),
      distanceKm: null,
      durationMin: null,
      isRoadRoute: false,
    };
  }
}

export function sampleWaypoints(points: LatLng[], maxPoints = 90): LatLng[] {
  if (points.length <= maxPoints) return points;
  const out: LatLng[] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function deriveSocketUrl(apiUrl: string): string {
  const clean = normalizeUrl(apiUrl);
  try {
    const u = new URL(clean);
    if (u.hostname.includes(".app.github.dev") || u.hostname.includes(".githubpreview.dev")) {
      u.hostname = u.hostname.replace(/-3000\./, "-3001.");
      return u.origin;
    }
    if (u.port === "3000") {
      u.port = "3001";
      return u.origin;
    }
    return clean;
  } catch {
    return clean.replace(/-3000\./, "-3001.").replace(/:3000$/, ":3001");
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T = unknown>(
  serverUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const url = `${normalizeUrl(serverUrl)}${path}`;
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;

  const res = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const msg =
      (typeof json.error === "string" && json.error) ||
      (typeof json.message === "string" && json.message) ||
      `Request failed (HTTP ${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return json as T;
}

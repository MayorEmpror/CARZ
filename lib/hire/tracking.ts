import { haversineKm, type LatLng } from "./geo";
import type { TripPhase } from "../notifications/types";

export const DEFAULT_AVG_SPEED_KMH = 40;
export const NEARBY_THRESHOLD_KM = 1.0;
export const ARRIVED_THRESHOLD_KM = 0.15;

export interface TripLocationUpdate {
  orderId: number;
  driverId: number;
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
  remainingKm: number;
  etaMin: number;
  distanceTraveledKm?: number;
  avgSpeedKmh?: number | null;
  maxSpeedKmh?: number | null;
  phase?: TripPhase;
  milestone?: "driver_nearby" | "trip_arrived" | null;
}

/**
 * Estimate remaining distance (km) and ETA (minutes) from a driver's current
 * coordinate to the trip's drop-off coordinate using haversine distance.
 */
export function computeEta(
  current: LatLng,
  destination: LatLng,
  avgSpeedKmh = DEFAULT_AVG_SPEED_KMH,
): { remainingKm: number; etaMin: number } {
  const rawKm = haversineKm(current, destination);
  if (!Number.isFinite(rawKm) || rawKm <= 0) {
    return { remainingKm: 0, etaMin: 0 };
  }

  const remainingKm = Math.round(rawKm * 100) / 100;
  const speed =
    Number.isFinite(avgSpeedKmh) && avgSpeedKmh > 0
      ? Math.min(120, Math.max(15, avgSpeedKmh))
      : DEFAULT_AVG_SPEED_KMH;
  const etaMin = rawKm < ARRIVED_THRESHOLD_KM ? 0 : Math.max(1, Math.round((rawKm / speed) * 60));

  return { remainingKm, etaMin };
}

/**
 * Format elapsed seconds as compact "MM:SS" or "H:MM:SS".
 */
export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Generate a simple interpolated polyline between pickup and drop-off so
 * "Simulate driving" works indoors without real GPS hardware.
 */
export function buildSimulatedRoute(
  start: LatLng,
  end: LatLng,
  steps = 40,
): LatLng[] {
  const count = Math.max(2, Math.floor(steps));
  const points: LatLng[] = [];

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    // Slight deterministic curve so the simulated path looks natural on the map.
    const arc = Math.sin(t * Math.PI) * 0.004;
    points.push({
      lat: start.lat + (end.lat - start.lat) * t + arc,
      lng: start.lng + (end.lng - start.lng) * t - arc * 0.5,
    });
  }

  return points;
}

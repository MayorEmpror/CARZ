import { haversineKm, type LatLng } from "./geo";

export const DEFAULT_AVG_SPEED_KMH = 40;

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
  const speed = Number.isFinite(avgSpeedKmh) && avgSpeedKmh > 0 ? avgSpeedKmh : DEFAULT_AVG_SPEED_KMH;
  const etaMin = rawKm < 0.1 ? 0 : Math.max(1, Math.round((rawKm / speed) * 60));

  return { remainingKm, etaMin };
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

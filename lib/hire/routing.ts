import type { LatLng } from "@/lib/hire/geo";
import { buildSimulatedRoute } from "@/lib/hire/tracking";

export interface RoadRouteResult {
  points: LatLng[];
  distanceKm: number | null;
  durationMin: number | null;
  isRoadRoute: boolean;
}

/**
 * Downsample long polylines for smooth simulation playback while preserving
 * the exact start and end coordinates.
 */
function sampleWaypoints(points: LatLng[], maxPoints: number): LatLng[] {
  if (points.length <= maxPoints) return points;
  const out: LatLng[] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i += 1) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Fetches a real driving route along streets from OSRM (keyless, free).
 * Falls back cleanly to a curved straight-line estimate if OSRM is unreachable.
 */
export async function fetchRoadRoute(
  from: LatLng,
  to: LatLng,
  signal?: AbortSignal,
): Promise<RoadRouteResult> {
  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${from.lng},${from.lat};${to.lng},${to.lat}` +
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
      throw new Error("No OSRM route found");
    }

    const points = coords
      .map(([lng, lat]) => ({ lat, lng }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

    if (points.length < 2) throw new Error("Empty road geometry");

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
      points: buildSimulatedRoute(from, to, 40),
      distanceKm: null,
      durationMin: null,
      isRoadRoute: false,
    };
  }
}

export function buildSimulationWaypoints(points: LatLng[], maxSteps = 90): LatLng[] {
  return sampleWaypoints(points, maxSteps);
}

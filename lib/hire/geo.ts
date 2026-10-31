// Great-circle distance, for the driver service-area feature.
//
// Deliberately a dependency-free pure module for the same reason lib/hire/fare.ts
// is: the number computed here decides which drivers get notified about an
// order, so the publish path (SQL) and the verification harness must agree
// exactly. Two implementations of a distance function would drift at the
// boundary — a driver 25.0001 km out is inside a 25 km radius or not depending
// on which copy you ask — and that shows up as "I onboarded but got no orders".
//
// The haversine formula is used rather than the cheaper equirectangular
// approximation: it is exact enough (sub-metre for the distances involved) and
// has no failure case at high latitude, where the flat-earth approximation
// degrades badly. A driver in Oslo or Reykjavik is a real case here, not a
// hypothetical one.

/** Mean Earth radius, km (IUGG). The value Nominatim/OSRM-derived coordinates imply. */
export const EARTH_RADIUS_KM = 6371.0088;

export interface LatLng {
  lat: number;
  lng: number;
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * Great-circle distance between two points, in kilometres.
 *
 * Returns NaN for non-finite input rather than throwing or returning 0. Both
 * would be dangerous in the fan-out: a NaN comparison is false (driver silently
 * not notified, no error anywhere), and a 0 comparison is true (driver notified
 * for a trip on the other side of the planet). Callers filter NaN explicitly —
 * see withinServiceArea below, which does it for them.
 */
export function haversineKm(a: LatLng, b: LatLng): number {
  const { lat: lat1, lng: lng1 } = a;
  const { lat: lat2, lng: lng2 } = b;

  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return NaN;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * sinLng * sinLng;

  // asin is only defined on [-1, 1]; floating-point error can push h a hair
  // outside it for antipodal points, which would return NaN for a legitimately
  // huge distance. Clamping keeps that case a number.
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}

/**
 * Is `point` within `radiusKm` of `centre`?
 *
 * An unonboarded driver (no radius) is NOT within range of anything — that is
 * how "no profile" becomes "receives no notifications" without the fan-out
 * needing a separate existence check. Treating a missing radius as "everywhere"
 * would silently grant global reach, which is the exact bug this feature exists
 * to fix.
 */
export function withinServiceArea(
  centre: LatLng,
  radiusKm: number | null | undefined,
  point: LatLng
): boolean {
  if (radiusKm == null) return false;
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) return false;

  const distance = haversineKm(centre, point);

  // Explicit NaN guard. `NaN <= radiusKm` is false, so this returns false
  // anyway — but stating it means the reason is the bad coordinate rather than
  // "out of range", which is the difference between a diagnosable bug and a
  // mystery when someone reports a driver who never gets orders.
  if (!Number.isFinite(distance)) return false;

  return distance <= radiusKm;
}

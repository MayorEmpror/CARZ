// Coordinate and timestamp validation shared by the carpool route handlers.
// Deliberately has no database import: this module is pure, so the API routes
// can use it without pulling a pg Pool connection into anything that doesn't
// need one.

/** True when `value` is a real, finite coordinate inside the WGS84 range. */
export function isValidCoordinate(
  latitude: unknown,
  longitude: unknown
): boolean {
  const lat = Number(latitude);
  const lng = Number(longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;

  // NaN-producing guards first: Number('') is 0, and Number(null) is 0, so an
  // absent field would otherwise look like the valid coordinate (0, 0).
  if (typeof latitude === "string" && latitude.trim() === "") return false;
  if (typeof longitude === "string" && longitude.trim() === "") return false;
  if (latitude == null || longitude == null) return false;

  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Parses a "YYYY-MM-DDTHH:mm" (datetime-local) or ISO timestamp to a Date.
 *
 * The input control on the carpool form produces a *local* wall-clock string
 * with no timezone suffix. Passing that straight to `new Date()` on a modern
 * browser parses it as local time (correct), but the server would interpret it
 * as UTC (wrong, by the server's offset) — so we normalise to an explicit ISO
 * instant here, once, on the server side where the offset is known.
 */
export function parseTimestamp(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { computeEta } from "@/lib/hire/tracking";
import { deriveTripPhase } from "@/lib/notifications/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public read-only live trip status resolved by unguessable share_token UUID.
 * Deliberately exposes NO emails, phone numbers, or full customer identity.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!UUID_RE.test(token)) {
    return NextResponse.json({ error: "Invalid share link" }, { status: 400 });
  }

  const { rows } = await pool.query(
    `SELECT
       o.order_id,
       o.status,
       o.pickup_label,
       o.pickup_latitude,
       o.pickup_longitude,
       o.dropoff_label,
       o.dropoff_latitude,
       o.dropoff_longitude,
       o.last_lat,
       o.last_lng,
       o.last_seen_at,
       o.started_at,
       o.completed_at,
       o.cancelled_at,
       o.driver_arrived_notified_at,
       o.distance_traveled_km,
       o.avg_speed_kmh,
       d.full_name AS driver_full_name,
       car.make AS car_make,
       car.model AS car_model,
       car.year AS car_year,
       car.image_url AS car_image_url
     FROM hire_orders o
     LEFT JOIN users d ON d.user_id = o.assigned_driver_id
     LEFT JOIN cars car ON car.car_id = o.car_id
     WHERE o.share_token = $1`,
    [token],
  );

  if (rows.length === 0) {
    return NextResponse.json({ error: "Shared trip not found" }, { status: 404 });
  }

  const row = rows[0];
  const phase = deriveTripPhase(row);
  const dropoff = { lat: Number(row.dropoff_latitude), lng: Number(row.dropoff_longitude) };
  const hasLast = row.last_lat != null && row.last_lng != null;
  const current = hasLast
    ? { lat: Number(row.last_lat), lng: Number(row.last_lng) }
    : { lat: Number(row.pickup_latitude), lng: Number(row.pickup_longitude) };

  const { remainingKm, etaMin } = computeEta(
    current,
    dropoff,
    row.avg_speed_kmh != null && row.avg_speed_kmh > 5 ? Number(row.avg_speed_kmh) : undefined,
  );

  const crumbsResult = await pool.query<{ lat: number; lng: number }>(
    `SELECT lat, lng
     FROM (
       SELECT lat, lng, recorded_at
       FROM trip_locations
       WHERE order_id = $1
       ORDER BY recorded_at DESC
       LIMIT 150
     ) t
     ORDER BY recorded_at ASC`,
    [row.order_id],
  );

  const driverFirstName =
    typeof row.driver_full_name === "string"
      ? row.driver_full_name.trim().split(/\s+/)[0]
      : null;

  return NextResponse.json({
    orderId: row.order_id,
    phase,
    status: row.status,
    driverFirstName,
    car: row.car_make
      ? {
          make: row.car_make,
          model: row.car_model,
          year: row.car_year,
          imageUrl: row.car_image_url,
        }
      : null,
    pickup: {
      label: row.pickup_label,
      lat: Number(row.pickup_latitude),
      lng: Number(row.pickup_longitude),
    },
    dropoff: {
      label: row.dropoff_label,
      lat: dropoff.lat,
      lng: dropoff.lng,
    },
    driverPosition: hasLast ? current : null,
    lastSeenAt: row.last_seen_at,
    remainingKm,
    etaMin,
    distanceTraveledKm: Number(row.distance_traveled_km ?? 0),
    breadcrumbs: crumbsResult.rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lng) })),
  });
}

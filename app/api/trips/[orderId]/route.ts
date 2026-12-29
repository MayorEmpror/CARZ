import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { computeEta } from "@/lib/hire/tracking";

interface TripRow {
  order_id: number;
  customer_id: number;
  customer_name: string;
  assigned_driver_id: number | null;
  driver_name: string | null;
  driver_phone: string | null;
  pickup_label: string;
  pickup_latitude: string;
  pickup_longitude: string;
  dropoff_label: string;
  dropoff_latitude: string;
  dropoff_longitude: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  status: string;
  last_lat: number | null;
  last_lng: number | null;
  last_seen_at: Date | string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { orderId: rawId } = await params;
  const orderId = Number(rawId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: "Invalid order id" }, { status: 400 });
  }

  const { rows } = await pool.query<TripRow>(
    `SELECT
       o.order_id,
       o.customer_id,
       c.full_name AS customer_name,
       o.assigned_driver_id,
       d.full_name AS driver_name,
       d.phone AS driver_phone,
       o.pickup_label,
       o.pickup_latitude,
       o.pickup_longitude,
       o.dropoff_label,
       o.dropoff_latitude,
       o.dropoff_longitude,
       o.distance_km,
       o.duration_min,
       o.total_fare,
       o.status,
       o.last_lat,
       o.last_lng,
       o.last_seen_at,
       o.started_at,
       o.completed_at
     FROM hire_orders o
     JOIN users c ON c.user_id = o.customer_id
     LEFT JOIN users d ON d.user_id = o.assigned_driver_id
     WHERE o.order_id = $1`,
    [orderId],
  );

  if (rows.length === 0) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }

  const trip = rows[0];
  const isCustomer = Number(trip.customer_id) === Number(user.user_id);
  const isDriver =
    trip.assigned_driver_id != null &&
    Number(trip.assigned_driver_id) === Number(user.user_id);

  if (!isCustomer && !isDriver) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const dropoff = {
    lat: Number(trip.dropoff_latitude),
    lng: Number(trip.dropoff_longitude),
  };

  const hasLast = trip.last_lat != null && trip.last_lng != null;
  const current = hasLast
    ? { lat: Number(trip.last_lat), lng: Number(trip.last_lng) }
    : { lat: Number(trip.pickup_latitude), lng: Number(trip.pickup_longitude) };

  const { remainingKm, etaMin } = computeEta(current, dropoff);

  return NextResponse.json({
    role: isDriver ? "driver" : "customer",
    trip: {
      orderId: trip.order_id,
      status: trip.status,
      customerName: trip.customer_name,
      driverId: trip.assigned_driver_id,
      driverName: trip.driver_name,
      driverPhone: trip.driver_phone,
      pickup: {
        label: trip.pickup_label,
        lat: Number(trip.pickup_latitude),
        lng: Number(trip.pickup_longitude),
      },
      dropoff: {
        label: trip.dropoff_label,
        lat: dropoff.lat,
        lng: dropoff.lng,
      },
      distanceKm: Number(trip.distance_km),
      durationMin: trip.duration_min,
      totalFare: Number(trip.total_fare),
      startedAt: trip.started_at,
      completedAt: trip.completed_at,
    },
    lastLocation: hasLast
      ? {
          orderId: trip.order_id,
          driverId: trip.assigned_driver_id ?? 0,
          lat: Number(trip.last_lat),
          lng: Number(trip.last_lng),
          speed: null,
          heading: null,
          recordedAt:
            trip.last_seen_at instanceof Date
              ? trip.last_seen_at.toISOString()
              : String(trip.last_seen_at ?? new Date().toISOString()),
          remainingKm,
          etaMin,
        }
      : null,
    remainingKm,
    etaMin,
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { orderId: rawId } = await params;
  const orderId = Number(rawId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: "Invalid order id" }, { status: 400 });
  }

  let body: { action?: unknown };
  try {
    body = (await req.json()) as { action?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = body.action;
  if (action !== "start" && action !== "end") {
    return NextResponse.json({ error: "Action must be 'start' or 'end'" }, { status: 400 });
  }

  const { rows } = await pool.query<{ assigned_driver_id: number | null; status: string }>(
    `SELECT assigned_driver_id, status FROM hire_orders WHERE order_id = $1`,
    [orderId],
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }

  const order = rows[0];
  if (
    order.assigned_driver_id == null ||
    Number(order.assigned_driver_id) !== Number(user.user_id)
  ) {
    return NextResponse.json(
      { error: "Only the assigned driver can start or end this trip." },
      { status: 403 },
    );
  }

  if (action === "start") {
    const updated = await pool.query(
      `UPDATE hire_orders
       SET started_at = COALESCE(started_at, NOW())
       WHERE order_id = $1
       RETURNING order_id, status, started_at, completed_at`,
      [orderId],
    );
    return NextResponse.json({ trip: updated.rows[0] });
  }

  const updated = await pool.query(
    `UPDATE hire_orders
     SET status = 'completed',
         completed_at = COALESCE(completed_at, NOW())
     WHERE order_id = $1
     RETURNING order_id, status, started_at, completed_at`,
    [orderId],
  );
  return NextResponse.json({ trip: updated.rows[0] });
}

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { computeEta } from "@/lib/hire/tracking";
import { createTripNotification, recordTripEvent } from "@/lib/notifications/server";
import { deriveTripPhase } from "@/lib/notifications/types";

interface TripRow {
  order_id: number;
  customer_id: number;
  customer_name: string;
  customer_phone: string | null;
  assigned_driver_id: number | null;
  driver_name: string | null;
  driver_phone: string | null;
  car_id: number | null;
  car_make: string | null;
  car_model: string | null;
  car_year: number | null;
  car_image_url: string | null;
  car_body_type: string | null;
  car_transmission: string | null;
  car_fuel_type: string | null;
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
  share_token: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_seen_at: Date | string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  driver_nearby_notified_at: Date | string | null;
  driver_arrived_notified_at: Date | string | null;
  distance_traveled_km: number | null;
  avg_speed_kmh: number | null;
  max_speed_kmh: number | null;
  rating_stars: number | null;
  rating_comment: string | null;
  rated_at: Date | string | null;
  created_at: Date | string;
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
       c.phone AS customer_phone,
       o.assigned_driver_id,
       d.full_name AS driver_name,
       d.phone AS driver_phone,
       o.car_id,
       car.make AS car_make,
       car.model AS car_model,
       car.year AS car_year,
       car.image_url AS car_image_url,
       car.body_type AS car_body_type,
       car.transmission AS car_transmission,
       car.fuel_type AS car_fuel_type,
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
       o.share_token,
       o.last_lat,
       o.last_lng,
       o.last_seen_at,
       o.started_at,
       o.completed_at,
       o.cancelled_at,
       o.cancel_reason,
       o.driver_nearby_notified_at,
       o.driver_arrived_notified_at,
       o.distance_traveled_km,
       o.avg_speed_kmh,
       o.max_speed_kmh,
       o.rating_stars,
       o.rating_comment,
       o.rated_at,
       o.created_at
     FROM hire_orders o
     JOIN users c ON c.user_id = o.customer_id
     LEFT JOIN users d ON d.user_id = o.assigned_driver_id
     LEFT JOIN cars car ON car.car_id = o.car_id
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

  const [eventsResult, crumbsResult] = await Promise.all([
    pool.query(
      `SELECT id, order_id, actor_id, event_type, message, metadata, created_at
       FROM trip_events
       WHERE order_id = $1
       ORDER BY created_at ASC
       LIMIT 100`,
      [orderId],
    ),
    pool.query<{ lat: number; lng: number; recorded_at: Date | string }>(
      `SELECT lat, lng, recorded_at
       FROM (
         SELECT lat, lng, recorded_at
         FROM trip_locations
         WHERE order_id = $1
         ORDER BY recorded_at DESC
         LIMIT 200
       ) recent
       ORDER BY recorded_at ASC`,
      [orderId],
    ),
  ]);

  const dropoff = {
    lat: Number(trip.dropoff_latitude),
    lng: Number(trip.dropoff_longitude),
  };
  const hasLast = trip.last_lat != null && trip.last_lng != null;
  const current = hasLast
    ? { lat: Number(trip.last_lat), lng: Number(trip.last_lng) }
    : { lat: Number(trip.pickup_latitude), lng: Number(trip.pickup_longitude) };

  const { remainingKm, etaMin } = computeEta(
    current,
    dropoff,
    trip.avg_speed_kmh != null && trip.avg_speed_kmh > 5 ? Number(trip.avg_speed_kmh) : undefined,
  );

  const startedMs = trip.started_at ? new Date(trip.started_at).getTime() : null;
  const endMs = trip.completed_at
    ? new Date(trip.completed_at).getTime()
    : trip.cancelled_at
      ? new Date(trip.cancelled_at).getTime()
      : Date.now();
  const elapsedSec = startedMs ? Math.max(0, Math.floor((endMs - startedMs) / 1000)) : 0;

  const phase = deriveTripPhase(trip);

  return NextResponse.json({
    role: isDriver ? "driver" : "customer",
    phase,
    trip: {
      orderId: trip.order_id,
      status: trip.status,
      phase,
      customerName: trip.customer_name,
      customerPhone: isDriver ? trip.customer_phone : null,
      driverId: trip.assigned_driver_id,
      driverName: trip.driver_name,
      driverPhone: isCustomer ? trip.driver_phone : null,
      car: trip.car_id
        ? {
            carId: trip.car_id,
            make: trip.car_make,
            model: trip.car_model,
            year: trip.car_year,
            imageUrl: trip.car_image_url,
            bodyType: trip.car_body_type,
            transmission: trip.car_transmission,
            fuelType: trip.car_fuel_type,
          }
        : null,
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
      shareToken: trip.share_token,
      startedAt: trip.started_at,
      completedAt: trip.completed_at,
      cancelledAt: trip.cancelled_at,
      cancelReason: trip.cancel_reason,
      rating: trip.rating_stars
        ? {
            stars: trip.rating_stars,
            comment: trip.rating_comment,
            ratedAt: trip.rated_at,
          }
        : null,
      createdAt: trip.created_at,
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
          distanceTraveledKm: Number(trip.distance_traveled_km ?? 0),
          avgSpeedKmh: trip.avg_speed_kmh != null ? Number(trip.avg_speed_kmh) : null,
          maxSpeedKmh: trip.max_speed_kmh != null ? Number(trip.max_speed_kmh) : null,
          phase,
        }
      : null,
    stats: {
      distanceTraveledKm: Number(trip.distance_traveled_km ?? 0),
      avgSpeedKmh: trip.avg_speed_kmh != null ? Number(trip.avg_speed_kmh) : null,
      maxSpeedKmh: trip.max_speed_kmh != null ? Number(trip.max_speed_kmh) : null,
      elapsedSec,
    },
    breadcrumbs: crumbsResult.rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lng) })),
    timeline: eventsResult.rows.map((e) => ({ ...e, id: Number(e.id) })),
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

  let body: {
    action?: unknown;
    reason?: unknown;
    stars?: unknown;
    comment?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = String(body.action ?? "");
  if (!["start", "end", "cancel", "rate", "share"].includes(action)) {
    return NextResponse.json(
      { error: "Action must be 'start', 'end', 'cancel', 'rate', or 'share'" },
      { status: 400 },
    );
  }

  const { rows } = await pool.query<{
    order_id: number;
    customer_id: number;
    assigned_driver_id: number | null;
    status: string;
    total_fare: string;
    started_at: Date | string | null;
    share_token: string | null;
    rating_stars: number | null;
    dropoff_label: string;
  }>(
    `SELECT order_id, customer_id, assigned_driver_id, status, total_fare, started_at, share_token, rating_stars, dropoff_label
     FROM hire_orders
     WHERE order_id = $1`,
    [orderId],
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }

  const order = rows[0];
  const isCustomer = Number(order.customer_id) === Number(user.user_id);
  const isDriver =
    order.assigned_driver_id != null &&
    Number(order.assigned_driver_id) === Number(user.user_id);

  if (!isCustomer && !isDriver) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (action === "share") {
    const token = order.share_token ?? randomUUID();
    if (!order.share_token) {
      await pool.query(
        `UPDATE hire_orders SET share_token = $2 WHERE order_id = $1`,
        [orderId, token],
      );
      await recordTripEvent({
        orderId,
        actorId: user.user_id,
        eventType: "share_enabled",
        message: "Live tracking share link created.",
      });
    }
    return NextResponse.json({ shareToken: token, sharePath: `/trips/share/${token}` });
  }

  if (action === "start") {
    if (!isDriver) {
      return NextResponse.json(
        { error: "Only the assigned driver can start this trip." },
        { status: 403 },
      );
    }
    if (order.status === "cancelled" || order.status === "completed") {
      return NextResponse.json({ error: `Cannot start a ${order.status} trip.` }, { status: 409 });
    }

    const wasAlreadyStarted = Boolean(order.started_at);
    const updated = await pool.query(
      `UPDATE hire_orders
       SET started_at = COALESCE(started_at, NOW())
       WHERE order_id = $1
       RETURNING order_id, status, started_at, completed_at`,
      [orderId],
    );

    if (!wasAlreadyStarted) {
      await recordTripEvent({
        orderId,
        actorId: user.user_id,
        eventType: "trip_started",
        message: `${user.full_name} started the trip toward ${order.dropoff_label}.`,
      });
      await createTripNotification({
        userId: order.customer_id,
        orderId,
        kind: "trip_started",
        title: `Trip #${orderId} has started`,
        body: `${user.full_name} is on the way. Tap to track live on the map.`,
        data: { route: `/trips/${orderId}` },
      });
    }

    return NextResponse.json({ trip: updated.rows[0] });
  }

  if (action === "end") {
    if (!isDriver) {
      return NextResponse.json(
        { error: "Only the assigned driver can end this trip." },
        { status: 403 },
      );
    }
    if (order.status === "completed") {
      return NextResponse.json({ trip: order });
    }
    if (order.status === "cancelled") {
      return NextResponse.json({ error: "Cannot complete a cancelled trip." }, { status: 409 });
    }

    const updated = await pool.query(
      `UPDATE hire_orders
       SET status = 'completed',
           completed_at = COALESCE(completed_at, NOW()),
           driver_arrived_notified_at = COALESCE(driver_arrived_notified_at, NOW())
       WHERE order_id = $1
       RETURNING order_id, status, started_at, completed_at`,
      [orderId],
    );

    await recordTripEvent({
      orderId,
      actorId: user.user_id,
      eventType: "trip_completed",
      message: `Trip completed. Final fare: €${Number(order.total_fare).toFixed(2)}.`,
    });

    await Promise.all([
      createTripNotification({
        userId: order.customer_id,
        orderId,
        kind: "trip_completed",
        title: `Trip #${orderId} completed`,
        body: `Total €${Number(order.total_fare).toFixed(2)}. Tap to rate your driver.`,
        data: { route: `/trips/${orderId}` },
      }),
      ...(order.assigned_driver_id
        ? [
            createTripNotification({
              userId: order.assigned_driver_id,
              orderId,
              kind: "trip_completed",
              title: `Trip #${orderId} finished`,
              body: `Great ride! Fare recorded: €${Number(order.total_fare).toFixed(2)}.`,
              data: { route: `/trips/${orderId}` },
            }),
          ]
        : []),
    ]);

    return NextResponse.json({ trip: updated.rows[0] });
  }

  if (action === "cancel") {
    if (order.status === "completed" || order.status === "cancelled") {
      return NextResponse.json(
        { error: `Trip is already ${order.status}.` },
        { status: 409 },
      );
    }
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 300)
        : "No reason provided";

    const updated = await pool.query(
      `UPDATE hire_orders
       SET status = 'cancelled',
           cancelled_at = NOW(),
           cancel_reason = $2
       WHERE order_id = $1
       RETURNING order_id, status, cancelled_at, cancel_reason`,
      [orderId, reason],
    );

    await recordTripEvent({
      orderId,
      actorId: user.user_id,
      eventType: "trip_cancelled",
      message: `${user.full_name} cancelled the trip (${reason}).`,
    });

    const recipientId = isCustomer ? order.assigned_driver_id : order.customer_id;
    if (recipientId) {
      await createTripNotification({
        userId: recipientId,
        orderId,
        kind: "trip_cancelled",
        title: `Trip #${orderId} cancelled`,
        body: `${user.full_name} cancelled: ${reason}`,
        data: { route: `/trips/${orderId}` },
      });
    }

    return NextResponse.json({ trip: updated.rows[0] });
  }

  // action === "rate"
  if (!isCustomer) {
    return NextResponse.json(
      { error: "Only the passenger can rate this trip." },
      { status: 403 },
    );
  }
  if (order.status !== "completed") {
    return NextResponse.json(
      { error: "You can rate a trip only after it is completed." },
      { status: 409 },
    );
  }
  if (order.rating_stars != null) {
    return NextResponse.json({ error: "This trip has already been rated." }, { status: 409 });
  }

  const stars = Number(body.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return NextResponse.json({ error: "Stars must be an integer between 1 and 5." }, { status: 400 });
  }
  const comment =
    typeof body.comment === "string" && body.comment.trim()
      ? body.comment.trim().slice(0, 500)
      : null;

  await pool.query(
    `UPDATE hire_orders
     SET rating_stars = $2, rating_comment = $3, rated_at = NOW()
     WHERE order_id = $1`,
    [orderId, stars, comment],
  );

  await recordTripEvent({
    orderId,
    actorId: user.user_id,
    eventType: "trip_rated",
    message: `Passenger rated this trip ${stars}/5${comment ? ` — "${comment}"` : ""}.`,
  });

  if (order.assigned_driver_id) {
    await createTripNotification({
      userId: order.assigned_driver_id,
      orderId,
      kind: "trip_rated",
      title: `New ${stars}-star rating on Trip #${orderId}`,
      body: comment ?? `${user.full_name} left you ${stars}/5 stars.`,
      data: { route: `/trips/${orderId}` },
    });
  }

  return NextResponse.json({ ok: true, rating: { stars, comment } });
}

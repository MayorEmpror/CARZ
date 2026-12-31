import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { isValidCoordinate, parseTimestamp } from "@/lib/carpool/validate";
import { calculateFare } from "@/lib/hire/fare";
import { createTripNotification, recordTripEvent } from "@/lib/notifications/server";
import type { HireOrder } from "@/lib/types";

/**
 * GET /api/hire/orders
 *
 * The signed-in customer's own ride requests, newest first. Drivers do NOT use
 * this endpoint to browse work — their queue is the notification inbox at
 * /api/hire/notifications, which is scoped by role rather than by ownership.
 * Keeping the two separate means a driver can never enumerate other customers'
 * orders through an endpoint that has no role check on it.
 *
 * POST /api/hire/orders
 *
 * Publishes a ride request and notifies every driver.
 *
 * Two things worth calling out:
 *
 *   1. The fare is computed HERE, not taken from the request. The client shows
 *      a live quote from the same shared module (lib/hire/fare.ts) so the number
 *      the customer agreed to and the number stored are produced by identical
 *      code — but a client that posts its own total_fare is simply ignored. A
 *      price is not something the other party gets to set.
 *
 *   2. The notification fan-out and the order INSERT share one transaction. If
 *      the insert fails there are no orphan notifications pointing at an order
 *      that doesn't exist, and if the fan-out fails the customer doesn't get a
 *      "published" confirmation for an order no driver will ever see.
 */

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const result = await pool.query<HireOrder>(
      `
      SELECT
        o.*,
        (
          SELECT COUNT(*)
          FROM hire_offers f
          WHERE f.order_id = o.order_id AND f.status = 'accepted'
        ) AS offer_count,
        (
          SELECT u.full_name
          FROM hire_offers f
          JOIN users u ON u.user_id = f.driver_id
          WHERE f.order_id = o.order_id AND f.status = 'accepted'
            AND o.assigned_driver_id = f.driver_id
          LIMIT 1
        ) AS assigned_driver_name
      FROM hire_orders o
      WHERE o.customer_id = $1
      ORDER BY o.created_at DESC
      `,
      [user.user_id]
    );

    return NextResponse.json({ orders: result.rows });
  } catch (error) {
    console.error("Get hire orders error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve hire orders" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const client = await pool.connect();

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));

    // ── Validate the payload ──────────────────────────────────────────────

    const pickupLabel = String(body.pickup_label ?? "").trim();
    const dropoffLabel = String(body.dropoff_label ?? "").trim();

    if (!pickupLabel || !dropoffLabel) {
      return NextResponse.json(
        { error: "Both a pickup and a drop-off are required" },
        { status: 400 }
      );
    }

    if (
      !isValidCoordinate(body.pickup_latitude, body.pickup_longitude) ||
      !isValidCoordinate(body.dropoff_latitude, body.dropoff_longitude)
    ) {
      return NextResponse.json(
        { error: "Pickup and drop-off coordinates are missing or invalid" },
        { status: 400 }
      );
    }

    // The table has a CHECK rejecting pickup == dropoff, but a constraint
    // violation surfaces as a 500. Checking here lets the UI show a real
    // message instead of "Failed to publish order".
    if (
      Number(body.pickup_latitude) === Number(body.dropoff_latitude) &&
      Number(body.pickup_longitude) === Number(body.dropoff_longitude)
    ) {
      return NextResponse.json(
        { error: "Pickup and drop-off must be different places" },
        { status: 400 }
      );
    }

    const departAt = parseTimestamp(body.depart_at);
    if (!departAt) {
      return NextResponse.json(
        { error: "A valid departure time is required" },
        { status: 400 }
      );
    }

    // The distance and duration come from the OSRM call the map already made to
    // draw the route, so the order is priced against the same geometry the user
    // saw. Both are range-checked because they're the inputs to the fare: a
    // nonsense distance here becomes a nonsense price.
    const distanceKm = Number(body.distance_km);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return NextResponse.json(
        { error: "A route distance is required — pick both ends of the trip" },
        { status: 400 }
      );
    }

    const durationMin = Math.round(Number(body.duration_min));
    if (!Number.isFinite(durationMin) || durationMin <= 0) {
      return NextResponse.json(
        { error: "A route duration is required — pick both ends of the trip" },
        { status: 400 }
      );
    }

    // calculateFare only throws on a non-positive distance, already rejected
    // above — but it's a throwing function and an uncaught throw here would
    // surface as a 500 with a confusing message, so it gets a real 400.
    let fare;
    try {
      fare = calculateFare(distanceKm);
    } catch {
      return NextResponse.json(
        { error: "Could not price this trip" },
        { status: 400 }
      );
    }

    const notes = String(body.notes ?? "").trim() || null;
    const rawCarId = body.car_id != null && body.car_id !== "" ? Number(body.car_id) : null;
    const carId =
      rawCarId != null && Number.isInteger(rawCarId) && rawCarId > 0 ? rawCarId : null;

    if (carId != null) {
      const carCheck = await client.query(`SELECT 1 FROM cars WHERE car_id = $1`, [carId]);
      if ((carCheck.rowCount ?? 0) === 0) {
        return NextResponse.json({ error: "Selected car not found" }, { status: 400 });
      }
    }

    // ── Insert the order and fan out notifications, atomically ────────────

    await client.query("BEGIN");

    const orderResult = await client.query<HireOrder>(
      `
      INSERT INTO hire_orders (
        customer_id,
        car_id,
        pickup_label, pickup_latitude, pickup_longitude,
        dropoff_label, dropoff_latitude, dropoff_longitude,
        depart_at,
        distance_km, duration_min,
        base_fare, distance_charge, service_fee, total_fare,
        notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING *
      `,
      [
        user.user_id,
        carId,
        pickupLabel,
        Number(body.pickup_latitude),
        Number(body.pickup_longitude),
        dropoffLabel,
        Number(body.dropoff_latitude),
        Number(body.dropoff_longitude),
        // Absolute ISO instant, so the timestamp is unambiguous regardless of
        // the server's timezone.
        departAt.toISOString(),
        distanceKm,
        durationMin,
        fare.base_fare,
        fare.distance_charge,
        fare.service_fee,
        fare.total_fare,
        notes,
      ]
    );

    const order = orderResult.rows[0];

    // Fan out to every driver whose SERVICE AREA covers this pickup, in one
    // statement.
    //
    // This used to be `WHERE u.role = 'driver'` — i.e. every driver on the
    // platform, in every country, for every order. That is the bug the
    // driver_profiles table exists to fix: a driver in Karachi was notified
    // about a trip in London, and with a real driver base the inbox becomes
    // noise that drivers learn to ignore. Onboarding is now the gate — a driver
    // with no driver_profiles row matches nothing and is never notified.
    //
    // The radius test is the haversine formula, written out in SQL because it
    // has to run inside the INSERT...SELECT. It mirrors lib/hire/geo.ts exactly:
    // same 6371.0088 km Earth radius, same 2*asin(sqrt(h)) form, same clamp on
    // h before asin. The two MUST agree — the TS version is what the
    // verification harness asserts against this SQL, so a change to one without
    // the other shows up as a driver who is in range per the UI and out of
    // range per the database.
    //
    // Why the pickup and not the dropoff: the question is "can this driver get
    // to the start of the trip". A long trip whose pickup is next door is
    // reachable; a short trip across town whose pickup is 300 km away is not.
    // The pickup is the only point that answers whether the driver can take the
    // job at all.
    //
    // ON CONFLICT DO NOTHING backs up the unique index on (driver_id, order_id)
    // so a retried publish can never duplicate someone's inbox — the DO NOTHING
    // (rather than an UPDATE) also means a retried publish won't reset read_at on
    // notifications the driver has already seen.
    // The $1 casts are load-bearing, not decoration. This statement uses the
    // order id both as hire_orders' int column and inside string concatenation,
    // and Postgres resolves a parameter's type once for the whole statement — so
    // without an explicit cast it deduces int from the INSERT target and then
    // fails with "inconsistent types deduced for parameter $1" when it reaches
    // the || expressions. Casting at each use site settles it.
    const notifyResult = await client.query<{ driver_id: number }>(
      `
      INSERT INTO driver_notifications (driver_id, order_id, title, body)
      SELECT
        u.user_id,
        $1::int,
        'New ride request #' || $1::int,
        $2::text || ' → ' || $3::text || ' · ' || $4::text || ' km · $' || $5::text
      FROM users u
      JOIN driver_profiles p ON p.driver_id = u.user_id
      WHERE u.role = 'driver'
        AND u.user_id <> $6::int
        AND p.is_available
        AND (
          2 * 6371.0088 * asin(LEAST(1.0, sqrt(
            power(sin(radians(p.home_latitude::double precision - $7::double precision) / 2), 2)
            + cos(radians(p.home_latitude::double precision))
            * cos(radians($7::double precision))
            * power(sin(radians(p.home_longitude::double precision - $8::double precision) / 2), 2)
          )))
        ) <= p.service_radius_km
      ON CONFLICT (driver_id, order_id) DO NOTHING
      RETURNING driver_id
      `,
      [
        order.order_id,
        pickupLabel,
        dropoffLabel,
        distanceKm.toFixed(1),
        fare.total_fare.toFixed(2),
        // The customer requesting their own ride isn't a candidate driver for
        // it, so they're excluded even if their account also has role='driver'.
        user.user_id,
        Number(body.pickup_latitude),
        Number(body.pickup_longitude),
      ]
    );

    await recordTripEvent(
      {
        orderId: order.order_id,
        actorId: user.user_id,
        eventType: "requested",
        message: `Ride requested from ${pickupLabel} to ${dropoffLabel} (${notifyResult.rowCount ?? 0} driver(s) notified).`,
      },
      client,
    );

    await createTripNotification(
      {
        userId: user.user_id,
        orderId: order.order_id,
        kind: "trip_created",
        title: `Trip #${order.order_id} requested`,
        body:
          (notifyResult.rowCount ?? 0) > 0
            ? `Sent to ${notifyResult.rowCount} nearby driver(s). We'll alert you as offers arrive.`
            : "No drivers are in range right now. We'll keep your request open.",
        data: { route: `/trips/${order.order_id}` },
      },
      client,
    );

    for (const row of notifyResult.rows) {
      await createTripNotification(
        {
          userId: row.driver_id,
          orderId: order.order_id,
          kind: "offer_request",
          title: `New ride request #${order.order_id}`,
          body: `${pickupLabel} → ${dropoffLabel} · ${distanceKm.toFixed(1)} km · €${fare.total_fare.toFixed(2)}`,
          data: { route: "/driver" },
        },
        client,
      );
    }

    await client.query("COMMIT");

    return NextResponse.json(
      {
        message: "Hire order published",
        order,
        // Reported so the UI can say "sent to N drivers" honestly.
        //
        // 0 is now a MUCH more likely outcome than it used to be, and it means one
        // of two quite different things, so the UI distinguishes them rather than
        // showing a bare zero:
        //   - no driver is onboarded at all (nobody has set a service area)
        //   - drivers exist, but none of them cover this pickup
        // Both are surfaced as "no drivers are available in this area yet", which
        // is the honest thing to tell a customer whose request is going unseen.
        notifiedDrivers: notifyResult.rowCount ?? 0,
      },
      { status: 201 }
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      // ROLLBACK can itself fail if the connection dropped; the original error
      // is the useful one, so log that and swallow this.
    });
    console.error("Create hire order error:", error);
    return NextResponse.json(
      { error: "Failed to publish hire order" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}

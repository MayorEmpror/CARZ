import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { createTripNotification, recordTripEvent } from "@/lib/notifications/server";
import type { HireOrder } from "@/lib/types";

/**
 * POST /api/hire/orders/[orderId]/offers
 *
 * A driver accepts or declines a ride request. Body: { status: 'accepted' | 'rejected' }.
 *
 * The distinction that matters here, and the reason this is a separate endpoint
 * from the customer's PATCH assign call: accepting does NOT give the driver the
 * job. Several drivers can accept the same order — that's the point of the
 * hire flow, where the customer picks from competing offers. Assignment is the
 * customer's decision alone (PATCH /api/hire/orders/[orderId]).
 *
 * So this writes a hire_offers row, and nothing else. The invariant that
 * matters — one driver per order — is enforced on the OTHER side, when the
 * customer chooses (PATCH /api/hire/orders/[orderId]), which is also where two
 * simultaneous accepts would be serialised. There is deliberately no unique
 * index restricting accepted offers per order — see Database/hire.sql.
 *
 * Re-deciding is an upsert rather than an error: a driver who accidentally
 * declined and immediately clicks Accept shouldn't be locked out by their own
 * misclick, and the UI's post-response state is re-read from the server anyway.
 */

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    // Role is checked here rather than inferred from "has a notification", so a
    // customer account can never respond to an order even if one somehow reaches
    // its inbox.
    if (user.role !== "driver") {
      return NextResponse.json(
        { error: "Only drivers can respond to hire orders" },
        { status: 403 }
      );
    }

    const { orderId: orderIdParam } = await params;
    const orderId = Number(orderIdParam);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: "Invalid order id" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const status = body.status;

    if (status !== "accepted" && status !== "rejected") {
      return NextResponse.json(
        { error: "status must be 'accepted' or 'rejected'" },
        { status: 400 }
      );
    }

    // Read the order and the driver's notification together. The notification
    // is the authorisation check: it proves this order was actually offered to
    // THIS driver, rather than that some order with this id exists.
    const contextResult = await pool.query(
      `
      SELECT
        o.order_id,
        o.status,
        o.customer_id,
        o.assigned_driver_id,
        EXISTS (
          SELECT 1
          FROM driver_notifications n
          WHERE n.driver_id = $2 AND n.order_id = o.order_id
        ) AS was_notified
      FROM hire_orders o
      WHERE o.order_id = $1
      `,
      [orderId, user.user_id]
    );

    if (contextResult.rowCount === 0) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const order = contextResult.rows[0];

    if (!order.was_notified) {
      return NextResponse.json(
        { error: "This ride request was not sent to you" },
        { status: 403 }
      );
    }

    // A customer shouldn't be driving themselves, even if their account carries
    // both roles. Checked against the session user, not the body.
    if (Number(order.customer_id) === Number(user.user_id)) {
      return NextResponse.json(
        { error: "You cannot accept your own ride request" },
        { status: 409 }
      );
    }

    // Once the customer has picked a driver the order is closed to new offers.
    // The one exception is the winning driver re-confirming: a retried Accept
    // (double-tap, flaky connection) should be a harmless no-op, not a scary
    // "no longer available" error on a job they already have.
    const isAssignedDriver =
      order.assigned_driver_id != null &&
      Number(order.assigned_driver_id) === Number(user.user_id);

    if (order.status !== "pending" && !isAssignedDriver) {
      return NextResponse.json(
        { error: "This ride request is no longer available" },
        { status: 409 }
      );
    }

    await pool.query(
      `
      INSERT INTO hire_offers (order_id, driver_id, status, decided_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (order_id, driver_id) DO UPDATE
        SET status = EXCLUDED.status,
            decided_at = NOW(),
            created_at = NOW()
      `,
      [orderId, user.user_id, status]
    );

    // Opening the order is what marks the notification read — doing it here
    // rather than in a separate call means one round trip per decision and no
    // window where the badge is stale. A driver who DECLINES has also read it.
    await pool.query(
      `
      UPDATE driver_notifications
      SET read_at = NOW()
      WHERE driver_id = $1 AND order_id = $2 AND read_at IS NULL
      `,
      [user.user_id, orderId]
    );

    if (status === "accepted") {
      await recordTripEvent({
        orderId,
        actorId: user.user_id,
        eventType: "offer_received",
        message: `${user.full_name} offered to drive this trip.`,
      });
      await createTripNotification({
        userId: Number(order.customer_id),
        orderId,
        kind: "offer_received",
        title: `Driver offer on Trip #${orderId}`,
        body: `${user.full_name} is ready to take your trip. Open Hire Driver to confirm.`,
        data: { route: "/showroom?tab=hire" },
      });
    }

    // Return the order as the driver should now see it, so the client reflects
    // server state without a second round trip. The my_offer_status subquery
    // mirrors the one in GET /api/hire/orders/[orderId] — it has to be repeated
    // rather than shared because each handler builds its own SELECT.
    const orderResult = await pool.query<HireOrder>(
      `
      SELECT
        o.*,
        c.full_name AS customer_name,
        (
          SELECT COUNT(*)
          FROM hire_offers f
          WHERE f.order_id = o.order_id AND f.status = 'accepted'
        ) AS offer_count,
        (
          SELECT f.status
          FROM hire_offers f
          WHERE f.order_id = o.order_id AND f.driver_id = $2
          LIMIT 1
        ) AS my_offer_status
      FROM hire_orders o
      JOIN users c ON c.user_id = o.customer_id
      WHERE o.order_id = $1
      `,
      [orderId, user.user_id]
    );

    return NextResponse.json({
      message: status === "accepted" ? "Offer sent" : "Ride request declined",
      order: orderResult.rows[0],
    });
  } catch (error) {
    console.error("Respond to hire order error:", error);
    return NextResponse.json(
      { error: "Failed to respond to this order" },
      { status: 500 }
    );
  }
}

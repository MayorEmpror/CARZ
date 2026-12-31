import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { createTripNotification, recordTripEvent } from "@/lib/notifications/server";
import type { HireOffer, HireOrder } from "@/lib/types";

/**
 * GET /api/hire/orders/[orderId]
 *
 * One order, read two different ways depending on who's asking. This is the
 * single read used by BOTH ends of the feature, which is why the audience
 * branching lives here rather than in two near-identical endpoints:
 *
 *   the CUSTOMER who published it gets the order plus `offers` — the drivers who
 *   accepted, with their contact details, because they now have to choose one
 *   and talk to them.
 *
 *   a DRIVER gets the same order but NO offers array. They need the route, the
 *   fare and their own response (surfaced as my_offer_status on the order);
 *   who else accepted is nobody's business, and shipping it would leak
 *   customer contact details to every driver on the platform.
 *
 * PATCH /api/hire/orders/[orderId]
 *
 * Body: { driver_id }. The customer picks which accepted driver they want. This
 * is the ONLY place a driver gets assigned, and it is where the "exactly one
 * driver per order" rule is enforced — see the comments in the handler.
 */

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { orderId: orderIdParam } = await params;
    const orderId = Number(orderIdParam);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: "Invalid order id" }, { status: 400 });
    }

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
          SELECT u.full_name
          FROM hire_offers f
          JOIN users u ON u.user_id = f.driver_id
          WHERE f.order_id = o.order_id
            AND f.driver_id = o.assigned_driver_id
          LIMIT 1
        ) AS assigned_driver_name,
        -- The viewer's own response, if any. Null for a customer (they never
        -- respond to their own order) and for a driver who hasn't decided yet.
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

    if (orderResult.rowCount === 0) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const order = orderResult.rows[0];
    const isCustomer = Number(order.customer_id) === Number(user.user_id);

    // ── Customer: the driver roster ───────────────────────────────────────
    if (isCustomer) {
      const offerResult = await pool.query<HireOffer>(
        `
        SELECT
          f.offer_id,
          f.order_id,
          f.driver_id,
          u.full_name AS driver_name,
          u.email     AS driver_email,
          u.phone     AS driver_phone,
          f.status,
          f.created_at,
          f.decided_at
        FROM hire_offers f
        JOIN users u ON u.user_id = f.driver_id
        WHERE f.order_id = $1
        ORDER BY
          -- Accepted offers first (these are the choosable ones), earliest
          -- first, then the rest newest-first.
          CASE f.status WHEN 'accepted' THEN 0 ELSE 1 END,
          f.created_at ASC
        `,
        [orderId]
      );

      return NextResponse.json({ order, offers: offerResult.rows });
    }

    // ── Driver: the order only ────────────────────────────────────────────
    // A driver must have actually been notified about this order to read it.
    // Without that check, any signed-in driver could enumerate order ids and
    // read every customer's trip — pickup address included. The notification
    // row is the authorisation token, and it is per-driver, so it also scopes
    // "was this order offered to me" rather than "does an order with this id
    // exist".
    const notified = await hasDriverNotification(user.user_id, orderId);

    if (!notified) {
      return NextResponse.json(
        { error: "You are not allowed to view this order" },
        { status: 403 }
      );
    }

    return NextResponse.json({ order });
  } catch (error) {
    console.error("Get hire order detail error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve order" },
      { status: 500 }
    );
  }
}

/**
 * Whether `driverId` has a notification for `orderId`.
 *
 * A separate function only because it's used once and it keeps the handler's
 * two audiences reading as two clear branches. Returns a boolean rather than
 * throwing: "no such notification" is a normal outcome here, not an error.
 */
async function hasDriverNotification(
  driverId: number,
  orderId: number
): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM driver_notifications WHERE driver_id = $1 AND order_id = $2`,
    [driverId, orderId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const client = await pool.connect();

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { orderId: orderIdParam } = await params;
    const orderId = Number(orderIdParam);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: "Invalid order id" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const driverId = Number(body.driver_id);

    if (!Number.isInteger(driverId) || driverId <= 0) {
      return NextResponse.json({ error: "Invalid driver id" }, { status: 400 });
    }

    await client.query("BEGIN");

    // Lock the order row for the rest of the transaction. Two customers (or two
    // tabs) picking a driver at the same moment serialise here instead of both
    // reading assigned_driver_id IS NULL and both believing they won.
    const orderResult = await client.query(
      `
      SELECT order_id, customer_id, status, assigned_driver_id
      FROM hire_orders
      WHERE order_id = $1
      FOR UPDATE
      `,
      [orderId]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const order = orderResult.rows[0];

    if (Number(order.customer_id) !== Number(user.user_id)) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Only the customer who placed this order can choose a driver" },
        { status: 403 }
      );
    }

    if (order.status !== "pending") {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "This order is no longer waiting for a driver" },
        { status: 409 }
      );
    }

    // Only a driver who actually accepted can be assigned. Assigning someone
    // who declined (or never responded) would be a customer picking a name off
    // a list of strangers.
    const offerResult = await client.query(
      `
      SELECT 1
      FROM hire_offers
      WHERE order_id = $1 AND driver_id = $2 AND status = 'accepted'
      `,
      [orderId, driverId]
    );

    if ((offerResult.rowCount ?? 0) === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "That driver has not accepted this order" },
        { status: 409 }
      );
    }

    // The explicit WHERE assigned_driver_id IS NULL is what makes this a
    // compare-and-set: the row lock above already serialised competing
    // requests, and this predicate means a second assignment (from another
    // tab, or a retried request) matches no rows and is reported as a clean 409
    // rather than silently overwriting the first choice.
    const assignResult = await client.query<HireOrder>(
      `
      UPDATE hire_orders
      SET assigned_driver_id = $2, assigned_at = NOW(), status = 'assigned'
      WHERE order_id = $1 AND assigned_driver_id IS NULL
      RETURNING *
      `,
      [orderId, driverId]
    );

    if (assignResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Another driver was just assigned to this order" },
        { status: 409 }
      );
    }

    // Decline everyone else who had accepted, in the same transaction. Without
    // this they'd stay "accepted" forever and keep showing up as choosable in
    // the customer's list, long after the job was taken.
    await client.query(
      `
      UPDATE hire_offers
      SET status = 'rejected', decided_at = NOW()
      WHERE order_id = $1 AND status = 'accepted' AND driver_id <> $2
      `,
      [orderId, driverId]
    );

    await recordTripEvent(
      {
        orderId,
        actorId: user.user_id,
        eventType: "driver_assigned",
        message: `Driver assigned to Trip #${orderId}. Ready for live tracking.`,
      },
      client,
    );

    await createTripNotification(
      {
        userId: driverId,
        orderId,
        kind: "driver_assigned",
        title: `You're assigned to Trip #${orderId}!`,
        body: "Tap to open the live trip map and start driving when ready.",
        data: { route: `/trips/${orderId}` },
      },
      client,
    );

    await createTripNotification(
      {
        userId: user.user_id,
        orderId,
        kind: "driver_assigned",
        title: `Driver confirmed for Trip #${orderId}`,
        body: "Track your driver live as soon as they start the trip.",
        data: { route: `/trips/${orderId}` },
      },
      client,
    );

    await client.query("COMMIT");

    return NextResponse.json({ order: assignResult.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      // ROLLBACK can fail if the connection dropped; the original error is the
      // useful one, so log that and swallow this.
    });
    console.error("Assign hire driver error:", error);
    return NextResponse.json(
      { error: "Failed to assign driver" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}

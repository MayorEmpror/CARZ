import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import type { DriverNotification } from "@/lib/types";

/**
 * GET /api/hire/notifications
 *
 * The driver's inbox: every ride request they were notified about, newest
 * first, with the order details already JOINed in.
 *
 * The JOIN is the design decision worth noting. The alternative — returning bare
 * notification rows and having the dashboard fetch each order — is N+1 requests
 * on the one screen a driver opens most often, and it would mean the list and
 * the detail pane could disagree about an order's status if an order changed
 * between the two fetches. Both come from the same row of the same snapshot.
 *
 * The whole result is scoped by driver_id, which is the ONLY access control here:
 * a driver sees their own notifications and nothing else. There is no id
 * parameter to tamper with.
 *
 * Drivers only. A customer hitting this gets a 403 rather than an empty list,
 * so a role mix-up surfaces as an error instead of looking like "no work
 * available" and quietly reading as a bug in the notification fan-out.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    if (user.role !== "driver") {
      return NextResponse.json(
        { error: "This dashboard is for drivers" },
        { status: 403 }
      );
    }

    const result = await pool.query<DriverNotification>(
      `
      SELECT
        n.notification_id,
        n.driver_id,
        n.order_id,
        n.title,
        n.body,
        n.read_at,
        n.created_at,
        o.pickup_label,
        o.dropoff_label,
        o.depart_at,
        o.distance_km,
        o.duration_min,
        o.total_fare,
        o.status         AS order_status,
        c.full_name      AS customer_name,
        (
          SELECT f.status
          FROM hire_offers f
          WHERE f.order_id = n.order_id AND f.driver_id = n.driver_id
          LIMIT 1
        ) AS my_offer_status
      FROM driver_notifications n
      JOIN hire_orders o ON o.order_id = n.order_id
      JOIN users c       ON c.user_id = o.customer_id
      WHERE n.driver_id = $1
      ORDER BY n.created_at DESC
      `,
      [user.user_id]
    );

    // Counted in the same query rather than as a second round trip, and only
    // over notifications that are still open for business. A notification whose
    // order is cancelled or already taken is history, not a badge — counting
    // those would leave a driver permanently "N new" on a dashboard with
    // nothing to do about it.
    const unreadResult = await pool.query<{ unread_count: string }>(
      `
      SELECT COUNT(*) AS unread_count
      FROM driver_notifications n
      JOIN hire_orders o ON o.order_id = n.order_id
      WHERE n.driver_id = $1
        AND n.read_at IS NULL
        AND o.status = 'pending'
      `,
      [user.user_id]
    );

    return NextResponse.json({
      notifications: result.rows,
      unreadCount: Number(unreadResult.rows[0]?.unread_count ?? 0),
    });
  } catch (error) {
    console.error("Get driver notifications error:", error);
    return NextResponse.json(
      { error: "Failed to load your notifications" },
      { status: 500 }
    );
  }
}

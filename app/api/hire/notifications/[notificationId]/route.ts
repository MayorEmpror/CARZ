import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";

/**
 * PATCH /api/hire/notifications/[notificationId]
 *
 * Marks one notification read — i.e. the driver opened the order in their inbox.
 *
 * The UPDATE is scoped by driver_id in the WHERE clause rather than being
 * authorised by a preceding SELECT. A read notification is low-value personal
 * data, so leaking "does notification 47 exist and is it mine" is a small
 * thing, but the scoped update gets that for free and can't be defeated by a
 * check-then-act race.
 *
 * Deliberately idempotent: read_at is only ever set, never cleared, and a
 * notification already read reports success. Re-opening an order the driver has
 * already seen is normal (going back to compare two routes), and shouldn't
 * surface as an error.
 *
 * Note this is separate from accepting or declining, which also marks the
 * notification read as a side effect — see the offers route. This endpoint is
 * for "I looked at it and I'm deciding later".
 */
export async function PATCH(
  _request: NextRequest,
  { params }: { params: Promise<{ notificationId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { notificationId: notificationIdParam } = await params;
    const notificationId = Number(notificationIdParam);

    if (!Number.isInteger(notificationId) || notificationId <= 0) {
      return NextResponse.json(
        { error: "Invalid notification id" },
        { status: 400 }
      );
    }

    // Scoped UPDATE rather than a check-then-act SELECT. The row count is
    // intentionally unused: 0 means "already read, or not this driver's", and
    // both are success — reporting 404 would make the dashboard show an error
    // merely for re-opening something, so this always succeeds.
    await pool.query(
      `
      UPDATE driver_notifications
      SET read_at = NOW()
      WHERE notification_id = $1
        AND driver_id = $2
        AND read_at IS NULL
      `,
      [notificationId, user.user_id]
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Mark notification read error:", error);
    return NextResponse.json(
      { error: "Failed to update notification" },
      { status: 500 }
    );
  }
}

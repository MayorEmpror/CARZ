import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { createTripNotification } from "@/lib/notifications/server";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const [listResult, unreadResult] = await Promise.all([
    pool.query(
      `SELECT id, user_id, order_id, rental_id, kind, title, body, data, read_at, created_at
       FROM trip_notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [user.user_id],
    ),
    pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM trip_notifications
       WHERE user_id = $1 AND read_at IS NULL`,
      [user.user_id],
    ),
  ]);

  return NextResponse.json({
    notifications: listResult.rows.map((row) => ({
      ...row,
      id: Number(row.id),
    })),
    unreadCount: Number(unreadResult.rows[0]?.count ?? 0),
  });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    id?: number;
    markAll?: boolean;
  };

  if (body.markAll) {
    await pool.query(
      `UPDATE trip_notifications
       SET read_at = NOW()
       WHERE user_id = $1 AND read_at IS NULL`,
      [user.user_id],
    );
    return NextResponse.json({ ok: true });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid notification id" }, { status: 400 });
  }

  await pool.query(
    `UPDATE trip_notifications
     SET read_at = NOW()
     WHERE id = $1 AND user_id = $2 AND read_at IS NULL`,
    [id, user.user_id],
  );

  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    orderId?: number;
  };

  if (body.action !== "test") {
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  }

  const orderId =
    body.orderId && Number.isInteger(Number(body.orderId)) && Number(body.orderId) > 0
      ? Number(body.orderId)
      : null;

  const notification = await createTripNotification({
    userId: user.user_id,
    orderId,
    kind: "test",
    title: "AutoLink trip alerts active",
    body: orderId
      ? `Live updates and milestone alerts are enabled for Trip #${orderId}.`
      : "You will receive live alerts when drivers accept, start, approach, and arrive.",
    data: { route: orderId ? `/trips/${orderId}` : "/trips" },
  });

  return NextResponse.json({ ok: true, notification }, { status: 201 });
}

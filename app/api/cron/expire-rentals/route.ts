import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { createTripNotification } from "@/lib/notifications/server";

export async function GET(request: NextRequest) {
  try {
    // Protect the cron endpoint
    const authHeader = request.headers.get("authorization");

    if (
      authHeader !== `Bearer ${process.env.CRON_SECRET}`
    ) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const result = await pool.query<{
      rental_id: number;
      customer_id: number;
      car_id: number;
    }>(
      `
      UPDATE rentals
      SET
        status = 'expired'
      WHERE status = 'pending'
        AND hold_expires_at <= NOW()
      RETURNING rental_id, customer_id, car_id
      `
    );

    await Promise.allSettled(
      result.rows.map((row) =>
        createTripNotification({
          userId: row.customer_id,
          rentalId: row.rental_id,
          kind: "rental_expired",
          title: `Booking hold expired (Rental #${row.rental_id})`,
          body: "Payment was not completed within 10 minutes, so this hold was released. If you believe payment succeeded or want to submit a rebuttal, open Trips & Rentals.",
          data: { route: "/trips" },
        }),
      ),
    );

    return NextResponse.json({
      success: true,
      expired_count: result.rowCount,
      rental_ids: result.rows.map(
        (row) => row.rental_id
      ),
    });
  } catch (error) {
    console.error("Rental expiration error:", error);

    return NextResponse.json(
      { error: "Failed to expire rentals" },
      { status: 500 }
    );
  }
}
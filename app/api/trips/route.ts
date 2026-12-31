import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { deriveTripPhase } from "@/lib/notifications/types";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { rows } = await pool.query(
    `SELECT
       o.order_id,
       o.status,
       o.pickup_label,
       o.dropoff_label,
       o.distance_km,
       o.duration_min,
       o.total_fare,
       o.depart_at,
       o.started_at,
       o.completed_at,
       o.cancelled_at,
       o.driver_arrived_notified_at,
       o.rating_stars,
       o.customer_id,
       o.assigned_driver_id,
       d.full_name AS driver_name,
       c.full_name AS customer_name,
       car.car_id,
       car.make AS car_make,
       car.model AS car_model,
       car.image_url AS car_image_url
     FROM hire_orders o
     JOIN users c ON c.user_id = o.customer_id
     LEFT JOIN users d ON d.user_id = o.assigned_driver_id
     LEFT JOIN cars car ON car.car_id = o.car_id
     WHERE o.customer_id = $1 OR o.assigned_driver_id = $1
     ORDER BY
       CASE o.status WHEN 'assigned' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
       o.created_at DESC
     LIMIT 50`,
    [user.user_id],
  );

  return NextResponse.json({
    trips: rows.map((row) => ({
      orderId: row.order_id,
      status: row.status,
      phase: deriveTripPhase(row),
      role: Number(row.assigned_driver_id) === Number(user.user_id) ? "driver" : "customer",
      pickupLabel: row.pickup_label,
      dropoffLabel: row.dropoff_label,
      distanceKm: Number(row.distance_km),
      durationMin: row.duration_min,
      totalFare: Number(row.total_fare),
      departAt: row.depart_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      ratingStars: row.rating_stars,
      driverName: row.driver_name,
      customerName: row.customer_name,
      car: row.car_id
        ? {
            carId: row.car_id,
            make: row.car_make,
            model: row.car_model,
            imageUrl: row.car_image_url,
          }
        : null,
    })),
  });
}

import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { rows } = await pool.query(
    `SELECT
       r.rental_id,
       r.car_id,
       r.start_time,
       r.end_time,
       r.total_amount,
       r.status,
       r.pickup_location,
       r.dropoff_location,
       r.distance_km,
       r.estimated_duration,
       r.hold_expires_at,
       r.created_at,
       c.make,
       c.model,
       c.year,
       c.image_url,
       c.body_type,
       c.transmission,
       c.fuel_type
     FROM rentals r
     JOIN cars c ON c.car_id = r.car_id
     WHERE r.customer_id = $1
     ORDER BY r.created_at DESC
     LIMIT 50`,
    [user.user_id],
  );

  return NextResponse.json({
    rentals: rows.map((row) => ({
      rentalId: row.rental_id,
      carId: row.car_id,
      make: row.make,
      model: row.model,
      year: row.year,
      imageUrl: row.image_url,
      bodyType: row.body_type,
      transmission: row.transmission,
      fuelType: row.fuel_type,
      startTime: row.start_time,
      endTime: row.end_time,
      totalAmount: Number(row.total_amount ?? 0),
      status: row.status,
      pickupLocation: row.pickup_location,
      dropoffLocation: row.dropoff_location,
      distanceKm: row.distance_km != null ? Number(row.distance_km) : null,
      estimatedDuration: row.estimated_duration,
      holdExpiresAt: row.hold_expires_at,
      createdAt: row.created_at,
    })),
  });
}

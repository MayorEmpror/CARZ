import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { calculateFare } from "@/lib/hire/fare";
import { createTripNotification } from "@/lib/notifications/server";

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const body = await request.json();

    // Only inputs that are not customer identity or pricing are read here.
    // customer_id and the four price fields are deliberately omitted: the
    // customer comes from the session and the price comes from
    // calculateFare below. A crafted body cannot book as someone else or
    // change the amount.
    const {
      car_id,
      start_time,
      end_time,

      pickup_location,
      pickup_latitude,
      pickup_longitude,

      dropoff_location,
      dropoff_latitude,
      dropoff_longitude,

      distance_km,
      estimated_duration,
    } = body;

    // -----------------------------
    // 1. Validate required fields
    // -----------------------------

    if (
      !car_id ||
      !start_time ||
      !end_time ||
      !pickup_location ||
      pickup_latitude == null ||
      pickup_longitude == null ||
      !dropoff_location ||
      dropoff_latitude == null ||
      dropoff_longitude == null
    ) {
      return NextResponse.json(
        { error: "Missing required rental information" },
        { status: 400 }
      );
    }

    // -----------------------------
    // 2. Validate dates
    // -----------------------------

    const startDate = new Date(start_time);
    const endDate = new Date(end_time);

    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime())
    ) {
      return NextResponse.json(
        { error: "Invalid start or end time" },
        { status: 400 }
      );
    }

    if (endDate <= startDate) {
      return NextResponse.json(
        { error: "End time must be after start time" },
        { status: 400 }
      );
    }

    const distanceKm = Number(distance_km);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return NextResponse.json(
        { error: "A route distance is required to price the rental" },
        { status: 400 }
      );
    }

    const duration = Number(estimated_duration);
    if (!Number.isFinite(duration) || duration < 0) {
      return NextResponse.json(
        { error: "Invalid estimated duration" },
        { status: 400 }
      );
    }

    // Single source of truth for the price, shared with the hire flow.
    const fare = calculateFare(distanceKm);

    // -----------------------------
    // 3. Get database client
    // -----------------------------

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // -----------------------------
      // 4. Check customer
      // -----------------------------

      const customerResult = await client.query(
        `
        SELECT user_id
        FROM users
        WHERE user_id = $1
        `,
        [user.user_id]
      );

      if (customerResult.rowCount === 0) {
        await client.query("ROLLBACK");

        return NextResponse.json(
          { error: "Customer not found" },
          { status: 404 }
        );
      }

      // -----------------------------
      // 5. Check car
      // -----------------------------

      const carResult = await client.query(
        `
        SELECT car_id, owner_id, make, model, status
        FROM cars
        WHERE car_id = $1
        FOR UPDATE
        `,
        [car_id]
      );

      if (carResult.rowCount === 0) {
        await client.query("ROLLBACK");

        return NextResponse.json(
          { error: "Car not found" },
          { status: 404 }
        );
      }

      const car = carResult.rows[0];

      // Don't allow obviously unavailable cars
      if (
        car.status === "sold" ||
        car.status === "maintenance" ||
        car.status === "inactive"
      ) {
        await client.query("ROLLBACK");

        return NextResponse.json(
          { error: "Car is currently unavailable" },
          { status: 409 }
        );
      }

      // -----------------------------
      // 6. Check rental availability
      // -----------------------------

      const availabilityResult = await client.query(
        `
        SELECT rental_id
        FROM rentals
        WHERE car_id = $1

          AND (
            status IN (
              'confirmed',
              'payment_pending',
              'paid',
              'active'
            )

            OR (
              status = 'pending'
              AND hold_expires_at > NOW()
            )
          )

          AND start_time < $3
          AND end_time > $2

        LIMIT 1
        `,
        [car_id, start_time, end_time]
      );

      if (availabilityResult.rowCount! > 0) {
        await client.query("ROLLBACK");

        return NextResponse.json(
          {
            error: "Car is already reserved during this period",
          },
          { status: 409 }
        );
      }

      // -----------------------------
      // 7. Create temporary rental hold
      // -----------------------------

      const result = await client.query(
        `
        INSERT INTO rentals (
          customer_id,
          car_id,

          start_time,
          end_time,

          pickup_location,
          pickup_latitude,
          pickup_longitude,

          dropoff_location,
          dropoff_latitude,
          dropoff_longitude,

          distance_km,
          estimated_duration,

          base_price,
          distance_charge,
          service_fee,
          total_amount,

          status,
          hold_expires_at
        )

        VALUES (
          $1,
          $2,

          $3,
          $4,

          $5,
          $6,
          $7,

          $8,
          $9,
          $10,

          $11,
          $12,

          $13,
          $14,
          $15,
          $16,

          'pending',
          NOW() + INTERVAL '10 minutes'
        )

        RETURNING *
        `,
        [
          user.user_id,
          car_id,

          start_time,
          end_time,

          pickup_location,
          pickup_latitude,
          pickup_longitude,

          dropoff_location,
          dropoff_latitude,
          dropoff_longitude,

          distanceKm,
          duration,

          fare.base_fare,
          fare.distance_charge,
          fare.service_fee,
          fare.total_fare,
        ]
      );

      await client.query("COMMIT");

      const createdRental = result.rows[0];
      const carLabel = `${car.make ?? "Car"} ${car.model ?? ""}`.trim();
      const holdExpiry = createdRental.hold_expires_at
        ? new Date(createdRental.hold_expires_at)
        : new Date(Date.now() + 10 * 60 * 1000);
      const holdTimeText = holdExpiry.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });

      // Notify customer about the 10-minute payment hold & automatic release / rebuttal policy.
      void createTripNotification({
        userId: user.user_id,
        rentalId: Number(createdRental.rental_id),
        kind: "rental_hold_created",
        title: `Car held: ${carLabel} (10 min)`,
        body: `Reserved until ${holdTimeText}. Pay before the timer expires or the booking is automatically released. If you believe a charge went through after expiry, submit a rebuttal via Trips & Rentals.`,
        data: {
          route: `/rentals/${createdRental.rental_id}/payment`,
          holdExpiresAt: holdExpiry.toISOString(),
          carLabel,
        },
      }).catch(() => {});

      // Notify the vehicle owner about the incoming hold.
      if (car.owner_id && Number(car.owner_id) !== user.user_id) {
        void createTripNotification({
          userId: Number(car.owner_id),
          rentalId: Number(createdRental.rental_id),
          kind: "rental_reminder",
          title: `New booking hold: ${carLabel}`,
          body: `${user.full_name} reserved Rental #${createdRental.rental_id}. Waiting for payment until ${holdTimeText}.`,
          data: { route: "/dashboard" },
        }).catch(() => {});
      }

      return NextResponse.json(
        {
          message: "Rental hold created successfully",
          rental: createdRental,
        },
        { status: 201 }
      );
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Rental creation error:", error);

    return NextResponse.json(
      { error: "Failed to create rental" },
      { status: 500 }
    );
  }
}
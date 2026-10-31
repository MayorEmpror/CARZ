import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import {
  isValidCoordinate,
  parseTimestamp,
} from "@/lib/carpool/validate";
import type { CarpoolRoute } from "@/lib/types";

/**
 * GET /api/carpool/routes[?car_id=]
 *
 * Lists carpool routes joined with their car, plus a count of applications
 * still awaiting a decision. Open to any signed-in user — browsing open
 * routes is exactly what a driver needs to do before applying. Applicant
 * identity is NOT exposed here; that lives behind /api/carpool/routes/[routeId].
 *
 * POST /api/carpool/routes
 *
 * Publishes a route for one of the caller's own cars. The car_id in the body is
 * never trusted to imply ownership: we read cars.owner_id and reject the
 * request unless it matches the session user.
 */

const ROUTE_SELECT = `
  SELECT
    r.*,
    c.make,
    c.model,
    c.year,
    (
      SELECT COUNT(*)
      FROM carpool_applications a
      WHERE a.route_id = r.route_id AND a.status = 'pending'
    ) AS pending_applications,
    (
      SELECT u.full_name
      FROM carpool_applications a
      JOIN users u ON u.user_id = a.driver_id
      WHERE a.route_id = r.route_id AND a.status = 'accepted'
      LIMIT 1
    ) AS accepted_driver_name
  FROM carpool_routes r
  JOIN cars c ON c.car_id = r.car_id
`;

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const carIdParam = request.nextUrl.searchParams.get("car_id");
    const params: unknown[] = [];
    let where = "";

    if (carIdParam != null) {
      const carId = Number(carIdParam);
      if (!Number.isFinite(carId) || carId <= 0) {
        return NextResponse.json(
          { error: "Invalid car_id" },
          { status: 400 }
        );
      }
      where = "WHERE r.car_id = $1";
      params.push(carId);
    }

    const result = await pool.query<CarpoolRoute>(
      `${ROUTE_SELECT} ${where} ORDER BY r.depart_at ASC`,
      params
    );

    return NextResponse.json({ routes: result.rows });
  } catch (error) {
    console.error("Get carpool routes error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve carpool routes" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const body = await request.json();

    // -----------------------------
    // 1. Validate the payload
    // -----------------------------

    const carId = Number(body.car_id);
    if (!Number.isFinite(carId) || carId <= 0) {
      return NextResponse.json({ error: "Invalid car_id" }, { status: 400 });
    }

    const originLabel = String(body.origin_label ?? "").trim();
    const destinationLabel = String(body.destination_label ?? "").trim();

    if (!originLabel || !destinationLabel) {
      return NextResponse.json(
        { error: "Both an origin and a destination are required" },
        { status: 400 }
      );
    }

    if (
      !isValidCoordinate(body.origin_latitude, body.origin_longitude) ||
      !isValidCoordinate(
        body.destination_latitude,
        body.destination_longitude
      )
    ) {
      return NextResponse.json(
        { error: "Origin and destination coordinates are missing or invalid" },
        { status: 400 }
      );
    }

    // The table has a CHECK rejecting origin == destination, but a constraint
    // violation surfaces as a 500. Catching it here lets the UI show a real
    // message instead of "Failed to create route".
    if (
      Number(body.origin_latitude) === Number(body.destination_latitude) &&
      Number(body.origin_longitude) === Number(body.destination_longitude)
    ) {
      return NextResponse.json(
        { error: "Origin and destination must be different places" },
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

    const seatsTotal = Number(body.seats_total);
    if (!Number.isInteger(seatsTotal) || seatsTotal < 1 || seatsTotal > 8) {
      return NextResponse.json(
        { error: "Seats must be a whole number between 1 and 8" },
        { status: 400 }
      );
    }

    const pricePerSeat = Number(body.price_per_seat);
    if (!Number.isFinite(pricePerSeat) || pricePerSeat < 0) {
      return NextResponse.json(
        { error: "Price per seat must be zero or more" },
        { status: 400 }
      );
    }

    // -----------------------------
    // 2. Confirm the caller owns the car
    // -----------------------------

    const carResult = await pool.query(
      `SELECT car_id, owner_id, status FROM cars WHERE car_id = $1`,
      [carId]
    );

    if (carResult.rowCount === 0) {
      return NextResponse.json({ error: "Car not found" }, { status: 404 });
    }

    if (Number(carResult.rows[0].owner_id) !== Number(user.user_id)) {
      // 403, not 404: the caller is authenticated and the car exists, they're
      // just not allowed to publish a ride for it. Leaking 404 here would hide
      // a genuine permission problem from them.
      return NextResponse.json(
        { error: "You can only publish routes for your own cars" },
        { status: 403 }
      );
    }

    if (["sold", "maintenance", "inactive"].includes(carResult.rows[0].status)) {
      return NextResponse.json(
        { error: "This car is currently unavailable" },
        { status: 409 }
      );
    }

    // -----------------------------
    // 3. Insert
    // -----------------------------

    const result = await pool.query<CarpoolRoute>(
      `
      INSERT INTO carpool_routes (
        car_id,
        owner_id,
        origin_label,
        origin_latitude,
        origin_longitude,
        destination_label,
        destination_latitude,
        destination_longitude,
        depart_at,
        seats_total,
        price_per_seat,
        notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        carId,
        user.user_id,
        originLabel,
        Number(body.origin_latitude),
        Number(body.origin_longitude),
        destinationLabel,
        Number(body.destination_latitude),
        Number(body.destination_longitude),
        // Written as an absolute ISO instant so the timestamp is unambiguous
        // regardless of the server's timezone.
        departAt.toISOString(),
        seatsTotal,
        pricePerSeat,
        String(body.notes ?? "").trim() || null,
      ]
    );

    return NextResponse.json(
      { message: "Carpool route created", route: result.rows[0] },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create carpool route error:", error);
    return NextResponse.json(
      { error: "Failed to create carpool route" },
      { status: 500 }
    );
  }
}
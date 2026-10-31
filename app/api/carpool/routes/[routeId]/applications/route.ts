import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import type { CarpoolApplication } from "@/lib/types";

/**
 * POST /api/carpool/routes/[routeId]/applications
 *
 * A signed-in driver applies to share a route. The applicant is taken from the
 * session — never from the request body — so nobody can apply on someone else's
 * behalf by passing someone else's id.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ routeId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { routeId: routeIdParam } = await params;
    const routeId = Number(routeIdParam);

    if (!Number.isInteger(routeId) || routeId <= 0) {
      return NextResponse.json({ error: "Invalid route id" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));

    const seats = Number(body.seats ?? 1);
    if (!Number.isInteger(seats) || seats < 1 || seats > 8) {
      return NextResponse.json(
        { error: "Seats must be a whole number between 1 and 8" },
        { status: 400 }
      );
    }

    const message = String(body.message ?? "").trim() || null;

    const routeResult = await pool.query(
      `
      SELECT route_id, owner_id, status, seats_total, seats_taken, depart_at
      FROM carpool_routes
      WHERE route_id = $1
      `,
      [routeId]
    );

    if (routeResult.rowCount === 0) {
      return NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    const route = routeResult.rows[0];

    if (route.status !== "open") {
      return NextResponse.json(
        { error: "This route is no longer accepting applications" },
        { status: 409 }
      );
    }

    // The route's host can't be a passenger in their own car.
    if (Number(route.owner_id) === Number(user.user_id)) {
      return NextResponse.json(
        { error: "You cannot apply to your own route" },
        { status: 409 }
      );
    }

    const remaining = route.seats_total - route.seats_taken;
    if (seats > remaining) {
      return NextResponse.json(
        {
          error:
            remaining > 0
              ? `Only ${remaining} seat${remaining === 1 ? "" : "s"} left on this route`
              : "This route is already full",
        },
        { status: 409 }
      );
    }

    // A driver may have exactly one application per route; re-applying updates
    // the existing row (e.g. to change seat count) rather than erroring, which
    // would leave the UI stuck on a "duplicate" message after a reload.
    const result = await pool.query<CarpoolApplication>(
      `
      INSERT INTO carpool_applications (route_id, driver_id, seats, message)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (route_id, driver_id) DO UPDATE
        SET seats = EXCLUDED.seats,
            message = EXCLUDED.message,
            status = 'pending',
            decided_at = NULL,
            created_at = NOW()
      RETURNING
        application_id,
        route_id,
        driver_id,
        seats,
        message,
        status,
        created_at,
        decided_at
      `,
      [routeId, user.user_id, seats, message]
    );

    return NextResponse.json(
      { message: "Application submitted", application: result.rows[0] },
      { status: 201 }
    );
  } catch (error) {
    console.error("Apply to carpool route error:", error);
    return NextResponse.json(
      { error: "Failed to submit application" },
      { status: 500 }
    );
  }
}
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import type { CarpoolApplication, CarpoolRoute } from "@/lib/types";

/**
 * GET /api/carpool/routes/[routeId]
 *
 * Returns one route plus its full applicant list — including each applicant's
 * name, email and phone.
 *
 * This is deliberately NOT open to every signed-in user the way the route list
 * is: contact details are personal data, so only someone who has a legitimate
 * interest in them can read them. That's the route's owner (they need to choose
 * a driver) and the car's owner. A driver who has applied can read their own
 * application back, but not the other applicants'.
 */
export async function GET(
  _request: NextRequest,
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

    const routeResult = await pool.query<CarpoolRoute>(
      `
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
      WHERE r.route_id = $1
      `,
      [routeId]
    );

    if (routeResult.rowCount === 0) {
      return NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    const route = routeResult.rows[0];
    const isOwner =
      Number(route.owner_id) === Number(user.user_id) ||
      Number(route.car_id) === Number(user.user_id); // defensive; owner_id mirrors cars.owner_id

    const isApplicant = await pool.query(
      `SELECT 1 FROM carpool_applications WHERE route_id = $1 AND driver_id = $2`,
      [routeId, user.user_id]
    );
    const hasApplied = (isApplicant.rowCount ?? 0) > 0;

    if (!isOwner && !hasApplied) {
      return NextResponse.json(
        { error: "You are not allowed to view applicants for this route" },
        { status: 403 }
      );
    }

    // A driver who has applied sees only their own row; the owner sees all.
    const applicationResult = await pool.query<CarpoolApplication>(
      `
      SELECT
        a.application_id,
        a.route_id,
        a.driver_id,
        u.full_name   AS driver_name,
        u.email       AS driver_email,
        u.phone       AS driver_phone,
        a.seats,
        a.message,
        a.status,
        a.created_at,
        a.decided_at
      FROM carpool_applications a
      JOIN users u ON u.user_id = a.driver_id
      WHERE a.route_id = $1
        ${isOwner ? "" : "AND a.driver_id = $2"}
      ORDER BY
        -- Owner view: anything awaiting a decision floats to the top,
        -- earliest first, then the rest newest-first.
        CASE a.status WHEN 'pending' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END,
        a.created_at ASC
      `,
      isOwner ? [routeId] : [routeId, user.user_id]
    );

    return NextResponse.json({
      route,
      applications: applicationResult.rows,
      // Tells the client which mode it got, so the panel can hide controls the
      // viewer isn't entitled to rather than letting a 403 surface mid-click.
      viewerRole: isOwner ? "owner" : "applicant",
    });
  } catch (error) {
    console.error("Get carpool route detail error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve route" },
      { status: 500 }
    );
  }
}
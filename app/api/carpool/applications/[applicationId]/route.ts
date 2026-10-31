import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import type { CarpoolApplication } from "@/lib/types";

/**
 * PATCH /api/carpool/applications/[applicationId]
 *
 * The owner's decision on an applicant: { status: 'accepted' | 'rejected' }.
 *
 * Accepting is the only operation here that touches other people's rows, and
 * it is the one place the "exactly one driver per route" rule is actually
 * enforced. Three layers cooperate:
 *
 *   1. SELECT ... FOR UPDATE on the route row, so two concurrent accepts
 *      serialise instead of both reading seats_taken = 0.
 *   2. A transaction, so the seat count, the winner's status and the losers'
 *      statuses all commit together — a failure halfway can't leave a seat
 *      consumed with nobody accepted.
 *   3. The partial unique index carpool_one_accepted_per_route, which is the
 *      backstop if the application-level checks are ever bypassed.
 *
 * Rejecting is deliberately simpler — one row, no side effects.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  const client = await pool.connect();

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { applicationId: applicationIdParam } = await params;
    const applicationId = Number(applicationIdParam);

    if (!Number.isInteger(applicationId) || applicationId <= 0) {
      return NextResponse.json(
        { error: "Invalid application id" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const status = body.status;

    if (status !== "accepted" && status !== "rejected") {
      return NextResponse.json(
        { error: "status must be 'accepted' or 'rejected'" },
        { status: 400 }
      );
    }

    await client.query("BEGIN");

    // Lock the application and its route together, so we read a consistent
    // snapshot and hold it until COMMIT.
    const contextResult = await client.query(
      `
      SELECT
        a.application_id,
        a.route_id,
        a.driver_id,
        a.status    AS application_status,
        r.owner_id,
        r.status    AS route_status,
        r.seats_total,
        r.seats_taken
      FROM carpool_applications a
      JOIN carpool_routes r ON r.route_id = a.route_id
      WHERE a.application_id = $1
      FOR UPDATE OF a, r
      `,
      [applicationId]
    );

    if (contextResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Application not found" },
        { status: 404 }
      );
    }

    const context = contextResult.rows[0];

    if (Number(context.owner_id) !== Number(user.user_id)) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Only the route's owner can decide applications" },
        { status: 403 }
      );
    }

    if (context.route_status !== "open") {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "This route is no longer open" },
        { status: 409 }
      );
    }

    // Already decided — treat as a no-op success rather than an error, so a
    // double-click or a retried request doesn't show the user a failure for
    // something that actually worked.
    if (context.application_status !== "pending") {
      await client.query("ROLLBACK");
      const current = await pool.query<CarpoolApplication>(
        `
        SELECT
          a.application_id, a.route_id, a.driver_id,
          u.full_name AS driver_name, u.email AS driver_email, u.phone AS driver_phone,
          a.seats, a.message, a.status, a.created_at, a.decided_at
        FROM carpool_applications a
        JOIN users u ON u.user_id = a.driver_id
        WHERE a.application_id = $1
        `,
        [applicationId]
      );
      return NextResponse.json({
        message: "This application was already decided",
        application: current.rows[0],
        alreadyDecided: true,
      });
    }

    let updated: CarpoolApplication;

    if (status === "rejected") {
      const result = await client.query<CarpoolApplication>(
        `
        UPDATE carpool_applications
        SET status = 'rejected', decided_at = NOW()
        WHERE application_id = $1
        RETURNING
          application_id, route_id, driver_id,
          seats, message, status, created_at, decided_at
        `,
        [applicationId]
      );
      updated = result.rows[0];
    } else {
      // ── Accept ───────────────────────────────────────────────────────────
      const requestedSeats = await client.query(
        `SELECT seats FROM carpool_applications WHERE application_id = $1`,
        [applicationId]
      );
      const seats = Number(requestedSeats.rows[0].seats);
      const remaining = context.seats_total - context.seats_taken;

      if (seats > remaining) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          {
            error:
              remaining > 0
                ? `Not enough seats left — ${remaining} available, applicant wants ${seats}`
                : "This route is already full",
          },
          { status: 409 }
        );
      }

      // Reject everyone else who was waiting. Doing this in the same
      // transaction as the accept is the point: the route ends up with exactly
      // one accepted applicant or none, never a half-applied state.
      await client.query(
        `
        UPDATE carpool_applications
        SET status = 'rejected', decided_at = NOW()
        WHERE route_id = $1
          AND status = 'pending'
          AND application_id <> $2
        `,
        [context.route_id, applicationId]
      );

      const result = await client.query<CarpoolApplication>(
        `
        UPDATE carpool_applications
        SET status = 'accepted', decided_at = NOW()
        WHERE application_id = $1
        RETURNING
          application_id, route_id, driver_id,
          seats, message, status, created_at, decided_at
        `,
        [applicationId]
      );
      updated = result.rows[0];

      await client.query(
        `
        UPDATE carpool_routes
        SET seats_taken = seats_taken + $2,
            status = CASE WHEN seats_taken + $2 >= seats_total THEN 'closed' ELSE status END
        WHERE route_id = $1
        `,
        [context.route_id, seats]
      );
    }

    await client.query("COMMIT");

    return NextResponse.json({ application: updated });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      // ROLLBACK can itself fail if the connection dropped. The original error
      // is the useful one, so log that and swallow this.
    });
    console.error("Decide carpool application error:", error);
    return NextResponse.json(
      { error: "Failed to update application" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
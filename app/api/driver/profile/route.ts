import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { isValidCoordinate } from "@/lib/carpool/validate";
import type { DriverProfile } from "@/lib/types";

/**
 * GET  /api/driver/profile — the signed-in driver's own service area.
 * PUT  /api/driver/profile — create or update it (the onboarding submit).
 *
 * This is the endpoint that makes a driver reachable by the hire fan-out. A
 * driver with no row here receives no notifications at all, which is deliberate:
 * onboarding is the gate, not a formality attached to an account that already
 * gets global reach.
 *
 * Drivers only. A customer or owner calling this gets 403 rather than an empty
 * object, so a role mix-up surfaces as an error instead of an onboarding form
 * that silently never saves.
 *
 * PUT is an upsert rather than POST-then-PATCH so the onboarding form can be
 * resubmitted idempotently — a driver who hits Save twice, or edits their radius
 * later, uses the same call. It cannot create a second profile for the same
 * driver because driver_id is the primary key.
 */

const RADIUS_MIN_KM = 1;
const RADIUS_MAX_KM = 500;

/**
 * Resolve the driver-only session, or write the error response and return null.
 *
 * Factored out because GET and PUT repeat the identical three checks, and a
 * duplicated gate is a gate that drifts: the day one of them forgets the role
 * check, a customer can write a service area.
 */
async function requireDriver() {
  const user = await getCurrentUser();

  if (!user) {
    return { error: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  }

  if (user.role !== "driver") {
    return {
      error: NextResponse.json(
        { error: "Only drivers can have a service area" },
        { status: 403 }
      ),
    };
  }

  return { user };
}

export async function GET() {
  try {
    const gate = await requireDriver();
    if (gate.error) return gate.error;

    const result = await pool.query<DriverProfile>(
      `
      SELECT
        driver_id, home_label, home_latitude, home_longitude,
        service_radius_km, is_available, onboarded_via,
        created_at, updated_at
      FROM driver_profiles
      WHERE driver_id = $1
      `,
      [gate.user.user_id]
    );

    // 200 with `profile: null`, not 404. "You haven't onboarded yet" is the
    // normal first state for every driver, and the dashboard needs to render an
    // onboarding form in response to it — not an error state.
    return NextResponse.json({ profile: result.rows[0] ?? null });
  } catch (error) {
    console.error("Get driver profile error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve your service area" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const gate = await requireDriver();
    if (gate.error) return gate.error;

    const body = await request.json().catch(() => ({}));

    const homeLabel = String(body.home_label ?? "").trim();
    if (!homeLabel) {
      return NextResponse.json(
        { error: "Tell us which city you drive in" },
        { status: 400 }
      );
    }

    if (
      !isValidCoordinate(body.home_latitude, body.home_longitude)
    ) {
      return NextResponse.json(
        { error: "Your home location is missing or invalid" },
        { status: 400 }
      );
      }

    // Range-checked here as well as by the table CHECK, so the UI can show which
    // field is wrong instead of a generic "failed to save".
    const radiusKm = Number(body.service_radius_km);
    if (
      !Number.isFinite(radiusKm) ||
      radiusKm < RADIUS_MIN_KM ||
      radiusKm > RADIUS_MAX_KM
    ) {
      return NextResponse.json(
        {
          error: `Your service radius must be between ${RADIUS_MIN_KM} and ${RADIUS_MAX_KM} km`,
        },
        { status: 400 }
      );
    }

    // Default to available on first save, but let an existing driver explicitly
    // go offline. `?? true` rather than `|| true` so a deliberate `false` (the
    // toggle on the dashboard) is honoured instead of being overwritten.
    const isAvailable = body.is_available ?? true;

    // onboarded_via is set to 'self_serve' only on INSERT. On conflict it is left
    // alone, so an admin-set radius isn't relabelled as self-serve the first time
    // the driver edits their own availability.
    const result = await pool.query<DriverProfile>(
      `
      INSERT INTO driver_profiles (
        driver_id, home_label, home_latitude, home_longitude,
        service_radius_km, is_available, onboarded_via
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'self_serve')
      ON CONFLICT (driver_id) DO UPDATE SET
        home_label        = EXCLUDED.home_label,
        home_latitude     = EXCLUDED.home_latitude,
        home_longitude    = EXCLUDED.home_longitude,
        service_radius_km = EXCLUDED.service_radius_km,
        is_available      = EXCLUDED.is_available,
        updated_at        = NOW()
      RETURNING
        driver_id, home_label, home_latitude, home_longitude,
        service_radius_km, is_available, onboarded_via,
        created_at, updated_at
      `,
      [
        gate.user.user_id,
        homeLabel,
        Number(body.home_latitude),
        Number(body.home_longitude),
        radiusKm,
        isAvailable,
      ]
    );

    return NextResponse.json({ profile: result.rows[0] });
  } catch (error) {
    console.error("Save driver profile error:", error);
    return NextResponse.json(
      { error: "Failed to save your service area" },
      { status: 500 }
    );
  }
}

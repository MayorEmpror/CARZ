import { NextResponse } from "next/server";
import db from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { forbidden, unauthorized } from "@/lib/IAM/api";

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { id } = await context.params;
  const carId = Number(id);

  if (!Number.isInteger(carId) || carId <= 0) {
    return NextResponse.json(
      { error: "Invalid car id" },
      { status: 400 }
    );
  }

  try {
    const body = await req.json();

    const {
      make,
      model,
      year,
      body_type,
      fuel_type,
      transmission,
      price,
      image_url,
      model_path,
    } = body;

    // Check ownership before writing. owner_id/status/rating/rating_count are
    // deliberately not read: the owner comes from the session, status is
    // workflow-controlled, and ratings are not client-editable.
    const existing = await db.query(
      "SELECT owner_id FROM cars WHERE car_id = $1",
      [carId]
    );

    if (existing.rowCount === 0) {
      return NextResponse.json(
        { error: "Car not found" },
        { status: 404 }
      );
    }

    if (existing.rows[0].owner_id !== user.user_id) {
      return forbidden();
    }

    const { rows } = await db.query(
      `UPDATE cars
      SET
        make = COALESCE($1, make),
        model = COALESCE($2, model),
        year = COALESCE($3, year),
        body_type = COALESCE($4, body_type),
        fuel_type = COALESCE($5, fuel_type),
        transmission = COALESCE($6, transmission),
        price = COALESCE($7, price),
        image_url = COALESCE($8, image_url),
        model_path = COALESCE($9, model_path)
      WHERE car_id = $10
      RETURNING *`,
      [
        make ?? null,
        model ?? null,
        year ?? null,
        body_type ?? null,
        fuel_type ?? null,
        transmission ?? null,
        price ?? null,
        image_url ?? null,
        model_path ?? null,
        carId,
      ]
    );

    return NextResponse.json(rows[0]);
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      { error: "failed to update car" },
      { status: 500 }
    );
  }
}
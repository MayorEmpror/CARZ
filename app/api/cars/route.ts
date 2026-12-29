import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { forbidden, unauthorized } from "@/lib/IAM/api";

export async function GET() {
  try {
    const result = await pool.query(
      "SELECT * FROM cars WHERE status <> 'sold' ORDER BY created_at DESC"
    );
    return NextResponse.json(result.rows);
  } catch (err) {
    return NextResponse.json(
      { error: "Database connection failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (user.role !== "owner") return forbidden();

  try {
    const body = await req.json();

    const {
      make,
      model,
      year,
      price,
      body_type,
      fuel_type,
      transmission,
      image_url,
    } = body;

    // owner_id is derived from the session and status is always 'available'.
    // Neither is read from the body, so a client cannot create a car under
    // someone else's account or mark it sold/rented on creation.
    const result = await pool.query(
      `INSERT INTO cars 
      (owner_id, make, model, year, price, body_type, fuel_type, transmission, image_url, status, rating, rating_count)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'available',4.5,0)
      RETURNING *`,
      [
        user.user_id,
        make,
        model,
        year,
        price,
        body_type,
        fuel_type,
        transmission,
        image_url,
      ]
    );

    const newCar = result.rows[0];

    return NextResponse.json({
      success: true,
      car_id: newCar.car_id,
      car: newCar,
      message: "Car added successfully"
    });

  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to create car" },
      { status: 500 }
    );
  }
}
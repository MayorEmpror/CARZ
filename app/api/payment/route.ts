import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { unauthorized } from "@/lib/IAM/api";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  try {
    // The owner is the session user; the owner_id query param is ignored.
    const result = await pool.query(
      `SELECT p.*
FROM payments p
LEFT JOIN rentals r 
    ON p.rental_id = r.rental_id
LEFT JOIN purchases pu
    ON p.purchase_id = pu.purchase_id
LEFT JOIN cars c1
    ON r.car_id = c1.car_id
LEFT JOIN cars c2
    ON pu.car_id = c2.car_id
WHERE c1.owner_id = $1 
   OR c2.owner_id = $1;`,
      [user.user_id],
    );

    return NextResponse.json(result.rows);
  } catch (err) {
    return NextResponse.json(
      { error: "Database connection failed" },
      { status: 500 },
    );
  }
}
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import { unauthorized } from "@/lib/IAM/api";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  try {
    // The owner is the session user. Any owner_id query param is ignored so
    // a client cannot read another owner's books.
    const result = await pool.query(
      "SELECT p.* FROM purchases p JOIN cars c ON p.car_id = c.car_id WHERE c.owner_id = $1;",
      [user.user_id],
    );

    return NextResponse.json(result.rows);
  } catch (err) {
    return NextResponse.json(
      { error: "Database connection failed" },
      { status: 500 }
    );
  }
}
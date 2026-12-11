import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import {
  SAFE_USER_COLUMNS,
  forbidden,
  isAdmin,
  unauthorized,
} from "@/lib/IAM/api";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const rawId = request.nextUrl.searchParams.get("owner_id");
  const targetId = rawId === null ? user.user_id : Number(rawId);

  if (!Number.isInteger(targetId) || targetId <= 0) {
    return NextResponse.json({ error: "Invalid owner_id" }, { status: 400 });
  }

  // No id (or the caller's own id) is fine. Asking for someone else's row is
  // a 403, not a silent ignore, so clients cannot probe ids by trying them.
  // Admins are the only exception; the schema has no admin role yet.
  if (targetId !== user.user_id && !isAdmin(user)) {
    return forbidden();
  }

  try {
    const result = await pool.query(
      `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE user_id = $1`,
      [targetId],
    );

    return NextResponse.json(result.rows[0] ?? null);
  } catch (err) {
    console.error("Database error:", err);
    return NextResponse.json(
      { error: "Failed to retrieve user" },
      { status: 500 },
    );
  }
}
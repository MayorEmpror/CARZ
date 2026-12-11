import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";
import {
  SAFE_USER_COLUMNS,
  isAdmin,
  unauthorized,
} from "@/lib/IAM/api";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  // Same rule as /api/customers: owners may list the owner directory they
  // manage; everyone else sees only their own owner row (normally empty).
  const canList = isAdmin(user) || user.role === "owner";

  const { rows } = await pool.query(
    canList
      ? `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE role = 'owner' ORDER BY user_id`
      : `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE user_id = $1 AND role = 'owner'`,
    canList ? [] : [user.user_id],
  );

  return NextResponse.json(rows);
}
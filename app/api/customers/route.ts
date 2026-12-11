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

  // Owners run the customer directory on their dashboard, so they may list
  // customers. Everyone else (customer/driver) sees only their own customer
  // row. The projection never includes email, phone or password_hash.
  const canList = isAdmin(user) || user.role === "owner";

  const { rows } = await pool.query(
    canList
      ? `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE role = 'customer' ORDER BY user_id`
      : `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE user_id = $1 AND role = 'customer'`,
    canList ? [] : [user.user_id],
  );

  return NextResponse.json(rows);
}


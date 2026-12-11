import { NextResponse } from "next/server";
import type { SessionUser } from "./session";

// The public shape of a user. The users table also stores email, phone and
// password_hash; none of those may leave the server. There is no avatar
// column yet, so it is explicitly NULL rather than letting a future "SELECT *"
// quietly start returning credentials.
export const SAFE_USER_COLUMNS = "user_id, full_name, role, NULL::text AS avatar";

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
}

export function forbidden(): NextResponse {
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

export function isAdmin(user: SessionUser): boolean {
  // The current schema has no admin role. The check exists so the ownership
  // rules stay correct if an admin role is added later.
  return user.role === "admin";
}
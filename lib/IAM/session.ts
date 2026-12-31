import { cookies, headers } from "next/headers";
import pool from "../db";

export interface SessionUser {
  user_id: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: string;
  created_at: Date;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extracts the session UUID from either an `Authorization: Bearer <token>`
 * header (standalone Capacitor / native mobile clients) or the `session_id`
 * httpOnly cookie (web clients).
 */
export async function getActiveSessionId(): Promise<string | null> {
  const headerStore = await headers();
  const authHeader = headerStore.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (UUID_RE.test(token)) return token;
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get("session_id")?.value?.trim();
  if (cookieToken && UUID_RE.test(cookieToken)) return cookieToken;

  return null;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const sessionId = await getActiveSessionId();
  if (!sessionId) {
    return null;
  }

  const result = await pool.query<SessionUser>(
    `
    SELECT
        users.user_id,
        users.full_name,
        users.email,
        users.phone,
        users.role,
        users.created_at
    FROM sessions
    JOIN users
      ON sessions.user_id = users.user_id
    WHERE sessions.session_id = $1
      AND sessions.expires_at > NOW()
    `,
    [sessionId],
  );

  if (result.rowCount === 0) {
    return null;
  }

  return result.rows[0];
}

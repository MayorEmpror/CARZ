import { cookies } from "next/headers";
import pool from "../db";

export interface SessionUser {
  user_id: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: string;
  created_at: Date;
}

export async function getCurrentUser(): Promise<SessionUser | null> {

    const cookieStore = await cookies();

    const sessionId = cookieStore.get(
        "session_id"
    )?.value;


    if (!sessionId) {
        return null;
    }


    const result = await pool.query(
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
        [
            sessionId
        ]
    );


    if(result.rowCount === 0){
        return null;
    }


    return result.rows[0];
}
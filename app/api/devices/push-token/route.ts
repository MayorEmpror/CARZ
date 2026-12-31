import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { getCurrentUser } from "@/lib/IAM/session";

const VALID_PLATFORMS = ["ios", "android", "web"] as const;
type Platform = (typeof VALID_PLATFORMS)[number];

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    token?: unknown;
    platform?: unknown;
    deviceLabel?: unknown;
  };

  const token = typeof body.token === "string" ? body.token.trim() : "";
  const platform = String(body.platform ?? "") as Platform;
  const deviceLabel =
    typeof body.deviceLabel === "string" ? body.deviceLabel.trim().slice(0, 120) : null;

  if (!token || token.length < 10 || token.length > 4096) {
    return NextResponse.json({ error: "Invalid push token" }, { status: 400 });
  }

  if (!VALID_PLATFORMS.includes(platform)) {
    return NextResponse.json(
      { error: "Platform must be ios, android, or web" },
      { status: 400 },
    );
  }

  await pool.query(
    `INSERT INTO device_push_tokens (user_id, platform, token, device_label, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (token) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           platform = EXCLUDED.platform,
           device_label = COALESCE(EXCLUDED.device_label, device_push_tokens.device_label),
           updated_at = NOW()`,
    [user.user_id, platform, token, deviceLabel],
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) {
    return NextResponse.json({ error: "Token is required" }, { status: 400 });
  }

  await pool.query(
    `DELETE FROM device_push_tokens WHERE user_id = $1 AND token = $2`,
    [user.user_id, token],
  );

  return NextResponse.json({ ok: true });
}

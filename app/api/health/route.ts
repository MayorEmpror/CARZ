import { NextResponse } from "next/server";

/**
 * Lightweight health check for web and mobile clients to verify connectivity.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: "autolink-api",
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    },
  );
}

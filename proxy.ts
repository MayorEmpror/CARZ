import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ALLOWED_HEADERS = "Content-Type, Authorization, X-Requested-With";
const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";

function resolveCorsOrigin(origin: string | null): string {
  if (!origin) return "*";
  // Allow standalone Capacitor mobile WebViews (Android https://localhost, iOS capacitor://localhost),
  // local dev origins, and GitHub Codespaces preview origins.
  if (
    origin === "https://localhost" ||
    origin === "http://localhost" ||
    origin === "capacitor://localhost" ||
    origin === "ionic://localhost" ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin.startsWith("http://192.168.") ||
    origin.startsWith("http://10.") ||
    origin.endsWith(".app.github.dev") ||
    origin.endsWith(".githubpreview.dev")
  ) {
    return origin;
  }

  const configured = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  if (configured.includes("*") || configured.includes(origin)) {
    return origin;
  }

  return "*";
}

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  const allowOrigin = resolveCorsOrigin(origin);

  if (request.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Credentials": allowOrigin === "*" ? "false" : "true",
        "Access-Control-Allow-Methods": ALLOWED_METHODS,
        "Access-Control-Allow-Headers": ALLOWED_HEADERS,
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      },
    });
  }

  const response = NextResponse.next();
  response.headers.set("Access-Control-Allow-Origin", allowOrigin);
  response.headers.set(
    "Access-Control-Allow-Credentials",
    allowOrigin === "*" ? "false" : "true",
  );
  response.headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
  response.headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
  response.headers.set("Vary", "Origin");
  return response;
}

export const config = {
  matcher: "/api/:path*",
};

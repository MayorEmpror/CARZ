/**
 * Shared origin helpers for local dev, LAN/mobile testing, and GitHub Codespaces.
 * Keeps hardcoded `localhost` out of app/lib/server modules.
 */

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function getCodespaceUrl(port: number | string): string | null {
  const name = process.env.CODESPACE_NAME;
  const domain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  if (!name || !domain) return null;
  return `https://${name}-${port}.${domain}`;
}

/** Server- or client-safe base URL for the Next.js app. */
export function getAppUrl(): string {
  if (typeof window !== "undefined") return window.location.origin;

  const explicit =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.HOST;

  if (explicit) {
    if (explicit.startsWith("http://") || explicit.startsWith("https://")) {
      return stripTrailingSlash(explicit);
    }
    const protocol = process.env.NODE_ENV === "development" ? "http" : "https";
    const hasPort = /:\d+$/.test(explicit);
    const withPort = hasPort ? explicit : `${explicit}:${process.env.PORT ?? 3000}`;
    return `${protocol}://${withPort}`;
  }

  const cs = getCodespaceUrl(process.env.PORT ?? 3000);
  if (cs) return cs;

  return `http://127.0.0.1:${process.env.PORT ?? 3000}`;
}

/** Client-safe Socket.IO server URL (supports Codespaces port-forwarded URLs & LAN IPs). */
export function getSocketUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (explicit) return stripTrailingSlash(explicit);

  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    // GitHub Codespaces: https://<name>-3000.<domain> -> https://<name>-3001.<domain>
    if (hostname.includes(".app.github.dev") || hostname.includes(".githubpreview.dev")) {
      const socketHost = hostname.replace(/-3000\./, "-3001.");
      return `${protocol}//${socketHost}`;
    }
    return `${protocol}//${hostname}:${process.env.NEXT_PUBLIC_SOCKET_PORT ?? 3001}`;
  }

  const cs = getCodespaceUrl(process.env.SOCKET_PORT ?? 3001);
  if (cs) return cs;

  return `http://127.0.0.1:${process.env.SOCKET_PORT ?? 3001}`;
}

/** Options for server-to-API calls that must carry the session cookie. */
export type ApiFetchOptions = {
  /** Absolute origin for server-side calls (normally the request host). */
  baseUrl?: string;
  /** Raw cookie header, forwarded so the API route can authenticate. */
  cookie?: string;
};

/** Builds an API URL, falling back to the configured HOST for client calls. */
export function apiUrl(
  options: ApiFetchOptions | undefined,
  path: string
): string {
  return `${options?.baseUrl ?? process.env.HOST ?? ""}${path}`;
}

/** Returns the cookie header when a server call needs to authenticate. */
export function apiHeaders(
  options: ApiFetchOptions | undefined
): HeadersInit | undefined {
  return options?.cookie ? { cookie: options.cookie } : undefined;
}
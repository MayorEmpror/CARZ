'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * Sign the current user out.
 *
 * Calls POST /api/auth/logout, which DELETEs the sessions row server-side and
 * expires the cookie — then redirects and refreshes so the server components
 * re-read the (now absent) session.
 *
 * The refresh() is load-bearing, not decorative: without it Next.js can serve
 * the current page from its client-side router cache, and the driver would land
 * on /login with the dashboard still rendered behind it until a hard reload.
 *
 * Note the showroom's logout (app/showroom/Components/ShowroomShell.tsx) only
 * does router.push("/login") and never calls this endpoint, which leaves the
 * session row alive in the database — anyone with that cookie could keep using
 * it. The admin and dashboard layouts call the API properly; this follows them.
 *
 * Returns whether the logout succeeded so callers can surface a failure instead
 * of silently leaving the user where they were.
 */
export function useLogout() {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout(): Promise<boolean> {
    setLoggingOut(true);

    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      const result = await response.json().catch(() => null);

      if (!result?.success) {
        // Don't navigate on failure: the session may still be live, and
        // redirecting to /login would look like success while leaving a valid
        // cookie behind.
        setLoggingOut(false);
        return false;
      }

      router.push("/login");
      router.refresh();
      return true;
    } catch {
      setLoggingOut(false);
      return false;
    }
  }

  return { logout, loggingOut };
}

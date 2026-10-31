import { redirect } from "next/navigation";
import { requireUser } from "@/lib/IAM/validators";
import DriverHome from "./DriverHome";

/**
 * Server component for /driver — the driver's entry point.
 *
 * Its whole job is the two things a client component can't do: resolve the
 * session (requireUser) and check the role. The role check is done HERE, at the
 * page boundary, rather than inside the dashboard component — so a signed-in
 * customer or owner who guesses the URL gets redirected instead of mounting a
 * dashboard that would immediately 403 on every fetch inside it. The API
 * handlers repeat the check independently; this is the first of two gates, not
 * the only one.
 *
 * Only the user's id and display name are handed down. Nothing that authorises
 * anything: DriverHome fetches the driver's own profile and inbox from the API,
 * each of which scopes every query to the session user on the server.
 *
 * Which screen renders is decided in DriverHome, not here: a driver with no
 * service area yet gets the onboarding form, because that is the gate that makes
 * them reachable by the hire fan-out at all.
 */
export default async function DriverPage() {
  const user = await requireUser();

  if (user.role !== "driver") {
    // Owners land on their own dashboard; everyone else on sign-in. /dashboard is
    // owner-only (it redirects non-owners to /login), so sending a customer here
    // would bounce them straight back out.
    redirect(user.role === "owner" ? "/dashboard" : "/login");
  }

  return (
    <DriverHome
      driverId={String(user.user_id)}
      driverName={user.full_name}
      // Only for display in the sidebar's user block. Nothing authorises on it —
      // every API call re-resolves the session server-side.
      driverEmail={user.email}
    />
  );
}

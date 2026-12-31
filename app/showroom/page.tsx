import { redirect } from "next/navigation";
import Topnav from "./Components/Topnav";
import Cardisplay from "./Components/Cardisplay";
import HireDriverPage from "./Components/HireDriverPage";

import ShowroomShell from "./Components/ShowroomShell";
import { getCurrentUser } from "@/lib/IAM/session";
import { requireUser } from "@/lib/IAM/validators";
import pool from "@/lib/db";

// Must include every tab ShowroomShell renders in its sidebar, or the cast below
// lies about what can arrive. "hire" was missing here while the sidebar already
// advertised it, which is why clicking "Hire Driver" produced an empty page:
// the URL resolved, the shell rendered, and this page had no branch for the tab
// so it rendered nothing at all.
type Tab = "cars" | "chat" | "settings" | "hire" | "purchase";

export default async function ShowroomPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}) {
  const sp = await searchParams;
  const activeTab: Tab = (sp.tab as Tab) ?? "cars";
  const user = await getCurrentUser();

  // Keep customer-only showroom tabs scoped to customers/guests.
  if (user && (activeTab === "hire" || activeTab === "purchase")) {
    if (user.role === "driver") redirect("/driver");
    if (user.role === "owner") redirect("/dashboard");
  }

  // The hire flow is authenticated: it publishes orders on the signed-in user's
  // behalf and lists their requests. requireUser() (not getCurrentUser()) so an
  // anonymous visitor is sent to sign-in rather than being shown a form that
  // would 401 on submit. Called only on this tab — the other tabs render for
  // signed-out visitors, and requireUser() redirects rather than returning null,
  // so calling it unconditionally would break the public car listings.
  let hireViewerId: string | null = null;
  let selectedCar: {
    car_id: number;
    make: string;
    model: string;
    price: number;
    image_url: string | null;
  } | null = null;
  if (activeTab === "hire") {
    const sessionUser = await requireUser();
    hireViewerId = String(sessionUser.user_id);

    const rawCarId = Number(sp.carId);
    if (Number.isInteger(rawCarId) && rawCarId > 0) {
      const { rows } = await pool.query(
        `SELECT car_id, make, model, price, image_url FROM cars WHERE car_id = $1`,
        [rawCarId]
      );
      if (rows[0]) {
        selectedCar = {
          car_id: rows[0].car_id,
          make: rows[0].make,
          model: rows[0].model,
          price: Number(rows[0].price),
          image_url: rows[0].image_url ?? null,
        };
      }
    }
  }

  return (
    <ShowroomShell activeTab={activeTab} user={user}>
      {/* Hire gets the full column height: its map and panel are sized against
          the viewport, whereas Topnav is a plain header above the car list. */}
      {activeTab === "hire" && hireViewerId != null ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <HireDriverPage viewerId={hireViewerId} selectedCar={selectedCar} />
        </div>
      ) : (
        <>
          <Topnav />
          {(activeTab === "cars" || activeTab == "purchase") ? (
            <Cardisplay
              searchParams={searchParams}
              purchaseMode={activeTab == "purchase"}
              canRent={user?.role !== "driver" && user?.role !== "owner"}
            />
          ) : ""}
        </>
      )}
    </ShowroomShell>
  );
}
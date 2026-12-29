import Link from "next/link";
import { ArrowRight, Car, Navigation } from "lucide-react";
import pool from "@/lib/db";
import { requireUser } from "@/lib/IAM/validators";

interface TripListRow {
  order_id: number;
  status: string;
  pickup_label: string;
  dropoff_label: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  depart_at: Date | string;
  customer_id: number;
  assigned_driver_id: number | null;
  driver_name: string | null;
  customer_name: string;
}

const STATUS_BADGES: Record<string, string> = {
  assigned: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  completed: "bg-neutral-500/15 text-neutral-300 border-neutral-500/30",
  cancelled: "bg-red-500/15 text-red-400 border-red-500/30",
};

export default async function TripsPage() {
  const user = await requireUser();

  const { rows } = await pool.query<TripListRow>(
    `SELECT
       o.order_id,
       o.status,
       o.pickup_label,
       o.dropoff_label,
       o.distance_km,
       o.duration_min,
       o.total_fare,
       o.depart_at,
       o.customer_id,
       o.assigned_driver_id,
       d.full_name AS driver_name,
       c.full_name AS customer_name
     FROM hire_orders o
     JOIN users c ON c.user_id = o.customer_id
     LEFT JOIN users d ON d.user_id = o.assigned_driver_id
     WHERE o.customer_id = $1 OR o.assigned_driver_id = $1
     ORDER BY
       CASE o.status WHEN 'assigned' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
       o.created_at DESC
     LIMIT 50`,
    [user.user_id],
  );

  return (
    <main className="min-h-screen bg-[#09090b] text-white">
      <div className="mx-auto max-w-4xl px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">My Trips</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Track active driver-hire rides or jump back into past trips.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/showroom"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10"
            >
              <Car size={14} />
              Showroom
            </Link>
            <Link
              href="/driver"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10"
            >
              <Navigation size={14} />
              Driver Hub
            </Link>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="mt-12 rounded-2xl border border-white/10 bg-white/[0.02] p-10 text-center">
            <p className="text-sm text-neutral-400">
              You don&apos;t have any trips yet.
            </p>
            <Link
              href="/showroom"
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
            >
              Browse showroom
              <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {rows.map((trip) => {
              const isDriver =
                trip.assigned_driver_id != null &&
                Number(trip.assigned_driver_id) === Number(user.user_id);
              const badgeClass =
                STATUS_BADGES[trip.status] ??
                "bg-neutral-500/15 text-neutral-300 border-neutral-500/30";

              return (
                <Link
                  key={trip.order_id}
                  href={`/trips/${trip.order_id}`}
                  className="block rounded-2xl border border-white/10 bg-white/[0.02] p-5 transition-colors hover:border-white/25 hover:bg-white/[0.04]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold">
                          Trip #{trip.order_id}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${badgeClass}`}
                        >
                          {trip.status}
                        </span>
                        <span className="text-[11px] text-neutral-500">
                          {isDriver ? "You are driving" : "Passenger"}
                        </span>
                      </div>

                      <div className="mt-3 space-y-1 text-xs text-neutral-300">
                        <div className="flex items-center gap-2 truncate">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                          <span className="truncate">{trip.pickup_label}</span>
                        </div>
                        <div className="flex items-center gap-2 truncate">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
                          <span className="truncate">{trip.dropoff_label}</span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="text-base font-semibold">
                        €{Number(trip.total_fare).toFixed(2)}
                      </p>
                      <p className="text-xs text-neutral-400">
                        {Number(trip.distance_km).toFixed(1)} km · {trip.duration_min} min
                      </p>
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                        {trip.status === "assigned" ? "Track live" : "View trip"}
                        <ArrowRight size={13} />
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

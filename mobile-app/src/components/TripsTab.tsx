import { useEffect, useState } from "react";
import { ArrowRight, Car, Navigation, RefreshCw, Star } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatCurrency } from "../lib/format";
import { hapticLight } from "../lib/native";
import type { RentalSummary, TripSummary } from "../types";

interface TripsTabProps {
  serverUrl: string;
  sessionId: string;
  userRole?: string;
  refreshTick: number;
  onOpenTrip: (orderId: number) => void;
  onGoHire: () => void;
  onGoFleet: () => void;
}

const BADGES: Record<string, string> = {
  en_route: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  arrived: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  assigned: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  requested: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  paid: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  completed: "bg-neutral-500/15 text-neutral-300 border-neutral-500/30",
  cancelled: "bg-red-500/15 text-red-400 border-red-500/30",
};

export default function TripsTab({
  serverUrl,
  sessionId,
  userRole = "customer",
  refreshTick,
  onOpenTrip,
  onGoHire,
  onGoFleet,
}: TripsTabProps) {
  const isDriver = userRole === "driver";
  const [sub, setSub] = useState<"trips" | "rentals">("trips");
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [rentals, setRentals] = useState<RentalSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [tripsRes, rentalsRes] = await Promise.all([
        apiRequest<{ trips: TripSummary[] }>(serverUrl, "/api/trips", { token: sessionId }),
        apiRequest<{ rentals: RentalSummary[] }>(serverUrl, "/api/rentals/mine", {
          token: sessionId,
        }),
      ]);
      setTrips(tripsRes.trips ?? []);
      setRentals(rentalsRes.rentals ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load trips.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [serverUrl, sessionId, refreshTick]);

  return (
    <div className="flex h-full flex-col bg-[#09090b]">
      <div
        className="border-b border-white/10 px-4 pb-3"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Trips &amp; Rentals</h1>
            <p className="text-xs text-neutral-400">Live rides and car bookings</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void hapticLight();
              void loadAll();
            }}
            className="rounded-full border border-white/10 bg-neutral-900 p-2 text-neutral-300"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>

        {!isDriver && (
          <div className="mt-3 grid grid-cols-2 rounded-xl bg-neutral-900 p-1">
            <button
              type="button"
              onClick={() => setSub("trips")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                sub === "trips" ? "bg-white text-black" : "text-neutral-400"
              }`}
            >
              <Navigation size={13} />
              Trips ({trips.length})
            </button>
            <button
              type="button"
              onClick={() => setSub("rentals")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                sub === "rentals" ? "bg-white text-black" : "text-neutral-400"
              }`}
            >
              <Car size={13} />
              Rentals ({rentals.length})
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-24 pt-4">
        {error && (
          <p className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </p>
        )}

        {isDriver || sub === "trips" ? (
          trips.length === 0 && !loading ? (
            <div className="rounded-2xl border border-white/10 bg-neutral-900/50 p-8 text-center">
              <p className="text-sm text-neutral-400">No trips yet.</p>
              {!isDriver && (
                <button
                  type="button"
                  onClick={onGoHire}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-5 py-2 text-xs font-bold text-black"
                >
                  Hire a driver
                  <ArrowRight size={13} />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {trips.map((t) => (
                <button
                  key={t.orderId}
                  type="button"
                  onClick={() => {
                    void hapticLight();
                    onOpenTrip(t.orderId);
                  }}
                  className="block w-full rounded-2xl border border-white/10 bg-neutral-900/70 p-4 text-left active:scale-[0.99] transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white">Trip #{t.orderId}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                            BADGES[t.phase] ?? BADGES.requested
                          }`}
                        >
                          {t.phase.replace("_", " ")}
                        </span>
                        <span className="text-[10px] text-neutral-500">
                          {t.role === "driver" ? "Driver" : "Passenger"}
                        </span>
                        {t.ratingStars != null && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-300">
                            <Star size={10} className="fill-amber-400 text-amber-400" />
                            {t.ratingStars}
                          </span>
                        )}
                      </div>
                      {t.car && (
                        <p className="mt-1 text-xs text-neutral-400">
                          {t.car.make} {t.car.model}
                        </p>
                      )}
                    </div>
                    <p className="shrink-0 text-sm font-bold text-white">
                      {formatCurrency(t.totalFare, "€", 2)}
                    </p>
                  </div>

                  <div className="mt-2.5 space-y-1 text-xs text-neutral-300">
                    <div className="flex items-center gap-2 truncate">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                      <span className="truncate">{t.pickupLabel}</span>
                    </div>
                    <div className="flex items-center gap-2 truncate">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
                      <span className="truncate">{t.dropoffLabel}</span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px]">
                    <span className="text-neutral-500">
                      {t.distanceKm.toFixed(1)} km · {t.durationMin} min
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                      {t.phase === "assigned" || t.phase === "en_route" || t.phase === "arrived"
                        ? "Track live"
                        : "Open details"}
                      <ArrowRight size={12} />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : rentals.length === 0 && !loading ? (
          <div className="rounded-2xl border border-white/10 bg-neutral-900/50 p-8 text-center">
            <p className="text-sm text-neutral-400">No car rentals yet.</p>
            <button
              type="button"
              onClick={onGoFleet}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-bold text-black"
            >
              Browse fleet
              <ArrowRight size={13} />
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {rentals.map((r) => (
              <div
                key={r.rentalId}
                className="flex items-center gap-3 rounded-2xl border border-white/10 bg-neutral-900/70 p-3.5"
              >
                {r.imageUrl && (
                  <img
                    src={r.imageUrl}
                    alt={r.model}
                    className="h-16 w-20 shrink-0 rounded-xl object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-bold text-white">
                      {r.make} {r.model}
                    </p>
                    <span className="shrink-0 text-xs font-semibold text-white">
                      {formatCurrency(r.totalAmount, "€")}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-neutral-400">
                    {new Date(r.startTime).toLocaleDateString()} →{" "}
                    {new Date(r.endTime).toLocaleDateString()}
                  </p>
                  <span
                    className={`mt-1.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                      BADGES[r.status] ?? BADGES.pending
                    }`}
                  >
                    {r.status.replace("_", " ")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

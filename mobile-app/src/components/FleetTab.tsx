import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Fuel, Search, Settings2, Star, X } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatCompactPrice, formatCurrency, formatWholeNumber, getDailyRate } from "../lib/format";
import { hapticLight } from "../lib/native";
import SkeletonImage from "./SkeletonImage";
import type { Car } from "../types";

interface FleetTabProps {
  serverUrl: string;
  sessionId: string;
  canHire?: boolean;
  onHireCar: (car: Car) => void;
  onRentalCreated: () => void;
}

const FUEL_FILTERS = ["All", "Petrol", "Hybrid", "Electric"];

export default function FleetTab({
  serverUrl,
  sessionId,
  canHire = true,
  onHireCar,
  onRentalCreated,
}: FleetTabProps) {
  const [cars, setCars] = useState<Car[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [fuel, setFuel] = useState("All");
  const [selected, setSelected] = useState<Car | null>(null);

  const [rentalBusy, setRentalBusy] = useState(false);
  const [rentalMsg, setRentalMsg] = useState<string | null>(null);
  const [rentalErr, setRentalErr] = useState<string | null>(null);
  const [pickupLoc, setPickupLoc] = useState("Karachi Airport");
  const [dropoffLoc, setDropoffLoc] = useState("Clifton Block 4");
  const [days, setDays] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<Car[]>(serverUrl, "/api/cars", { token: sessionId })
      .then((rows) => {
        if (active) {
          setCars(Array.isArray(rows) ? rows : []);
          setError(null);
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [serverUrl, sessionId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cars.filter((car) => {
      if (fuel !== "All" && (car.fuel_type ?? "").toLowerCase() !== fuel.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return `${car.make} ${car.model} ${car.body_type ?? ""}`.toLowerCase().includes(q);
    });
  }, [cars, query, fuel]);

  async function handleQuickRental(car: Car) {
    setRentalBusy(true);
    setRentalErr(null);
    setRentalMsg(null);
    try {
      const start = new Date(Date.now() + 60 * 60 * 1000);
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      await apiRequest(serverUrl, "/api/rentals", {
        method: "POST",
        token: sessionId,
        body: {
          car_id: car.car_id,
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          pickup_location: pickupLoc,
          pickup_latitude: 24.9065,
          pickup_longitude: 67.1608,
          dropoff_location: dropoffLoc,
          dropoff_latitude: 24.8138,
          dropoff_longitude: 67.0299,
          distance_km: 18.5,
          estimated_duration: 32,
        },
      });
      setRentalMsg(`Rental created for ${car.make} ${car.model}! Check Trips & Rentals.`);
      onRentalCreated();
    } catch (err) {
      setRentalErr(err instanceof Error ? err.message : "Could not create rental.");
    } finally {
      setRentalBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#09090b]">
      {/* Header */}
      <div
        className="border-b border-white/10 bg-[#09090b]/95 px-4 pb-3 backdrop-blur"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Fleet</h1>
            <p className="text-xs text-neutral-400">
              {loading ? "Loading cars…" : `${filtered.length} available vehicles`}
            </p>
          </div>
        </div>

        <div className="relative mt-3">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Porsche, Ferrari, SUV…"
            className="w-full rounded-xl border border-white/10 bg-neutral-900 py-2.5 pl-10 pr-3.5 text-sm text-white outline-none focus:border-emerald-500"
          />
        </div>

        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto">
          {FUEL_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                void hapticLight();
                setFuel(f);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                fuel === f
                  ? "border-white bg-white text-black"
                  : "border-white/10 bg-neutral-900 text-neutral-300"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto px-4 pb-24 pt-4">
        {error && (
          <p className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </p>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-56 animate-pulse rounded-2xl bg-neutral-900" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-neutral-500">No cars match your filter.</p>
        ) : (
          <div className="space-y-3.5">
            {filtered.map((car) => {
              const daily = formatWholeNumber(getDailyRate(car.price));
              const totalCompact = formatCompactPrice(car.price, "€");

              return (
                <div
                  key={car.car_id}
                  onClick={() => {
                    void hapticLight();
                    setRentalMsg(null);
                    setRentalErr(null);
                    setSelected(car);
                  }}
                  className="relative h-60 overflow-hidden rounded-2xl border border-white/10 bg-neutral-900 active:scale-[0.99] transition"
                >
                  <SkeletonImage
                    src={car.image_url}
                    alt={`${car.make} ${car.model}`}
                    containerClassName="absolute inset-0 h-full w-full"
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/60" />

                  <div className="absolute inset-0 flex flex-col justify-between p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-lg font-bold text-white">
                          {car.make} {car.model}
                        </h3>
                        <p className="text-xs text-neutral-300">
                          {car.year} · {car.body_type ?? "Coupe"}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
                        <Star size={11} className="fill-amber-400 text-amber-400" />
                        {car.rating}
                      </span>
                    </div>

                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-xl font-bold text-white">
                          {daily} <span className="text-xs font-normal text-neutral-300">€/day</span>
                        </p>
                        <p className="text-[11px] text-neutral-400">{totalCompact} total</p>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-neutral-200">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 backdrop-blur">
                          <Fuel size={11} />
                          {car.fuel_type ?? "Petrol"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 backdrop-blur">
                          <Settings2 size={11} />
                          {car.transmission ?? "Auto"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Detail Bottom Sheet */}
      {selected && (
        <div className="fixed inset-0 z-[1500] flex items-end bg-black/75 backdrop-blur-sm">
          <div
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-3xl border-t border-white/15 bg-[#101014] p-5"
            style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">
                  {selected.make} {selected.model}
                </h2>
                <p className="text-xs text-neutral-400">
                  {selected.year} · {selected.body_type} · {selected.fuel_type} ·{" "}
                  {selected.transmission}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-full bg-white/10 p-2 text-neutral-300"
              >
                <X size={16} />
              </button>
            </div>

            <SkeletonImage
              src={selected.image_url}
              alt={selected.model}
              containerClassName="mt-4 h-44 w-full rounded-2xl border border-white/10"
              className="h-44 w-full object-cover"
            />

            <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/10 bg-black/50 px-4 py-3">
              <div>
                <p className="text-[11px] text-neutral-400">Rental rate</p>
                <p className="text-lg font-bold text-white">
                  {formatWholeNumber(getDailyRate(selected.price))} €/day
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-neutral-400">Purchase value</p>
                <p className="text-sm font-semibold text-neutral-200">
                  {formatCurrency(selected.price, "€")}
                </p>
              </div>
            </div>

            {canHire && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const car = selected;
                    setSelected(null);
                    onHireCar(car);
                  }}
                  className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 py-3.5 text-sm font-bold text-black hover:bg-emerald-400"
                >
                  Rent with Driver &amp; Live Tracking
                  <ArrowUpRight size={16} />
                </button>

                {/* Self-drive rental booking */}
                <div className="mt-4 space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-xs font-semibold text-white">Quick self-drive reservation</p>
                  <input
                    value={pickupLoc}
                    onChange={(e) => setPickupLoc(e.target.value)}
                    placeholder="Pickup location"
                    className="w-full rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs text-white"
                  />
                  <input
                    value={dropoffLoc}
                    onChange={(e) => setDropoffLoc(e.target.value)}
                    placeholder="Drop-off location"
                    className="w-full rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs text-white"
                  />
                  <div className="flex items-center justify-between text-xs text-neutral-300">
                    <span>Duration (days)</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDays((d) => Math.max(1, d - 1))}
                        className="h-7 w-7 rounded-lg bg-white/10"
                      >
                        -
                      </button>
                      <span className="w-5 text-center font-semibold">{days}</span>
                      <button
                        type="button"
                        onClick={() => setDays((d) => Math.min(30, d + 1))}
                        className="h-7 w-7 rounded-lg bg-white/10"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  {rentalErr && <p className="text-xs text-red-400">{rentalErr}</p>}
                  {rentalMsg && <p className="text-xs text-emerald-400">{rentalMsg}</p>}
                  <button
                    type="button"
                    disabled={rentalBusy}
                    onClick={() => void handleQuickRental(selected)}
                    className="w-full rounded-xl border border-white/15 bg-white/10 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {rentalBusy ? "Booking…" : "Reserve self-drive rental"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

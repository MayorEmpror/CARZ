import { useEffect, useMemo, useState } from "react";
import { Check, MapPin, Navigation, Search, X } from "lucide-react";
import { apiRequest, calculateFare, fetchRoadRoute, haversineKm } from "../lib/api";
import { formatCurrency, formatWholeNumber, getDailyRate } from "../lib/format";
import { hapticLight, hapticSuccess } from "../lib/native";
import LeafletMap from "./LeafletMap";
import SkeletonImage from "./SkeletonImage";
import type { Car, HireOffer, HireOrder, LatLng } from "../types";

interface HireTabProps {
  serverUrl: string;
  sessionId: string;
  selectedCar: Car | null;
  onClearCar: () => void;
  onOpenTrip: (orderId: number) => void;
}

interface Place {
  label: string;
  latitude: number;
  longitude: number;
}

export default function HireTab({
  serverUrl,
  sessionId,
  selectedCar,
  onClearCar,
  onOpenTrip,
}: HireTabProps) {
  const [pickup, setPickup] = useState<(LatLng & { label: string }) | null>(null);
  const [dropoff, setDropoff] = useState<(LatLng & { label: string }) | null>(null);
  const [pickMode, setPickMode] = useState<"pickup" | "dropoff">("pickup");

  const [searchText, setSearchText] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);

  const [departAt, setDepartAt] = useState(() => {
    const d = new Date(Date.now() + 30 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [notes, setNotes] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [orders, setOrders] = useState<HireOrder[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);
  const [offers, setOffers] = useState<HireOffer[]>([]);
  const [assigning, setAssigning] = useState<number | null>(null);

  async function loadOrders() {
    try {
      const res = await apiRequest<{ orders: HireOrder[] }>(serverUrl, "/api/hire/orders", {
        token: sessionId,
      });
      setOrders(res.orders ?? []);
    } catch {
      // Ignore transient errors.
    }
  }

  async function loadOffers(orderId: number) {
    try {
      const res = await apiRequest<{ order: HireOrder; offers: HireOffer[] }>(
        serverUrl,
        `/api/hire/orders/${orderId}`,
        { token: sessionId },
      );
      setOffers(res.offers ?? []);
    } catch {
      setOffers([]);
    }
  }

  useEffect(() => {
    void loadOrders();
  }, [serverUrl, sessionId]);

  useEffect(() => {
    if (activeOrderId != null) void loadOffers(activeOrderId);
  }, [activeOrderId]);

  const [roadPreview, setRoadPreview] = useState<{
    points: LatLng[];
    distanceKm: number | null;
    durationMin: number | null;
  } | null>(null);

  useEffect(() => {
    if (!pickup || !dropoff) {
      setRoadPreview(null);
      return;
    }
    const controller = new AbortController();
    fetchRoadRoute(pickup, dropoff, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setRoadPreview({
            points: res.points,
            distanceKm: res.distanceKm,
            durationMin: res.durationMin,
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  const distanceKm = useMemo(() => {
    if (roadPreview?.distanceKm != null) return roadPreview.distanceKm;
    if (!pickup || !dropoff) return null;
    const km = haversineKm(pickup, dropoff) * 1.25; // fallback estimate if OSRM unreachable
    return Math.max(0.5, Math.round(km * 10) / 10);
  }, [roadPreview?.distanceKm, pickup, dropoff]);

  const durationMin =
    roadPreview?.durationMin ??
    (distanceKm ? Math.max(5, Math.round((distanceKm / 35) * 60)) : null);
  const fare = distanceKm ? calculateFare(distanceKm) : null;

  async function handleGeocode() {
    if (searchText.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await apiRequest<{ places: Place[] }>(
        serverUrl,
        `/api/driver/geocode?q=${encodeURIComponent(searchText.trim())}`,
        { token: sessionId },
      );
      setResults(res.places ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Place not found.");
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  function applyPoint(latlng: LatLng, label: string) {
    void hapticLight();
    if (pickMode === "pickup") {
      setPickup({ ...latlng, label });
      setPickMode("dropoff");
    } else {
      setDropoff({ ...latlng, label });
    }
    setResults([]);
    setSearchText("");
  }

  async function handlePublish() {
    if (!pickup || !dropoff || !distanceKm || !durationMin) {
      setError("Pick both a pickup and drop-off point (search or tap the map).");
      return;
    }
    setPublishing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ order: HireOrder; notifiedDrivers: number }>(
        serverUrl,
        "/api/hire/orders",
        {
          method: "POST",
          token: sessionId,
          body: {
            pickup_label: pickup.label,
            pickup_latitude: pickup.lat,
            pickup_longitude: pickup.lng,
            dropoff_label: dropoff.label,
            dropoff_latitude: dropoff.lat,
            dropoff_longitude: dropoff.lng,
            depart_at: departAt,
            distance_km: distanceKm,
            duration_min: durationMin,
            notes,
            car_id: selectedCar?.car_id ?? null,
          },
        },
      );
      await hapticSuccess();
      setMessage(
        `Request #${res.order.order_id} published (${res.notifiedDrivers} driver(s) notified).`,
      );
      setActiveOrderId(res.order.order_id);
      await loadOrders();
      await loadOffers(res.order.order_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish request.");
    } finally {
      setPublishing(false);
    }
  }

  async function handleAssign(orderId: number, driverId: number) {
    setAssigning(driverId);
    setError(null);
    try {
      await apiRequest(serverUrl, `/api/hire/orders/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { driver_id: driverId },
      });
      await hapticSuccess();
      onOpenTrip(orderId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign driver.");
    } finally {
      setAssigning(null);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#09090b] pb-24">
      {/* Interactive Map */}
      <div className="relative h-64 shrink-0 border-b border-white/10">
        <LeafletMap
          pickup={pickup}
          dropoff={dropoff}
          routePoints={roadPreview?.points}
          onMapClick={(ll) =>
            applyPoint(ll, `${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}`)
          }
        />
        <div
          className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex justify-between"
          style={{ marginTop: "env(safe-area-inset-top)" }}
        >
          <div className="pointer-events-auto flex rounded-full border border-white/15 bg-black/80 p-0.5 text-[11px] backdrop-blur">
            <button
              type="button"
              onClick={() => setPickMode("pickup")}
              className={`rounded-full px-3 py-1 font-medium ${
                pickMode === "pickup" ? "bg-emerald-500 text-black" : "text-neutral-300"
              }`}
            >
              Set pickup
            </button>
            <button
              type="button"
              onClick={() => setPickMode("dropoff")}
              className={`rounded-full px-3 py-1 font-medium ${
                pickMode === "dropoff" ? "bg-red-400 text-black" : "text-neutral-300"
              }`}
            >
              Set drop-off
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4">
        {selectedCar && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div className="flex min-w-0 items-center gap-3">
              {selectedCar.image_url && (
                <SkeletonImage
                  src={selectedCar.image_url}
                  alt={selectedCar.model}
                  containerClassName="h-11 w-16 shrink-0 rounded-lg"
                  className="h-11 w-16 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {selectedCar.make} {selectedCar.model}
                </p>
                <p className="text-[11px] text-emerald-300">
                  {formatWholeNumber(getDailyRate(selectedCar.price))} €/day attached
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearCar}
              className="rounded-lg bg-white/10 p-1.5 text-neutral-200"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Search bar */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void handleGeocode()}
              placeholder={`Search ${pickMode} place or tap map…`}
              className="w-full rounded-xl border border-white/10 bg-neutral-900 py-2.5 pl-9 pr-3 text-xs text-white outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="button"
            disabled={searching}
            onClick={() => void handleGeocode()}
            className="rounded-xl bg-white px-4 text-xs font-semibold text-black disabled:opacity-50"
          >
            {searching ? "…" : "Find"}
          </button>
        </div>

        {results.length > 0 && (
          <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-neutral-900">
            {results.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => applyPoint({ lat: r.latitude, lng: r.longitude }, r.label)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs text-neutral-200 hover:bg-white/5"
              >
                <MapPin size={13} className="shrink-0 text-emerald-400" />
                <span className="truncate">{r.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Selected points */}
        <div className="space-y-2 rounded-2xl border border-white/10 bg-neutral-900/70 p-3.5 text-xs">
          <div className="flex items-center gap-2 truncate">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
            <span className="truncate text-neutral-200">
              {pickup ? pickup.label : "Pickup not selected"}
            </span>
          </div>
          <div className="flex items-center gap-2 truncate">
            <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
            <span className="truncate text-neutral-200">
              {dropoff ? dropoff.label : "Drop-off not selected"}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="datetime-local"
            value={departAt}
            onChange={(e) => setDepartAt(e.target.value)}
            className="rounded-xl border border-white/10 bg-neutral-900 px-3 py-2 text-xs text-white"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Driver note (optional)"
            className="rounded-xl border border-white/10 bg-neutral-900 px-3 py-2 text-xs text-white"
          />
        </div>

        {fare && distanceKm && durationMin && (
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs">
            <div>
              <p className="text-neutral-400">
                {distanceKm.toFixed(1)} km · ~{durationMin} min
              </p>
              <p className="text-[10px] text-neutral-500">
                Base €{fare.base_fare} + Dist €{fare.distance_charge} + Fee €{fare.service_fee}
              </p>
            </div>
            <p className="text-lg font-bold text-white">{formatCurrency(fare.total_fare, "€", 2)}</p>
          </div>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}
        {message && <p className="text-xs text-emerald-400">{message}</p>}

        <button
          type="button"
          disabled={publishing}
          onClick={() => void handlePublish()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
        >
          <Navigation size={16} />
          {publishing ? "Publishing…" : "Request Driver"}
        </button>

        {/* Active orders & driver offers */}
        {orders.length > 0 && (
          <div className="space-y-2 border-t border-white/10 pt-4">
            <p className="text-xs font-semibold text-neutral-300">Your ride requests</p>
            {orders.slice(0, 5).map((o) => (
              <div
                key={o.order_id}
                className="rounded-2xl border border-white/10 bg-neutral-900/70 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveOrderId(o.order_id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="text-xs font-semibold text-white">
                      Trip #{o.order_id} ·{" "}
                      <span className="capitalize text-emerald-400">{o.status}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-neutral-400">
                      {o.pickup_label} → {o.dropoff_label}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTrip(o.order_id)}
                    className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    Track
                  </button>
                </div>

                {activeOrderId === o.order_id && o.status === "pending" && (
                  <div className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
                    {offers.filter((f) => f.status === "accepted").length === 0 ? (
                      <p className="text-[11px] text-neutral-500">Waiting for driver offers…</p>
                    ) : (
                      offers
                        .filter((f) => f.status === "accepted")
                        .map((offer) => (
                          <div
                            key={offer.offer_id}
                            className="flex items-center justify-between rounded-xl bg-black/50 px-3 py-2"
                          >
                            <div>
                              <p className="text-xs font-medium text-white">{offer.driver_name}</p>
                              <p className="text-[10px] text-neutral-400">
                                {offer.driver_phone ?? "Driver accepted"}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={assigning === offer.driver_id}
                              onClick={() => void handleAssign(o.order_id, offer.driver_id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-black"
                            >
                              <Check size={12} />
                              Assign
                            </button>
                          </div>
                        ))
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

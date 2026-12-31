import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  LocateFixed,
  Navigation,
  Phone,
  Play,
  Radio,
  Share2,
  Square,
  Star,
  XCircle,
} from "lucide-react";
import { apiRequest, buildSimulatedRoute, fetchRoadRoute, formatElapsed, sampleWaypoints } from "../lib/api";
import { formatCurrency } from "../lib/format";
import { getOrConnectSocket } from "../lib/socket";
import {
  clearPositionWatch,
  hapticLight,
  hapticSuccess,
  hapticWarning,
  watchPositionNative,
} from "../lib/native";
import LeafletMap from "./LeafletMap";
import type { LatLng, TripLocationUpdate, TripPhase, TripSnapshot } from "../types";

interface LiveTripScreenProps {
  serverUrl: string;
  sessionId: string;
  orderId: number;
  onBack: () => void;
  onTestAlert: (orderId: number) => Promise<void>;
}

const STEPS: { key: TripPhase; label: string }[] = [
  { key: "requested", label: "Req" },
  { key: "assigned", label: "Assigned" },
  { key: "en_route", label: "En route" },
  { key: "arrived", label: "Arrived" },
  { key: "completed", label: "Done" },
];

export default function LiveTripScreen({
  serverUrl,
  sessionId,
  orderId,
  onBack,
  onTestAlert,
}: LiveTripScreenProps) {
  const [data, setData] = useState<TripSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [socketState, setSocketState] = useState<"connecting" | "live" | "error">("connecting");

  const [location, setLocation] = useState<TripLocationUpdate | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<LatLng[]>([]);
  const [followDriver, setFollowDriver] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [showTimeline, setShowTimeline] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [tracking, setTracking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharedOk, setSharedOk] = useState(false);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");

  const watchRef = useRef<{ native: boolean; id: string | number } | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simIdxRef = useRef(0);

  const loadSnapshot = useCallback(async () => {
    const snap = await apiRequest<TripSnapshot>(serverUrl, `/api/trips/${orderId}`, {
      token: sessionId,
    });
    setData(snap);
    setLocation(snap.lastLocation);
    setBreadcrumbs(snap.breadcrumbs ?? []);
    setElapsedSec(snap.stats?.elapsedSec ?? 0);
  }, [serverUrl, sessionId, orderId]);

  const stopGps = useCallback(() => {
    if (watchRef.current) {
      void clearPositionWatch(watchRef.current);
      watchRef.current = null;
    }
    setTracking(false);
  }, []);

  const stopSim = useCallback(() => {
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setSimulating(false);
  }, []);

  useEffect(() => {
    let active = true;
    loadSnapshot().catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => {
      active = false;
    };
  }, [loadSnapshot]);

  useEffect(() => {
    if (!data?.trip.startedAt || data.trip.completedAt || data.trip.cancelledAt) return;
    const t = setInterval(() => {
      const start = new Date(data.trip.startedAt!).getTime();
      setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [data?.trip.startedAt, data?.trip.completedAt, data?.trip.cancelledAt]);

  useEffect(() => {
    if (!data) return;
    const socket = getOrConnectSocket(serverUrl, sessionId);

    const onJoined = () => setSocketState("live");
    const onErr = (p: { message?: string }) => {
      setSocketState("error");
      if (p?.message) setError(p.message);
    };
    const onLocation = (u: TripLocationUpdate) => {
      if (Number(u.orderId) !== orderId) return;
      setLocation(u);
      setBreadcrumbs((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.lat === u.lat && last.lng === u.lng) return prev;
        return [...prev.slice(-199), { lat: u.lat, lng: u.lng }];
      });
      if (u.milestone === "driver_nearby") {
        setBanner("Driver is less than 1 km away!");
        void hapticWarning();
      } else if (u.milestone === "trip_arrived") {
        setBanner("You have arrived at your destination!");
        void hapticSuccess();
      }
      if (u.phase) {
        setData((prev) => (prev ? { ...prev, phase: u.phase!, trip: { ...prev.trip, phase: u.phase! } } : prev));
      }
    };

    socket.on("trip:joined", onJoined);
    socket.on("trip:error", onErr);
    socket.on("trip:location", onLocation);
    socket.emit("trip:join", orderId);

    return () => {
      stopGps();
      stopSim();
      socket.emit("trip:leave", orderId);
      socket.off("trip:joined", onJoined);
      socket.off("trip:error", onErr);
      socket.off("trip:location", onLocation);
    };
  }, [data?.trip.orderId, serverUrl, sessionId, orderId, stopGps, stopSim]);

  const [roadRoute, setRoadRoute] = useState<LatLng[]>([]);

  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    fetchRoadRoute(data.trip.pickup, data.trip.dropoff, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res.points.length >= 2) {
          setRoadRoute(res.points);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [data?.trip.pickup.lat, data?.trip.pickup.lng, data?.trip.dropoff.lat, data?.trip.dropoff.lng]);

  const routePoints = useMemo(() => {
    if (roadRoute.length >= 2) return roadRoute;
    if (!data) return [];
    return buildSimulatedRoute(data.trip.pickup, data.trip.dropoff, 40);
  }, [roadRoute, data?.trip.pickup.lat, data?.trip.pickup.lng, data?.trip.dropoff.lat, data?.trip.dropoff.lng]);

  const simWaypoints = useMemo(() => sampleWaypoints(routePoints, 90), [routePoints]);

  function emitLoc(lat: number, lng: number, speed: number | null, heading: number | null) {
    const socket = getOrConnectSocket(serverUrl, sessionId);
    socket.emit("trip:location", { orderId, lat, lng, speed, heading });
  }

  async function handleStartGps() {
    setBusy(true);
    setError(null);
    void hapticLight();
    try {
      await apiRequest(serverUrl, `/api/trips/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { action: "start" },
      });
      stopSim();
      watchRef.current = await watchPositionNative(
        (fix) => emitLoc(fix.lat, fix.lng, fix.speed, fix.heading),
        (msg) => setError(`GPS error: ${msg}`),
      );
      setTracking(true);
      setFollowDriver(true);
      await loadSnapshot();
      void hapticSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start trip.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulate() {
    if (simulating) {
      stopSim();
      return;
    }
    setError(null);
    stopGps();
    await apiRequest(serverUrl, `/api/trips/${orderId}`, {
      method: "PATCH",
      token: sessionId,
      body: { action: "start" },
    }).catch(() => {});

    setSimulating(true);
    setFollowDriver(true);
    simIdxRef.current = 0;

    const tick = () => {
      const i = simIdxRef.current;
      const pt = simWaypoints[i];
      const next = simWaypoints[Math.min(i + 1, simWaypoints.length - 1)];
      const heading = (Math.atan2(next.lng - pt.lng, next.lat - pt.lat) * 180) / Math.PI;
      emitLoc(pt.lat, pt.lng, 44, heading);
      if (i >= simWaypoints.length - 1) stopSim();
      else simIdxRef.current += 1;
    };
    tick();
    simTimerRef.current = setInterval(tick, 1000);
    await loadSnapshot().catch(() => {});
  }

  async function handleEnd() {
    setBusy(true);
    stopGps();
    stopSim();
    void hapticSuccess();
    try {
      await apiRequest(serverUrl, `/api/trips/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { action: "end" },
      });
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end trip.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    stopGps();
    stopSim();
    void hapticWarning();
    try {
      await apiRequest(serverUrl, `/api/trips/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { action: "cancel", reason: cancelReason },
      });
      setCancelOpen(false);
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel trip.");
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    try {
      const res = await apiRequest<{ sharePath: string }>(serverUrl, `/api/trips/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { action: "share" },
      });
      const url = `${serverUrl}${res.sharePath}`;
      if (navigator.share) {
        await navigator.share({ title: `AutoLink Trip #${orderId}`, url });
      } else {
        await navigator.clipboard.writeText(url);
      }
      setSharedOk(true);
      setTimeout(() => setSharedOk(false), 2500);
    } catch {
      // Ignore user cancelling share dialog.
    }
  }

  async function handleRate() {
    setBusy(true);
    try {
      await apiRequest(serverUrl, `/api/trips/${orderId}`, {
        method: "PATCH",
        token: sessionId,
        body: { action: "rate", stars, comment },
      });
      void hapticSuccess();
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit rating.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#09090b] p-6 text-center">
        <p className="text-sm text-red-400">{error}</p>
        <button type="button" onClick={onBack} className="mt-4 text-xs text-neutral-300 underline">
          Go back
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-full items-center justify-center bg-[#09090b] text-sm text-neutral-400">
        Loading trip #{orderId}…
      </div>
    );
  }

  const etaMin = location?.etaMin ?? data.etaMin;
  const remainingKm = location?.remainingKm ?? data.remainingKm;
  const traveledKm = location?.distanceTraveledKm ?? data.stats.distanceTraveledKm;
  const avgSpeed = location?.avgSpeedKmh ?? data.stats.avgSpeedKmh;
  const driverPos = location ? { lat: location.lat, lng: location.lng } : data.trip.pickup;
  const phase = data.phase;
  const phaseIdx = STEPS.findIndex((s) => s.key === phase);
  const contactName = data.role === "driver" ? data.trip.customerName : data.trip.driverName;
  const contactPhone = data.role === "driver" ? data.trip.customerPhone : data.trip.driverPhone;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <LeafletMap
        pickup={data.trip.pickup}
        dropoff={data.trip.dropoff}
        driverPosition={driverPos}
        heading={location?.heading}
        routePoints={routePoints}
        breadcrumbs={breadcrumbs}
        followDriver={followDriver}
        recenterSignal={recenterSignal}
      />

      {/* Top overlay */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex items-center justify-between gap-2 p-3"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/80 px-3.5 py-2 text-xs font-medium text-white backdrop-blur"
        >
          <ArrowLeft size={14} />
          #{data.trip.orderId}
        </button>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleShare()}
            className="rounded-full border border-white/10 bg-black/80 p-2 text-white backdrop-blur"
          >
            {sharedOk ? <Check size={14} className="text-emerald-400" /> : <Share2 size={14} />}
          </button>
          <button
            type="button"
            onClick={() => void onTestAlert(orderId)}
            className="rounded-full border border-white/10 bg-black/80 p-2 text-emerald-300 backdrop-blur"
          >
            <BellRing size={14} />
          </button>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/80 px-3 py-1.5 text-[11px] text-white backdrop-blur">
            <Radio
              size={11}
              className={
                socketState === "live"
                  ? "text-emerald-400"
                  : socketState === "error"
                    ? "text-red-400"
                    : "text-amber-400"
              }
            />
            <span className="capitalize">{phase === "completed" ? "Done" : socketState}</span>
          </div>
        </div>
      </div>

      {/* Follow / Recenter */}
      <div className="absolute right-3 top-20 z-[1000] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setFollowDriver((v) => !v)}
          className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur ${
            followDriver
              ? "border-emerald-400/50 bg-emerald-500/25 text-emerald-300"
              : "border-white/10 bg-black/80 text-neutral-300"
          }`}
        >
          <LocateFixed size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            setFollowDriver(false);
            setRecenterSignal((n) => n + 1);
          }}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/80 text-neutral-300 backdrop-blur"
        >
          <Crosshair size={15} />
        </button>
      </div>

      {/* Bottom sheet */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] p-3"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="pointer-events-auto max-h-[58vh] overflow-y-auto rounded-3xl border border-white/10 bg-[#0b0b0f]/95 p-4 backdrop-blur-xl">
          {banner && (
            <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200">
              {banner}
            </div>
          )}
          {error && <p className="mb-2 text-xs text-red-400">{error}</p>}

          {phase !== "cancelled" && (
            <div className="mb-3 flex items-center gap-1">
              {STEPS.map((s, idx) => (
                <div key={s.key} className="flex-1">
                  <div
                    className={`h-1 rounded-full ${idx <= phaseIdx ? "bg-emerald-400" : "bg-white/15"}`}
                  />
                  <p
                    className={`mt-1 text-center text-[9px] ${
                      idx <= phaseIdx ? "text-emerald-300" : "text-neutral-500"
                    }`}
                  >
                    {s.label}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-neutral-400">
                {phase === "completed" ? "Completed" : phase === "arrived" ? "Arrived" : "ETA"}
              </p>
              <p className="text-2xl font-bold text-white">
                {phase === "completed" ? "Arrived" : phase === "cancelled" ? "Cancelled" : `${etaMin} min`}
              </p>
              <p className="text-[11px] text-neutral-400">
                {remainingKm.toFixed(1)} km left · {formatCurrency(data.trip.totalFare, "€", 2)}
              </p>
            </div>
            {contactName && (
              <div className="text-right">
                <p className="text-xs font-semibold text-white">{contactName}</p>
                <p className="text-[10px] text-neutral-400">
                  {data.role === "driver" ? "Passenger" : "Driver"}
                </p>
                {contactPhone && (
                  <a
                    href={`tel:${contactPhone}`}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white"
                  >
                    <Phone size={11} />
                    Call
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-xl bg-white/[0.04] py-2">
              <p className="text-[9.5px] text-neutral-400">Driven</p>
              <p className="text-xs font-semibold">{traveledKm.toFixed(2)} km</p>
            </div>
            <div className="rounded-xl bg-white/[0.04] py-2">
              <p className="text-[9.5px] text-neutral-400">Avg speed</p>
              <p className="text-xs font-semibold">
                {avgSpeed != null ? `${Math.round(avgSpeed)} km/h` : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.04] py-2">
              <p className="text-[9.5px] text-neutral-400">Elapsed</p>
              <p className="inline-flex items-center gap-1 text-xs font-semibold">
                <Clock size={10} className="text-emerald-400" />
                {formatElapsed(elapsedSec)}
              </p>
            </div>
          </div>

          {data.trip.car && (
            <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-white/[0.04] p-2">
              {data.trip.car.imageUrl && (
                <img
                  src={data.trip.car.imageUrl}
                  alt={data.trip.car.model ?? "car"}
                  className="h-10 w-14 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">
                  {data.trip.car.make} {data.trip.car.model}
                </p>
                <p className="text-[10px] text-neutral-400">
                  {data.trip.car.year} · {data.trip.car.transmission}
                </p>
              </div>
            </div>
          )}

          {data.role === "driver" && phase !== "completed" && phase !== "cancelled" && (
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={busy || tracking}
                onClick={() => void handleStartGps()}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 py-2.5 text-[11px] font-bold text-black disabled:opacity-50"
              >
                <Navigation size={12} />
                {tracking ? "GPS…" : "Start"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSimulate()}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/10 py-2.5 text-[11px] font-semibold text-white"
              >
                <Play size={12} />
                {simulating ? "Stop" : "Simulate"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEnd()}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 py-2.5 text-[11px] font-semibold text-red-300"
              >
                <Square size={12} />
                End
              </button>
            </div>
          )}

          {phase !== "completed" && phase !== "cancelled" && (
            <div className="mt-2.5">
              {!cancelOpen ? (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-400"
                >
                  <XCircle size={11} />
                  Cancel trip
                </button>
              ) : (
                <div className="space-y-2 rounded-xl border border-red-500/25 bg-red-500/10 p-2.5">
                  <input
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason (optional)"
                    className="w-full rounded-lg bg-black/60 px-3 py-1.5 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCancel()}
                      className="rounded-lg bg-red-500 px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Confirm cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelOpen(false)}
                      className="rounded-lg bg-white/10 px-3 py-1 text-[11px]"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {phase === "completed" && data.role === "customer" && (
            <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
              {data.trip.rating ? (
                <p className="text-xs text-emerald-300">
                  Rated {data.trip.rating.stars}/5{" "}
                  {data.trip.rating.comment ? `— "${data.trip.rating.comment}"` : ""}
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-medium">Rate your driver</p>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setStars(n)}>
                        <Star
                          size={18}
                          className={
                            n <= stars ? "fill-amber-400 text-amber-400" : "text-neutral-600"
                          }
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Optional feedback…"
                    className="w-full rounded-lg bg-black/60 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRate()}
                    className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-black"
                  >
                    Submit rating
                  </button>
                </div>
              )}
            </div>
          )}

          {data.timeline.length > 0 && (
            <div className="mt-3 border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={() => setShowTimeline((v) => !v)}
                className="flex w-full items-center justify-between text-xs text-neutral-300"
              >
                <span>Timeline ({data.timeline.length})</span>
                {showTimeline ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
              {showTimeline && (
                <ul className="mt-2 space-y-1.5 border-l border-white/10 pl-3">
                  {data.timeline.map((ev) => (
                    <li key={ev.id} className="text-[11px] text-neutral-300">
                      {ev.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

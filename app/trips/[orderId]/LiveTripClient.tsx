"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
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
import { connectSocket } from "@/lib/socket";
import {
  buildSimulatedRoute,
  formatElapsed,
  type TripLocationUpdate,
} from "@/lib/hire/tracking";
import { buildSimulationWaypoints, fetchRoadRoute } from "@/lib/hire/routing";
import type { LatLng } from "@/lib/hire/geo";
import { formatCurrency } from "@/lib/format";
import {
  stopWatchingPosition,
  watchDriverPosition,
  type GeoWatchHandle,
} from "@/lib/mobile/geolocation";
import { hapticLight, hapticSuccess, hapticWarning } from "@/lib/mobile/haptics";
import { useMobileNotifications } from "@/components/mobile/MobileBridgeProvider";
import {
  TRIP_PHASE_STEPS,
  type TripEventRecord,
  type TripPhase,
} from "@/lib/notifications/types";

const LiveTripMap = dynamic(() => import("@/components/tracking/LiveTripMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0a0a0c] text-sm text-neutral-400">
      Loading live map…
    </div>
  ),
});

interface TripCar {
  carId: number;
  make: string | null;
  model: string | null;
  year: number | null;
  imageUrl: string | null;
  bodyType: string | null;
  transmission: string | null;
  fuelType: string | null;
}

interface TripSnapshot {
  role: "customer" | "driver";
  phase: TripPhase;
  trip: {
    orderId: number;
    status: string;
    phase: TripPhase;
    customerName: string;
    customerPhone: string | null;
    driverId: number | null;
    driverName: string | null;
    driverPhone: string | null;
    car: TripCar | null;
    pickup: LatLng & { label: string };
    dropoff: LatLng & { label: string };
    distanceKm: number;
    durationMin: number;
    totalFare: number;
    shareToken: string | null;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    rating: { stars: number; comment: string | null; ratedAt: string | null } | null;
    createdAt: string;
  };
  lastLocation: TripLocationUpdate | null;
  stats: {
    distanceTraveledKm: number;
    avgSpeedKmh: number | null;
    maxSpeedKmh: number | null;
    elapsedSec: number;
  };
  breadcrumbs: LatLng[];
  timeline: TripEventRecord[];
  remainingKm: number;
  etaMin: number;
}

export default function LiveTripClient({ orderId }: { orderId: number }) {
  const { sendTestNotification } = useMobileNotifications();

  const [data, setData] = useState<TripSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [socketStatus, setSocketStatus] = useState<"connecting" | "live" | "error">("connecting");
  const [location, setLocation] = useState<TripLocationUpdate | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<LatLng[]>([]);
  const [followDriver, setFollowDriver] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [showTimeline, setShowTimeline] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [tracking, setTracking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const watchHandleRef = useRef<GeoWatchHandle | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simIndexRef = useRef(0);

  const loadSnapshot = useCallback(async () => {
    const res = await fetch(`/api/trips/${orderId}`, {
      credentials: "include",
      cache: "no-store",
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Could not load trip.");
    const snapshot = json as TripSnapshot;
    setData(snapshot);
    setLocation(snapshot.lastLocation);
    setBreadcrumbs(snapshot.breadcrumbs ?? []);
    setElapsedSec(snapshot.stats?.elapsedSec ?? 0);
  }, [orderId]);

  const stopGps = useCallback(() => {
    if (watchHandleRef.current) {
      void stopWatchingPosition(watchHandleRef.current);
      watchHandleRef.current = null;
    }
    setTracking(false);
  }, []);

  const stopSimulation = useCallback(() => {
    if (simTimerRef.current != null) {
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

  // Live elapsed timer while trip is en route
  useEffect(() => {
    if (!data?.trip.startedAt || data.trip.completedAt || data.trip.cancelledAt) return;
    const timer = setInterval(() => {
      const start = new Date(data.trip.startedAt!).getTime();
      setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [data?.trip.startedAt, data?.trip.completedAt, data?.trip.cancelledAt]);

  useEffect(() => {
    if (!data) return;
    let active = true;
    let socketRef: Awaited<ReturnType<typeof connectSocket>> | null = null;

    const onLocation = (update: TripLocationUpdate) => {
      if (Number(update.orderId) !== orderId) return;
      setLocation(update);
      setBreadcrumbs((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.lat === update.lat && last.lng === update.lng) return prev;
        return [...prev.slice(-199), { lat: update.lat, lng: update.lng }];
      });
      if (update.milestone === "driver_nearby") {
        setBanner("Driver is less than 1 km away — get ready!");
        void hapticWarning();
      } else if (update.milestone === "trip_arrived") {
        setBanner("You have arrived at your destination!");
        void hapticSuccess();
      }
      if (update.phase) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                phase: update.phase!,
                trip: { ...prev.trip, phase: update.phase! },
              }
            : prev,
        );
      }
    };
    const onJoined = () => setSocketStatus("live");
    const onTripError = (payload: { message?: string }) => {
      setSocketStatus("error");
      if (payload?.message) setError(payload.message);
    };

    connectSocket()
      .then((s) => {
        if (!active) return;
        socketRef = s;
        s.on("trip:location", onLocation);
        s.on("trip:joined", onJoined);
        s.on("trip:error", onTripError);
        s.emit("trip:join", orderId);
      })
      .catch((err: Error) => {
        if (!active) return;
        setSocketStatus("error");
        setError(err.message);
      });

    return () => {
      active = false;
      stopGps();
      stopSimulation();
      if (socketRef) {
        socketRef.emit("trip:leave", orderId);
        socketRef.off("trip:location", onLocation);
        socketRef.off("trip:joined", onJoined);
        socketRef.off("trip:error", onTripError);
      }
    };
  }, [data?.trip.orderId, orderId, stopGps, stopSimulation]);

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

  const plannedRoute = useMemo(() => {
    if (roadRoute.length >= 2) return roadRoute;
    if (!data) return [];
    return buildSimulatedRoute(data.trip.pickup, data.trip.dropoff, 40);
  }, [roadRoute, data?.trip.pickup.lat, data?.trip.pickup.lng, data?.trip.dropoff.lat, data?.trip.dropoff.lng]);

  const simulatedRoute = useMemo(
    () => buildSimulationWaypoints(plannedRoute, 90),
    [plannedRoute],
  );

  const emitLocation = useCallback(
    async (lat: number, lng: number, speed: number | null, heading: number | null) => {
      const s = await connectSocket();
      s.emit("trip:location", { orderId, lat, lng, speed, heading });
    },
    [orderId],
  );

  const handleStartTrip = async () => {
    setActionBusy(true);
    setError(null);
    void hapticLight();
    try {
      const res = await fetch(`/api/trips/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? "Could not start trip.");
      }

      stopSimulation();
      const handle = await watchDriverPosition(
        (fix) => {
          void emitLocation(fix.lat, fix.lng, fix.speed, fix.heading);
        },
        (msg) => setError(`GPS error: ${msg}`),
      );
      watchHandleRef.current = handle;
      setTracking(true);
      setFollowDriver(true);
      await loadSnapshot();
      void hapticSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start trip.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSimulateDriving = async () => {
    if (simulating) {
      stopSimulation();
      return;
    }
    setError(null);
    stopGps();
    void hapticLight();
    if (simulatedRoute.length < 2) return;

    await fetch(`/api/trips/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start" }),
    }).catch(() => {});

    setSimulating(true);
    setFollowDriver(true);
    simIndexRef.current = 0;

    const pushStep = () => {
      const idx = simIndexRef.current;
      const point = simulatedRoute[idx];
      const next = simulatedRoute[Math.min(idx + 1, simulatedRoute.length - 1)];
      const heading =
        (Math.atan2(next.lng - point.lng, next.lat - point.lat) * 180) / Math.PI;
      void emitLocation(point.lat, point.lng, 42, heading);

      if (idx >= simulatedRoute.length - 1) {
        stopSimulation();
      } else {
        simIndexRef.current += 1;
      }
    };

    pushStep();
    simTimerRef.current = setInterval(pushStep, 1000);
    await loadSnapshot().catch(() => {});
  };

  const handleEndTrip = async () => {
    setActionBusy(true);
    setError(null);
    stopGps();
    stopSimulation();
    void hapticSuccess();
    try {
      const res = await fetch(`/api/trips/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? "Could not end trip.");
      }
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end trip.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelTrip = async () => {
    setActionBusy(true);
    setError(null);
    stopGps();
    stopSimulation();
    void hapticWarning();
    try {
      const res = await fetch(`/api/trips/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", reason: cancelReason }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? "Could not cancel trip.");
      }
      setCancelOpen(false);
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel trip.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleShare = async () => {
    void hapticLight();
    try {
      const res = await fetch(`/api/trips/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "share" }),
      });
      const json = (await res.json()) as { sharePath?: string; error?: string };
      if (!res.ok || !json.sharePath) {
        throw new Error(json.error ?? "Could not create share link.");
      }
      const shareUrl = `${window.location.origin}${json.sharePath}`;
      if (navigator.share) {
        await navigator.share({
          title: `AutoLink Live Trip #${orderId}`,
          text: `Follow my AutoLink trip live.`,
          url: shareUrl,
        });
      } else {
        await navigator.clipboard.writeText(shareUrl);
      }
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Could not share trip.");
      }
    }
  };

  const handleRate = async () => {
    setRatingBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/trips/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rate", stars, comment }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not submit rating.");
      void hapticSuccess();
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit rating.");
    } finally {
      setRatingBusy(false);
    }
  };

  if (error && !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] px-6 text-center text-white">
        <p className="text-base text-red-400">{error}</p>
        <Link href="/trips" className="mt-4 text-sm text-neutral-300 underline">
          Back to trips
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-neutral-400">
        Loading trip #{orderId}…
      </div>
    );
  }

  const etaMin = location?.etaMin ?? data.etaMin;
  const remainingKm = location?.remainingKm ?? data.remainingKm;
  const traveledKm = location?.distanceTraveledKm ?? data.stats.distanceTraveledKm;
  const avgSpeed = location?.avgSpeedKmh ?? data.stats.avgSpeedKmh;
  const driverPos = location ? { lat: location.lat, lng: location.lng } : data.trip.pickup;
  const currentPhase = data.phase;
  const phaseIndex = TRIP_PHASE_STEPS.findIndex((s) => s.key === currentPhase);
  const contactPhone = data.role === "driver" ? data.trip.customerPhone : data.trip.driverPhone;
  const contactName = data.role === "driver" ? data.trip.customerName : data.trip.driverName;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#09090b] text-white">
      <LiveTripMap
        pickup={data.trip.pickup}
        dropoff={data.trip.dropoff}
        driverPosition={driverPos}
        heading={location?.heading}
        routePoints={plannedRoute}
        breadcrumbs={breadcrumbs}
        followDriver={followDriver}
        recenterSignal={recenterSignal}
      />

      {/* Top controls */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex items-center justify-between gap-2 p-3 sm:p-4"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <Link
          href={data.role === "driver" ? "/driver" : "/trips"}
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-black/75 px-3.5 py-2 text-xs font-medium backdrop-blur-xl hover:bg-black/90"
        >
          <ArrowLeft size={15} />
          Trip #{data.trip.orderId}
        </Link>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/75 px-3 py-2 text-xs backdrop-blur-xl hover:bg-black/90"
          >
            {shareCopied ? <Check size={13} className="text-emerald-400" /> : <Share2 size={13} />}
            <span className="hidden sm:inline">{shareCopied ? "Link ready" : "Share"}</span>
          </button>

          <button
            type="button"
            title="Send test trip notification"
            onClick={() => void sendTestNotification(orderId)}
            className="inline-flex items-center justify-center rounded-full border border-white/10 bg-black/75 p-2 text-emerald-300 backdrop-blur-xl hover:bg-black/90"
          >
            <BellRing size={13} />
          </button>

          <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/75 px-3 py-2 text-xs backdrop-blur-xl">
            <Radio
              size={12}
              className={
                socketStatus === "live"
                  ? "text-emerald-400"
                  : socketStatus === "error"
                    ? "text-red-400"
                    : "text-amber-400"
              }
            />
            <span className="capitalize">
              {currentPhase === "completed"
                ? "Completed"
                : currentPhase === "cancelled"
                  ? "Cancelled"
                  : socketStatus}
            </span>
          </div>
        </div>
      </div>

      {/* Map quick actions (follow / recenter) */}
      <div className="fixed right-3 top-20 z-[1000] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            void hapticLight();
            setFollowDriver((v) => !v);
          }}
          title="Follow driver"
          className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-xl transition ${
            followDriver
              ? "border-emerald-400/50 bg-emerald-500/25 text-emerald-300"
              : "border-white/10 bg-black/75 text-neutral-300 hover:bg-black/90"
          }`}
        >
          <LocateFixed size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            void hapticLight();
            setFollowDriver(false);
            setRecenterSignal((n) => n + 1);
          }}
          title="Fit full route"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/75 text-neutral-300 backdrop-blur-xl hover:bg-black/90"
        >
          <Crosshair size={15} />
        </button>
      </div>

      {/* Bottom drawer */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex justify-center p-3 sm:p-4"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="pointer-events-auto max-h-[62vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-black/85 p-4 sm:p-5 backdrop-blur-xl">
          {banner && (
            <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200">
              {banner}
            </div>
          )}
          {error && <p className="mb-3 text-xs text-red-400">{error}</p>}

          {/* Phase progress stepper */}
          {currentPhase !== "cancelled" && (
            <div className="mb-4 flex items-center gap-1.5">
              {TRIP_PHASE_STEPS.map((step, idx) => {
                const done = phaseIndex >= idx;
                return (
                  <div key={step.key} className="flex-1">
                    <div
                      className={`h-1 rounded-full transition-colors ${
                        done ? "bg-emerald-400" : "bg-white/15"
                      }`}
                    />
                    <p
                      className={`mt-1 text-center text-[9.5px] font-medium ${
                        done ? "text-emerald-300" : "text-neutral-500"
                      }`}
                    >
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Primary ETA & contact row */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-neutral-400">
                {currentPhase === "completed"
                  ? "Trip finished"
                  : currentPhase === "cancelled"
                    ? "Trip cancelled"
                    : currentPhase === "arrived"
                      ? "Arrived"
                      : "Estimated arrival"}
              </p>
              <p className="mt-0.5 text-3xl font-semibold">
                {currentPhase === "completed"
                  ? "Done"
                  : currentPhase === "cancelled"
                    ? "Cancelled"
                    : currentPhase === "arrived"
                      ? "Here"
                      : `${etaMin} min`}
              </p>
              <p className="text-xs text-neutral-400">
                {remainingKm.toFixed(1)} km left · {formatCurrency(data.trip.totalFare, "€", 2)}
              </p>
            </div>

            {contactName && (
              <div className="text-right">
                <p className="text-sm font-medium">{contactName}</p>
                <p className="text-[11px] text-neutral-400">
                  {data.role === "driver" ? "Passenger" : "Assigned driver"}
                </p>
                {contactPhone && (
                  <a
                    href={`tel:${contactPhone}`}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20"
                  >
                    <Phone size={12} />
                    Call
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Live telemetry pills */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-center">
              <p className="text-[10px] text-neutral-400">Driven</p>
              <p className="text-xs font-semibold text-white">{traveledKm.toFixed(2)} km</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-center">
              <p className="text-[10px] text-neutral-400">Avg speed</p>
              <p className="text-xs font-semibold text-white">
                {avgSpeed != null ? `${Math.round(avgSpeed)} km/h` : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-center">
              <p className="text-[10px] text-neutral-400">Elapsed</p>
              <p className="inline-flex items-center gap-1 text-xs font-semibold text-white">
                <Clock size={11} className="text-emerald-400" />
                {formatElapsed(elapsedSec)}
              </p>
            </div>
          </div>

          {/* Linked car preview */}
          {data.trip.car && (
            <Link
              href={`/showroom/${data.trip.car.carId}`}
              className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5 transition hover:bg-white/[0.08]"
            >
              {data.trip.car.imageUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={data.trip.car.imageUrl}
                  alt={`${data.trip.car.make ?? ""} ${data.trip.car.model ?? ""}`}
                  className="h-11 w-16 shrink-0 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">
                  {data.trip.car.make} {data.trip.car.model}
                </p>
                <p className="text-[11px] text-neutral-400">
                  {data.trip.car.year} · {data.trip.car.transmission} · {data.trip.car.fuelType}
                </p>
              </div>
            </Link>
          )}

          {/* Pickup & drop-off */}
          <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3 text-xs text-neutral-300">
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span className="truncate">{data.trip.pickup.label}</span>
            </div>
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
              <span className="truncate">{data.trip.dropoff.label}</span>
            </div>
          </div>

          {/* Driver controls */}
          {data.role === "driver" &&
            currentPhase !== "completed" &&
            currentPhase !== "cancelled" && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3.5">
                <button
                  type="button"
                  onClick={handleStartTrip}
                  disabled={actionBusy || tracking}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Navigation size={13} />
                  {tracking ? "Sharing GPS…" : "Start trip"}
                </button>

                <button
                  type="button"
                  onClick={handleSimulateDriving}
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-50"
                >
                  <Play size={13} />
                  {simulating ? "Stop sim" : "Simulate driving"}
                </button>

                <button
                  type="button"
                  onClick={handleEndTrip}
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/25 disabled:opacity-50"
                >
                  <Square size={13} />
                  End trip
                </button>
              </div>
            )}

          {/* Cancel option for active trips */}
          {currentPhase !== "completed" && currentPhase !== "cancelled" && (
            <div className="mt-3">
              {!cancelOpen ? (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-red-400"
                >
                  <XCircle size={12} />
                  Cancel trip
                </button>
              ) : (
                <div className="space-y-2 rounded-xl border border-red-500/25 bg-red-500/10 p-3">
                  <input
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason for cancellation (optional)"
                    className="w-full rounded-lg border border-white/10 bg-black/60 px-3 py-1.5 text-xs text-white outline-none focus:border-red-400"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleCancelTrip}
                      className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
                    >
                      Confirm cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelOpen(false)}
                      className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10"
                    >
                      Keep trip
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Post-trip customer rating */}
          {currentPhase === "completed" && data.role === "customer" && (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
              {data.trip.rating ? (
                <div>
                  <p className="text-xs font-medium text-emerald-300">
                    You rated this trip {data.trip.rating.stars}/5
                  </p>
                  {data.trip.rating.comment && (
                    <p className="mt-1 text-xs text-neutral-300">
                      &ldquo;{data.trip.rating.comment}&rdquo;
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-white">Rate your trip</p>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          setStars(n);
                        }}
                        className="p-1"
                        aria-label={`Rate ${n} stars`}
                      >
                        <Star
                          size={20}
                          className={
                            n <= stars
                              ? "fill-amber-400 text-amber-400"
                              : "text-neutral-600"
                          }
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Optional feedback for your driver…"
                    className="w-full rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    disabled={ratingBusy}
                    onClick={handleRate}
                    className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {ratingBusy ? "Submitting…" : "Submit rating"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Expandable trip timeline */}
          {data.timeline.length > 0 && (
            <div className="mt-3 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => setShowTimeline((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-neutral-300 hover:text-white"
              >
                <span>Trip timeline ({data.timeline.length})</span>
                {showTimeline ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {showTimeline && (
                <ul className="mt-2.5 space-y-2 border-l border-white/10 pl-3">
                  {data.timeline.map((event) => (
                    <li key={event.id} className="text-[11px]">
                      <p className="text-neutral-200">{event.message}</p>
                      <p className="text-[10px] text-neutral-500">
                        {new Date(event.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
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

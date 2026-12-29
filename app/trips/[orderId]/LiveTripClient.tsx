"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, Navigation, Phone, Play, Radio, Square } from "lucide-react";
import { connectSocket } from "@/lib/socket";
import { buildSimulatedRoute, type TripLocationUpdate } from "@/lib/hire/tracking";
import type { LatLng } from "@/lib/hire/geo";

const LiveTripMap = dynamic(() => import("@/components/tracking/LiveTripMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0a0a0c] text-sm text-neutral-400">
      Loading live map…
    </div>
  ),
});

interface TripSnapshot {
  role: "customer" | "driver";
  trip: {
    orderId: number;
    status: string;
    customerName: string;
    driverId: number | null;
    driverName: string | null;
    driverPhone: string | null;
    pickup: LatLng & { label: string };
    dropoff: LatLng & { label: string };
    distanceKm: number;
    durationMin: number;
    totalFare: number;
    startedAt: string | null;
    completedAt: string | null;
  };
  lastLocation: TripLocationUpdate | null;
  remainingKm: number;
  etaMin: number;
}

export default function LiveTripClient({ orderId }: { orderId: number }) {
  const [data, setData] = useState<TripSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [socketStatus, setSocketStatus] = useState<"connecting" | "live" | "error">("connecting");
  const [location, setLocation] = useState<TripLocationUpdate | null>(null);
  const [tracking, setTracking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simIndexRef = useRef(0);

  const stopGps = useCallback(() => {
    if (watchIdRef.current != null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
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

    fetch(`/api/trips/${orderId}`, { credentials: "include" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Could not load trip.");
        return json as TripSnapshot;
      })
      .then((snapshot) => {
        if (!active) return;
        setData(snapshot);
        setLocation(snapshot.lastLocation);
      })
      .catch((err: Error) => {
        if (!active) return;
        setError(err.message);
      });

    return () => {
      active = false;
    };
  }, [orderId]);

  useEffect(() => {
    if (!data) return;
    let active = true;
    let socketRef: Awaited<ReturnType<typeof connectSocket>> | null = null;

    const onLocation = (update: TripLocationUpdate) => {
      if (Number(update.orderId) !== orderId) return;
      setLocation(update);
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

  const simulatedRoute = useMemo(() => {
    if (!data) return [];
    return buildSimulatedRoute(data.trip.pickup, data.trip.dropoff, 40);
  }, [data]);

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
      if (typeof navigator !== "undefined" && navigator.geolocation) {
        stopSimulation();
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            void emitLocation(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.speed,
              pos.coords.heading,
            );
          },
          (geoErr) => setError(`GPS error: ${geoErr.message}`),
          { enableHighAccuracy: true, maximumAge: 1000 },
        );
        setTracking(true);
      }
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
    if (simulatedRoute.length < 2) return;

    await fetch(`/api/trips/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start" }),
    }).catch(() => {});

    setSimulating(true);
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
  };

  const handleEndTrip = async () => {
    setActionBusy(true);
    setError(null);
    stopGps();
    stopSimulation();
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
      setData((prev) =>
        prev
          ? {
              ...prev,
              trip: { ...prev.trip, status: "completed", completedAt: new Date().toISOString() },
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end trip.");
    } finally {
      setActionBusy(false);
    }
  };

  if (error && !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] px-6 text-center text-white">
        <p className="text-base text-red-400">{error}</p>
        <Link href="/showroom" className="mt-4 text-sm text-neutral-300 underline">
          Back to showroom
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
  const driverPos = location
    ? { lat: location.lat, lng: location.lng }
    : data.trip.pickup;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#09090b] text-white">
      <LiveTripMap
        pickup={data.trip.pickup}
        dropoff={data.trip.dropoff}
        driverPosition={driverPos}
        heading={location?.heading}
        routePoints={simulatedRoute}
      />

      {/* Top bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex items-center justify-between p-4">
        <Link
          href={data.role === "driver" ? "/driver" : "/showroom"}
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-black/70 px-4 py-2 text-sm backdrop-blur-xl hover:bg-black/90"
        >
          <ArrowLeft size={16} />
          Trip #{data.trip.orderId}
        </Link>

        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-black/70 px-3.5 py-1.5 text-xs backdrop-blur-xl">
          <Radio
            size={13}
            className={
              socketStatus === "live"
                ? "text-emerald-400"
                : socketStatus === "error"
                  ? "text-red-400"
                  : "text-amber-400"
            }
          />
          <span className="capitalize">
            {data.trip.status === "completed" ? "Completed" : socketStatus}
          </span>
        </div>
      </div>

      {/* Bottom info & driver controls */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex justify-center p-4">
        <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-white/10 bg-black/80 p-5 backdrop-blur-xl">
          {error && <p className="mb-3 text-xs text-red-400">{error}</p>}

          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-neutral-400">
                {data.trip.status === "completed" ? "Trip finished" : "Estimated arrival"}
              </p>
              <p className="mt-0.5 text-3xl font-semibold">
                {data.trip.status === "completed" ? "Arrived" : `${etaMin} min`}
              </p>
              <p className="text-sm text-neutral-400">
                {remainingKm.toFixed(1)} km remaining · €{data.trip.totalFare.toFixed(2)}
              </p>
            </div>

            {data.trip.driverName && (
              <div className="text-right">
                <p className="text-sm font-medium">{data.trip.driverName}</p>
                <p className="text-xs text-neutral-400">Assigned driver</p>
                {data.trip.driverPhone && (
                  <a
                    href={`tel:${data.trip.driverPhone}`}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20"
                  >
                    <Phone size={12} />
                    Call
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs text-neutral-300">
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span className="truncate">{data.trip.pickup.label}</span>
            </div>
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
              <span className="truncate">{data.trip.dropoff.label}</span>
            </div>
          </div>

          {data.role === "driver" && data.trip.status !== "completed" && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={handleStartTrip}
                disabled={actionBusy || tracking}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-medium text-black hover:bg-emerald-400 disabled:opacity-50"
              >
                <Navigation size={14} />
                {tracking ? "Sharing GPS…" : "Start trip"}
              </button>

              <button
                type="button"
                onClick={handleSimulateDriving}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-50"
              >
                <Play size={14} />
                {simulating ? "Stop simulation" : "Simulate driving"}
              </button>

              <button
                type="button"
                onClick={handleEndTrip}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/25 disabled:opacity-50"
              >
                <Square size={14} />
                End trip
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

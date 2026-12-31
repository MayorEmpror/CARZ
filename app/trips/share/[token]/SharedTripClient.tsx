"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Radio } from "lucide-react";
import type { LatLng } from "@/lib/hire/geo";
import type { TripPhase } from "@/lib/notifications/types";

const LiveTripMap = dynamic(() => import("@/components/tracking/LiveTripMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0a0a0c] text-sm text-neutral-400">
      Loading live map…
    </div>
  ),
});

interface SharedTripPayload {
  orderId: number;
  phase: TripPhase;
  status: string;
  driverFirstName: string | null;
  car: { make: string | null; model: string | null; year: number | null; imageUrl: string | null } | null;
  pickup: LatLng & { label: string };
  dropoff: LatLng & { label: string };
  driverPosition: LatLng | null;
  lastSeenAt: string | null;
  remainingKm: number;
  etaMin: number;
  distanceTraveledKm: number;
  breadcrumbs: LatLng[];
}

export default function SharedTripClient({ token }: { token: string }) {
  const [data, setData] = useState<SharedTripPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = () => {
      fetch(`/api/trips/share/${token}`, { cache: "no-store" })
        .then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error(json.error ?? "Shared trip unavailable");
          if (active) {
            setData(json as SharedTripPayload);
            setError(null);
          }
        })
        .catch((err: Error) => {
          if (active) setError(err.message);
        });
    };

    load();
    const timer = setInterval(load, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token]);

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-6 text-center text-sm text-red-400">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-neutral-400">
        Loading shared trip…
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#09090b] text-white">
      <LiveTripMap
        pickup={data.pickup}
        dropoff={data.dropoff}
        driverPosition={data.driverPosition ?? data.pickup}
        breadcrumbs={data.breadcrumbs}
      />

      <div className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex items-center justify-between p-4" style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}>
        <div className="pointer-events-auto rounded-full border border-white/10 bg-black/75 px-4 py-2 text-xs font-medium backdrop-blur-xl">
          Shared Live Trip · #{data.orderId}
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/10 bg-black/75 px-3 py-1.5 text-xs backdrop-blur-xl">
          <Radio size={12} className="text-emerald-400" />
          <span className="capitalize">{data.phase.replace("_", " ")}</span>
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex justify-center p-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="pointer-events-auto w-full max-w-lg rounded-2xl border border-white/10 bg-black/85 p-5 backdrop-blur-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-neutral-400">
                {data.phase === "completed" ? "Arrived" : "Estimated arrival"}
              </p>
              <p className="text-3xl font-semibold">
                {data.phase === "completed" ? "Done" : `${data.etaMin} min`}
              </p>
              <p className="text-xs text-neutral-400">
                {data.remainingKm.toFixed(1)} km left · {data.distanceTraveledKm.toFixed(2)} km driven
              </p>
            </div>
            {data.car && (
              <div className="text-right">
                <p className="text-xs font-medium text-white">
                  {data.car.make} {data.car.model}
                </p>
                {data.driverFirstName && (
                  <p className="text-[11px] text-neutral-400">Driver: {data.driverFirstName}</p>
                )}
              </div>
            )}
          </div>
          <div className="mt-3 space-y-1 border-t border-white/10 pt-3 text-xs text-neutral-300">
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span className="truncate">{data.pickup.label}</span>
            </div>
            <div className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
              <span className="truncate">{data.dropoff.label}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

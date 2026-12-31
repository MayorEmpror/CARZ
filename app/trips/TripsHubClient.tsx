"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Car, Navigation, Star } from "lucide-react";
import type { TripPhase } from "@/lib/notifications/types";
import { formatCurrency } from "@/lib/format";

export interface TripHubOrder {
  orderId: number;
  status: string;
  phase: TripPhase;
  isDriver: boolean;
  pickupLabel: string;
  dropoffLabel: string;
  distanceKm: number;
  durationMin: number;
  totalFare: number;
  ratingStars: number | null;
  car: {
    carId: number;
    make: string | null;
    model: string | null;
    imageUrl: string | null;
  } | null;
}

export interface TripHubRental {
  rentalId: number;
  carId: number;
  make: string;
  model: string;
  year: number | null;
  imageUrl: string | null;
  status: string;
  startTime: string;
  endTime: string;
  totalAmount: number;
  pickupLocation: string | null;
  dropoffLocation: string | null;
}

const PHASE_BADGES: Record<string, string> = {
  en_route: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  arrived: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  assigned: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  requested: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  paid: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  completed: "bg-neutral-500/15 text-neutral-300 border-neutral-500/30",
  cancelled: "bg-red-500/15 text-red-400 border-red-500/30",
  expired: "bg-red-500/15 text-red-400 border-red-500/30",
};

export default function TripsHubClient({
  trips,
  rentals,
}: {
  trips: TripHubOrder[];
  rentals: TripHubRental[];
}) {
  const [tab, setTab] = useState<"trips" | "rentals">("trips");

  return (
    <div>
      <div className="mt-6 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1">
        <button
          type="button"
          onClick={() => setTab("trips")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
            tab === "trips" ? "bg-white text-black" : "text-neutral-300 hover:text-white"
          }`}
        >
          <Navigation size={13} />
          Driver Trips ({trips.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("rentals")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
            tab === "rentals" ? "bg-white text-black" : "text-neutral-300 hover:text-white"
          }`}
        >
          <Car size={13} />
          Car Rentals ({rentals.length})
        </button>
      </div>

      {tab === "trips" ? (
        trips.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.02] p-10 text-center">
            <p className="text-sm text-neutral-400">You don&apos;t have any driver trips yet.</p>
            <Link
              href="/showroom?tab=hire"
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
            >
              Hire a driver
              <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {trips.map((trip) => {
              const badgeClass =
                PHASE_BADGES[trip.phase] ??
                PHASE_BADGES[trip.status] ??
                "bg-neutral-500/15 text-neutral-300 border-neutral-500/30";

              return (
                <Link
                  key={trip.orderId}
                  href={`/trips/${trip.orderId}`}
                  className="block rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5 transition hover:border-white/25 hover:bg-white/[0.04]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {trip.car?.imageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={trip.car.imageUrl}
                          alt={`${trip.car.make ?? ""} ${trip.car.model ?? ""}`}
                          className="hidden h-14 w-20 shrink-0 rounded-xl object-cover sm:block"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">Trip #{trip.orderId}</span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${badgeClass}`}
                          >
                            {trip.phase.replace("_", " ")}
                          </span>
                          <span className="text-[11px] text-neutral-500">
                            {trip.isDriver ? "Driver" : "Passenger"}
                          </span>
                          {trip.ratingStars != null && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-300">
                              <Star size={11} className="fill-amber-400 text-amber-400" />
                              {trip.ratingStars}
                            </span>
                          )}
                        </div>
                        {trip.car && (
                          <p className="mt-1 text-xs text-neutral-400">
                            {trip.car.make} {trip.car.model}
                          </p>
                        )}
                        <div className="mt-2.5 space-y-1 text-xs text-neutral-300">
                          <div className="flex items-center gap-2 truncate">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                            <span className="truncate">{trip.pickupLabel}</span>
                          </div>
                          <div className="flex items-center gap-2 truncate">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
                            <span className="truncate">{trip.dropoffLabel}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="text-base font-semibold">{formatCurrency(trip.totalFare, "€", 2)}</p>
                      <p className="text-xs text-neutral-400">
                        {trip.distanceKm.toFixed(1)} km · {trip.durationMin} min
                      </p>
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                        {trip.phase === "assigned" || trip.phase === "en_route" || trip.phase === "arrived"
                          ? "Track live"
                          : "View trip"}
                        <ArrowRight size={13} />
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : rentals.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.02] p-10 text-center">
          <p className="text-sm text-neutral-400">You don&apos;t have any car rentals yet.</p>
          <Link
            href="/showroom"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
          >
            Browse showroom
            <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {rentals.map((rental) => {
            const badgeClass =
              PHASE_BADGES[rental.status] ??
              "bg-neutral-500/15 text-neutral-300 border-neutral-500/30";
            const needsPayment =
              rental.status === "pending" || rental.status === "payment_pending";
            const href = needsPayment
              ? `/rentals/${rental.rentalId}/payment`
              : `/showroom/${rental.carId}`;

            return (
              <Link
                key={rental.rentalId}
                href={href}
                className="block rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5 transition hover:border-white/25 hover:bg-white/[0.04]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {rental.imageUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={rental.imageUrl}
                        alt={`${rental.make} ${rental.model}`}
                        className="h-14 w-20 shrink-0 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">
                          {rental.make} {rental.model}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${badgeClass}`}
                        >
                          {rental.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-neutral-400">
                        {new Date(rental.startTime).toLocaleDateString()} →{" "}
                        {new Date(rental.endTime).toLocaleDateString()}
                      </p>
                      {rental.pickupLocation && (
                        <p className="mt-1 truncate text-xs text-neutral-300">
                          {rental.pickupLocation}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-base font-semibold">{formatCurrency(rental.totalAmount, "€", 2)}</p>
                    <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                      {needsPayment ? "Pay now" : "View car"}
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
  );
}

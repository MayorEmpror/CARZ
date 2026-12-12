"use client";

import Link from "next/link";
import { CarFront, Cog, Fuel, Users } from "lucide-react";
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import type { SearchCarsArgs, SearchCarsResult } from "@/lib/chat/types";

export const SearchCarsToolUI: ToolCallMessagePartComponent<
  SearchCarsArgs,
  SearchCarsResult
> = ({ args, result, status, isError }) => {
  if (status.type === "incomplete") {
    return (
      <div className="my-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
        The search was cancelled or ended before it returned results.
      </div>
    );
  }

  if (status.type !== "complete" || !result) {
    return (
      <div className="my-2 space-y-2">
        <div className="h-24 animate-pulse rounded-xl bg-white/5" />
        <div className="h-24 animate-pulse rounded-xl bg-white/5 [animation-delay:80ms]" />
        <p className="text-xs text-white/40">
          Searching for cars
          {args.car_type ? ` (${args.car_type})` : ""}…
        </p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="my-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
        I couldn't check availability right now. Try again in a moment.
      </div>
    );
  }

  if (result.cars.length === 0) {
    return (
      <div className="my-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/60">
        No cars matched those filters. Try a higher budget or fewer filters.
      </div>
    );
  }

  return (
    <div className="my-2 space-y-2">
      {result.cars.map((car) => (
        <div
          key={car.car_id}
          className="overflow-hidden rounded-xl border border-white/10 bg-[#141416]"
        >
          <div className="flex gap-3 p-3">
            {car.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={car.image_url}
                alt={`${car.make} ${car.model}`}
                className="h-20 w-28 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-lg bg-white/5 text-white/30">
                <CarFront className="h-8 w-8" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {car.make} {car.model}
                  </p>
                  <p className="text-xs text-white/40">
                    {car.year ?? "n/a"} • {car.body_type ?? "unknown"}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold text-white">
                  ${Number(car.price).toLocaleString()}
                  <span className="text-xs font-normal text-white/40">/day</span>
                </p>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/50">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3 w-3" />
                  {car.seats} seats
                </span>
                <span className="inline-flex items-center gap-1">
                  <Fuel className="h-3 w-3" />
                  {car.fuel_type ?? "—"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Cog className="h-3 w-3" />
                  {car.transmission ?? "—"}
                </span>
                {args.start_date && args.end_date && (
                  <span className="inline-flex items-center gap-1">
                    <CalendarIcon />
                    {car.days} day{car.days === 1 ? "" : "s"}
                  </span>
                )}
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-white/40">
                  Estimate for {car.days} day{car.days === 1 ? "" : "s"}:{" "}
                  <span className="font-medium text-white/70">
                    ${car.estimate_total.toLocaleString()}
                  </span>
                </p>
                <Link
                  href={`/showroom/${car.car_id}`}
                  className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/20"
                >
                  Book
                </Link>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

function CalendarIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="h-3 w-3"
      aria-hidden
    >
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M2 6h12M5 1v3M11 1v3" />
    </svg>
  );
}
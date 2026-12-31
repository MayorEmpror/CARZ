"use client";

import Link from "next/link";
import { ArrowUpRight, StarIcon } from "lucide-react";
import { FaGasPump, FaCarSide } from "react-icons/fa";

import type { Car } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatCompactPrice, formatWholeNumber, getDailyRate } from "@/lib/format";
import { SkeletonImage } from "@/components/SkeletonImage";

export default function CarCard({
  car,
  purchaseMode,
  canRent = true,
}: {
  car: Car;
  purchaseMode: boolean;
  canRent?: boolean;
}) {
  const heroPrice = purchaseMode
    ? formatWholeNumber(car.price)
    : formatWholeNumber(getDailyRate(car.price));
  const totalCompact = formatCompactPrice(car.price, "€");

  return (
    <div
      className={cn(
        "relative block w-full h-[420px] overflow-hidden group text-left border border-white/10 hover:border-white/20 transition-colors rounded-md bg-neutral-900",
      )}
    >
      {/* Card-level link to 3D showroom details */}
      <Link
        href={`/showroom/${car.car_id}`}
        aria-label={`View ${car.make} ${car.model}`}
        className="absolute inset-0 z-[5]"
      />
      <SkeletonImage
        src={car.image_url}
        alt={`${car.make} ${car.model}`}
        containerClassName="absolute inset-0 h-full w-full"
        className="h-full w-full object-cover"
      />

      {/* Overlay */}
      <div className="pointer-events-none absolute inset-0 bg-black/40 group-hover:bg-black/30 transition-colors" />

      <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-[#131318] via-transparent to-[#131318]/70" />

      <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between p-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-white text-2xl font-bold leading-tight truncate">
              {car.make} {car.model}
            </h3>

            <p className="text-neutral-300 text-sm mt-1">
              {car.year} • {car.body_type}
            </p>
          </div>
        </div>

        {/* Bottom content */}
        <div className="space-y-4">
          {/* Price + Rating */}
          <div className="flex items-end justify-between gap-3">
            <div className="leading-tight">
              <p className="text-white text-2xl font-bold">
                {heroPrice}
                <span className="text-neutral-300 text-base font-normal">
                  {" "}
                  {purchaseMode ? "€" : "€/day"}
                </span>
              </p>
              <p className="text-white/50 text-sm font-medium">
                {totalCompact} total
              </p>
            </div>

            <div className="flex items-center gap-1">
              <StarIcon
                size={16}
                className="fill-yellow-400 text-yellow-400"
              />
              <span className="text-white text-base">{car.rating}</span>
              <span className="text-neutral-300 text-sm">
                ({car.rating_count})
              </span>
            </div>
          </div>

          {/* Hover CTA above specs (never overlaps Automatic / Hybrid pills) */}
          <div className="flex items-center justify-between gap-2 w-full">
            <div className="flex gap-2 min-w-0">
              <div className="rounded-xl flex items-center gap-2 bg-stone-700/30 backdrop-blur-sm p-2 w-fit">
                <FaGasPump className="text-neutral-300 shrink-0" size={14} />

                <div>
                  <p className="text-white text-sm font-medium truncate">
                    {car.fuel_type}
                  </p>
                </div>
              </div>

              <div className="rounded-xl flex items-center gap-2 bg-stone-700/30 backdrop-blur-sm p-2 w-fit">
                <FaCarSide className="text-neutral-300 shrink-0" size={14} />

                <p className="text-white text-sm font-medium">
                  {car.transmission}
                </p>
              </div>
            </div>
          </div>

          <div
            className={cn(
              "pointer-events-none grid gap-2 opacity-0 translate-y-1 transition-all duration-200 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100",
              canRent ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {canRent && (
              <Link
                href={`/showroom?tab=hire&carId=${car.car_id}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-neutral-950 transition hover:bg-neutral-200"
              >
                Rent car
                <ArrowUpRight size={13} />
              </Link>
            )}
            <Link
              href={`/showroom/${car.car_id}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-neutral-900/80 px-3 py-2 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-neutral-800"
            >
              Inspect
              <ArrowUpRight size={13} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { Car, Navigation } from "lucide-react";
import pool from "@/lib/db";
import { requireUser } from "@/lib/IAM/validators";
import { deriveTripPhase } from "@/lib/notifications/types";
import { NotificationBell } from "@/components/mobile/NotificationBell";
import TripsHubClient from "./TripsHubClient";

interface TripListRow {
  order_id: number;
  status: string;
  pickup_label: string;
  dropoff_label: string;
  distance_km: string;
  duration_min: number;
  total_fare: string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  driver_arrived_notified_at: Date | string | null;
  rating_stars: number | null;
  assigned_driver_id: number | null;
  car_id: number | null;
  car_make: string | null;
  car_model: string | null;
  car_image_url: string | null;
}

interface RentalListRow {
  rental_id: number;
  car_id: number;
  make: string;
  model: string;
  year: number | null;
  image_url: string | null;
  status: string;
  start_time: Date | string;
  end_time: Date | string;
  total_amount: string;
  pickup_location: string | null;
  dropoff_location: string | null;
}

export default async function TripsPage() {
  const user = await requireUser();

  const [tripsRes, rentalsRes] = await Promise.all([
    pool.query<TripListRow>(
      `SELECT
         o.order_id,
         o.status,
         o.pickup_label,
         o.dropoff_label,
         o.distance_km,
         o.duration_min,
         o.total_fare,
         o.started_at,
         o.completed_at,
         o.cancelled_at,
         o.driver_arrived_notified_at,
         o.rating_stars,
         o.assigned_driver_id,
         car.car_id,
         car.make AS car_make,
         car.model AS car_model,
         car.image_url AS car_image_url
       FROM hire_orders o
       LEFT JOIN cars car ON car.car_id = o.car_id
       WHERE o.customer_id = $1 OR o.assigned_driver_id = $1
       ORDER BY
         CASE o.status WHEN 'assigned' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
         o.created_at DESC
       LIMIT 50`,
      [user.user_id],
    ),
    pool.query<RentalListRow>(
      `SELECT
         r.rental_id,
         r.car_id,
         c.make,
         c.model,
         c.year,
         c.image_url,
         r.status,
         r.start_time,
         r.end_time,
         r.total_amount,
         r.pickup_location,
         r.dropoff_location
       FROM rentals r
       JOIN cars c ON c.car_id = r.car_id
       WHERE r.customer_id = $1
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [user.user_id],
    ),
  ]);

  const trips = tripsRes.rows.map((row) => ({
    orderId: row.order_id,
    status: row.status,
    phase: deriveTripPhase(row),
    isDriver:
      row.assigned_driver_id != null &&
      Number(row.assigned_driver_id) === Number(user.user_id),
    pickupLabel: row.pickup_label,
    dropoffLabel: row.dropoff_label,
    distanceKm: Number(row.distance_km),
    durationMin: row.duration_min,
    totalFare: Number(row.total_fare),
    ratingStars: row.rating_stars,
    car: row.car_id
      ? {
          carId: row.car_id,
          make: row.car_make,
          model: row.car_model,
          imageUrl: row.car_image_url,
        }
      : null,
  }));

  const rentals = rentalsRes.rows.map((row) => ({
    rentalId: row.rental_id,
    carId: row.car_id,
    make: row.make,
    model: row.model,
    year: row.year,
    imageUrl: row.image_url,
    status: row.status,
    startTime:
      row.start_time instanceof Date ? row.start_time.toISOString() : String(row.start_time),
    endTime: row.end_time instanceof Date ? row.end_time.toISOString() : String(row.end_time),
    totalAmount: Number(row.total_amount ?? 0),
    pickupLocation: row.pickup_location,
    dropoffLocation: row.dropoff_location,
  }));

  return (
    <main className="min-h-screen bg-[#09090b] pb-24 text-white md:pb-12">
      <div
        className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10"
        style={{ paddingTop: "max(2rem, env(safe-area-inset-top))" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Trips &amp; Rentals</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Track live rides, manage car rentals, and stay notified at every milestone.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <NotificationBell />
            <Link
              href="/showroom"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10"
            >
              <Car size={14} />
              Showroom
            </Link>
            <Link
              href="/driver"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10"
            >
              <Navigation size={14} />
              Driver Hub
            </Link>
          </div>
        </div>

        <TripsHubClient trips={trips} rentals={rentals} />
      </div>
    </main>
  );
}

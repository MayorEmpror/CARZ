import pool from "@/lib/db";
import { estimateRentalFare } from "@/lib/hire/fare";
import {
  searchCarsParams,
  type SearchCarsArgs,
  type SearchCarsResult,
  type SearchedCar,
} from "./types";

/**
 * Run a car search.
 *
 * Every value is bound as a parameter; the model's strings are never
 * interpolated into SQL. Cars are ranked by rating and then price, and each
 * result carries a server-computed estimate for the requested dates (or a
 * single day when no dates were given).
 */
export async function executeSearchCars(
  args: SearchCarsArgs,
): Promise<SearchCarsResult> {
  const conditions: string[] = ["c.status = 'available'"];
  const values: unknown[] = [];

  if (args.max_price_per_day !== undefined) {
    values.push(args.max_price_per_day);
    conditions.push(`c.price <= $${values.length}`);
  }
  if (args.car_type) {
    values.push(`%${args.car_type}%`);
    conditions.push(`c.body_type ILIKE $${values.length}`);
  }
  if (args.transmission) {
    values.push(args.transmission);
    conditions.push(`c.transmission ILIKE $${values.length}`);
  }
  if (args.fuel) {
    values.push(args.fuel);
    conditions.push(`c.fuel_type ILIKE $${values.length}`);
  }
  if (args.seats_min !== undefined) {
    values.push(args.seats_min);
    conditions.push(`c.seats >= $${values.length}`);
  }

  if (args.start_date && args.end_date) {
    const start = new Date(`${args.start_date}T00:00:00.000Z`);
    const end = new Date(`${args.end_date}T23:59:59.000Z`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start) {
      values.push(start, end);
      const startIndex = values.length - 1;
      conditions.push(
        `NOT EXISTS (
          SELECT 1 FROM rentals r
          WHERE r.car_id = c.car_id
            AND r.status NOT IN ('cancelled', 'completed')
            AND r.start_time < $${startIndex}
            AND r.end_time > $${startIndex + 1}
        )`,
      );
    }
  }

  // `destination` and `with_driver` are accepted from the model but the
  // cars table has no pickup location or driver-assignment column, so they
  // cannot be filtered here. Filtering on them would require guessing and
  // returning wrong results, which is worse than returning all matches.
  const where = conditions.length > 1 ? `WHERE ${conditions.join(" AND ")}` : "";

  const { rows } = await pool.query<{
    car_id: number;
    make: string;
    model: string;
    year: number | null;
    body_type: string | null;
    fuel_type: string | null;
    transmission: string | null;
    price: string;
    seats: number;
    image_url: string | null;
    rating: number | string;
    rating_count: number;
  }>(
    `SELECT c.car_id, c.make, c.model, c.year, c.body_type, c.fuel_type,
            c.transmission, c.price, c.seats, c.image_url, c.rating, c.rating_count
     FROM cars c
     ${where}
     ORDER BY c.rating DESC NULLS LAST, c.price ASC
     LIMIT 20`,
    values,
  );

  let days = 1;
  if (args.start_date && args.end_date) {
    const start = new Date(`${args.start_date}T00:00:00.000Z`).getTime();
    const end = new Date(`${args.end_date}T23:59:59.000Z`).getTime();
    if (!Number.isNaN(start) && !Number.isNaN(end)) {
      days = Math.max(1, Math.ceil((end - start) / 86_400_000));
    }
  }

  const cars: SearchedCar[] = rows.map((row) => {
    const estimate = estimateRentalFare(Number(row.price), days);
    return {
      ...row,
      days,
      estimate_total: estimate.total,
    };
  });

  return { cars };
}
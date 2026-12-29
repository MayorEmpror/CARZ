import { z } from "zod";

/**
 * Parameters the model may fill in for a car search.
 *
 * The model never writes SQL and never computes a price: it only fills these
 * filters, and the server turns them into a parameterized query plus a fare
 * estimate. `destination` and `with_driver` are part of the contract, but the
 * cars table has no location or driver-assignment column, so they cannot
 * narrow results yet (see executeSearchCars).
 */
export const searchCarsParams = z.object({
  seats_min: z.number().int().min(1).max(12).optional(),
  max_price_per_day: z.number().positive().optional(),
  car_type: z.string().trim().min(1).optional(),
  transmission: z.string().trim().min(1).optional(),
  fuel: z.string().trim().min(1).optional(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  destination: z.string().trim().min(1).optional(),
  with_driver: z.boolean().optional(),
});

export type SearchCarsArgs = z.infer<typeof searchCarsParams>;

export type SearchedCar = {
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
  days: number;
  estimate_total: number;
};

export type SearchCarsResult = {
  cars: SearchedCar[];
};

export type ReadPageArgs = Record<string, never>;
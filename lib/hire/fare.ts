// Fare calculation for the hire ("Hire Driver") feature.
//
// Deliberately a pure module with no imports, for two reasons:
//
//   1. Both sides need it. The customer sees a live quote while they pick a
//      destination, and the server recomputes the same figures when the order
//      is published. If those were two implementations they would drift, and a
//      driver would eventually be shown a different number from the one the
//      customer agreed to.
//   2. The numbers end up in hire_orders.total_fare behind a CHECK constraint
//      (base + distance + service == total), so the rounding has to happen
//      before the INSERT, not in the UI.
//
// Rates match the rental form in app/showroom/[id]/services/service.tsx
// (BASE_PRICE_DEFAULT / RATE_PER_KM / SERVICE_FEE_RATE) so a customer who has
// used both parts of the app isn't quoted two different rates for the same trip.

export const HIRE_BASE_FARE = 15;
export const HIRE_RATE_PER_KM = 1.35;
export const HIRE_SERVICE_FEE_RATE = 0.1;

/** The four fare columns on hire_orders, as they'd be written to the row. */
export interface FareBreakdown {
  base_fare: number;
  distance_charge: number;
  service_fee: number;
  total_fare: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Quote a fare for a trip of `distanceKm`.
 *
 * Every component is rounded to 2dp and the total is the sum of the rounded
 * parts — NOT a separate round of the raw sum. The table's CHECK compares
 * base + distance_charge + service_fee against total_fare with a < 0.01
 * tolerance, so computing the total independently could in principle produce a
 * half-cent drift and a rejected INSERT. Summing the already-rounded parts
 * makes the constraint hold by construction.
 */
export function calculateFare(distanceKm: number): FareBreakdown {
  const km = Number(distanceKm);

  // A non-finite or non-positive distance would make the fare meaningless and
  // would trip the distance_km > 0 CHECK. Callers validate first; this is the
  // belt-and-braces that keeps a bad number out of the arithmetic.
  if (!Number.isFinite(km) || km <= 0) {
    throw new Error("A positive distance is required to price a hire");
  }

  const baseFare = round2(HIRE_BASE_FARE);
  const distanceCharge = round2(km * HIRE_RATE_PER_KM);
  const serviceFee = round2((baseFare + distanceCharge) * HIRE_SERVICE_FEE_RATE);

  return {
    base_fare: baseFare,
    distance_charge: distanceCharge,
    service_fee: serviceFee,
    total_fare: round2(baseFare + distanceCharge + serviceFee),
  };
}

/**
 * Quote a per-day rental for `days` days.
 *
 * This is the car-rental counterpart to calculateFare: that one prices a
 * hire-driver trip by distance, while a rental is priced by the car's daily
 * rate and the number of days. Keeping both in one pure module means the
 * estimate the assistant shows is the same arithmetic the booking form uses,
 * and the model never computes a price.
 */
export function estimateRentalFare(
  dailyPrice: number,
  days: number,
): { days: number; day_rate: number; subtotal: number; total: number } {
  const rate = Number(dailyPrice);
  const dayCount = Math.max(1, Math.floor(Number(days) || 1));

  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("A positive daily price is required to quote a rental");
  }

  const subtotal = round2(rate * dayCount);

  return {
    days: dayCount,
    day_rate: round2(rate),
    subtotal,
    total: subtotal,
  };
}

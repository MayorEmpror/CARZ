import pool from "@/lib/db";

/**
 * Build a short, server-side description of the page the user is on so the
 * assistant can answer "what car is this?" / "how much is this?" without the
 * client sending data it shouldn't have.
 *
 * The pathname is client-supplied, so this only ever reads public car rows and
 * returns generic labels for other pages. It never touches rentals, users or
 * any authenticated data.
 */
export async function getPageContext(pathname?: string | null): Promise<string> {
  if (!pathname) return "";

  const segments = pathname.split("?")[0].split("/").filter(Boolean);

  if (segments[0] === "showroom" && segments[1]) {
    const carId = Number(segments[1]);
    if (!Number.isInteger(carId) || carId <= 0) {
      return "Current page: a showroom car page.";
    }

    const { rows } = await pool.query<{
      make: string;
      model: string;
      year: number | null;
      seats: number;
      body_type: string | null;
      transmission: string | null;
      fuel_type: string | null;
      price: string;
      rating: number | string;
      rating_count: number;
    }>(
      `SELECT make, model, year, seats, body_type, transmission, fuel_type,
              price, rating, rating_count
       FROM cars
       WHERE car_id = $1`,
      [carId],
    );

    if (rows.length === 0) {
      return "Current page: a showroom car page, but that car is not available.";
    }

    const car = rows[0];
    return (
      `Current page: showroom detail for ${car.make} ${car.model} ` +
      `(${car.year ?? "unknown year"}). ${car.seats} seats, ` +
      `${car.body_type ?? "unknown body"}, ${car.transmission ?? "unknown transmission"}, ` +
      `${car.fuel_type ?? "unknown fuel"}, $${Number(car.price).toLocaleString()} per day, ` +
      `rated ${car.rating}/5 from ${car.rating_count} reviews.`
    );
  }

  if (segments[0] === "showroom") {
    return "Current page: the car showroom listing.";
  }
  if (segments[0] === "driver") return "Current page: the driver dashboard.";
  if (segments[0] === "dashboard") return "Current page: the customer dashboard.";
  if (segments[0] === "admin") return "Current page: the admin dashboard.";
  if (segments[0] === "rentals") return "Current page: a rental or booking page.";
  return "";
}
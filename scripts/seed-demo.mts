/**
 * Idempotent demo seed for CARZ.
 *
 * Creates a small, coherent cast: 3 owners, 4 drivers, 5 customers, 15 cars,
 * six completed rentals with paid receipts, and three active trips. Every row
 * belongs to an @demo.example.com account, so re-running the script resets only
 * demo-owned data and leaves real data untouched.
 *
 * Run from the repo root:
 *
 *   pnpm run seed:demo
 *
 * The schema must already exist (see scripts/migrate.mts / Database/full-setup.sql).
 * The demo password is "demo1234" for every account.
 *
 * The fare figures come from lib/hire/fare.ts, the same module the production
 * hire flow uses, so the seeded receipts are priced by the same rules as a
 * real booking instead of hardcoded numbers.
 */

import fs from "node:fs";
import bcrypt from "bcrypt";
import { Pool, type PoolClient } from "pg";
import { calculateFare } from "../lib/hire/fare";

const DEMO_PASSWORD="demo1234";
const DEMO_DOMAIN = "demo.example.com";

interface SeedUser {
  full_name: string;
  email: string;
  phone: string;
  role: "owner" | "driver" | "customer";
}

interface SeedCar {
  owner: number;
  make: string;
  model: string;
  year: number;
  body_type: string;
  fuel_type: string;
  transmission: string;
  price: number;
  status: "available" | "rented";
  image: string;
  rating: number;
  rating_count: number;
}

interface SeedPlace {
  label: string;
  latitude: number;
  longitude: number;
}

interface SeedRental {
  customer: number;
  car: number;
  start: Date;
  end: Date;
  distanceKm: number;
  durationMin: number;
  status: "completed" | "active";
  pickup: SeedPlace;
  dropoff: SeedPlace;
}

interface InsertedRental {
  rentalId: number;
  total: number;
}

const owners: SeedUser[] = [
  { full_name: "Ali Hassan", email: "owner1@demo.example.com", phone: "+1 555 0101", role: "owner" },
  { full_name: "Sana Ahmed", email: "owner2@demo.example.com", phone: "+1 555 0102", role: "owner" },
  { full_name: "Usman Khan", email: "owner3@demo.example.com", phone: "+1 555 0103", role: "owner" },
];

const drivers: SeedUser[] = [
  { full_name: "Imran Shah", email: "driver1@demo.example.com", phone: "+1 555 0201", role: "driver" },
  { full_name: "Sana Yousuf", email: "driver2@demo.example.com", phone: "+1 555 0202", role: "driver" },
  { full_name: "Bilal Ahmed", email: "driver3@demo.example.com", phone: "+1 555 0203", role: "driver" },
  { full_name: "Zainab Raza", email: "driver4@demo.example.com", phone: "+1 555 0204", role: "driver" },
];

const customers: SeedUser[] = [
  { full_name: "Ayesha Khan", email: "customer1@demo.example.com", phone: "+1 555 0301", role: "customer" },
  { full_name: "Hamza Siddiqui", email: "customer2@demo.example.com", phone: "+1 555 0302", role: "customer" },
  { full_name: "Maryam Farooq", email: "customer3@demo.example.com", phone: "+1 555 0303", role: "customer" },
  { full_name: "Ahmed Ali", email: "customer4@demo.example.com", phone: "+1 555 0304", role: "customer" },
  { full_name: "Fatima Noor", email: "customer5@demo.example.com", phone: "+1 555 0305", role: "customer" },
];

const cars: SeedCar[] = [
  { owner: 0, make: "Toyota", model: "Camry", year: 2022, body_type: "Sedan", fuel_type: "Petrol", transmission: "Automatic", price: 85000, status: "available", image: "/Images/Image_1.png", rating: 4.7, rating_count: 120 },
  { owner: 0, make: "Honda", model: "CR-V", year: 2023, body_type: "SUV", fuel_type: "Petrol", transmission: "Automatic", price: 120000, status: "available", image: "/Images/Image_2.png", rating: 4.5, rating_count: 80 },
  { owner: 0, make: "Tesla", model: "Model 3", year: 2023, body_type: "Sedan", fuel_type: "Electric", transmission: "Automatic", price: 150000, status: "available", image: "/Images/Image_3.png", rating: 4.9, rating_count: 210 },
  { owner: 0, make: "BMW", model: "X5", year: 2021, body_type: "SUV", fuel_type: "Diesel", transmission: "Automatic", price: 200000, status: "available", image: "/Images/Image_4.png", rating: 4.6, rating_count: 65 },
  { owner: 0, make: "Mercedes", model: "C-Class", year: 2022, body_type: "Sedan", fuel_type: "Petrol", transmission: "Automatic", price: 130000, status: "available", image: "/Images/Image_5.png", rating: 4.8, rating_count: 95 },
  { owner: 1, make: "Toyota", model: "Hilux", year: 2021, body_type: "Truck", fuel_type: "Diesel", transmission: "Manual", price: 95000, status: "available", image: "/Images/Image_6.png", rating: 4.4, rating_count: 40 },
  { owner: 1, make: "Ford", model: "Explorer", year: 2022, body_type: "SUV", fuel_type: "Petrol", transmission: "Automatic", price: 140000, status: "available", image: "/Images/Image_7.png", rating: 4.6, rating_count: 70 },
  { owner: 1, make: "Hyundai", model: "Elantra", year: 2023, body_type: "Sedan", fuel_type: "Petrol", transmission: "Automatic", price: 70000, status: "available", image: "/Images/Image_8.png", rating: 4.3, rating_count: 55 },
  { owner: 1, make: "Nissan", model: "Patrol", year: 2020, body_type: "SUV", fuel_type: "Petrol", transmission: "Automatic", price: 180000, status: "available", image: "/Images/Image_1.png", rating: 4.5, rating_count: 35 },
  { owner: 1, make: "Kia", model: "Sportage", year: 2023, body_type: "SUV", fuel_type: "Hybrid", transmission: "Automatic", price: 110000, status: "available", image: "/Images/Image_2.png", rating: 4.7, rating_count: 88 },
  { owner: 2, make: "Suzuki", model: "Swift", year: 2022, body_type: "Hatchback", fuel_type: "Petrol", transmission: "Manual", price: 45000, status: "available", image: "/Images/Image_3.png", rating: 4.2, rating_count: 30 },
  { owner: 2, make: "Toyota", model: "Fiorino", year: 2021, body_type: "Van", fuel_type: "Petrol", transmission: "Manual", price: 60000, status: "available", image: "/Images/Image_4.png", rating: 4.0, rating_count: 20 },
  { owner: 2, make: "Honda", model: "Accord", year: 2022, body_type: "Sedan", fuel_type: "Petrol", transmission: "Automatic", price: 100000, status: "available", image: "/Images/Image_5.png", rating: 4.6, rating_count: 75 },
  { owner: 2, make: "MG", model: "ZS", year: 2023, body_type: "SUV", fuel_type: "Petrol", transmission: "Automatic", price: 90000, status: "available", image: "/Images/Image_6.png", rating: 4.4, rating_count: 50 },
  { owner: 2, make: "Renault", model: "Duster", year: 2022, body_type: "SUV", fuel_type: "Petrol", transmission: "Manual", price: 80000, status: "rented", image: "/Images/Image_7.png", rating: 4.3, rating_count: 45 },
];

const places: Record<string, SeedPlace> = {
  downtown: { label: "Downtown Manhattan", latitude: 40.7128, longitude: -74.006 },
  centralPark: { label: "Central Park", latitude: 40.7829, longitude: -73.9654 },
  jfk: { label: "JFK Airport", latitude: 40.6413, longitude: -73.7781 },
  brooklyn: { label: "Brooklyn Bridge", latitude: 40.7061, longitude: -73.9969 },
  newark: { label: "Newark Liberty", latitude: 40.6895, longitude: -74.1745 },
};

const now = Date.now();
const daysAgo = (days: number) => new Date(now - days * 86_400_000);
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
const daysFromNow = (days: number) => new Date(now + days * 86_400_000);

// Six completed rentals, one per customer plus a repeat for the first customer.
// The three active trips use the cars marked "rented" above and are dated
// relative to "now" so the demo stays live for a few days after seeding.
const pastRentals: SeedRental[] = [
  { customer: 0, car: 1, start: daysAgo(30), end: new Date(daysAgo(30).getTime() + 3 * 86_400_000), distanceKm: 60, durationMin: 4320, status: "completed", pickup: places.downtown, dropoff: places.centralPark },
  { customer: 1, car: 2, start: daysAgo(28), end: new Date(daysAgo(28).getTime() + 4 * 86_400_000), distanceKm: 120, durationMin: 5760, status: "completed", pickup: places.jfk, dropoff: places.downtown },
  { customer: 2, car: 3, start: daysAgo(25), end: new Date(daysAgo(25).getTime() + 2 * 86_400_000), distanceKm: 40, durationMin: 2880, status: "completed", pickup: places.centralPark, dropoff: places.brooklyn },
  { customer: 3, car: 4, start: daysAgo(22), end: new Date(daysAgo(22).getTime() + 3 * 86_400_000), distanceKm: 90, durationMin: 4320, status: "completed", pickup: places.brooklyn, dropoff: places.newark },
  { customer: 4, car: 6, start: daysAgo(20), end: new Date(daysAgo(20).getTime() + 5 * 86_400_000), distanceKm: 150, durationMin: 7200, status: "completed", pickup: places.newark, dropoff: places.jfk },
  { customer: 0, car: 7, start: daysAgo(18), end: new Date(daysAgo(18).getTime() + 1 * 86_400_000), distanceKm: 25, durationMin: 1440, status: "completed", pickup: places.downtown, dropoff: places.brooklyn },
];

const activeRentals: SeedRental[] = [
  { customer: 0, car: 0, start: hoursAgo(2), end: daysFromNow(2), distanceKm: 45, durationMin: 4320, status: "active", pickup: places.downtown, dropoff: places.centralPark },
  { customer: 1, car: 5, start: hoursAgo(1), end: daysFromNow(1), distanceKm: 20, durationMin: 1440, status: "active", pickup: places.jfk, dropoff: places.downtown },
  { customer: 2, car: 14, start: hoursAgo(3), end: daysFromNow(3), distanceKm: 80, durationMin: 5760, status: "active", pickup: places.centralPark, dropoff: places.newark },
];

const allUsers: SeedUser[] = [...owners, ...drivers, ...customers];

function getConnectionString(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  const envPath = ".env.local";
  if (!fs.existsSync(envPath)) {
    throw new Error("Set DATABASE_URL, or create .env.local with a DATABASE_URL");
  }

  const contents = fs.readFileSync(envPath, "utf8");
  const match = contents.match(/^\s*DATABASE_URL\s*=\s*"?([^"\n]*)"?\s*$/m);
  if (!match) throw new Error("DATABASE_URL not found in .env.local");
  return match[1];
}

async function resetDemoData(client: PoolClient): Promise<void> {
  const pattern = `%@${DEMO_DOMAIN}`;

  // Children first: payments, then purchases, then rentals, then cars/profiles,
  // then the users themselves. The ON DELETE CASCADE rules would handle some of
  // this, but the explicit order keeps the intent obvious and works even if a
  // future migration changes a cascade.
  const payments = await client.query(
    `DELETE FROM public.payments
     WHERE rental_id IN (
       SELECT r.rental_id FROM public.rentals r
       JOIN public.users u ON r.customer_id = u.user_id
       WHERE u.email LIKE $1
     )
     OR purchase_id IN (
       SELECT p.purchase_id FROM public.purchases p
       JOIN public.users u ON p.customer_id = u.user_id
       WHERE u.email LIKE $1
     )
     OR rental_id IN (
       SELECT r.rental_id FROM public.rentals r
       JOIN public.cars c ON r.car_id = c.car_id
       JOIN public.users u ON c.owner_id = u.user_id
       WHERE u.email LIKE $1
     )
     OR purchase_id IN (
       SELECT p.purchase_id FROM public.purchases p
       JOIN public.cars c ON p.car_id = c.car_id
       JOIN public.users u ON c.owner_id = u.user_id
       WHERE u.email LIKE $1
     )`,
    [pattern]
  );

  const purchases = await client.query(
    `DELETE FROM public.purchases
     WHERE customer_id IN (SELECT user_id FROM public.users WHERE email LIKE $1)
        OR car_id IN (
          SELECT c.car_id FROM public.cars c
          JOIN public.users u ON c.owner_id = u.user_id
          WHERE u.email LIKE $1
        )`,
    [pattern]
  );

  const rentals = await client.query(
    `DELETE FROM public.rentals
     WHERE customer_id IN (SELECT user_id FROM public.users WHERE email LIKE $1)
        OR car_id IN (
          SELECT c.car_id FROM public.cars c
          JOIN public.users u ON c.owner_id = u.user_id
          WHERE u.email LIKE $1
        )`,
    [pattern]
  );

  const removedCars = await client.query(
    `DELETE FROM public.cars
     WHERE owner_id IN (SELECT user_id FROM public.users WHERE email LIKE $1)`,
    [pattern]
  );

  const removedProfiles = await client.query(
    `DELETE FROM public.driver_profiles
     WHERE driver_id IN (SELECT user_id FROM public.users WHERE email LIKE $1)`,
    [pattern]
  );

  const removedUsers = await client.query(
    `DELETE FROM public.users WHERE email LIKE $1`,
    [pattern]
  );

  console.log(
    `Reset ${removedUsers.rowCount} demo users, ${removedCars.rowCount} demo cars, ` +
      `${removedProfiles.rowCount} driver profiles, ${rentals.rowCount} rentals, ` +
      `${purchases.rowCount} purchases, ${payments.rowCount} payments.`
  );
}

async function insertUsers(
  client: PoolClient,
  passwordHash: string
): Promise<Map<string, number>> {
  for (const user of allUsers) {
    await client.query(
      `INSERT INTO public.users (full_name, email, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.full_name, user.email, user.phone, passwordHash, user.role]
    );
  }

  // Resolve the generated ids by email rather than assuming they start at 1.
  // On a re-run the sequences have moved, and hardcoding ids would quietly
  // attach rentals and cars to the wrong accounts.
  const result = await client.query<{ user_id: number; email: string }>(
    `SELECT user_id, email FROM public.users WHERE email LIKE $1`,
    [`%@${DEMO_DOMAIN}`]
  );

  return new Map(result.rows.map((row) => [row.email, row.user_id]));
}

function seatsFor(bodyType: string): number {
  // Demo fleet defaults by body type; real cars should carry an explicit
  // seat count from the listing form.
  switch (bodyType) {
    case "Van":
      return 8;
    case "Truck":
      return 3;
    case "SUV":
      return 7;
    default:
      return 5;
  }
}

async function insertCars(
  client: PoolClient,
  ownerIds: number[]
): Promise<number[]> {
  const ids: number[] = [];

  for (const car of cars) {
    const result = await client.query<{ car_id: number }>(
      `INSERT INTO public.cars
         (owner_id, make, model, year, body_type, fuel_type, transmission, seats,
          price, status, image_url, rating, rating_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING car_id`,
      [
        ownerIds[car.owner],
        car.make,
        car.model,
        car.year,
        car.body_type,
        car.fuel_type,
        car.transmission,
        seatsFor(car.body_type),
        car.price,
        car.status,
        car.image,
        car.rating,
        car.rating_count,
      ]
    );
    ids.push(result.rows[0].car_id);
  }

  return ids;
}

async function insertRental(
  client: PoolClient,
  rental: SeedRental,
  customerId: number,
  carId: number
): Promise<InsertedRental> {
  // The same shared fare module used by /api/rentals and the hire flow. The
  // seeded receipt is therefore consistent with what the app would quote.
  const fare = calculateFare(rental.distanceKm);

  const result = await client.query<{ rental_id: number }>(
    `INSERT INTO public.rentals
       (customer_id, car_id, start_time, end_time, total_amount, status,
        pickup_location, pickup_latitude, pickup_longitude,
        dropoff_location, dropoff_latitude, dropoff_longitude,
        distance_km, estimated_duration, base_price, distance_charge, service_fee,
        confirmed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING rental_id`,
    [
      customerId,
      carId,
      rental.start,
      rental.end,
      fare.total_fare,
      rental.status,
      rental.pickup.label,
      rental.pickup.latitude,
      rental.pickup.longitude,
      rental.dropoff.label,
      rental.dropoff.latitude,
      rental.dropoff.longitude,
      rental.distanceKm,
      rental.durationMin,
      fare.base_fare,
      fare.distance_charge,
      fare.service_fee,
      rental.start,
    ]
  );

  return { rentalId: result.rows[0].rental_id, total: fare.total_fare };
}

async function insertRentalPayment(
  client: PoolClient,
  rental: InsertedRental,
  paidAt: Date
): Promise<void> {
  await client.query(
    `INSERT INTO public.payments
       (rental_id, amount, payment_method, payment_date, status, transaction_ref)
     VALUES ($1, $2, 'card', $3, 'paid', $4)`,
    [rental.rentalId, rental.total, paidAt, `demo-rental-${rental.rentalId}`]
  );
}

async function insertDriverProfiles(
  client: PoolClient,
  driverIds: number[]
): Promise<void> {
  const profiles = [
    { id: 0, label: "Downtown Manhattan", latitude: 40.7128, longitude: -74.006, radius: 40 },
    { id: 1, label: "Upper East Side", latitude: 40.7306, longitude: -73.9866, radius: 25 },
    { id: 2, label: "Jersey City", latitude: 40.7178, longitude: -74.0431, radius: 50 },
    { id: 3, label: "Brooklyn", latitude: 40.6485, longitude: -73.9405, radius: 35 },
  ];

  for (const profile of profiles) {
    await client.query(
      `INSERT INTO public.driver_profiles
         (driver_id, home_label, home_latitude, home_longitude,
          service_radius_km, is_available, onboarded_via)
       VALUES ($1, $2, $3, $4, $5, TRUE, 'seed')`,
      [driverIds[profile.id], profile.label, profile.latitude, profile.longitude, profile.radius]
    );
  }
}

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: getConnectionString() });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await resetDemoData(client);

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
    const userIds = await insertUsers(client, passwordHash);

    // Demo accounts: owner1 is pro (unlimited, short delay); the rest are
    // free with 3 credits and the long delay.
    await client.query(
      `UPDATE public.users
       SET analysis_plan = CASE WHEN email = 'owner1@demo.example.com' THEN 'pro' ELSE 'free' END,
           analysis_credits = CASE WHEN email = 'owner1@demo.example.com' THEN 999 ELSE 3 END,
           analysis_credits_reset_at = NOW() + INTERVAL '24 hours'
       WHERE email LIKE $1`,
      [`%@${DEMO_DOMAIN}`],
    );

    const idFor = (email: string): number => {
      const id = userIds.get(email);
      if (id === undefined) throw new Error(`Missing demo user: ${email}`);
      return id;
    };

    const ownerIds = owners.map((owner) => idFor(owner.email));
    const customerIds = customers.map((customer) => idFor(customer.email));
    const driverIds = drivers.map((driver) => idFor(driver.email));

    const carIds = await insertCars(client, ownerIds);
    await insertDriverProfiles(client, driverIds);

    // Past rentals get a paid receipt; active trips are in progress and have
    // no receipt yet, which is the honest state of an active rental.
    for (const rental of pastRentals) {
      const inserted = await insertRental(
        client,
        rental,
        customerIds[rental.customer],
        carIds[rental.car]
      );
      await insertRentalPayment(client, inserted, rental.end);
    }

    for (const rental of activeRentals) {
      await insertRental(
        client,
        rental,
        customerIds[rental.customer],
        carIds[rental.car]
      );
    }

    await client.query("COMMIT");

    console.log(
      `Demo seed complete: ${allUsers.length} users ` +
        `(${owners.length} owners, ${drivers.length} drivers, ${customers.length} customers), ` +
        `${cars.length} cars, ${pastRentals.length} past rentals with receipts, ` +
        `${activeRentals.length} active trips.`
    );
    console.log(`Demo password: ${DEMO_PASSWORD}`);
    console.log(`Customer login: ${customers[0].email}`);
    console.log(`Owner login:   ${owners[0].email}`);
    console.log(`Driver login:  ${drivers[0].email}`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Demo seed failed:", error);
  process.exitCode = 1;
});
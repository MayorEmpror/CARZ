/**
 * Apply CARZ's schema to the database in DATABASE_URL (or .env.local).
 *
 *   pnpm run migrate
 *
 * The full setup is a fresh-database schema. On an empty database it creates
 * every table (core + hire + carpool + driver profiles + the Stripe column).
 * On a database that already has the core tables it skips that file and
 * reapplies the small idempotent feature migrations, then enforces the users
 * constraints. Running it any number of times is safe.
 */

import fs from "node:fs";
import { Client } from "pg";

const FEATURE_MIGRATIONS = [
  "Database/hire.sql",
  "Database/carpool.sql",
  "Database/driver_profiles.sql",
  "Database/seats.sql",
  "Database/stripe-payment-intent.sql",
  "Database/specialist-credits.sql",
];

// Older databases (and Database/schema.sql) used UNIQUE(email) and a role
// check without 'driver'. The app needs one account per (email, role) so a
// person can be both an owner and a customer, and needs the driver role.
// This block is a no-op on a fresh full-setup and repairs old databases.
const USERS_CONSTRAINT_FIX = `
DO $$
DECLARE
  single_unique text;
  role_check text;
BEGIN
  SELECT c.conname INTO single_unique
  FROM pg_constraint c
  WHERE c.conrelid = 'public.users'::regclass
    AND c.contype = 'u'
    AND array_length(c.conkey, 1) = 1
    AND (
      SELECT a.attname
      FROM pg_attribute a
      WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    ) = 'email';

  IF single_unique IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.users DROP CONSTRAINT %I', single_unique);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = 'public.users'::regclass
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 2
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      ) IN ('email', 'role')
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[2]
      ) IN ('email', 'role')
  ) THEN
    ALTER TABLE public.users ADD CONSTRAINT users_email_role_key UNIQUE (email, role);
  END IF;

  SELECT pg_get_constraintdef(c.oid) INTO role_check
  FROM pg_constraint c
  WHERE c.conrelid = 'public.users'::regclass
    AND c.contype = 'c'
    AND c.conname = 'users_role_check';

  IF role_check IS NOT NULL AND role_check NOT LIKE '%driver%' THEN
    ALTER TABLE public.users DROP CONSTRAINT users_role_check;
    ALTER TABLE public.users ADD CONSTRAINT users_role_check
      CHECK (role IN ('customer', 'driver', 'owner'));
  END IF;
END $$;
`;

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

async function main(): Promise<void> {
  const client = new Client({ connectionString: getConnectionString() });
  await client.connect();

  try {
    const { rows } = await client.query<{ users: string; rentals: string }>(
      "SELECT to_regclass('public.users') AS users, to_regclass('public.rentals') AS rentals"
    );

    if (rows[0].users && rows[0].rentals) {
      console.log("Core schema already present; skipping full-setup.sql");
    } else {
      const setup = fs.readFileSync("Database/full-setup.sql", "utf8");
      await client.query(setup);
      console.log("Applied Database/full-setup.sql");
    }

    for (const file of FEATURE_MIGRATIONS) {
      await client.query(fs.readFileSync(file, "utf8"));
      console.log(`Applied ${file}`);
    }

    await client.query(USERS_CONSTRAINT_FIX);
    console.log("Ensured users(email, role) uniqueness and the driver role check.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Migration failed:", error);
  process.exitCode = 1;
});
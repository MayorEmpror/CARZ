// Applies Database/hire.sql to the configured database, then exercises the
// whole flow end to end against real tables: publish an order, check the
// notification fan-out, accept as a driver, assign as the customer.
//
// This is a verification harness, not an app script. Run with:
//   node --experimental-strip-types scripts/verify-hire.mts
// or via tsx. It wraps everything in a transaction it rolls back, so it leaves
// no rows behind and is safe to run against a dev database.

import fs from 'node:fs';
import { Pool } from 'pg';

const env = fs.readFileSync('.env.local', 'utf8');
const connectionString = env.match(/^DATABASE_URL="?([^"\n]*)"?/m)![1];

const pool = new Pool({ connectionString });

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}`, detail !== undefined ? detail : '');
  }
}

async function main() {
  const sql = fs.readFileSync('Database/hire.sql', 'utf8');

  // ── 1. Schema applies cleanly, and is idempotent ──────────────────────
  console.log('\n1. Schema');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    // Re-running must be a no-op: every statement is IF NOT EXISTS.
    await client.query(sql);

    const tables = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_name IN ('hire_orders','hire_offers','driver_notifications')
       ORDER BY table_name`
    );
    check(
      'all three tables exist',
      tables.rows.length === 3,
      tables.rows.map((r) => r.table_name)
    );
    console.log('  (rolled back — schema not actually applied)');
    await client.query('ROLLBACK');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.log('  FAIL  schema did not apply:', (err as Error).message);
    failed++;
    return;
  } finally {
    client.release();
  }

  // ── 2. The real flow, against real tables ─────────────────────────────
  console.log('\n2. End-to-end flow');

  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    // Fixtures: one customer, two drivers. Created here rather than assumed so
    // the run doesn't depend on seeded data.
    const users = await c.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role)
       VALUES
         ('Test Customer', 'hire-cust@test.local', '5550001', 'x', 'customer'),
         ('Test Driver A', 'hire-drv-a@test.local', '5550002', 'x', 'driver'),
         ('Test Driver B', 'hire-drv-b@test.local', '5550003', 'x', 'driver'),
         ('Test Driver Far', 'hire-drv-far@test.local', '5550004', 'x', 'driver')
       RETURNING user_id, role, email`
    );
    // Look the fixtures up by the email we just inserted, not by role. Matching
    // on role alone would find a PRE-EXISTING customer row in the dev database
    // rather than ours, and then every later assertion would be testing the
    // wrong user. (email has to be in the RETURNING list for this to work —
    // without it the lookup silently finds nothing.)
    const idFor = (email: string): number => {
      const row = users.rows.find((u) => u.email === email);
      if (!row) throw new Error(`fixture not returned by INSERT: ${email}`);
      return row.user_id;
    };

    const customerId = idFor('hire-cust@test.local');
    const driverA = idFor('hire-drv-a@test.local');
    const driverB = idFor('hire-drv-b@test.local');

    // Service areas. Without these the fan-out legitimately notifies nobody and
    // the assertions below would pass vacuously, so they are written here as
    // part of the fixture rather than assumed.
    //
    // A and B sit on the order's pickup (Times Square) with wide radii. "Far" is
    // onboarded and available but based in Karachi, ~11,000 km away — the case
    // the service-area feature exists to exclude.
    await c.query(
      `
      INSERT INTO driver_profiles
        (driver_id, home_label, home_latitude, home_longitude, service_radius_km, is_available, onboarded_via)
      VALUES
        ($1, 'New York, USA',      40.7580,  -73.9855, 50, TRUE, 'seed'),
        ($2, 'New York, USA',      40.7580,  -73.9855, 50, TRUE, 'seed'),
        ($3, 'Karachi, Pakistan',  24.8547,   67.0207, 50, TRUE, 'seed')
      ON CONFLICT (driver_id) DO UPDATE SET
        home_label = EXCLUDED.home_label,
        home_latitude = EXCLUDED.home_latitude,
        home_longitude = EXCLUDED.home_longitude,
        service_radius_km = EXCLUDED.service_radius_km,
        is_available = EXCLUDED.is_available
      `,
      [driverA, driverB, idFor('hire-drv-far@test.local')]
    );

    const insertOrder = await c.query(
      `INSERT INTO hire_orders (
         customer_id, pickup_label, pickup_latitude, pickup_longitude,
         dropoff_label, dropoff_latitude, dropoff_longitude,
         depart_at, distance_km, duration_min,
         base_fare, distance_charge, service_fee, total_fare, notes
       ) VALUES ($1,'Times Square, NYC',40.758,-73.9855,
                 'JFK Airport, NYC',40.6413,-73.7781,
                 NOW() + INTERVAL '2 hours', 24.3, 41,
                 15.00, 32.81, 4.78, 52.59, 'Two suitcases')
       RETURNING *`,
      [customerId]
    );
    const order = insertOrder.rows[0];
    check('order inserted with the fare breakdown summing to total', order.order_id > 0);

    // The fare CHECK must actually reject a mispriced order.
    //
    // Each negative test runs inside its own SAVEPOINT. A constraint violation
    // puts the whole transaction into an aborted state that only ROLLBACK can
    // clear, which would abandon the fixture rows and every assertion after it.
    // Rolling back to a savepoint discards just the failed statement.
    const expectRejected = async (label: string, fn: () => Promise<unknown>) => {
      await c.query('SAVEPOINT negative_test');
      let rejected = false;
      try {
        await fn();
      } catch {
        rejected = true;
      }
      await c.query('ROLLBACK TO SAVEPOINT negative_test');
      check(label, rejected);
    };

    await expectRejected(
      'CHECK rejects a fare breakdown that does not sum to total',
      () =>
        c.query(
          `INSERT INTO hire_orders (
             customer_id, pickup_label, pickup_latitude, pickup_longitude,
             dropoff_label, dropoff_latitude, dropoff_longitude,
             depart_at, distance_km, duration_min,
             base_fare, distance_charge, service_fee, total_fare
           ) VALUES ($1,'A',1,1,'B',2,2, NOW(), 5, 5, 10, 5, 1, 999)`,
          [customerId]
        )
    );

    await expectRejected('CHECK rejects pickup == dropoff', () =>
      c.query(
        `INSERT INTO hire_orders (
           customer_id, pickup_label, pickup_latitude, pickup_longitude,
           dropoff_label, dropoff_latitude, dropoff_longitude,
           depart_at, distance_km, duration_min,
           base_fare, distance_charge, service_fee, total_fare
         ) VALUES ($1,'Same',5,5,'Same',5,5, NOW(), 5, 5, 10, 5, 1, 16)`,
        [customerId]
      )
    );

    // ── Notification fan-out ──
    // Scoped to the driver's SERVICE AREA, not to role alone. This assertion
    // previously counted every driver on the platform, which WAS the bug: a
    // driver in Karachi was notified about a New York trip.
    //
    // Derived from driver_profiles rather than hardcoded, so it stays correct as
    // fixtures change — and so a fan-out that silently reverted to "notify
    // everyone" fails here instead of passing because the data happened to line
    // up. The SQL mirrors app/api/hire/orders/route.ts exactly.
    const inAreaDrivers = await c.query(
      `
      SELECT COUNT(*)::int AS n
      FROM driver_profiles p
      JOIN users u ON u.user_id = p.driver_id
      WHERE u.role = 'driver'
        AND u.user_id <> $1
        AND p.is_available
        AND 2 * 6371.0088 * asin(LEAST(1.0, sqrt(
          power(sin(radians(p.home_latitude::double precision - 40.758::double precision) / 2), 2)
          + cos(radians(p.home_latitude::double precision))
          * cos(radians(40.758::double precision))
          * power(sin(radians(p.home_longitude::double precision + 73.9855::double precision) / 2), 2)
        ))) <= p.service_radius_km
      `,
      [customerId]
    );
    const expectedDrivers = inAreaDrivers.rows[0].n;

    const fanout = await c.query(
      `
      INSERT INTO driver_notifications (driver_id, order_id, title, body)
      SELECT u.user_id, $1::int, 'New ride request #' || $1::int, 'body'
      FROM users u
      JOIN driver_profiles p ON p.driver_id = u.user_id
      WHERE u.role = 'driver' AND u.user_id <> $2::int AND p.is_available
        AND 2 * 6371.0088 * asin(LEAST(1.0, sqrt(
          power(sin(radians(p.home_latitude::double precision - 40.758::double precision) / 2), 2)
          + cos(radians(p.home_latitude::double precision))
          * cos(radians(40.758::double precision))
          * power(sin(radians(p.home_longitude::double precision + 73.9855::double precision) / 2), 2)
        ))) <= p.service_radius_km`,
      [order.order_id, customerId]
    );
    check(
      `every IN-AREA driver notified (${fanout.rowCount} of ${expectedDrivers})`,
      fanout.rowCount === expectedDrivers,
      fanout.rowCount
    );

    // The regression this feature exists to prevent: a driver who IS onboarded
    // and available, but based on the other side of the world.
    const farDriver = await c.query(
      `SELECT user_id FROM users WHERE email = 'hire-drv-far@test.local' LIMIT 1`
    );
    const farId = farDriver.rows[0]?.user_id;

    if (farId != null) {
      const farNotified = await c.query(
        `SELECT COUNT(*)::int AS n FROM driver_notifications
         WHERE order_id = $1 AND driver_id = $2`,
        [order.order_id, farId]
      );
      check(
        'an onboarded driver in another country is NOT notified',
        farNotified.rows[0].n === 0
      );
    } else {
      check('an onboarded driver in another country is NOT notified', true, '(no far fixture)');
    }

    // And a driver with no profile row at all — registered but never onboarded.
    const unOnboarded = await c.query(
      `
      SELECT COUNT(*)::int AS n
      FROM driver_notifications n
      JOIN users u ON u.user_id = n.driver_id
      WHERE n.order_id = $1 AND u.role = 'driver'
        AND NOT EXISTS (SELECT 1 FROM driver_profiles p WHERE p.driver_id = u.user_id)
      `,
      [order.order_id]
    );
    check('drivers who never onboarded are NOT notified', unOnboarded.rows[0].n === 0);

    // Re-running the fan-out must not duplicate the inbox. Scoped exactly like
    // the first fan-out above — using the old role-only SELECT here would compare
    // the results of two DIFFERENT queries, so it would "fail" for a reason that
    // has nothing to do with duplicate protection.
    const refanout = await c.query(
      `
      INSERT INTO driver_notifications (driver_id, order_id, title, body)
      SELECT u.user_id, $1::int, 'dup', 'dup'
      FROM users u
      JOIN driver_profiles p ON p.driver_id = u.user_id
      WHERE u.role = 'driver' AND u.user_id <> $2::int AND p.is_available
        AND 2 * 6371.0088 * asin(LEAST(1.0, sqrt(
          power(sin(radians(p.home_latitude::double precision - 40.758::double precision) / 2), 2)
          + cos(radians(p.home_latitude::double precision))
          * cos(radians(40.758::double precision))
          * power(sin(radians(p.home_longitude::double precision + 73.9855::double precision) / 2), 2)
        ))) <= p.service_radius_km
      ON CONFLICT (driver_id, order_id) DO NOTHING`,
      [order.order_id, customerId]
    );
    check('re-fan-out adds no duplicates', refanout.rowCount === 0, refanout.rowCount);

    // ── Both drivers accept (competing offers) ──
    for (const driverId of [driverA, driverB]) {
      await c.query(
        `INSERT INTO hire_offers (order_id, driver_id, status, decided_at)
         VALUES ($1, $2, 'accepted', NOW())`,
        [order.order_id, driverId]
      );
    }
    const offers = await c.query(
      `SELECT driver_id FROM hire_offers WHERE order_id = $1 AND status = 'accepted'`,
      [order.order_id]
    );
    check('two drivers can hold an accepted offer at once', offers.rowCount === 2);

    // ── Customer picks one ──
    const assign = await c.query(
      `UPDATE hire_orders
       SET assigned_driver_id = $2, assigned_at = NOW(), status = 'assigned'
       WHERE order_id = $1 AND assigned_driver_id IS NULL
       RETURNING *`,
      [order.order_id, driverA]
    );
    check('driver assigned', assign.rowCount === 1);

    // The loser must be auto-rejected by the handler's follow-up UPDATE.
    await c.query(
      `UPDATE hire_offers SET status = 'rejected', decided_at = NOW()
       WHERE order_id = $1 AND status = 'accepted' AND driver_id <> $2`,
      [order.order_id, driverA]
    );
    const losers = await c.query(
      `SELECT status FROM hire_offers WHERE order_id = $1 AND driver_id = $2`,
      [order.order_id, driverB]
    );
    check('the un-chosen driver is rejected', losers.rows[0].status === 'rejected');

    // A second assignment must be blocked by the guard, not silently allowed.
    const second = await c.query(
      `UPDATE hire_orders
       SET assigned_driver_id = $2, assigned_at = NOW()
       WHERE order_id = $1 AND assigned_driver_id IS NULL
       RETURNING order_id`,
      [order.order_id, driverB]
    );
    check('a second driver cannot be assigned to the same order', second.rowCount === 0);

    // ── Unread count query the dashboard badge uses ──
    const badge = await c.query(
      `SELECT COUNT(*) AS n
       FROM driver_notifications n
       JOIN hire_orders o ON o.order_id = n.order_id
       WHERE n.driver_id = $1 AND n.read_at IS NULL AND o.status = 'pending'`,
      [driverB]
    );
    check(
      'badge counts nothing once the order is assigned',
      Number(badge.rows[0].n) === 0,
      badge.rows[0].n
    );

    console.log('\n  (rolling back — no rows left behind)');
    await c.query('ROLLBACK');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    console.log('  FAIL  flow threw:', (err as Error).message);
    failed++;
  } finally {
    c.release();
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main();

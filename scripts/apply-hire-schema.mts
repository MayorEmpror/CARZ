// Applies Database/hire.sql to the configured database. Idempotent — every
// statement in the schema is IF NOT EXISTS, so re-running is safe.
//
//   npx tsx scripts/apply-hire-schema.mts

import fs from 'node:fs';
import { Pool } from 'pg';

const env = fs.readFileSync('.env.local', 'utf8');
const pool = new Pool({
  connectionString: env.match(/^DATABASE_URL="?([^"\n]*)"?/m)![1],
});

try {
  await pool.query(fs.readFileSync('Database/hire.sql', 'utf8'));
  const t = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_name IN ('hire_orders','hire_offers','driver_notifications')
     ORDER BY table_name`
  );
  console.log('applied:', t.rows.map((r) => r.table_name).join(', '));
} catch (err) {
  console.error('failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

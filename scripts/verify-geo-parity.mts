// Cross-checks the SQL haversine in the fan-out against the TypeScript one in
// lib/hire/geo.ts.
//
// These two MUST agree to the metre. The fan-out decides who gets notified in
// SQL; the verification harness (and any future UI that shows "12 km away")
// computes in TS. If they drift, a driver sitting exactly on their radius
// boundary is in range according to one and out of range according to the
// other — which surfaces as "I onboarded but never get any orders" and is very
// hard to diagnose from the symptoms alone.
//
//   node --experimental-strip-types scripts/verify-geo-parity.mts

import fs from "node:fs";
import { Pool } from "pg";
import { haversineKm, type LatLng } from "../lib/hire/geo.ts";

const env = fs.readFileSync(".env.local", "utf8");
const pool = new Pool({
  connectionString: env.match(/^DATABASE_URL="?([^"\n]*)"?/m)![1],
});

// Places chosen to cover the cases that break distance code: a short hop, a
// long haul, high latitude where the flat-earth approximation diverges, and the
// equator/prime-meridian origin.
const PLACES: [string, number, number][] = [
  ["Karachi", 24.8547, 67.0207],
  ["Lahore", 31.5497, 74.3436],
  ["London", 51.5074, -0.1278],
  ["Oslo (high latitude)", 59.9139, 10.7522],
  ["Reykjavik (very high lat)", 64.1466, -21.9426],
  ["Quito (equator-ish)", -0.1807, -78.4678],
  ["Sydney (southern hemisphere)", -33.8688, 151.2093],
  ["Origin (0,0)", 0, 0],
];

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}`, detail !== undefined ? detail : "");
  }
}

async function main() {
  console.log("\n1. TS ↔ SQL haversine parity");

  // Every ordered pair, so direction is covered too (the formula is symmetric,
  // but a sign error in one of the two subtractions would only show up here).
  let maxDiff = 0;
  let worstPair = "";
  const diffs: number[] = [];

  for (const [nameA, latA, lngA] of PLACES) {
    for (const [nameB, latB, lngB] of PLACES) {
      const ts = haversineKm({ lat: latA, lng: lngA }, { lat: latB, lng: lngB });

      const sqlResult = await pool.query(
        `
        SELECT 2 * 6371.0088 * asin(LEAST(1.0, sqrt(
          power(sin(radians($1::double precision - $2::double precision) / 2), 2)
          + cos(radians($1::double precision))
          * cos(radians($2::double precision))
          * power(sin(radians($3::double precision - $4::double precision) / 2), 2)
        ))) AS d
        `,
        [latA, latB, lngA, lngB]
      );

      const sql = Number(sqlResult.rows[0].d);
      const diff = Math.abs(ts - sql);
      diffs.push(diff);

      if (diff > maxDiff) {
        maxDiff = diff;
        worstPair = `${nameA} → ${nameB} (TS ${ts.toFixed(6)}, SQL ${sql.toFixed(6)})`;
      }
    }
  }

  // 1 metre of slack. The two implementations are algebraically identical, so
  // real drift should be float rounding at the 1e-12 km level; anything larger
  // means one of the formulas was edited without the other.
  console.log(`  (${diffs.length} pairs, max divergence ${maxDiff.toExponential(3)} km)`);
  check("TS and SQL agree within 1 metre on every pair", maxDiff < 0.001, worstPair);

  console.log("\n2. Known distances (sanity, not just self-consistency)");

  // Parity alone would pass if BOTH implementations were wrong in the same way,
  // so these check the numbers against independently known values.
  const known: [string, LatLng, LatLng, number][] = [
    // One degree of latitude is ~111.2 km anywhere on Earth.
    ["1° of latitude ≈ 111.2 km", { lat: 0, lng: 0 }, { lat: 1, lng: 0 }, 111.2],
  ];

  for (const [label, a, b, expected] of known) {
    const got = haversineKm(a, b);
    check(`${label} (got ${got.toFixed(2)})`, Math.abs(got - expected) < 0.5, got);
  }

  // Karachi → Lahore. Independent references (haversine on WGS84) put the
  // straight-line distance at ~1022–1035 km depending on the exact city centre
  // used, so the band is set to admit that spread. The earlier 1150–1250 km
  // expectation was simply wrong — it conflated this with the ~1225 km DRIVING
  // distance, which is a different quantity entirely (a road network, not a
  // geodesic). The implementation was right; the assertion was not.
  const kl = haversineKm(
    { lat: 24.8547, lng: 67.0207 },
    { lat: 31.5497, lng: 74.3436 }
  );
  check(`Karachi → Lahore in the 1020–1040 km band (got ${kl.toFixed(0)})`, kl > 1020 && kl < 1040, kl);

  console.log("\n3. Boundary behaviour the fan-out depends on");

  // NaN input must not become 0. `NaN <= radius` is false, so a driver with a
  // corrupt coordinate is excluded rather than notified for everything — but
  // only because it returns NaN. A 0 here would notify them for every order.
  const nanDist = haversineKm({ lat: NaN, lng: 0 }, { lat: 24.85, lng: 67.02 });
  check("NaN coordinate yields NaN, not 0", Number.isNaN(nanDist), nanDist);

  // Antipodal points: h can round slightly above 1, and unclamped asin(>1)
  // returns NaN. This is the case the clamp exists for.
  const antipodal = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
  check(
    `antipodal points return a finite distance (got ${antipodal.toFixed(0)} km)`,
    Number.isFinite(antipodal) && antipodal > 20000,
    antipodal
  );

  // Same point = 0.
  check("identical points are 0 km apart", haversineKm({ lat: 40.7, lng: -74 }, { lat: 40.7, lng: -74 }) === 0);

  // Symmetry.
  const ab = haversineKm({ lat: 51.5, lng: -0.12 }, { lat: 40.7, lng: -74 });
  const ba = haversineKm({ lat: 40.7, lng: -74 }, { lat: 51.5, lng: -0.12 });
  check("distance is symmetric", Math.abs(ab - ba) < 1e-9, { ab, ba });

  console.log(`\n${passed} passed, ${failed} failed\n`);
  await pool.end();
  process.exit(failed > 0 ? 1 : 0);
}

main();

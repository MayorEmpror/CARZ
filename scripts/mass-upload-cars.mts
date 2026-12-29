/**
 * Mass-upload cars with descriptions, prices, performance metrics, full engine
 * details, GLB uploads to Supabase Storage, and Three.js-rendered thumbnails
 * (ambient occlusion via N8AO, depth of field, ACES filmic tone mapping, and
 * high-res reflective ground) uploaded to Cloudinary.
 *
 * Prerequisites:
 *   1. Next.js app running at APP_URL (default http://localhost:3000) so
 *      Puppeteer can capture /render/car.
 *   2. .env.local containing DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL,
 *      SUPABASE_SERVICE_ROLE_KEY, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY,
 *      CLOUDINARY_API_SECRET.
 *   3. Optional: run Database/car-description.sql to store cars.description.
 *
 * Usage:
 *   pnpm cars:mass-upload --manifest scripts/cars-manifest.example.json --dry-run
 *   pnpm cars:mass-upload --manifest scripts/cars-manifest.json --owner-id 1
 *   pnpm cars:mass-upload --manifest scripts/cars-manifest.json --owner-id 1 --angles three-quarter,front --limit 5
 *   pnpm cars:mass-upload --manifest scripts/cars-manifest.json --owner-id 1 --skip-render --skip-existing
 */

import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import puppeteer, { type Browser } from "puppeteer";
import { Pool, type PoolClient } from "pg";
import { createClient } from "@supabase/supabase-js";
import { v2 as cloudinary } from "cloudinary";

// ---------------------------------------------------------------------------
// Schema & types
// ---------------------------------------------------------------------------

const VALID_ANGLES = ["front", "rear", "left", "right", "three-quarter"] as const;
type Angle = (typeof VALID_ANGLES)[number];

const performanceSchema = z.object({
  mileage: z.number().nonnegative().optional(),
  top_speed: z.number().int().positive().optional(),
  acceleration_0_100: z.number().positive().optional(),
  engine_power: z.number().int().positive().optional(),
  torque: z.number().int().positive().optional(),
  fuel_efficiency: z.number().nonnegative().optional(),
});

const engineSchema = z.object({
  engine_code: z.string().max(50).optional(),
  engine_name: z.string().max(100).optional(),
  manufacturer: z.string().max(100).optional(),
  country_of_origin: z.string().max(100).optional(),
  engine_type: z.string().max(50).optional(),
  cylinder_count: z.number().int().positive().optional(),
  cylinder_arrangement: z.string().max(50).optional(),
  displacement_cc: z.number().int().positive().optional(),
  displacement_liters: z.number().positive().optional(),
  bore_mm: z.number().positive().optional(),
  stroke_mm: z.number().positive().optional(),
  compression_ratio: z.number().positive().optional(),
  valve_mechanism: z.string().max(20).optional(),
  valves_per_cylinder: z.number().int().positive().optional(),
  total_valves: z.number().int().positive().optional(),
  fuel_type: z.string().max(30).optional(),
  fuel_delivery_system: z.string().max(50).optional(),
  aspiration_type: z.string().max(30).optional(),
  turbo_boost_pressure_bar: z.number().nonnegative().optional(),
  fuel_tank_compatibility_l: z.number().positive().optional(),
  max_power_hp: z.number().positive().optional(),
  max_power_rpm: z.number().int().positive().optional(),
  max_torque_nm: z.number().positive().optional(),
  max_torque_rpm: z.number().int().positive().optional(),
  idle_rpm: z.number().int().positive().optional(),
  redline_rpm: z.number().int().positive().optional(),
  power_to_weight_ratio: z.number().positive().optional(),
  cooling_system: z.string().max(50).optional(),
  ignition_system: z.string().max(50).optional(),
  lubrication_system: z.string().max(50).optional(),
  emission_standard: z.string().max(30).optional(),
  start_stop_system: z.boolean().optional(),
  is_hybrid: z.boolean().optional(),
  hybrid_system_type: z.string().max(50).optional(),
  electric_motor_power_kw: z.number().nonnegative().optional(),
  battery_capacity_kwh: z.number().nonnegative().optional(),
  block_material: z.string().max(50).optional(),
  head_material: z.string().max(50).optional(),
  weight_kg: z.number().positive().optional(),
  engine_layout_position: z.string().max(30).optional(),
  engine_orientation: z.string().max(30).optional(),
  drive_type_compatibility: z.string().max(30).optional(),
  transmission_compatibility: z.string().max(100).optional(),
  oil_capacity_liters: z.number().positive().optional(),
  oil_type_recommended: z.string().max(50).optional(),
  coolant_capacity_liters: z.number().positive().optional(),
  production_start_year: z.number().int().optional(),
  production_end_year: z.number().int().optional(),
  warranty_period_months: z.number().int().nonnegative().optional(),
});

const carEntrySchema = z
  .object({
    owner_id: z.number().int().positive().optional(),
    make: z.string().min(1).max(50),
    model: z.string().min(1).max(50),
    year: z.number().int().min(1900).max(2100).optional(),
    price: z.number().positive(),
    body_type: z.string().max(30).optional(),
    fuel_type: z.string().max(30).optional(),
    transmission: z.string().max(20).optional(),
    seats: z.number().int().positive().max(30).optional(),
    status: z.enum(["available", "rented", "sold"]).default("available"),
    description: z.string().max(4000).optional(),
    /** Local path to a .glb file (relative to cwd or manifest dir). */
    modelFile: z.string().optional(),
    /** Already-hosted GLB URL (used if modelFile is omitted). */
    modelUrl: z.string().url().optional(),
    /** Optional per-car image URL used only when skipping renders. */
    image_url: z.string().url().optional(),
    performance: performanceSchema.optional(),
    engine: engineSchema.optional(),
  })
  .refine((entry) => Boolean(entry.modelFile || entry.modelUrl), {
    message: "Each car entry must specify either modelFile or modelUrl.",
  });

const manifestSchema = z.array(carEntrySchema).min(1);
type CarEntry = z.infer<typeof carEntrySchema>;

// ---------------------------------------------------------------------------
// CLI parsing
// ---------------------------------------------------------------------------

interface CliOptions {
  manifest: string;
  ownerId: number | null;
  angles: Angle[];
  limit: number | null;
  dryRun: boolean;
  skipRender: boolean;
  skipExisting: boolean;
  outDir: string | null;
  fx: boolean;
  ao: boolean;
  dof: boolean;
  reflector: boolean;
  width: number;
  height: number;
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) return undefined;
  return args[index + 1];
}

function parseCli(argv: string[]): CliOptions {
  const manifest = getFlagValue(argv, "--manifest") ?? "scripts/cars-manifest.json";
  const ownerRaw = getFlagValue(argv, "--owner-id");
  const ownerId = ownerRaw ? Number(ownerRaw) : null;
  if (ownerRaw && (!Number.isInteger(ownerId) || (ownerId ?? 0) <= 0)) {
    throw new Error(`Invalid --owner-id: ${ownerRaw}`);
  }

  const anglesRaw = getFlagValue(argv, "--angles") ?? getFlagValue(argv, "--angle") ?? "three-quarter";
  const angles = anglesRaw.split(",").map((a) => a.trim()) as Angle[];
  for (const angle of angles) {
    if (!VALID_ANGLES.includes(angle)) {
      throw new Error(`Invalid angle "${angle}". Allowed: ${VALID_ANGLES.join(", ")}`);
    }
  }

  const limitRaw = getFlagValue(argv, "--limit");
  const limit = limitRaw ? Number(limitRaw) : null;
  if (limitRaw && (!Number.isInteger(limit) || (limit ?? 0) <= 0)) {
    throw new Error(`Invalid --limit: ${limitRaw}`);
  }

  const width = Number(getFlagValue(argv, "--width") ?? 1200);
  const height = Number(getFlagValue(argv, "--height") ?? 900);

  return {
    manifest,
    ownerId,
    angles,
    limit,
    dryRun: argv.includes("--dry-run"),
    skipRender: argv.includes("--skip-render"),
    skipExisting: argv.includes("--skip-existing"),
    outDir: getFlagValue(argv, "--out-dir") ?? null,
    fx: !argv.includes("--no-fx"),
    ao: !argv.includes("--no-ao"),
    dof: !argv.includes("--no-dof"),
    reflector: !argv.includes("--no-reflector"),
    width: Number.isFinite(width) && width > 0 ? width : 1200,
    height: Number.isFinite(height) && height > 0 ? height : 900,
  };
}

// ---------------------------------------------------------------------------
// External service helpers
// ---------------------------------------------------------------------------

function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

function configureCloudinary() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Missing CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET.");
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
}

async function uploadBufferToCloudinary(buffer: Buffer, publicId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        folder: "car-renders",
        overwrite: true,
        resource_type: "image",
      },
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload failed with no result"));
          return;
        }
        resolve(result.secure_url);
      },
    );
    stream.end(buffer);
  });
}

async function uploadGlbToSupabase(
  supabase: ReturnType<typeof createSupabaseAdmin>,
  filePath: string,
  slug: string,
): Promise<string> {
  const buffer = await fs.readFile(filePath);
  const storagePath = `models/${Date.now()}-${slug}-${path.basename(filePath)}`;

  const { error } = await supabase.storage
    .from("car-models")
    .upload(storagePath, buffer, {
      contentType: "model/gltf-binary",
      upsert: false,
    });

  if (error) throw new Error(`Supabase GLB upload failed: ${error.message}`);

  const { data } = supabase.storage.from("car-models").getPublicUrl(storagePath);
  return data.publicUrl;
}

async function captureCarAngle(
  browser: Browser,
  appUrl: string,
  modelUrl: string,
  angle: Angle,
  options: CliOptions,
): Promise<Buffer> {
  const page = await browser.newPage();
  await page.setViewport({ width: options.width, height: options.height });

  const query = new URLSearchParams({
    modelUrl,
    angle,
    fx: options.fx ? "1" : "0",
    ao: options.ao ? "1" : "0",
    dof: options.dof ? "1" : "0",
    reflector: options.reflector ? "1" : "0",
  });

  try {
    await page.goto(`${appUrl}/render/car?${query.toString()}`, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
    await page.waitForFunction("window.__renderReady === true", {
      timeout: 120_000,
    });

    const base64 = await page.evaluate(() => {
      const canvas = document.querySelector("#car-canvas canvas") as HTMLCanvasElement | null;
      if (!canvas) throw new Error("Canvas #car-canvas canvas not found");
      return canvas.toDataURL("image/png").split(",")[1];
    });

    return Buffer.from(base64, "base64");
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------

async function getCarTableColumns(pool: Pool): Promise<Set<string>> {
  const { rows } = await pool.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'cars'`,
  );
  return new Set(rows.map((r) => r.column_name));
}

async function carAlreadyExists(pool: Pool, entry: CarEntry): Promise<boolean> {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM cars
     WHERE LOWER(make) = LOWER($1)
       AND LOWER(model) = LOWER($2)
       AND year IS NOT DISTINCT FROM $3
     LIMIT 1`,
    [entry.make, entry.model, entry.year ?? null],
  );
  return (rowCount ?? 0) > 0;
}

async function insertCarRecords(
  client: PoolClient,
  entry: CarEntry,
  ownerId: number,
  modelUrl: string,
  carColumns: Set<string>,
): Promise<number> {
  const cols: string[] = [
    "owner_id",
    "make",
    "model",
    "year",
    "body_type",
    "fuel_type",
    "transmission",
    "price",
    "status",
    "model_path",
  ];
  const vals: unknown[] = [
    ownerId,
    entry.make,
    entry.model,
    entry.year ?? null,
    entry.body_type ?? null,
    entry.fuel_type ?? null,
    entry.transmission ?? null,
    entry.price,
    entry.status,
    modelUrl,
  ];

  if (carColumns.has("image_url") && entry.image_url) {
    cols.push("image_url");
    vals.push(entry.image_url);
  }
  if (carColumns.has("seats") && entry.seats !== undefined) {
    cols.push("seats");
    vals.push(entry.seats);
  }
  if (carColumns.has("description") && entry.description !== undefined) {
    cols.push("description");
    vals.push(entry.description);
  }

  const placeholders = vals.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await client.query<{ car_id: number }>(
    `INSERT INTO cars (${cols.join(", ")}) VALUES (${placeholders}) RETURNING car_id`,
    vals,
  );
  const carId = rows[0].car_id;

  if (entry.performance) {
    const p = entry.performance;
    await client.query(
      `INSERT INTO car_performance
         (car_id, mileage, top_speed, acceleration_0_100, engine_power, torque, fuel_efficiency)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        carId,
        p.mileage ?? null,
        p.top_speed ?? null,
        p.acceleration_0_100 ?? null,
        p.engine_power ?? null,
        p.torque ?? null,
        p.fuel_efficiency ?? null,
      ],
    );
  }

  if (entry.engine) {
    const entries = Object.entries(entry.engine).filter(([, value]) => value !== undefined);
    if (entries.length > 0) {
      const eCols = ["car_id", ...entries.map(([k]) => k)];
      const eVals = [carId, ...entries.map(([, v]) => v)];
      const ePlaceholders = eVals.map((_, i) => `$${i + 1}`).join(", ");
      await client.query(
        `INSERT INTO engine (${eCols.join(", ")}) VALUES (${ePlaceholders})`,
        eVals,
      );
    }
  }

  return carId;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function resolveModelFile(manifestPath: string, modelFile: string): Promise<string> {
  const fromCwd = path.resolve(process.cwd(), modelFile);
  try {
    await fs.access(fromCwd);
    return fromCwd;
  } catch {
    const fromManifest = path.resolve(path.dirname(manifestPath), modelFile);
    await fs.access(fromManifest);
    return fromManifest;
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const options = parseCli(process.argv.slice(2));
  const manifestPath = path.resolve(process.cwd(), options.manifest);

  const rawText = await fs.readFile(manifestPath, "utf8");
  const parsed = manifestSchema.parse(JSON.parse(rawText));
  const entries = options.limit ? parsed.slice(0, options.limit) : parsed;

  console.log(
    `Loaded ${entries.length} car(s) from ${path.relative(process.cwd(), manifestPath)} ` +
      `(angles=${options.angles.join(",")}, fx=${options.fx}, ao=${options.ao}, dof=${options.dof})`,
  );

  // Validate owner_ids and local model files before touching remote services.
  const resolvedFiles = new Map<number, string>();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const ownerId = entry.owner_id ?? options.ownerId;
    if (!ownerId) {
      throw new Error(
        `Entry #${i + 1} (${entry.make} ${entry.model}) has no owner_id and --owner-id was not provided.`,
      );
    }
    if (entry.modelFile) {
      const fullPath = await resolveModelFile(manifestPath, entry.modelFile);
      if (!fullPath.toLowerCase().endsWith(".glb")) {
        throw new Error(`Entry #${i + 1}: modelFile must be a .glb file (${entry.modelFile}).`);
      }
      resolvedFiles.set(i, fullPath);
    }
  }

  if (options.dryRun) {
    console.log("Dry run passed — all entries, owners, and model files are valid.");
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      console.log(
        `  [${i + 1}] ${e.make} ${e.model} (${e.year ?? "n/a"}) — $${e.price}/day | ` +
          `perf=${e.performance ? "yes" : "no"} | engine=${e.engine?.engine_code ?? (e.engine ? "yes" : "no")} | ` +
          `desc=${e.description ? "yes" : "no"} | model=${e.modelUrl ?? path.basename(resolvedFiles.get(i)!)}`,
      );
    }
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("Missing DATABASE_URL in environment.");
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const supabase = createSupabaseAdmin();

  if (!options.skipRender) {
    configureCloudinary();
  }
  if (options.outDir) {
    await fs.mkdir(options.outDir, { recursive: true });
  }

  const carColumns = await getCarTableColumns(pool);
  if (!carColumns.has("description")) {
    console.warn(
      "Note: cars.description column not found — descriptions will be skipped. " +
        "Run Database/car-description.sql to enable them.",
    );
  }

  let browser: Browser | null = null;
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;

  try {
    if (!options.skipRender) {
      browser = await puppeteer.launch({
        headless: true,
        args: ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"],
      });
    }

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const label = `[${i + 1}/${entries.length}] ${entry.make} ${entry.model} (${entry.year ?? "n/a"})`;

      try {
        if (options.skipExisting && (await carAlreadyExists(pool, entry))) {
          console.log(`${label} — skipped (already exists)`);
          skipped++;
          continue;
        }

        const ownerId = (entry.owner_id ?? options.ownerId)!;
        const slug = slugify(`${entry.make}-${entry.model}-${entry.year ?? ""}`);

        let modelUrl = entry.modelUrl ?? "";
        const localFile = resolvedFiles.get(i);
        if (localFile) {
          console.log(`${label} — uploading GLB...`);
          modelUrl = await uploadGlbToSupabase(supabase, localFile, slug);
        }

        const client = await pool.connect();
        let carId: number;
        try {
          await client.query("BEGIN");
          carId = await insertCarRecords(client, entry, ownerId, modelUrl, carColumns);
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }

        if (!options.skipRender && browser) {
          const uploadedUrls: string[] = [];
          for (const angle of options.angles) {
            console.log(`${label} — rendering ${angle} thumbnail...`);
            const png = await captureCarAngle(browser, appUrl, modelUrl, angle, options);

            if (options.outDir) {
              const outFile = path.join(options.outDir, `car-${carId}-${slug}-${angle}.png`);
              await fs.writeFile(outFile, png);
            }

            const publicId = `car-${carId}-${angle}-${Date.now()}`;
            const imageUrl = await uploadBufferToCloudinary(png, publicId);
            uploadedUrls.push(imageUrl);

            await pool.query(
              `INSERT INTO car_images (car_id, url, angle, preset, width, height)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [carId, imageUrl, angle, options.fx ? "studio-fx" : "city", options.width, options.height],
            );
          }

          if (uploadedUrls[0] && carColumns.has("image_url")) {
            await pool.query(`UPDATE cars SET image_url = $1 WHERE car_id = $2`, [
              uploadedUrls[0],
              carId,
            ]);
          }
        }

        console.log(`${label} — done (car_id=${carId})`);
        succeeded++;
      } catch (err) {
        failed++;
        console.error(`${label} — FAILED:`, err instanceof Error ? err.message : err);
      }
    }
  } finally {
    if (browser) await browser.close();
    await pool.end();
  }

  console.log(`\nSummary: ${succeeded} uploaded, ${skipped} skipped, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("Fatal error:", err instanceof Error ? err.message : err);
  process.exit(1);
});

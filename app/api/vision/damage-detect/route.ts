import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  CAR_ZONES,
  DAMAGE_TYPES,
  getDefaultRepairEstimate,
} from "@/lib/vision/car-zones";
import { callVisionJson, getOpenRouterKey, isValidImageInput } from "@/lib/vision/openrouter";
import { getBackupDamageReport, type DamageReportPayload } from "@/lib/vision/backups";

export const runtime = "nodejs";

const RATE_LIMIT = 15;
const RATE_WINDOW_MS = 60_000;
const requestLog = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (requestLog.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  requestLog.set(ip, recent);
  return recent.length > RATE_LIMIT;
}

const FindingSchema = z.object({
  title: z.string().min(2).max(90),
  description: z.string().min(4).max(320),
  zone: z.enum(CAR_ZONES),
  damageType: z.enum(DAMAGE_TYPES),
  severity: z.enum(["minor", "moderate", "severe"]),
  confidence: z.number().min(0).max(100),
  isNew: z.boolean(),
  photoSource: z.enum(["pickup", "return", "comparison"]),
  estimatedRepair: z.string().max(80).optional(),
});

const DamageReportSchema = z.object({
  summary: z.string().min(4).max(400),
  overallRisk: z.enum(["clear", "low", "moderate", "high"]),
  findings: z.array(FindingSchema).max(12),
});

const SYSTEM_PROMPT = [
  "You are an automotive inspection assistant examining car rental photos.",
  "Your job is to flag POSSIBLE exterior damage — especially NEW scratches, dents, scuffs, paint chips, cracks, or misalignments between pickup (before) and return (after) photos.",
  "Ignore normal reflections, shadows, lighting shifts, water droplets, dirt, or camera-angle changes unless genuine physical damage is visible.",
  "Be conservative and honest: never fabricate damage. If the vehicle looks clean, return findings: [] and overallRisk: 'clear'.",
  "If BOTH pickup and return photos are provided, mark damage visible only in return as isNew: true and photoSource: 'comparison' or 'return'. Mark damage already present in pickup as isNew: false and photoSource: 'pickup'.",
  "If only ONE photo is provided, inspect it carefully and mark findings with isNew: true, photoSource: 'return' (or 'pickup' if labelled pickup).",
  "Map each finding to one exact zone from:",
  CAR_ZONES.join(", "),
  "Respond ONLY with valid JSON matching this structure (no markdown):",
  JSON.stringify({
    summary: "Short plain-English summary of what changed or what was spotted.",
    overallRisk: "clear | low | moderate | high",
    findings: [
      {
        title: "Concise finding title",
        description: "What is visible and what a human inspector should verify.",
        zone: "front_bumper",
        damageType: "scratch | dent | scuff | chip | crack | misalignment | missing_part | other",
        severity: "minor | moderate | severe",
        confidence: 82,
        isNew: true,
        photoSource: "comparison | pickup | return",
        estimatedRepair: "€120–€240 (est.)",
      },
    ],
  }),
].join("\n");

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many scans. Wait a moment and try again." },
      { status: 429 },
    );
  }

  let body: {
    carId?: unknown;
    carName?: unknown;
    viewAngle?: unknown;
    pickupImage?: unknown;
    returnImage?: unknown;
    useBackup?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const carName = typeof body.carName === "string" ? body.carName.slice(0, 80) : undefined;
  const viewAngle = typeof body.viewAngle === "string" ? body.viewAngle.slice(0, 40) : "Auto-detect";

  if (body.useBackup === true) {
    const backup = getBackupDamageReport("Requested saved backup demo result.", carName);
    return NextResponse.json(backup);
  }

  const hasPickup = body.pickupImage != null && body.pickupImage !== "";
  const hasReturn = body.returnImage != null && body.returnImage !== "";

  if (!hasPickup && !hasReturn) {
    return NextResponse.json(
      { error: "Upload at least one pickup or return photo to scan." },
      { status: 400 },
    );
  }

  const images: { label: string; dataUrl: string }[] = [];
  if (hasPickup) {
    if (!isValidImageInput(body.pickupImage)) {
      return NextResponse.json(
        { error: "Pickup photo format is invalid or exceeds size limit." },
        { status: 400 },
      );
    }
    images.push({ label: "PICKUP (BEFORE rental)", dataUrl: body.pickupImage });
  }
  if (hasReturn) {
    if (!isValidImageInput(body.returnImage)) {
      return NextResponse.json(
        { error: "Return photo format is invalid or exceeds size limit." },
        { status: 400 },
      );
    }
    images.push({ label: "RETURN (AFTER rental)", dataUrl: body.returnImage });
  }

  if (!getOpenRouterKey()) {
    return NextResponse.json(
      getBackupDamageReport("OPENROUTER API key not configured on server.", carName),
    );
  }

  const modePrompt =
    hasPickup && hasReturn
      ? `Compare the PICKUP (before) photo against the RETURN (after) photo for ${carName || "this vehicle"}. Angle hint: ${viewAngle}. Flag possible new scratches, dents, scuffs, cracks, or misalignments and note any pre-existing marks.`
      : `Inspect this single ${hasReturn ? "RETURN" : "PICKUP"} photo for ${carName || "this vehicle"}. Angle hint: ${viewAngle}. Flag any clearly visible exterior damage or wear.`;

  try {
    const { data, model } = await callVisionJson({
      system: SYSTEM_PROMPT,
      prompt: modePrompt,
      images,
      schema: DamageReportSchema,
      maxOutputTokens: 1200,
    });

    const payload: DamageReportPayload = {
      summary: data.summary,
      overallRisk: data.overallRisk,
      findings: data.findings.map((f) => ({
        ...f,
        confidence: Math.round(f.confidence),
        estimatedRepair:
          f.estimatedRepair?.trim() || getDefaultRepairEstimate(f.damageType, f.severity),
      })),
      source: "live",
      model,
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("Vision damage detection failed:", err);
    const reason =
      err instanceof Error ? err.message : "Live vision API request failed.";
    return NextResponse.json(getBackupDamageReport(reason, carName));
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/IAM/session";
import { forbidden, unauthorized } from "@/lib/IAM/api";
import { callVisionJson, getOpenRouterKey, isValidImageInput } from "@/lib/vision/openrouter";
import { getBackupListingFromPhoto, type PhotoListingPayload } from "@/lib/vision/backups";

export const runtime = "nodejs";

const BODY_TYPES = [
  "Sedan",
  "SUV",
  "Hatchback",
  "Coupe",
  "Convertible",
  "Truck",
  "Van",
  "",
] as const;

const FUEL_TYPES = ["Petrol", "Diesel", "Electric", "Hybrid", ""] as const;
const TRANSMISSIONS = ["Automatic", "Manual", ""] as const;

const ListingSchema = z.object({
  make: z.string().max(60),
  model: z.string().max(80),
  year: z.string().max(10).optional().default(""),
  bodyType: z.enum(BODY_TYPES).optional().default(""),
  color: z.string().max(50).optional().default(""),
  fuelType: z.enum(FUEL_TYPES).optional().default(""),
  transmission: z.enum(TRANSMISSIONS).optional().default(""),
  description: z.string().min(10).max(600),
  confidence: z.number().min(0).max(100),
  warnings: z.array(z.string().max(180)).max(5).optional().default([]),
});

const SYSTEM_PROMPT = [
  "You are an automotive cataloging assistant helping car owners create accurate listings from photos.",
  "Inspect the uploaded photo(s) carefully and infer ONLY what is reasonably supported by visual evidence.",
  "Never guess a trim or wrong model when uncertain — if the badge or rear/front is obscured, leave the field empty string \"\" and add a short warning explaining what the owner should verify.",
  "For fuelType and transmission, only populate if clearly evidenced (e.g. EV badge, no exhaust, charging port, visible gear lever); otherwise return \"\".",
  "Write a crisp, factual 2–3 sentence listing description mentioning body style, exterior colour, visible design highlights, and condition cues.",
  "Respond ONLY with valid JSON matching this schema (no markdown):",
  JSON.stringify({
    make: "Porsche",
    model: "911 Carrera",
    year: "2022",
    bodyType: "Sedan | SUV | Hatchback | Coupe | Convertible | Truck | Van | ''",
    color: "Metallic Silver",
    fuelType: "Petrol | Diesel | Electric | Hybrid | ''",
    transmission: "Automatic | Manual | ''",
    description: "Concise showroom description.",
    confidence: 84,
    warnings: ["Short verification hint if any detail is uncertain."],
  }),
].join("\n");

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (user.role !== "owner") return forbidden();

  let body: { images?: unknown; useBackup?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (body.useBackup === true) {
    return NextResponse.json(
      getBackupListingFromPhoto("Requested saved backup demo result."),
    );
  }

  const rawImages = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
  if (rawImages.length === 0) {
    return NextResponse.json(
      { error: "Upload at least one car photo first." },
      { status: 400 },
    );
  }

  const images: { label: string; dataUrl: string }[] = [];
  for (let i = 0; i < rawImages.length; i += 1) {
    if (!isValidImageInput(rawImages[i])) {
      return NextResponse.json(
        { error: `Photo ${i + 1} is invalid or exceeds size limit.` },
        { status: 400 },
      );
    }
    images.push({ label: `Listing photo ${i + 1}`, dataUrl: rawImages[i] });
  }

  if (!getOpenRouterKey()) {
    return NextResponse.json(
      getBackupListingFromPhoto("OPENROUTER API key not configured on server."),
    );
  }

  try {
    const { data, model } = await callVisionJson({
      system: SYSTEM_PROMPT,
      prompt: `Analyze these ${images.length} photo(s) and fill in the vehicle make, model, approximate year, body type, exterior colour, fuel/transmission if visibly clear, and a concise showroom description.`,
      images,
      schema: ListingSchema,
      maxOutputTokens: 900,
    });

    const payload: PhotoListingPayload = {
      make: data.make.trim(),
      model: data.model.trim(),
      year: data.year.trim(),
      bodyType: data.bodyType,
      color: data.color.trim(),
      fuelType: data.fuelType,
      transmission: data.transmission,
      description: data.description.trim(),
      confidence: Math.round(data.confidence),
      warnings: data.warnings ?? [],
      source: "live",
      modelUsed: model,
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("Vision listing autofill failed:", err);
    const reason =
      err instanceof Error ? err.message : "Live vision API request failed.";
    return NextResponse.json(getBackupListingFromPhoto(reason));
  }
}

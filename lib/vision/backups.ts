import type { CarZone, DamageType } from "./car-zones";
import type { IssueSeverity } from "@/lib/specialist/analysis";

export interface DamageFindingOutput {
  title: string;
  description: string;
  zone: CarZone;
  damageType: DamageType;
  severity: IssueSeverity;
  confidence: number;
  isNew: boolean;
  photoSource: "pickup" | "return" | "comparison";
  estimatedRepair: string;
}

export interface DamageReportPayload {
  summary: string;
  overallRisk: "clear" | "low" | "moderate" | "high";
  findings: DamageFindingOutput[];
  source: "live" | "backup";
  model: string;
  fallbackReason?: string;
}

export interface PhotoListingPayload {
  make: string;
  model: string;
  year: string;
  bodyType: "Sedan" | "SUV" | "Hatchback" | "Coupe" | "Convertible" | "Truck" | "Van" | "";
  color: string;
  fuelType: "Petrol" | "Diesel" | "Electric" | "Hybrid" | "";
  transmission: "Automatic" | "Manual" | "";
  description: string;
  confidence: number;
  warnings: string[];
  source: "live" | "backup";
  modelUsed: string;
  fallbackReason?: string;
}

/**
 * Curated backup result returned ONLY when the live vision API fails, times out,
 * has no API key, or when the user explicitly clicks "Load saved backup demo".
 * Always labelled source: "backup" so the UI stays honest.
 */
export function getBackupDamageReport(
  reason: string,
  carName?: string,
): DamageReportPayload {
  const label = carName ? ` for ${carName}` : "";
  return {
    summary: `Saved comparison backup${label}: flagged 2 possible new exterior marks between pickup and return, plus 1 pre-existing scuff. Review each card before confirming onto the 3D model.`,
    overallRisk: "moderate",
    source: "backup",
    model: "saved-backup",
    fallbackReason: reason,
    findings: [
      {
        title: "New linear scratch on front bumper",
        description:
          "Shallow clear-coat scratch roughly 12 cm long on the lower front bumper lip that was not visible in the pickup photo.",
        zone: "front_bumper",
        damageType: "scratch",
        severity: "minor",
        confidence: 88,
        isNew: true,
        photoSource: "comparison",
        estimatedRepair: "€120–€240 (est.)",
      },
      {
        title: "Possible dent on rear left quarter panel",
        description:
          "Light distortion near the rear left wheel arch consistent with a parking door ding; verify in person under direct light before charging.",
        zone: "rear_left_quarter",
        damageType: "dent",
        severity: "moderate",
        confidence: 76,
        isNew: true,
        photoSource: "return",
        estimatedRepair: "€260–€520 (est.)",
      },
      {
        title: "Pre-existing kerb scuff on front left alloy",
        description:
          "Minor rim abrasion appears in both pickup and return photos, so it should not be billed as new return damage.",
        zone: "wheel_front_left",
        damageType: "scuff",
        severity: "minor",
        confidence: 91,
        isNew: false,
        photoSource: "pickup",
        estimatedRepair: "€90–€180 (est.)",
      },
    ],
  };
}

export function getBackupListingFromPhoto(reason: string): PhotoListingPayload {
  return {
    make: "Porsche",
    model: "911 Carrera",
    year: "2022",
    bodyType: "Coupe",
    color: "Metallic Silver",
    fuelType: "Petrol",
    transmission: "Automatic",
    description:
      "Clean low-profile coupe finished in metallic silver with sporty alloy wheels and well-kept exterior bodywork. Confirm exact trim, mileage, and interior equipment before publishing.",
    confidence: 82,
    warnings: [
      "Loaded from saved backup because the live vision model was unavailable — verify every field against your photos.",
    ],
    source: "backup",
    modelUsed: "saved-backup",
    fallbackReason: reason,
  };
}

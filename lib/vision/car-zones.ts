import type { IssueSeverity } from "@/lib/specialist/analysis";

export const CAR_ZONES = [
  "front_bumper",
  "rear_bumper",
  "hood",
  "roof",
  "trunk",
  "windshield",
  "rear_window",
  "front_left_fender",
  "front_right_fender",
  "front_left_door",
  "front_right_door",
  "rear_left_door",
  "rear_right_door",
  "rear_left_quarter",
  "rear_right_quarter",
  "wheel_front_left",
  "wheel_front_right",
  "wheel_rear_left",
  "wheel_rear_right",
  "left_mirror",
  "right_mirror",
  "headlight_left",
  "headlight_right",
  "taillight_left",
  "taillight_right",
] as const;

export type CarZone = (typeof CAR_ZONES)[number];

export const DAMAGE_TYPES = [
  "scratch",
  "dent",
  "scuff",
  "chip",
  "crack",
  "misalignment",
  "missing_part",
  "other",
] as const;

export type DamageType = (typeof DAMAGE_TYPES)[number];

export const ZONE_META: Record<
  CarZone,
  { label: string; position: [number, number, number] }
> = {
  front_bumper: { label: "Front bumper", position: [0.5, 0.28, 0.92] },
  rear_bumper: { label: "Rear bumper", position: [0.5, 0.3, 0.08] },
  hood: { label: "Hood / Bonnet", position: [0.5, 0.56, 0.78] },
  roof: { label: "Roof", position: [0.5, 0.88, 0.45] },
  trunk: { label: "Trunk / Boot", position: [0.5, 0.62, 0.16] },
  windshield: { label: "Windshield", position: [0.5, 0.74, 0.64] },
  rear_window: { label: "Rear window", position: [0.5, 0.75, 0.26] },
  front_left_fender: { label: "Front left fender", position: [0.16, 0.46, 0.76] },
  front_right_fender: { label: "Front right fender", position: [0.84, 0.46, 0.76] },
  front_left_door: { label: "Front left door", position: [0.12, 0.48, 0.54] },
  front_right_door: { label: "Front right door", position: [0.88, 0.48, 0.54] },
  rear_left_door: { label: "Rear left door", position: [0.12, 0.5, 0.36] },
  rear_right_door: { label: "Rear right door", position: [0.88, 0.5, 0.36] },
  rear_left_quarter: { label: "Rear left quarter panel", position: [0.15, 0.52, 0.18] },
  rear_right_quarter: { label: "Rear right quarter panel", position: [0.85, 0.52, 0.18] },
  wheel_front_left: { label: "Front left wheel / alloy", position: [0.14, 0.2, 0.75] },
  wheel_front_right: { label: "Front right wheel / alloy", position: [0.86, 0.2, 0.75] },
  wheel_rear_left: { label: "Rear left wheel / alloy", position: [0.14, 0.2, 0.24] },
  wheel_rear_right: { label: "Rear right wheel / alloy", position: [0.86, 0.2, 0.24] },
  left_mirror: { label: "Left side mirror", position: [0.08, 0.63, 0.62] },
  right_mirror: { label: "Right side mirror", position: [0.92, 0.63, 0.62] },
  headlight_left: { label: "Left headlight", position: [0.24, 0.45, 0.9] },
  headlight_right: { label: "Right headlight", position: [0.76, 0.45, 0.9] },
  taillight_left: { label: "Left taillight", position: [0.24, 0.5, 0.08] },
  taillight_right: { label: "Right taillight", position: [0.76, 0.5, 0.08] },
};

export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  scratch: "Scratch",
  dent: "Dent",
  scuff: "Scuff",
  chip: "Paint chip",
  crack: "Crack",
  misalignment: "Misalignment",
  missing_part: "Missing part",
  other: "Other",
};

export function getZonePosition(
  zone: CarZone,
  jitterIndex = 0,
): [number, number, number] {
  const base = ZONE_META[zone]?.position ?? [0.5, 0.5, 0.5];
  if (jitterIndex === 0) return [base[0], base[1], base[2]];
  // Offset repeated findings in the same zone slightly so pins never overlap identically.
  const offset = ((jitterIndex % 3) - 1) * 0.04;
  return [
    Math.min(0.95, Math.max(0.05, base[0] + offset)),
    Math.min(0.95, Math.max(0.08, base[1] + (jitterIndex % 2 === 0 ? 0.035 : -0.02))),
    Math.min(0.95, Math.max(0.05, base[2])),
  ];
}

export function getDefaultRepairEstimate(
  type: DamageType,
  severity: IssueSeverity,
): string {
  const table: Record<IssueSeverity, Record<string, string>> = {
    minor: {
      scratch: "€120–€240 (est.)",
      scuff: "€90–€180 (est.)",
      chip: "€60–€140 (est.)",
      default: "€100–€250 (est.)",
    },
    moderate: {
      dent: "€260–€520 (est.)",
      scratch: "€220–€420 (est.)",
      crack: "€280–€600 (est.)",
      default: "€250–€550 (est.)",
    },
    severe: {
      dent: "€650–€1,400 (est.)",
      crack: "€550–€1,200 (est.)",
      misalignment: "€700–€1,800 (est.)",
      missing_part: "€450–€1,100 (est.)",
      default: "€600–€1,500 (est.)",
    },
  };
  return table[severity][type] ?? table[severity].default;
}

import type { CarZone, DamageType } from "@/lib/vision/car-zones";

export type IssueSeverity = "minor" | "moderate" | "severe";

export type SpecialistAnalyst = {
  name: string;
  role: string;
};

export type SpecialistIssue = {
  id: string;
  severity: IssueSeverity;
  title: string;
  description: string;
  /**
   * Position inside the car's bounding box, 0..1 per axis. The 3D viewer
   * maps these onto the loaded model so the marks sit on the car rather
   * than at a fixed scene coordinate.
   */
  position: [number, number, number];
  /** Optional metadata populated by vision damage detection. */
  zone?: CarZone;
  damageType?: DamageType;
  confidence?: number;
  isNew?: boolean;
  photoSource?: "pickup" | "return" | "comparison";
  estimatedRepair?: string;
  status?: "pending" | "confirmed" | "dismissed";
  source?: "ai_damage" | "backup" | "manual";
};

const ISSUE_LIBRARY = [
  { severity: "minor", title: "Paint chip", description: "Small chip in the primer, no metal exposed." },
  { severity: "minor", title: "Scuffed bumper", description: "Surface scuffs on the lower bumper cover." },
  { severity: "minor", title: "Wheel arch rub", description: "Light rubbing on the rear arch liner." },
  { severity: "minor", title: "Door scratch", description: "Fine scratch in the paint, no dent." },
  { severity: "minor", title: "Worn wiper blade", description: "Blade splitting and streaking the windscreen." },
  { severity: "minor", title: "Dirty headlight lens", description: "Surface oxidation reducing lamp output." },
  { severity: "minor", title: "Loose interior trim", description: "Trim panel clicking along the door card." },
  { severity: "minor", title: "Faded brake caliper", description: "Coating worn on the front caliper." },
  { severity: "minor", title: "Small glass chip", description: "Chip in the windscreen edge, no crack." },
  { severity: "minor", title: "Squeaky seat rail", description: "Light squeak from the front seat rail." },

  { severity: "moderate", title: "Body dent", description: "Dent in the quarter panel with paint cracked at the edge." },
  { severity: "moderate", title: "Headlamp crack", description: "Crack in the lamp lens, moisture visible inside." },
  { severity: "moderate", title: "Brake pad wear", description: "Pads below the replacement threshold on the front axle." },
  { severity: "moderate", title: "Suspension noise", description: "Clicking from the front lower control arm bushings." },
  { severity: "moderate", title: "Cracked side mirror", description: "Mirror housing cracked; glass intact." },
  { severity: "moderate", title: "A/C not cooling", description: "Vent temperatures warm; recharge/leak check needed." },
  { severity: "moderate", title: "Tail light out", description: "Right tail lamp not lighting; check bulb/circuit." },
  { severity: "moderate", title: "Tire puncture", description: "Slow puncture in the front tyre; patch required." },
  { severity: "moderate", title: "Engine mount tear", description: "Rear engine mount perished, visible vibration." },
  { severity: "moderate", title: "Coolant leak", description: "Small seep at the water pump weep hole." },
  { severity: "moderate", title: "Power window slow", description: "Front window moves sluggishly; regulator check." },
  { severity: "moderate", title: "Infotainment fault", description: "Screen flickers and drops the Bluetooth link." },
  { severity: "moderate", title: "Low tire tread", description: "Tread near the wear bar on the rear tyre." },
  { severity: "moderate", title: "CV joint noise", description: "Clicking on acceleration from a front CV joint." },

  { severity: "severe", title: "Structural dent", description: "Dent into the inner body structure, panel alignment off." },
  { severity: "severe", title: "Oil leak", description: "Active leak at the sump; drip tray contaminated." },
  { severity: "severe", title: "Transmission fault", description: "Harsh shifting and a metal debris reading from the pan." },
  { severity: "severe", title: "Battery fault", description: "Failing cell and a parasitic draw above spec." },
  { severity: "severe", title: "Brake line damage", description: "Cracked line near the strut tower, no flow yet." },
  { severity: "severe", title: "Frame damage", description: "Visible distortion at the front subframe/cradle." },
  { severity: "severe", title: "Fuel pump failure", description: "Low pressure and long crank; pump replacement likely." },
  { severity: "severe", title: "Head gasket leak", description: "Coolant loss and hydrocarbon traces in the oil." },
  { severity: "severe", title: "Clutch slip", description: "Revs rise without matching acceleration." },
  { severity: "severe", title: "Steering rack damage", description: "Play and metal debris from the steering rack." },
  { severity: "severe", title: "Airbag warning", description: "Airbag light on with a burned clockspring smell." },
  { severity: "severe", title: "Short circuit risk", description: "Chafed wiring near the footwell with exposed copper." },
] as const;

/**
 * Produce a random set of specialist findings for a car.
 *
 * This is the demo simulation: the page starts "pending" and calls this
 * after the analysis delay. Positions are normalized to the car's bounding
 * box, so the same issue data works for any model.
 */
export function generateSpecialistIssues(carId: number): SpecialistIssue[] {
  const count = 3 + Math.floor(Math.random() * 4); // 3–6 findings
  const issues: SpecialistIssue[] = [];
  const usedTitles = new Set<string>();

  for (let index = 0; index < count; index += 1) {
    const pool = ISSUE_LIBRARY.filter((entry) => !usedTitles.has(entry.title));
    const entry = pool[Math.floor(Math.random() * pool.length)];
    usedTitles.add(entry.title);

    issues.push({
      id: `${carId}-${index + 1}`,
      severity: entry.severity,
      title: entry.title,
      description: entry.description,
      position: [
        0.18 + Math.random() * 0.64,
        0.12 + Math.random() * 0.76,
        0.18 + Math.random() * 0.64,
      ],
    });
  }

  return issues;
}
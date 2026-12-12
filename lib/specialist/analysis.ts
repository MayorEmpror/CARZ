export type IssueSeverity = "minor" | "moderate" | "severe";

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
};

const ISSUE_LIBRARY = [
  {
    severity: "minor",
    title: "Paint chip",
    description: "Small chip in the primer, no metal exposed.",
  },
  {
    severity: "minor",
    title: "Scuffed bumper",
    description: "Surface scuffs on the lower bumper cover.",
  },
  {
    severity: "minor",
    title: "Wheel arch rub",
    description: "Light rubbing on the rear arch liner.",
  },
  {
    severity: "moderate",
    title: "Body dent",
    description: "Dent in the quarter panel with paint cracked at the edge.",
  },
  {
    severity: "moderate",
    title: "Headlamp crack",
    description: "Crack in the lamp lens, moisture visible inside.",
  },
  {
    severity: "moderate",
    title: "Brake pad wear",
    description: "Pads below the replacement threshold on the front axle.",
  },
  {
    severity: "moderate",
    title: "Suspension noise",
    description: "Clicking from the front lower control arm bushings.",
  },
  {
    severity: "severe",
    title: "Structural dent",
    description: "Dent into the inner body structure, panel alignment off.",
  },
  {
    severity: "severe",
    title: "Oil leak",
    description: "Active leak at the sump; drip tray contaminated.",
  },
  {
    severity: "severe",
    title: "Transmission fault",
    description: "Harsh shifting and a metal debris reading from the pan.",
  },
  {
    severity: "severe",
    title: "Battery fault",
    description: "Failing cell and a parasitic draw above spec.",
  },
  {
    severity: "severe",
    title: "Brake line damage",
    description: "Cracked line near the strut tower, no flow yet.",
  },
] as const;

/**
 * Produce a random set of specialist findings for a car.
 *
 * This is the demo simulation: the page starts "pending" and calls this
 * after the analysis delay. Positions are normalized to the car's bounding
 * box, so the same issue data works for any model.
 */
export function generateSpecialistIssues(carId: number): SpecialistIssue[] {
  const count = 2 + Math.floor(Math.random() * 4); // 2–5 findings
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
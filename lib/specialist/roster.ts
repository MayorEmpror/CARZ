export type SpecialistProfile = {
  name: string;
  role: string;
  rating: number;
  rate: string;
};

/** Single roster for the analyst assignment and the "Specialists" list. */
export const SPECIALISTS: readonly SpecialistProfile[] = [
  { name: "James Carter", role: "Engine Specialist", rating: 4.9, rate: "$85/hr" },
  { name: "Aisha Patel", role: "Bodywork & Paint", rating: 4.7, rate: "$70/hr" },
  { name: "Marco Rossi", role: "Electrical Systems", rating: 4.8, rate: "$90/hr" },
  { name: "Sofia Nguyen", role: "Transmission", rating: 4.6, rate: "$80/hr" },
  { name: "Daniel Osei", role: "Suspension & Handling", rating: 4.8, rate: "$75/hr" },
  { name: "Liam O'Connor", role: "Diagnostics", rating: 4.9, rate: "$65/hr" },
  { name: "Priya Sharma", role: "Detailing", rating: 4.5, rate: "$55/hr" },
];
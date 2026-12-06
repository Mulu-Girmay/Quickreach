export const demoAgencies = [
  {
    _id: "demo-health",
    name: "Addis Health Response (Demo)",
    type: "health",
    status: "active",
    coverage_areas: ["Bole", "Kirkos"],
  },
  {
    _id: "demo-fire",
    name: "Addis Fire Response (Demo)",
    type: "fire",
    status: "active",
    coverage_areas: ["Bole", "Kirkos"],
  },
];

export const demoFacilities = [
  {
    _id: "demo-facility-1",
    agency_id: "demo-health",
    name: "Central Medical Facility (Demo)",
    type: "hospital",
    total_beds: 80,
    available_beds: 12,
    capacity_updated_at: "2026-12-06T08:00:00.000Z",
  },
];

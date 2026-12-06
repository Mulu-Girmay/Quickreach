module.exports = {
  timers: {
    acknowledgementSeconds: [30, 60, 120, 180],
    volunteerOfferSeconds: 45,
    staleIncidentHours: 2,
    citizenCancelWindowSeconds: 5,
    duplicateWindowSeconds: 300,
  },
  radii: {
    volunteerKm: [5, 10, 15],
    duplicateMeters: 200,
  },
  limits: {
    emailResendSeconds: 60,
    emailResendPerHour: 3,
    maxLoginAttempts: 8,
  },
  official_numbers: {
    general: "",
    health: "",
    fire: "",
    police: "",
  },
  call_taker_agency_id: null,
};

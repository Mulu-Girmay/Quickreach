const mongoose = require("mongoose");

const AgencySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: ["health", "fire", "police", "other"], required: true, index: true },
  contact_phone: String,
  contact_email: { type: String, lowercase: true, trim: true },
  coverage: {
    center: {
      lat: Number,
      lng: Number,
    },
    radius_km: { type: Number, min: 0 },
    sub_cities: { type: [String], default: [] },
    polygon: { type: [[Number]], default: undefined },
  },
  status: {
    type: String,
    enum: ["pending_verification", "active", "suspended"],
    default: "pending_verification",
    index: true,
  },
  verification_ref: String,
  is_call_taker: { type: Boolean, default: false },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Volunteer", default: null },
}, { timestamps: true });

const FacilitySchema = new mongoose.Schema({
  agency_id: { type: mongoose.Schema.Types.ObjectId, ref: "Agency", required: true, index: true },
  name: { type: String, required: true, trim: true },
  lat: Number,
  lng: Number,
  location: {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: { type: [Number], default: undefined },
  },
  contact: String,
  capacity: { type: Number, min: 0 },
  available_beds: { type: Number, min: 0 },
  capacity_updated_at: { type: Date, default: null },
}, { timestamps: true });

const Agency = mongoose.models.Agency || mongoose.model("Agency", AgencySchema);
const Facility = mongoose.models.Facility || mongoose.model("Facility", FacilitySchema);

module.exports = { Agency, Facility };

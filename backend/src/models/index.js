const mongoose = require("mongoose");
const { Agency, Facility } = require("../modules/agencies/models");

const IncidentSchema = new mongoose.Schema({
  type: { type: String, required: true },
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  location_landmark: { type: String, default: "" },
  status: {
    type: String,
    enum: ["Pending", "Acknowledged", "Dispatched", "En route", "On scene", "Resolved", "Cancelled", "False alarm"],
    default: "Pending",
  },
  reporter_phone: { type: String, required: true },
  reporter_phone_hash: { type: String, default: null, index: true },
  reporter_phone_hashes: { type: [String], default: [] },
  description: String,
  session_id: String,
  client_request_id: { type: String, index: true, unique: true, sparse: true },
  duplicate_request_ids: { type: [String], default: [] },
  duplicate_count: { type: Number, default: 0 },
  identity_device_id: { type: String, default: null },
  abuse_flags: { type: [String], default: [] },
  abuse_counts: { type: mongoose.Schema.Types.Mixed, default: {} },
  requires_verification: { type: Boolean, default: false },
  abuse_needs_review: { type: Boolean, default: false },
  citizen_cancel_requested_at: { type: Date, default: null },
  cancel_window_ends_at: { type: Date, default: null },
  offline_created: { type: Boolean, default: false },
  client_created_at: { type: Date },
  hospital_id: { type: mongoose.Schema.Types.ObjectId, ref: "Hospital" },
  facility_id: { type: mongoose.Schema.Types.ObjectId, ref: "Facility", default: null },
  agency_id: { type: mongoose.Schema.Types.ObjectId, ref: "Agency", default: null, index: true },
  handoffs: { type: [mongoose.Schema.Types.Mixed], default: [] },
  triage_answers: { type: mongoose.Schema.Types.Mixed, default: {} },
  score_override: {
    score: { type: Number, min: 1, max: 5 },
    reason: String,
    actor_id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    at: Date,
  },
  acknowledged_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  acknowledged_at: { type: Date, default: null },
  escalation_level: { type: Number, default: 0 },
  escalation_steps_fired: { type: [Number], default: [] },
  volunteer_radius_km: { type: Number, default: 5 },
  volunteer_progress: { type: String, default: null },
  volunteer_accepted_at: { type: Date, default: null },
  en_route_at: { type: Date, default: null },
  responder_location_updated_at: { type: Date, default: null },
  responder_lat: Number,
  responder_lng: Number,
  responder_declined_ids: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  volunteer_steps_fired: { type: [Number], default: [] },
  is_canary: { type: Boolean, default: false },
  location_source: { type: String, default: "unknown" },
  location_accuracy: { type: Number, default: null },
  duplicate_of: { type: mongoose.Schema.Types.ObjectId, ref: "Incident", default: null },
  outcome: { type: String, default: null },
  outcome_note: { type: String, default: null },
  cancel_reason: { type: String, default: null },
  late_report: { type: Boolean, default: false },
  triage_score: { type: Number, default: null },
  notified_dispatched: { type: Boolean, default: false },
  // Tracks which single volunteer/dispatcher accepted this incident. Null
  // means unassigned. Set atomically (see volunteer-accept route) so two
  // responders racing to accept the same incident can't both "win."
  assigned_volunteer_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  assigned_volunteer_name: { type: String, default: null },
  assigned_at: { type: Date, default: null },
  access_token: { type: String, index: true, sparse: true },
  access_token_hashes: { type: [String], default: [] },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
});

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  role: {
    type: String,
    enum: ["citizen", "volunteer", "dispatcher", "super_admin"],
    default: "volunteer",
  },
  phone: { type: String },
  phone_hash: { type: String, default: null, index: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: String,
  agency_id: { type: mongoose.Schema.Types.ObjectId, ref: "Agency", default: null, index: true },
  skills: { type: [{ type: String, enum: ["health", "fire_safety"] }], default: [] },
  approved_skills: { type: [{ type: String, enum: ["health", "fire_safety"] }], default: [] },
  credentials: { type: [mongoose.Schema.Types.Mixed], default: [] },
  email_verified: { type: Boolean, default: false },
  email_verified_at: { type: Date, default: null },
  pending_email: { type: String, lowercase: true, trim: true, default: null },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  status: {
    type: String,
    enum: ["unverified", "active", "suspended"],
    default: "unverified",
  },
  phone_verified: { type: Boolean, default: false },
  restriction: {
    level: String,
    until: Date,
    reason: String,
  },
  strikes: { type: [mongoose.Schema.Types.Mixed], default: [] },
  needs_review: { type: Boolean, default: false },
  verification_required_until: { type: Date, default: null },
  is_online: { type: Boolean, default: false },
  lat: Number,
  lng: Number,
  last_active: Date,

  approval_status: {
    type: String,
    enum: ["pending", "approved", "rejected"],
    default: "pending",
  },
  is_active: { type: Boolean, default: true },
  must_change_password: { type: Boolean, default: false },
  push_subscriptions: {
    type: [
      new mongoose.Schema(
        {
          endpoint: { type: String, required: true },
          expirationTime: { type: Number, default: null },
          keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
          },
          userAgent: { type: String },
          created_at: { type: Date, default: Date.now },
        },
        { _id: false },
      ),
    ],
    default: [],
  },
  created_at: { type: Date, default: Date.now },
});

const HospitalSchema = new mongoose.Schema({
  name: { type: String, required: true },
  lat: Number,
  lng: Number,
  capacity: { type: Number, min: 0 },
  available_beds: { type: Number, min: 0 },
  contact: String,
  beds_updated_at: { type: Date, default: null },
  created_at: { type: Date, default: Date.now },
});

const IncidentEventSchema = new mongoose.Schema({
  incident_id: { type: mongoose.Schema.Types.ObjectId, ref: "Incident", required: true, index: true },
  type: { type: String, required: true },
  actor_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  actor_role: { type: String, default: null },
  at: { type: Date, default: Date.now, immutable: true },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { versionKey: false });

IncidentEventSchema.pre("findOneAndUpdate", function rejectTimelineUpdate() {
  throw new Error("IncidentEvent records are append-only");
});

const AuditLogSchema = new mongoose.Schema({
  actor_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  action: { type: String, required: true },
  target_type: { type: String, required: true },
  target_id: { type: String, default: null },
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  at: { type: Date, default: Date.now, immutable: true, index: true },
}, { versionKey: false });

const SettingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: "global" },
  values: { type: mongoose.Schema.Types.Mixed, default: {} },
  updated_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true });

const AbuseIdentitySchema = new mongoose.Schema({
  phone_hash: { type: String, required: true, unique: true, index: true },
  phone_last4: { type: String, default: null },
  user_ids: { type: [mongoose.Schema.Types.ObjectId], ref: "User", default: [] },
  phone_verified: { type: Boolean, default: false },
  strikes: { type: [mongoose.Schema.Types.Mixed], default: [] },
  restriction: { type: mongoose.Schema.Types.Mixed, default: null },
  verification_required_until: { type: Date, default: null },
  form_restricted_until: { type: Date, default: null },
  needs_review: { type: Boolean, default: false, index: true },
  review_reason: { type: String, default: null },
  reviewed_at: { type: Date, default: null },
  reviewed_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true });

const VolunteerHelpRequestSchema = new mongoose.Schema({
  volunteer_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  agency_id: { type: mongoose.Schema.Types.ObjectId, ref: "Agency", default: null, index: true },
  volunteer_name: { type: String, required: true },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  message: { type: String, default: "Volunteer requested assistance" },
  status: { type: String, enum: ["open", "acknowledged", "resolved"], default: "open", index: true },
  acknowledged_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  acknowledged_at: { type: Date, default: null },
  resolved_at: { type: Date, default: null },
}, { timestamps: true });

const MessageSchema = new mongoose.Schema({
  incident_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Incident",
    required: true,
  },
  sender: { type: String, required: true },
  message: { type: String, required: true },
  agency_id: { type: mongoose.Schema.Types.ObjectId, ref: "Agency", default: null },
  created_at: { type: Date, default: Date.now },
});

const Incident = mongoose.models.Incident || mongoose.model("Incident", IncidentSchema);
const User = mongoose.models.User || mongoose.model("User", UserSchema);
const Hospital = mongoose.models.Hospital || mongoose.model("Hospital", HospitalSchema);
const Message = mongoose.models.Message || mongoose.model("Message", MessageSchema);
const IncidentEvent = mongoose.models.IncidentEvent || mongoose.model("IncidentEvent", IncidentEventSchema);
const AuditLog = mongoose.models.AuditLog || mongoose.model("AuditLog", AuditLogSchema);
const Settings = mongoose.models.Settings || mongoose.model("Settings", SettingsSchema);
const AbuseIdentity = mongoose.models.AbuseIdentity || mongoose.model("AbuseIdentity", AbuseIdentitySchema);
const VolunteerHelpRequest = mongoose.models.VolunteerHelpRequest || mongoose.model("VolunteerHelpRequest", VolunteerHelpRequestSchema);

module.exports = {
  Incident,
  User,
  Volunteer: User,
  Hospital,
  Agency,
  Facility,
  Message,
  IncidentEvent,
  AuditLog,
  Settings,
  AbuseIdentity,
  VolunteerHelpRequest,
};

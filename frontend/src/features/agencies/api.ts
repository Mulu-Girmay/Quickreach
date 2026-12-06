import { apiRequest } from "../../lib/api/client";

export interface Agency {
  _id: string;
  name: string;
  type: "health" | "fire" | "police" | "other";
  status: "pending_verification" | "active" | "suspended";
  coverage_areas?: string[];
  [key: string]: unknown;
}

export interface Facility {
  _id: string;
  agency_id: string;
  name: string;
  type?: string;
  lat?: number;
  lng?: number;
  total_beds?: number;
  available_beds?: number;
  capacity_updated_at?: string;
}

export const agenciesApi = {
  list() {
    return apiRequest<{ agencies: Agency[] }>({
      method: "GET",
      url: "/api/agencies",
    });
  },
  create(agency: Omit<Agency, "_id">) {
    return apiRequest<{ agency: Agency }>({
      method: "POST",
      url: "/api/agencies",
      data: agency,
    });
  },
  update(agencyId: string, changes: Partial<Agency>) {
    return apiRequest<{ agency: Agency }>({
      method: "PATCH",
      url: `/api/agencies/${encodeURIComponent(agencyId)}`,
      data: changes,
    });
  },
  facilities(agencyId: string) {
    return apiRequest<{ facilities: Facility[] }>({
      method: "GET",
      url: `/api/agencies/${encodeURIComponent(agencyId)}/facilities`,
    });
  },
  createFacility(agencyId: string, facility: Omit<Facility, "_id" | "agency_id">) {
    return apiRequest<{ facility: Facility }>({
      method: "POST",
      url: `/api/agencies/${encodeURIComponent(agencyId)}/facilities`,
      data: facility,
    });
  },
  updateFacility(facilityId: string, changes: Partial<Facility>) {
    return apiRequest<{ facility: Facility }>({
      method: "PATCH",
      url: `/api/agencies/facilities/${encodeURIComponent(facilityId)}`,
      data: changes,
    });
  },
};

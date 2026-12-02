import { apiRequest } from './apiClient';

export interface DeveloperStats {
  total_orgs: number;
  pending_orgs: number;
  approved_orgs: number;
  rejected_orgs: number;
  suspended_orgs: number;
  total_users: number;
  total_companies: number;
  total_projects: number;
}

export interface SuperAdminOrganization {
  id: number;
  name: string;
  email: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  created_at: string;
  primary_company_name: string | null;
  companies_count: number;
  users_count: number;
  admin_name: string | null;
  admin_username: string | null;
  admin_email: string | null;
  admin_phone: string | null;
  admin_active: number | boolean | null;
}

export interface CreateOrgPayload {
  orgName: string;
  companyName?: string;
  name: string;
  username?: string;
  email: string;
  password: string;
  mob_no?: string;
  status?: 'approved' | 'pending';
}

export interface CreatedCredentials {
  orgName: string;
  adminName: string;
  email: string;
  username: string;
  password: string;
  status: string;
}

export interface CreateOrgResponse {
  success: boolean;
  message: string;
  organization?: SuperAdminOrganization;
  credentials?: CreatedCredentials;
  error?: string;
}

export interface DeveloperStatsResponse {
  success: boolean;
  stats: DeveloperStats;
}

export interface OrganizationsResponse {
  success: boolean;
  organizations: SuperAdminOrganization[];
}

export interface UpdateOrgStatusResponse {
  success: boolean;
  message: string;
  status: string;
}

// 1. Get Platform Developer Statistics
export const getDeveloperStats = async (): Promise<DeveloperStatsResponse> => {
  const res = await apiRequest<DeveloperStatsResponse>('/superadmin/stats', {
    method: 'GET',
  });
  return res as unknown as DeveloperStatsResponse;
};

// 2. Get All Organizations (with optional status filter)
export const getAllOrganizations = async (
  status: string = 'all'
): Promise<OrganizationsResponse> => {
  const query = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiRequest<OrganizationsResponse>(`/superadmin/organizations${query}`, {
    method: 'GET',
  });
  return res as unknown as OrganizationsResponse;
};

// 3. Update Organization Status (Approve, Reject, Suspend)
export const updateOrganizationStatus = async (
  id: number,
  status: 'approved' | 'rejected' | 'suspended' | 'pending'
): Promise<UpdateOrgStatusResponse> => {
  const res = await apiRequest<UpdateOrgStatusResponse>(`/superadmin/organizations/${id}/status`, {
    method: 'PATCH',
    body: { status },
  });
  return res as unknown as UpdateOrgStatusResponse;
};

// 4. Create Organization for Client (Developer Provisioning)
export const createOrganization = async (
  payload: CreateOrgPayload
): Promise<CreateOrgResponse> => {
  const res = await apiRequest<CreateOrgResponse>('/superadmin/organizations', {
    method: 'POST',
    body: payload,
  });
  return res as unknown as CreateOrgResponse;
};

import { apiRequest, ApiResponse } from './apiClient';

export interface NotificationItem {
  id: number;
  organization_id?: number;
  company_id?: number;
  user_id: number;
  type: string;
  title: string;
  message?: string | null;
  source_type?: string | null;
  source_id?: number | null;
  deep_link?: string | null;
  is_read: boolean | number;
  read_at?: string | null;
  created_at?: string;
}

export interface NotificationsResponse extends ApiResponse<NotificationItem[]> {
  unreadCount?: number;
}

export const fetchNotificationsApi = async (
  limit = 25
): Promise<NotificationsResponse> =>
  apiRequest(`/notifications?limit=${limit}`, {
    method: 'GET',
  }) as Promise<NotificationsResponse>;

export const markNotificationReadApi = async (
  id: number | string
): Promise<ApiResponse> =>
  apiRequest(`/notifications/${id}/read`, {
    method: 'PUT',
  });

export const markAllNotificationsReadApi = async (): Promise<ApiResponse> =>
  apiRequest('/notifications/read-all', {
    method: 'PUT',
  });

export const deleteNotificationApi = async (
  id: number | string
): Promise<ApiResponse> =>
  apiRequest(`/notifications/${id}`, {
    method: 'DELETE',
  });

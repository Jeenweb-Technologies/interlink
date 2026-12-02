import { apiRequest, ApiResponse } from './apiClient';

export interface MeetingItem {
  id: number;
  room_code: string;
  title: string;
  description?: string;
  status: 'scheduled' | 'live' | 'ended' | string;
  meeting_type?: 'instant' | 'scheduled' | string;
  scheduled_start?: string;
  duration_minutes?: number;
  actual_start?: string;
  actual_end?: string;
  is_lobby_enabled?: boolean;
  host_id?: number;
  host_name?: string;
  host_email?: string;
  project_id?: number;
  project_name?: string;
  task_id?: number;
  task_name?: string;
  created_at?: string;
}

export interface WhiteboardData {
  id?: number;
  meeting_id: number;
  title?: string;
  canvas_data: string;
  thumbnail_url?: string;
  version?: number;
  updated_at?: string;
}

export interface MeetingParticipant {
  id: number;
  user_id?: number;
  meeting_id: number;
  name?: string;
  username?: string;
  email?: string;
  role: 'host' | 'participant' | 'moderator' | string;
  status: 'admitted' | 'waiting_room' | 'denied' | 'left' | string;
  joined_at?: string;
}

export interface MeetingNote {
  id: number;
  meeting_id: number;
  author_id?: number;
  author_name?: string;
  notes_content?: string;
  ai_summary?: string;
  action_items?: string;
  updated_at?: string;
}

export interface MeetingSummaryData {
  meeting: MeetingItem;
  participants: MeetingParticipant[];
  whiteboard?: WhiteboardData | null;
  notes?: MeetingNote | null;
  recordings?: any[];
}

export const createInstantMeeting = async (data: {
  title?: string;
  is_lobby_enabled?: boolean;
  project_id?: number;
  task_id?: number;
} = {}): Promise<ApiResponse<{ meeting: MeetingItem }> & { meeting?: MeetingItem }> => {
  const res = await apiRequest('/meetings/instant', {
    method: 'POST',
    body: data,
  });
  const meeting = (res as any).meeting || res.data?.meeting;
  return {
    ...res,
    meeting,
    data: { ...(res.data || {}), meeting },
  };
};

export const scheduleMeeting = async (data: {
  title: string;
  description?: string;
  scheduled_start: string;
  duration_minutes: number;
  project_id?: number;
  task_id?: number;
  is_lobby_enabled?: boolean;
}): Promise<ApiResponse<{ meeting: MeetingItem }> & { meeting?: MeetingItem }> => {
  const res = await apiRequest('/meetings/schedule', {
    method: 'POST',
    body: data,
  });
  const meeting = (res as any).meeting || res.data?.meeting;
  return {
    ...res,
    meeting,
    data: { ...(res.data || {}), meeting },
  };
};

export const getMeetings = async (params: {
  status?: string;
  search?: string;
  project_id?: number | string;
} = {}): Promise<ApiResponse<{ meetings: MeetingItem[] }> & { meetings: MeetingItem[] }> => {
  const query = new URLSearchParams();
  if (params.status && params.status !== 'all') query.append('status', params.status);
  if (params.search) query.append('search', params.search);
  if (params.project_id && params.project_id !== 'all') query.append('project_id', String(params.project_id));
  const qs = query.toString();
  const res = await apiRequest(`/meetings${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
  const meetings: MeetingItem[] = (res as any).meetings || res.data?.meetings || (Array.isArray(res) ? res : []);
  return {
    ...res,
    meetings,
    data: { ...(res.data || {}), meetings },
  };
};

export const getMeetingDetails = async (
  roomCode: string
): Promise<ApiResponse<{ meeting: MeetingItem; participants?: MeetingParticipant[]; whiteboard?: WhiteboardData; notes?: MeetingNote }> & {
  meeting?: MeetingItem;
  participants?: MeetingParticipant[];
  whiteboard?: WhiteboardData;
  notes?: MeetingNote;
}> => {
  const res = await apiRequest(`/meetings/room/${roomCode}`, {
    method: 'GET',
  });
  const meeting = (res as any).meeting || res.data?.meeting;
  const participants = (res as any).participants || res.data?.participants || [];
  const whiteboard = (res as any).whiteboard || res.data?.whiteboard;
  const notes = (res as any).notes || res.data?.notes;
  return {
    ...res,
    meeting,
    participants,
    whiteboard,
    notes,
    data: { ...(res.data || {}), meeting, participants, whiteboard, notes },
  };
};

export const getMeetingToken = async (
  roomCode: string,
  data: any = {}
): Promise<ApiResponse<{ token: string }> & { token?: string }> => {
  const res = await apiRequest(`/meetings/${roomCode}/token`, {
    method: 'POST',
    body: data,
  });
  const token = (res as any).token || res.data?.token;
  return {
    ...res,
    token,
    data: { ...(res.data || {}), token },
  };
};

export const joinMeetingLobby = async (
  roomCode: string,
  data: any = {}
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${roomCode}/lobby`, {
    method: 'POST',
    body: data,
  });
};

export const admitParticipant = async (
  roomCode: string,
  participantId: number | string
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${roomCode}/participants/${participantId}/admit`, {
    method: 'PUT',
  });
};

export const denyParticipant = async (
  roomCode: string,
  participantId: number | string
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${roomCode}/participants/${participantId}/deny`, {
    method: 'PUT',
  });
};

export const cancelMeeting = async (
  roomCode: string
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${roomCode}/cancel`, {
    method: 'POST',
  });
};

export const endMeeting = async (
  roomCode: string
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${roomCode}/end`, {
    method: 'POST',
  });
};

export const getMeetingWhiteboard = async (
  meetingId: number | string
): Promise<ApiResponse<{ whiteboard: WhiteboardData }> & { whiteboard?: WhiteboardData }> => {
  const res = await apiRequest(`/meetings/${meetingId}/whiteboard`, {
    method: 'GET',
  });
  const whiteboard = (res as any).whiteboard || res.data?.whiteboard;
  return {
    ...res,
    whiteboard,
    data: { ...(res.data || {}), whiteboard },
  };
};

export const saveMeetingWhiteboard = async (
  meetingId: number | string,
  data: { canvas_data: string; title?: string; project_id?: number }
): Promise<ApiResponse<{ whiteboardId: number }>> => {
  return apiRequest(`/meetings/${meetingId}/whiteboard`, {
    method: 'POST',
    body: data,
  });
};

export const getMeetingNotes = async (
  meetingId: number | string
): Promise<ApiResponse<{ notes: MeetingNote }> & { notes?: MeetingNote }> => {
  const res = await apiRequest(`/meetings/${meetingId}/notes`, {
    method: 'GET',
  });
  const notes = (res as any).notes || res.data?.notes;
  return {
    ...res,
    notes,
    data: { ...(res.data || {}), notes },
  };
};

export const saveMeetingNotes = async (
  meetingId: number | string,
  data: { notes_content: string; ai_summary?: string; action_items?: string }
): Promise<ApiResponse<{ notesId: number }>> => {
  return apiRequest(`/meetings/${meetingId}/notes`, {
    method: 'POST',
    body: data,
  });
};

export const getMeetingSummary = async (
  meetingId: number | string
): Promise<ApiResponse<{ summary: MeetingSummaryData }> & { summary?: MeetingSummaryData }> => {
  const res = await apiRequest(`/meetings/summary/${meetingId}`, {
    method: 'GET',
  });
  const summary = (res as any).summary || res.data?.summary;
  return {
    ...res,
    summary,
    data: { ...(res.data || {}), summary },
  };
};

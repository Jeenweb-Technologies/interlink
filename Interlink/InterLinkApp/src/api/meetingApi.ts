import { apiRequest, ApiResponse } from './apiClient';

export interface MeetingItem {
  id: number;
  room_code: string;
  title: string;
  description?: string;
  status: 'scheduled' | 'live' | 'ended' | string;
  meeting_type?: 'instant' | 'scheduled' | string;
  scheduled_start?: string;
  scheduled_end?: string;
  duration_minutes?: number;
  actual_start?: string;
  actual_end?: string;
  is_lobby_enabled?: boolean;
  is_recording_allowed?: boolean;
  is_guest_allowed?: boolean;
  passcode?: string | null;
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
  is_private?: boolean;
  invite_project_members?: boolean;
  project_id?: number | null;
  task_id?: number | null;
  participant_ids?: number[];
  participants?: any[];
} = {}): Promise<ApiResponse<{ meeting: MeetingItem; invitedCount?: number }> & { meeting?: MeetingItem; invitedCount?: number }> => {
  const res = await apiRequest('/meetings/instant', {
    method: 'POST',
    body: data,
  });
  const meeting = (res as any).meeting || res.data?.meeting;
  const invitedCount = (res as any).invitedCount ?? res.data?.invitedCount ?? 0;
  return {
    ...res,
    meeting,
    invitedCount,
    data: { ...(res.data || {}), meeting, invitedCount },
  };
};

export const scheduleMeeting = async (data: {
  title: string;
  description?: string | null;
  scheduled_start: string;
  scheduled_end?: string | null;
  duration_minutes?: number;
  project_id?: number | null;
  task_id?: number | null;
  is_lobby_enabled?: boolean;
  is_recording_allowed?: boolean;
  is_guest_allowed?: boolean;
  is_private?: boolean;
  passcode?: string | null;
  participant_ids?: number[];
  participants?: any[];
}): Promise<ApiResponse<{ meeting: MeetingItem; invitedCount?: number }> & { meeting?: MeetingItem; invitedCount?: number }> => {
  const res = await apiRequest('/meetings/schedule', {
    method: 'POST',
    body: data,
  });
  const meeting = (res as any).meeting || res.data?.meeting;
  const invitedCount = (res as any).invitedCount ?? res.data?.invitedCount ?? 0;
  return {
    ...res,
    meeting,
    invitedCount,
    data: { ...(res.data || {}), meeting, invitedCount },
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

export const inviteMeetingParticipants = async (
  roomCode: string,
  data: {
    user_ids?: number[];
    participant_ids?: number[];
    participants?: any[];
    emails?: string[];
  }
): Promise<ApiResponse<{ invitedCount?: number; participants?: MeetingParticipant[] }> & {
  invitedCount?: number;
  participants?: MeetingParticipant[];
}> => {
  const res = await apiRequest(`/meetings/${roomCode}/invite`, {
    method: 'POST',
    body: data,
  });
  const invitedCount = (res as any).invitedCount ?? res.data?.invitedCount ?? 0;
  const participants = (res as any).participants || res.data?.participants || [];
  return {
    ...res,
    invitedCount,
    participants,
    data: { ...(res.data || {}), invitedCount, participants },
  };
};

export const respondMeetingInvite = async (
  roomCode: string,
  response: 'accepted' | 'declined'
): Promise<ApiResponse<{ response: string; participants?: MeetingParticipant[] }>> => {
  return apiRequest(`/meetings/${roomCode}/invite-response`, {
    method: 'POST',
    body: { response },
  });
};

export const saveMeetingRecording = async (
  meetingId: number | string,
  data: any
): Promise<ApiResponse> => {
  return apiRequest(`/meetings/${meetingId}/recordings`, {
    method: 'POST',
    body: data,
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
  data: {
    canvas_data: any[] | string;
    thumbnail_url?: string | null;
    title?: string;
    project_id?: number | null;
  }
): Promise<ApiResponse<{ whiteboardId: number }>> => {
  return apiRequest(`/meetings/${meetingId}/whiteboard`, {
    method: 'POST',
    body: data,
  });
};

export const uploadWhiteboardImage = async (
  meetingId: number | string,
  formData: FormData
): Promise<
  ApiResponse<{ imagePath?: string; imageUrl?: string; filename?: string }> & {
    imagePath?: string;
    imageUrl?: string;
    filename?: string;
  }
> => {
  const res = await apiRequest(`/meetings/${meetingId}/whiteboard/image`, {
    method: 'POST',
    body: formData,
  });
  const imagePath = (res as any).imagePath || res.data?.imagePath;
  const imageUrl = (res as any).imageUrl || res.data?.imageUrl;
  const filename = (res as any).filename || res.data?.filename;
  return {
    ...res,
    imagePath,
    imageUrl,
    filename,
    data: { ...(res.data || {}), imagePath, imageUrl, filename },
  };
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

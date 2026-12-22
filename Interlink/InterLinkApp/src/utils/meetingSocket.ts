import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBaseUrl, getTenantSlug } from '../api/apiClient';

const TOKEN_KEY = '@interlink_token';
const ACTIVE_COMPANY_KEY = '@interlink_active_company_id';

let activeSocket: Socket | null = null;
let activeSocketUrl: string | null = null;

export const getMeetingSocket = async (): Promise<Socket> => {
  const [baseUrl, token, companyId, tenantSlug] = await Promise.all([
    getApiBaseUrl(),
    AsyncStorage.getItem(TOKEN_KEY),
    AsyncStorage.getItem(ACTIVE_COMPANY_KEY),
    getTenantSlug(),
  ]);
  const socketUrl = baseUrl.replace(/\/api\/?$/, '');

  if (activeSocket && activeSocket.connected && activeSocketUrl === socketUrl) {
    return activeSocket;
  }

  if (activeSocket && activeSocketUrl !== socketUrl) {
    try {
      activeSocket.disconnect();
    } catch {}
    activeSocket = null;
    activeSocketUrl = null;
  }

  const socketPath =
    socketUrl.includes('jeenhost.in') || socketUrl.includes('myinterlink.in')
      ? '/api/socket.io'
      : '/socket.io';

  const socket = io(socketUrl, {
    path: socketPath,
    auth: {
      token,
      ...(companyId ? { companyId } : {}),
      ...(tenantSlug ? { tenantSlug } : {}),
    },
    ...(tenantSlug ? { extraHeaders: { 'x-tenant-slug': tenantSlug } } : {}),
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 2500,
    timeout: 20000,
  });

  activeSocket = socket;
  activeSocketUrl = socketUrl;
  return socket;
};

export const closeMeetingSocket = () => {
  if (activeSocket) {
    try {
      activeSocket.disconnect();
    } catch {}
    activeSocket = null;
    activeSocketUrl = null;
  }
};

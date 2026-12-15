import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBaseUrl } from '../api/apiClient';

const TOKEN_KEY = '@interlink_token';

/**
 * Create a dedicated Socket.IO connection for real-time chat events.
 * Uses the same URL/path resolution and 403 backoff as the web client.
 */
export const createChatSocket = async (): Promise<Socket> => {
  const baseUrl = await getApiBaseUrl();
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  const socketUrl = baseUrl.replace(/\/api\/?$/, '');
  const socketPath =
    socketUrl.includes('jeenhost.in') || socketUrl.includes('myinterlink.in')
      ? '/api/socket.io'
      : '/socket.io';

  const socket = io(socketUrl, {
    path: socketPath,
    auth: { token },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 2500,
    timeout: 20000,
  });

  socket.on('connect_error', (err: any) => {
    const status = err?.description?.status || err?.context?.status || err?.data?.status;
    const msg = String(err?.message || '');
    if (status === 403 || msg.includes('403')) {
      socket.io.opts.reconnection = false;
      socket.disconnect();
    }
  });

  return socket;
};

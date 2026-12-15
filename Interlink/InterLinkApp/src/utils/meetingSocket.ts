import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBaseUrl } from '../api/apiClient';

const TOKEN_KEY = '@interlink_token';

let activeSocket: Socket | null = null;

export const getMeetingSocket = async (): Promise<Socket> => {
  if (activeSocket && activeSocket.connected) {
    return activeSocket;
  }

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
    reconnectionDelay: 2000,
    timeout: 20000,
  });

  activeSocket = socket;
  return socket;
};

export const closeMeetingSocket = () => {
  if (activeSocket) {
    try {
      activeSocket.disconnect();
    } catch {}
    activeSocket = null;
  }
};

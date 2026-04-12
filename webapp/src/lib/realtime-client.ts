import { io, type Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

function getRealtimeUrl(): string {
  const url = process.env.NEXT_PUBLIC_REALTIME_BACKEND_URL;
  if (!url) {
    throw new Error('NEXT_PUBLIC_REALTIME_BACKEND_URL is not set');
  }
  return url.replace(/\/$/, '');
}

export function getRealtimeSocket(token: string): Socket {
  if (socketInstance) {
    if (!socketInstance.connected) {
      socketInstance.auth = { token };
      socketInstance.connect();
    }
    return socketInstance;
  }

  socketInstance = io(getRealtimeUrl(), {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    autoConnect: true,
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  return socketInstance;
}

export function closeRealtimeSocket() {
  if (!socketInstance) return;
  socketInstance.disconnect();
  socketInstance = null;
}

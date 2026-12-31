import { io, type Socket } from "socket.io-client";
import { deriveSocketUrl } from "./api";

let socket: Socket | null = null;
let currentKey = "";

export function getOrConnectSocket(serverUrl: string, token: string): Socket {
  const socketUrl = deriveSocketUrl(serverUrl);
  const key = `${socketUrl}|${token}`;
  if (socket && currentKey === key) return socket;

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  currentKey = key;
  socket = io(socketUrl, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1200,
  });
  return socket;
}

export function disconnectMobileSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentKey = "";
  }
}

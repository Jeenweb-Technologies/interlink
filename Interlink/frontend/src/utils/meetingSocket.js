import { io } from "socket.io-client";

export const getMeetingSocket = () => {
    const token = localStorage.getItem("token");
    const defaultLocal = (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"))
        ? "http://localhost:5000"
        : "https://interlink.jeenhost.in";
    const socketUrl = import.meta.env.VITE_SOCKET_URL
        || (import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "") : null)
        || defaultLocal;
    const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

    return io(socketUrl, {
        path: socketPath,
        auth: { token },
        withCredentials: true,
        transports: ["polling", "websocket"],
        reconnectionAttempts: 10,
        reconnectionDelay: 2000,
        timeout: 20000
    });
};

import { io } from "socket.io-client";

export function resolveSocketUrl() {
    if (import.meta.env.VITE_SOCKET_URL) return import.meta.env.VITE_SOCKET_URL;
    if (import.meta.env.VITE_API_URL) {
        return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
    }
    if (
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ) {
        return "http://localhost:5000";
    }
    return typeof window !== "undefined" ? window.location.origin : "https://interlink.jeenhost.in";
}

export function createInterlinkSocket(extraOptions = {}) {
    const token = localStorage.getItem("token");
    const socketUrl = resolveSocketUrl();
    const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

    const socket = io(socketUrl, {
        path: socketPath,
        auth: { token },
        withCredentials: true,
        transports: ["websocket", "polling"],
        reconnectionAttempts: 3,
        reconnectionDelay: 4000,
        timeout: 20000,
        ...extraOptions
    });

    // Stop hammering server if WAF/server rejects polling/handshake with 403
    socket.on("connect_error", (err) => {
        const status = err?.description?.status || err?.context?.status || err?.data?.status;
        const msg = String(err?.message || "");
        if (status === 403 || msg.includes("403")) {
            socket.io.opts.reconnection = false;
            socket.disconnect();
        }
    });

    return socket;
}

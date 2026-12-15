import { io } from "socket.io-client";

/**
 * Resolves the backend origin dynamically so both http://myinterlink.in and
 * https://myinterlink.in (as well as localhost dev) work seamlessly.
 */
export function resolveBackendOrigin() {
    const rawEnv = (import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_URL || "").trim();
    const cleanedEnv = rawEnv.replace(/\/api\/?$/, "");

    if (typeof window !== "undefined") {
        const { hostname, origin, protocol } = window.location;
        if (hostname === "localhost" || hostname === "127.0.0.1") {
            if (cleanedEnv && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanedEnv)) {
                return cleanedEnv;
            }
            return "http://localhost:5000";
        }
        if (cleanedEnv && cleanedEnv.startsWith("http")) {
            try {
                const parsed = new URL(cleanedEnv);
                if (parsed.hostname === hostname) {
                    return `${protocol}//${parsed.host}`;
                }
                return cleanedEnv;
            } catch {
                // fall back to window.location.origin
            }
        }
        if (origin && origin !== "null") {
            return origin;
        }
    }

    return cleanedEnv || "https://myinterlink.in";
}

export function resolveSocketUrl() {
    return resolveBackendOrigin();
}

export function createInterlinkSocket(extraOptions = {}) {
    const token = localStorage.getItem("token");
    const socketUrl = resolveSocketUrl();
    const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

    const socket = io(socketUrl, {
        path: socketPath,
        auth: { token },
        withCredentials: true,
        transports: ["polling", "websocket"],
        reconnectionAttempts: 5,
        reconnectionDelay: 3000,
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

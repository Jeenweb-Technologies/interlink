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
        const isLocalHost =
            hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname.endsWith(".localhost");

        if (isLocalHost) {
            let port = "5000";
            if (cleanedEnv) {
                try {
                    const parsed = new URL(cleanedEnv);
                    if (parsed.port) port = parsed.port;
                } catch {
                    // keep 5000
                }
            }
            return `http://${hostname}:${port}`;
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

function readSocketAuth() {
    if (typeof window === "undefined") {
        return { token: undefined, companyId: undefined };
    }
    const token = localStorage.getItem("token") || undefined;
    const companyId = localStorage.getItem("active_company_id") || undefined;
    return { token, companyId };
}

function buildRawSocket(extraOptions = {}) {
    const auth = readSocketAuth();
    const socketUrl = resolveSocketUrl();
    const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

    const socket = io(socketUrl, {
        path: socketPath,
        auth,
        withCredentials: true,
        transports: ["websocket", "polling"],
        reconnectionAttempts: 8,
        reconnectionDelay: 2500,
        timeout: 20000,
        ...extraOptions
    });

    // Stop hammering server if WAF/server rejects polling/handshake with HTTP 403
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

let sharedSocket = null;
let sharedAuthKey = "";
let activeHandleCount = 0;
let authListenerBound = false;

function getAuthKey(auth) {
    return `${auth.token || ""}::${auth.companyId || ""}`;
}

function ensureSharedSocket() {
    const auth = readSocketAuth();
    const nextKey = getAuthKey(auth);

    if (!sharedSocket) {
        sharedSocket = buildRawSocket({ auth });
        sharedAuthKey = nextKey;
    } else if (sharedAuthKey !== nextKey) {
        sharedAuthKey = nextKey;
        sharedSocket.auth = auth;
        sharedSocket.io.opts.reconnection = true;
        if (sharedSocket.connected) {
            sharedSocket.disconnect().connect();
        } else {
            sharedSocket.connect();
        }
    }

    if (!authListenerBound && typeof window !== "undefined") {
        authListenerBound = true;
        const syncSharedAuth = () => {
            if (!sharedSocket || activeHandleCount <= 0) return;
            const latest = readSocketAuth();
            const latestKey = getAuthKey(latest);
            if (latestKey === sharedAuthKey) return;
            sharedAuthKey = latestKey;
            sharedSocket.auth = latest;
            sharedSocket.io.opts.reconnection = true;
            if (!latest.token) {
                sharedSocket.disconnect();
                return;
            }
            if (sharedSocket.connected) {
                sharedSocket.disconnect().connect();
            } else {
                sharedSocket.connect();
            }
        };
        window.addEventListener("auth-change", syncSharedAuth);
        window.addEventListener("storage", syncSharedAuth);
    }

    return sharedSocket;
}

/**
 * Creates a lightweight per-caller socket handle backed by a single shared
 * Socket.IO connection per browser tab (unless `forceNew: true` is passed).
 * Prevents opening 5-6 concurrent sockets per tab on HTTP/1.1 / cPanel servers.
 */
export function createInterlinkSocket(extraOptions = {}) {
    if (extraOptions.forceNew) {
        return buildRawSocket(extraOptions);
    }

    const base = ensureSharedSocket();
    activeHandleCount += 1;

    let disposed = false;
    const registeredListeners = [];

    const removeTrackedListener = (event, fn) => {
        for (let i = registeredListeners.length - 1; i >= 0; i--) {
            const entry = registeredListeners[i];
            if (entry.event === event && (!fn || entry.fn === fn)) {
                base.off(entry.event, entry.wrapper);
                registeredListeners.splice(i, 1);
            }
        }
    };

    const handle = {
        get id() {
            return base.id;
        },
        get connected() {
            return !disposed && base.connected;
        },
        get io() {
            return base.io;
        },
        on(event, fn) {
            if (disposed || typeof fn !== "function") return handle;
            const wrapper = (...args) => {
                if (!disposed) fn(...args);
            };
            registeredListeners.push({ event, fn, wrapper });
            base.on(event, wrapper);
            if (event === "connect" && base.connected) {
                queueMicrotask(() => {
                    if (!disposed && base.connected) fn();
                });
            }
            return handle;
        },
        once(event, fn) {
            if (disposed || typeof fn !== "function") return handle;
            if (event === "connect" && base.connected) {
                queueMicrotask(() => {
                    if (!disposed && base.connected) fn();
                });
                return handle;
            }
            const wrapper = (...args) => {
                removeTrackedListener(event, fn);
                if (!disposed) fn(...args);
            };
            registeredListeners.push({ event, fn, wrapper });
            base.once(event, wrapper);
            return handle;
        },
        off(event, fn) {
            removeTrackedListener(event, fn);
            return handle;
        },
        emit(event, ...args) {
            if (disposed) return handle;
            base.emit(event, ...args);
            return handle;
        },
        disconnect() {
            if (disposed) return handle;
            disposed = true;
            for (const entry of registeredListeners) {
                base.off(entry.event, entry.wrapper);
            }
            registeredListeners.length = 0;
            activeHandleCount = Math.max(0, activeHandleCount - 1);
            if (activeHandleCount === 0 && sharedSocket) {
                sharedSocket.disconnect();
                sharedSocket = null;
                sharedAuthKey = "";
            }
            return handle;
        },
        close() {
            return handle.disconnect();
        }
    };

    return handle;
}

const dns = require("dns");
const net = require("net");

const VALID_SSL_MODES = new Set(["auto", "disabled", "tls_no_verify", "required"]);

function isPrivateOrLoopbackIPv4(ip) {
    const parts = ip.split(".").map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    return false;
}

function isPrivateOrLoopbackIPv6(ip) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (lower.startsWith("::ffff:")) {
        return isPrivateOrLoopbackIPv4(lower.slice(7));
    }
    return false;
}

function isBlockedIp(ip) {
    const family = net.isIP(ip);
    if (family === 4) return isPrivateOrLoopbackIPv4(ip);
    if (family === 6) return isPrivateOrLoopbackIPv6(ip);
    return true;
}

function normalizeSslMode(rawMode) {
    const m = String(rawMode || "auto").trim().toLowerCase();
    return VALID_SSL_MODES.has(m) ? m : "auto";
}

async function validateExternalDbTarget({ dbHost, dbPort = 3306 }) {
    const host = String(dbHost || "").trim();
    if (!host) {
        const err = new Error("Remote MySQL host/IP is required.");
        err.statusCode = 400;
        throw err;
    }
    if (host.length > 255 || /[\s/\\@?#]/.test(host)) {
        const err = new Error("Invalid remote MySQL hostname or IP address.");
        err.statusCode = 400;
        throw err;
    }

    const port = parseInt(dbPort, 10) || 3306;
    if (port < 1 || port > 65535) {
        const err = new Error("Remote MySQL port must be between 1 and 65535.");
        err.statusCode = 400;
        throw err;
    }

    const allowPrivate = String(process.env.ALLOW_PRIVATE_EXTERNAL_DB || "").toLowerCase() === "true";
    if (!allowPrivate) {
        const lowerHost = host.toLowerCase();
        if (lowerHost === "localhost" || lowerHost.endsWith(".localhost") || lowerHost.endsWith(".local")) {
            const err = new Error("Local or internal hostnames are not allowed for external databases.");
            err.statusCode = 400;
            throw err;
        }

        if (net.isIP(host)) {
            if (isBlockedIp(host)) {
                const err = new Error("Private, loopback, or link-local IP addresses are not allowed for external databases.");
                err.statusCode = 400;
                throw err;
            }
        } else {
            let resolved;
            try {
                resolved = await dns.promises.lookup(host, { all: true });
            } catch {
                const err = new Error(`Could not resolve remote MySQL hostname "${host}".`);
                err.statusCode = 400;
                throw err;
            }
            if (!resolved || resolved.length === 0 || resolved.some((r) => isBlockedIp(r.address))) {
                const err = new Error(`Hostname "${host}" resolves to a private or disallowed IP address.`);
                err.statusCode = 400;
                throw err;
            }
        }
    }

    return { host, port };
}

async function validateExternalStorageUrl(rawUrl) {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) {
        const err = new Error("Storage endpoint URL is required.");
        err.statusCode = 400;
        throw err;
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        const err = new Error("Invalid storage endpoint URL format.");
        err.statusCode = 400;
        throw err;
    }

    const allowHttp =
        String(process.env.ALLOW_INSECURE_STORAGE_HTTP || "").toLowerCase() === "true" ||
        process.env.NODE_ENV !== "production";

    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
        const err = new Error("Storage endpoint URL must use https://.");
        err.statusCode = 400;
        throw err;
    }

    const host = parsed.hostname;
    const allowPrivate =
        String(process.env.ALLOW_PRIVATE_EXTERNAL_STORAGE || process.env.ALLOW_PRIVATE_EXTERNAL_DB || "").toLowerCase() === "true";

    if (!allowPrivate) {
        const lowerHost = host.toLowerCase();
        if (lowerHost === "localhost" || lowerHost.endsWith(".localhost") || lowerHost.endsWith(".local")) {
            const err = new Error("Local or internal hostnames are not allowed for external storage.");
            err.statusCode = 400;
            throw err;
        }
        if (net.isIP(host)) {
            if (isBlockedIp(host)) {
                const err = new Error("Private, loopback, or link-local IP addresses are not allowed for external storage.");
                err.statusCode = 400;
                throw err;
            }
        } else {
            let resolved;
            try {
                resolved = await dns.promises.lookup(host, { all: true });
            } catch {
                const err = new Error(`Could not resolve storage hostname "${host}".`);
                err.statusCode = 400;
                throw err;
            }
            if (!resolved || resolved.length === 0 || resolved.some((r) => isBlockedIp(r.address))) {
                const err = new Error(`Hostname "${host}" resolves to a private or disallowed IP address.`);
                err.statusCode = 400;
                throw err;
            }
        }
    }

    // Strip query/hash so endpoint URL is clean and deterministic
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
}

module.exports = {
    VALID_SSL_MODES,
    normalizeSslMode,
    validateExternalDbTarget,
    validateExternalStorageUrl,
    isBlockedIp
};

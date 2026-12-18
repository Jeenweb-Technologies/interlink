const RESERVED_SLUGS = new Set([
    "www",
    "api",
    "app",
    "admin",
    "superadmin",
    "developer",
    "mail",
    "smtp",
    "imap",
    "pop",
    "ftp",
    "cpanel",
    "webmail",
    "cpcalendars",
    "cpcontacts",
    "webdisk",
    "whm",
    "uploads",
    "static",
    "assets",
    "cdn",
    "status",
    "support",
    "help",
    "docs",
    "localhost",
    "master",
    "root",
    "interlink"
]);

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/;

const getRootDomain = () => {
    return String(process.env.ROOT_DOMAIN || "myinterlink.in")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "")
        .split(":")[0] || "myinterlink.in";
};

const getAppProtocol = () => {
    const raw = String(process.env.APP_PROTOCOL || "https").trim().toLowerCase();
    return raw === "http" ? "http" : "https";
};

const normalizeSlugInput = (raw) => {
    return String(raw || "")
        .trim()
        .toLowerCase()
        .replace(/[_\s]+/g, "-")
        .replace(/[^a-z0-9-]/g, "")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 63);
};

const validateTenantSlug = (rawSlug) => {
    const slug = normalizeSlugInput(rawSlug);
    if (!slug) {
        return { valid: false, slug: "", error: "Workspace subdomain is required." };
    }
    if (slug.length < 3) {
        return { valid: false, slug, error: "Workspace subdomain must be at least 3 characters." };
    }
    if (slug.length > 63) {
        return { valid: false, slug, error: "Workspace subdomain must be 63 characters or fewer." };
    }
    if (!SLUG_REGEX.test(slug)) {
        return {
            valid: false,
            slug,
            error: "Workspace subdomain may only contain lowercase letters, numbers, and hyphens, and must start/end with a letter or number."
        };
    }
    if (RESERVED_SLUGS.has(slug)) {
        return {
            valid: false,
            slug,
            error: `"${slug}" is a reserved system subdomain and cannot be used.`
        };
    }
    return { valid: true, slug };
};

const generateCandidateSlug = (orgName, fallbackId = null) => {
    let base = normalizeSlugInput(orgName)
        .replace(/\b(pvt|ltd|llc|inc|corp|limited|private|company|co)\b/g, "")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "");

    if (!base || base.length < 3) {
        base = fallbackId ? `org-${fallbackId}` : "workspace";
    }
    if (RESERVED_SLUGS.has(base)) {
        base = `${base}-org`.slice(0, 63);
    }
    if (base.length < 3) {
        base = `${base}org`.slice(0, 63);
    }
    return base.slice(0, 63);
};

const extractHostInfo = (rawHostHeader, configuredRootDomain = getRootDomain()) => {
    const raw = String(rawHostHeader || "").split(",")[0].trim().toLowerCase();
    if (!raw) {
        return { hostname: "", port: "", isRootDomain: true, subdomainSlug: null };
    }

    // Handle IPv6 or host:port
    const colonIdx = raw.lastIndexOf(":");
    const hasPort = colonIdx > -1 && !raw.includes("]") && /^\d+$/.test(raw.slice(colonIdx + 1));
    const hostname = hasPort ? raw.slice(0, colonIdx) : raw;
    const port = hasPort ? raw.slice(colonIdx + 1) : "";

    if (!hostname || hostname === "127.0.0.1" || hostname === "localhost") {
        return { hostname, port, isRootDomain: true, subdomainSlug: null };
    }

    // Local dev wildcard subdomains: acme.localhost
    if (hostname.endsWith(".localhost")) {
        const prefix = hostname.slice(0, -".localhost".length);
        if (!prefix || prefix === "www") {
            return { hostname, port, isRootDomain: true, subdomainSlug: null };
        }
        // Only single-level subdomain supported cleanly
        if (!prefix.includes(".")) {
            return { hostname, port, isRootDomain: false, subdomainSlug: prefix };
        }
        return { hostname, port, isRootDomain: false, subdomainSlug: prefix };
    }

    const rootDomain = String(configuredRootDomain || "myinterlink.in").toLowerCase();

    // Exact root domain or www.<rootDomain>
    if (hostname === rootDomain || hostname === `www.${rootDomain}`) {
        return { hostname, port, isRootDomain: true, subdomainSlug: null };
    }

    // Legacy / staging root host support (e.g., interlink.jeenhost.in or FRONTEND_URL host)
    const extraRootHosts = new Set(
        [
            process.env.LEGACY_ROOT_HOST,
            (() => {
                try {
                    return process.env.FRONTEND_URL ? new URL(process.env.FRONTEND_URL).hostname.toLowerCase() : null;
                } catch {
                    return null;
                }
            })()
        ].filter(Boolean)
    );
    if (extraRootHosts.has(hostname)) {
        return { hostname, port, isRootDomain: true, subdomainSlug: null };
    }

    // Subdomain under root domain: <slug>.<rootDomain>
    const suffix = `.${rootDomain}`;
    if (hostname.endsWith(suffix)) {
        const sub = hostname.slice(0, -suffix.length);
        if (!sub || sub === "www") {
            return { hostname, port, isRootDomain: true, subdomainSlug: null };
        }
        return { hostname, port, isRootDomain: false, subdomainSlug: sub };
    }

    // Unknown/other host (e.g., IP address or proxy host): treat as root domain fallback
    return { hostname, port, isRootDomain: true, subdomainSlug: null };
};

const buildTenantUrl = (slug, { protocol = getAppProtocol(), rootDomain = getRootDomain() } = {}) => {
    if (!slug) return `${protocol}://${rootDomain}`;
    return `${protocol}://${slug}.${rootDomain}`;
};

/**
 * Resolves the best frontend origin URL for emails, deep links, and share URLs.
 * Prefers explicit request origin/host or the active tenant's subdomain URL.
 */
const resolveTenantFrontendOrigin = (req, explicitSlug = null) => {
    const slug = explicitSlug || req?.tenant?.slug || null;
    const rawHost = req?.headers?.["x-forwarded-host"] || req?.headers?.host || "";
    const hostInfo = extractHostInfo(rawHost);

    // If request came directly from a local dev tenant host (e.g. acme.localhost:5000 -> frontend :5173)
    if (hostInfo.hostname === "localhost" || hostInfo.hostname.endsWith(".localhost") || hostInfo.hostname === "127.0.0.1") {
        const originHeader = req?.headers?.origin;
        if (originHeader && /^https?:\/\//i.test(originHeader)) {
            return originHeader.replace(/\/+$/, "");
        }
        if (slug) {
            return `http://${slug}.localhost:5173`;
        }
        return (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
    }

    if (slug) {
        return buildTenantUrl(slug);
    }

    if (hostInfo.hostname) {
        const proto = String(req?.headers?.["x-forwarded-proto"] || req?.protocol || getAppProtocol()).split(",")[0].trim();
        const portPart = hostInfo.port && hostInfo.port !== "80" && hostInfo.port !== "443" ? `:${hostInfo.port}` : "";
        return `${proto}://${hostInfo.hostname}${portPart}`;
    }

    return (process.env.FRONTEND_URL || buildTenantUrl(null)).replace(/\/+$/, "");
};

module.exports = {
    RESERVED_SLUGS,
    SLUG_REGEX,
    getRootDomain,
    getAppProtocol,
    normalizeSlugInput,
    validateTenantSlug,
    generateCandidateSlug,
    extractHostInfo,
    buildTenantUrl,
    resolveTenantFrontendOrigin
};

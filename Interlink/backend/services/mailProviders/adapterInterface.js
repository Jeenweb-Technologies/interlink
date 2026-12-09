const sanitizeHtml = require("sanitize-html");

class MailProviderError extends Error {
    constructor(message, code = "PROVIDER_ERROR", { status = 502, retryAfterSeconds = null, raw = null } = {}) {
        super(message);
        this.name = "MailProviderError";
        this.code = code;
        this.status = status;
        this.retryAfterSeconds = retryAfterSeconds;
        this.raw = raw;
    }
}

const PROVIDER_METADATA = {
    google_oauth: {
        key: "google_oauth",
        label: "Google Workspace / Gmail",
        authMethod: "OAUTH2",
        recommendedScopes: [
            "openid",
            "email",
            "profile",
            "https://www.googleapis.com/auth/gmail.readonly",
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/gmail.modify",
            "https://www.googleapis.com/auth/gmail.settings.basic"
        ],
        optionalDirectoryScopes: [
            "https://www.googleapis.com/auth/admin.directory.user.readonly",
            "https://www.googleapis.com/auth/admin.directory.group.readonly"
        ],
        defaultCapabilities: {
            supportsInbox: true,
            supportsSent: true,
            supportsDrafts: true,
            supportsFolders: false,
            supportsLabels: true,
            supportsServerSearch: true,
            supportsArchive: true,
            supportsReadUnread: true,
            supportsCompose: true,
            supportsSharedMailboxes: true,
            supportsDirectorySync: true,
            supportsAutoReply: true,
            supportsWebhooks: true,
            supportsDeliveryMetadata: true
        },
        limitations: [
            "Uses Gmail labels instead of hierarchical IMAP folders; archiving removes the INBOX label.",
            "Company directory sync requires Google Workspace Admin approval for Directory API scopes.",
            "Push webhooks require a configured Google Cloud Pub/Sub topic; otherwise incremental historyId polling is used."
        ]
    },
    microsoft_oauth: {
        key: "microsoft_oauth",
        label: "Microsoft 365 / Outlook",
        authMethod: "OAUTH2",
        recommendedScopes: [
            "offline_access",
            "openid",
            "profile",
            "email",
            "User.Read",
            "Mail.ReadWrite",
            "Mail.Send",
            "MailboxSettings.ReadWrite"
        ],
        optionalDirectoryScopes: [
            "Mail.Read.Shared",
            "Mail.Send.Shared",
            "User.Read.All",
            "Group.Read.All"
        ],
        defaultCapabilities: {
            supportsInbox: true,
            supportsSent: true,
            supportsDrafts: true,
            supportsFolders: true,
            supportsLabels: false,
            supportsServerSearch: true,
            supportsArchive: true,
            supportsReadUnread: true,
            supportsCompose: true,
            supportsSharedMailboxes: true,
            supportsDirectorySync: true,
            supportsAutoReply: true,
            supportsWebhooks: true,
            supportsDeliveryMetadata: true
        },
        limitations: [
            "Shared mailboxes and tenant directory sync require Microsoft Entra tenant admin consent.",
            "Graph webhook subscriptions expire every ~3 days and must be renewed automatically.",
            "Uses folders and categories rather than Gmail-style multi-labels."
        ]
    },
    zoho_oauth: {
        key: "zoho_oauth",
        label: "Zoho Mail (OAuth / API)",
        authMethod: "OAUTH2",
        recommendedScopes: [
            "ZohoMail.accounts.READ",
            "ZohoMail.folders.ALL",
            "ZohoMail.messages.ALL",
            "ZohoMail.organization.accounts.READ",
            "ZohoMail.organization.groups.READ"
        ],
        optionalDirectoryScopes: [],
        defaultCapabilities: {
            supportsInbox: true,
            supportsSent: true,
            supportsDrafts: true,
            supportsFolders: true,
            supportsLabels: true,
            supportsServerSearch: true,
            supportsArchive: true,
            supportsReadUnread: true,
            supportsCompose: true,
            supportsSharedMailboxes: true,
            supportsDirectorySync: true,
            supportsAutoReply: true,
            supportsWebhooks: true,
            supportsDeliveryMetadata: true
        },
        limitations: [
            "Zoho accounts are region-specific (.com, .in, .eu, .com.au); matching accounts domain must be configured.",
            "If Zoho OAuth is unavailable for a tenant, connect via cPanel/Generic IMAP/SMTP with an app-specific password."
        ]
    },
    cpanel_imap: {
        key: "cpanel_imap",
        label: "cPanel Webmail (IMAP/SMTP)",
        authMethod: "CREDENTIALS",
        recommendedScopes: ["imap", "smtp"],
        optionalDirectoryScopes: [],
        defaultCapabilities: {
            supportsInbox: true,
            supportsSent: true,
            supportsDrafts: true,
            supportsFolders: true,
            supportsLabels: false,
            supportsServerSearch: true,
            supportsArchive: true,
            supportsReadUnread: true,
            supportsCompose: true,
            supportsSharedMailboxes: false,
            supportsDirectorySync: false,
            supportsAutoReply: false,
            supportsWebhooks: false,
            supportsDeliveryMetadata: false
        },
        limitations: [
            "IMAP/SMTP does not expose Gmail-style labels, native push webhooks, or rich delivery/read telemetry beyond SMTP acceptance IDs.",
            "Native out-of-office / auto-reply API is not part of IMAP; when enabled, Interlink runs an explicit poller fallback with loop protection.",
            "Company directory & shared mailboxes are managed inside Interlink rather than synced from cPanel."
        ]
    },
    generic_imap: {
        key: "generic_imap",
        label: "Other IMAP / SMTP Provider",
        authMethod: "CREDENTIALS",
        recommendedScopes: ["imap", "smtp"],
        optionalDirectoryScopes: [],
        defaultCapabilities: {
            supportsInbox: true,
            supportsSent: true,
            supportsDrafts: true,
            supportsFolders: true,
            supportsLabels: false,
            supportsServerSearch: true,
            supportsArchive: false,
            supportsReadUnread: true,
            supportsCompose: true,
            supportsSharedMailboxes: false,
            supportsDirectorySync: false,
            supportsAutoReply: false,
            supportsWebhooks: false,
            supportsDeliveryMetadata: false
        },
        limitations: [
            "Capabilities depend on server extensions (SPECIAL-USE, MOVE, UIDPLUS, NAMESPACE) probed at connection time.",
            "No native labels, directory sync, webhooks, or provider auto-reply API; Interlink documents missing features and disables unsupported controls.",
            "Use provider App Passwords whenever 2FA is enabled."
        ]
    }
};

function sanitizeEmailHtml(dirtyHtml = "") {
    if (!dirtyHtml) return "";
    return sanitizeHtml(String(dirtyHtml), {
        allowedTags: [
            "p", "br", "div", "span", "strong", "b", "em", "i", "u", "s", "strike",
            "blockquote", "pre", "code", "ul", "ol", "li", "h1", "h2", "h3", "h4",
            "h5", "h6", "a", "table", "thead", "tbody", "tr", "th", "td", "hr", "img"
        ],
        allowedAttributes: {
            a: ["href", "title", "target", "rel"],
            img: ["src", "alt", "title", "width", "height", "data-cid"],
            "*": ["style", "align", "colspan", "rowspan"]
        },
        allowedSchemes: ["http", "https", "mailto", "cid", "data"],
        allowedSchemesAppliedToAttributes: ["href", "src"],
        transformTags: {
            a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer nofollow" })
        }
    });
}

function normalizeEmailAddress(addr) {
    return String(addr || "").trim().toLowerCase();
}

function parseRetryAfter(headers) {
    if (!headers) return null;
    const raw = typeof headers.get === "function" ? headers.get("retry-after") : headers["retry-after"];
    if (!raw) return null;
    const num = parseInt(raw, 10);
    if (!isNaN(num)) return Math.max(1, num);
    const dt = Date.parse(raw);
    if (!isNaN(dt)) return Math.max(1, Math.ceil((dt - Date.now()) / 1000));
    return 60;
}

function buildPlainTextSnippet(htmlOrText = "", maxLen = 220) {
    const plain = String(htmlOrText || "")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
    return plain.slice(0, maxLen);
}

module.exports = {
    MailProviderError,
    PROVIDER_METADATA,
    sanitizeEmailHtml,
    normalizeEmailAddress,
    parseRetryAfter,
    buildPlainTextSnippet
};

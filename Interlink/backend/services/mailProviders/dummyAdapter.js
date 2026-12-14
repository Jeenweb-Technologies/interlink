const { PROVIDER_METADATA, sanitizeEmailHtml, buildPlainTextSnippet } = require("./adapterInterface.js");

function buildSampleMessages(connEmail = "workspace@interlink.local") {
    const now = Date.now();
    return [
        {
            externalMessageId: `dummy-msg-1-${connEmail}`,
            externalThreadId: `dummy-thread-1-${connEmail}`,
            internetMessageId: `<dummy-1@interlink.local>`,
            direction: "INBOUND",
            fromName: "Enterprise Support Desk",
            fromEmail: "support@partner-client.com",
            to: [{ name: "Team", email: connEmail }],
            cc: [],
            bcc: [],
            subject: "Q4 Client Onboarding & Access Checklist",
            snippet: "Hi team, please review the attached onboarding checklist and confirm VPN access for our new analysts.",
            bodyHtmlSanitized: sanitizeEmailHtml(
                `<p>Hello,</p><p>Please review the <strong>Q4 Client Onboarding Checklist</strong> and confirm VPN &amp; portal access for the two new analysts starting Monday.</p><p>Best regards,<br/>Enterprise Support Desk</p>`
            ),
            bodyText:
                "Hello, Please review the Q4 Client Onboarding Checklist and confirm VPN & portal access for the two new analysts starting Monday.",
            isRead: false,
            isStarred: true,
            isDraft: false,
            isArchived: false,
            labels: ["INBOX", "IMPORTANT"],
            headers: {},
            deliveryMetadata: { dummy: true, simulatedAt: new Date(now - 3600000).toISOString() },
            attachments: [],
            receivedAt: new Date(now - 3600000),
            sentAt: new Date(now - 3600000)
        },
        {
            externalMessageId: `dummy-msg-2-${connEmail}`,
            externalThreadId: `dummy-thread-2-${connEmail}`,
            internetMessageId: `<dummy-2@interlink.local>`,
            direction: "INBOUND",
            fromName: "Finance Compliance",
            fromEmail: "billing@vendor-services.com",
            to: [{ name: "Accounts", email: connEmail }],
            cc: [],
            bcc: [],
            subject: "Invoice #INV-2048 Clarification & Tax Certificate",
            snippet: "Could you share the updated tax residency certificate and PO reference for Invoice #INV-2048?",
            bodyHtmlSanitized: sanitizeEmailHtml(
                `<p>Hi Team,</p><p>Could you please share the updated tax residency certificate for <strong>Invoice #INV-2048</strong> so we can finalize reconciliation?</p><p>Thanks,<br/>Finance Compliance</p>`
            ),
            bodyText:
                "Hi Team, Could you please share the updated tax residency certificate for Invoice #INV-2048 so we can finalize reconciliation?",
            isRead: false,
            isStarred: false,
            isDraft: false,
            isArchived: false,
            labels: ["INBOX"],
            headers: {},
            deliveryMetadata: { dummy: true },
            attachments: [],
            receivedAt: new Date(now - 7200000),
            sentAt: new Date(now - 7200000)
        },
        {
            externalMessageId: `dummy-msg-3-${connEmail}`,
            externalThreadId: `dummy-thread-3-${connEmail}`,
            internetMessageId: `<dummy-3@interlink.local>`,
            direction: "INBOUND",
            fromName: "IT Operations",
            fromEmail: "itops@company-internal.local",
            to: [{ name: "All Staff", email: connEmail }],
            cc: [],
            bcc: [],
            subject: "Scheduled Maintenance Window Notice (Sunday 02:00 UTC)",
            snippet: "Routine security patching will take place this Sunday between 02:00 and 03:00 UTC.",
            bodyHtmlSanitized: sanitizeEmailHtml(
                `<p>Team,</p><p>Routine security patching will take place this Sunday between <strong>02:00 and 03:00 UTC</strong>. No action is required.</p>`
            ),
            bodyText:
                "Team, Routine security patching will take place this Sunday between 02:00 and 03:00 UTC. No action is required.",
            isRead: true,
            isStarred: false,
            isDraft: false,
            isArchived: false,
            labels: ["INBOX"],
            headers: {},
            deliveryMetadata: { dummy: true },
            attachments: [],
            receivedAt: new Date(now - 86400000),
            sentAt: new Date(now - 86400000)
        }
    ];
}

module.exports = {
    providerKey: "dummy",
    async refreshAccessToken(secrets) {
        return {
            secrets: {
                ...(secrets || {}),
                is_dummy: true,
                access_token: `dummy_access_${Date.now()}`
            },
            expiresAt: new Date(Date.now() + 3600 * 1000)
        };
    },
    async revokeTokens() {},
    async validateConnection({ connection, providerType }) {
        const key = providerType || connection?.provider_type || "generic_imap";
        return {
            valid: true,
            dummy: true,
            emailAddress: connection?.email_address || "demo@interlink.local",
            capabilities: PROVIDER_METADATA[key]?.defaultCapabilities || PROVIDER_METADATA.generic_imap.defaultCapabilities
        };
    },
    async listFolders() {
        return [
            { externalId: "INBOX", name: "Inbox", systemRole: "INBOX", unreadCount: 2, totalCount: 3 },
            { externalId: "SENT", name: "Sent", systemRole: "SENT", unreadCount: 0, totalCount: 0 },
            { externalId: "DRAFTS", name: "Drafts", systemRole: "DRAFTS", unreadCount: 0, totalCount: 0 },
            { externalId: "ARCHIVE", name: "Archive", systemRole: "ARCHIVE", unreadCount: 0, totalCount: 0 },
            { externalId: "TRASH", name: "Trash", systemRole: "TRASH", unreadCount: 0, totalCount: 0 }
        ];
    },
    async syncMessages({ connection, cursor }) {
        if (cursor === "dummy-synced-v1") {
            return { messages: [], nextCursor: "dummy-synced-v1" };
        }
        return {
            messages: buildSampleMessages(connection?.email_address),
            nextCursor: "dummy-synced-v1"
        };
    },
    async getMessage({ externalMessageId }) {
        const html = sanitizeEmailHtml(
            `<p>Simulated preview content for message <code>${externalMessageId}</code> (Dummy Mode).</p>`
        );
        return {
            externalMessageId,
            bodyHtmlSanitized: html,
            bodyText: buildPlainTextSnippet(html, 5000),
            attachments: []
        };
    },
    async getAttachment() {
        return Buffer.from("Simulated attachment content (Dummy Mode).", "utf8");
    },
    async sendMessage({ payload }) {
        return {
            externalMessageId: `dummy-sent-${Date.now()}`,
            externalThreadId: payload?.externalThreadId || `dummy-thread-${Date.now()}`,
            deliveryMetadata: {
                dummy: true,
                acceptedAt: new Date().toISOString(),
                status: "SIMULATED_DELIVERED"
            }
        };
    },
    async saveDraft() {
        return {
            externalDraftId: `dummy-draft-${Date.now()}`,
            externalMessageId: `dummy-draft-${Date.now()}`
        };
    },
    async updateMessageState() {
        return { updated: true, dummy: true };
    },
    async getAutoReply() {
        return { isEnabled: false };
    },
    async setAutoReply() {
        return { synced: true, mode: "PROVIDER_NATIVE", dummy: true };
    },
    async syncDirectory() {
        return [];
    }
};

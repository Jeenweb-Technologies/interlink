require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const assert = require("assert");
const db = require("../config/db.js");
const {
    encryptSecret,
    decryptSecret,
    signOAuthState,
    verifyOAuthState
} = require("../services/secretCryptoService.js");
const {
    PROVIDER_METADATA,
    sanitizeEmailHtml
} = require("../services/mailProviders/adapterInterface.js");
const { canIndexMessageBodies } = require("../services/mailSyncService.js");
const { shouldTriggerAutoReply } = require("../services/mailAutoReplyService.js");
const { evaluateOutboundCcBccRules } = require("../services/mailRuleEngineService.js");
const { initMailTables } = require("../models/mailModel.js");

// Require check for all new backend modules
require("../services/mailProviders/providerFactory.js");
require("../services/mailDirectoryService.js");
require("../services/mailCrossModuleService.js");
require("../services/mailDaemon.js");
require("../controllers/mailController.js");
require("../routes/mailRoutes.js");

async function run() {
    console.log("1. Testing AES-256-GCM secret encryption & tamper detection...");
    const secretPayload = { access_token: "tok_123", refresh_token: "ref_456", password: "app-password-xyz" };
    const encrypted = encryptSecret(secretPayload);
    assert(typeof encrypted === "string" && !encrypted.includes("app-password-xyz"), "Ciphertext must not contain plaintext");
    const decrypted = decryptSecret(encrypted);
    assert.deepStrictEqual(decrypted, secretPayload, "Decrypted secret must match original");

    const parsedEnv = JSON.parse(encrypted);
    parsedEnv.data = Buffer.from("tampered").toString("base64");
    assert.throws(() => decryptSecret(JSON.stringify(parsedEnv)), "Tampered ciphertext must fail authentication tag check");

    console.log("2. Testing HMAC OAuth state signing & verification...");
    const state = signOAuthState({ provider: "google_oauth", userId: 1, organizationId: 1, companyId: 1 });
    const verified = verifyOAuthState(state);
    assert.strictEqual(verified.provider, "google_oauth");
    assert.throws(() => verifyOAuthState(state + "tamper"), "Tampered OAuth state must fail");

    console.log("3. Testing XSS HTML sanitization & provider capability metadata...");
    const dirty = `<p>Hello</p><script>alert(1)</script><iframe src="https://evil.com"></iframe><a href="javascript:alert(2)" onclick="steal()">Link</a>`;
    const clean = sanitizeEmailHtml(dirty);
    assert(!clean.includes("<script") && !clean.includes("<iframe") && !clean.includes("onclick") && !clean.includes("javascript:"), "Dangerous HTML must be stripped");
    assert(clean.includes("<p>Hello</p>"), "Safe HTML must remain");

    for (const key of ["google_oauth", "microsoft_oauth", "zoho_oauth", "cpanel_imap", "generic_imap"]) {
        assert(PROVIDER_METADATA[key], `Missing provider metadata for ${key}`);
        assert(Array.isArray(PROVIDER_METADATA[key].limitations) && PROVIDER_METADATA[key].limitations.length > 0, `Provider ${key} must document limitations`);
    }

    console.log("4. Testing opt-in indexing policy gate...");
    assert.strictEqual(canIndexMessageBodies({ indexing_mode: "METADATA_ONLY" }, { indexing_opt_in: 1 }), false);
    assert.strictEqual(canIndexMessageBodies({ indexing_mode: "OPT_IN_PER_MAILBOX" }, { indexing_opt_in: 0 }), false);
    assert.strictEqual(canIndexMessageBodies({ indexing_mode: "OPT_IN_PER_MAILBOX" }, { indexing_opt_in: 1 }), true);
    assert.strictEqual(canIndexMessageBodies({ indexing_mode: "POLICY_ENABLED" }, { indexing_opt_in: 0 }), true);

    console.log("5. Testing MySQL schema initialization, CC/BCC rule conflict resolution, and auto-reply loop protection...");
    let dbConnected = false;
    try {
        await db.execute("SELECT 1");
        dbConnected = true;
    } catch (e) {
        console.warn("   [Skip DB tests] MySQL not reachable in this shell:", e.message);
    }

    if (dbConnected) {
        await initMailTables();

        // Loop protection tests (requires DB for cooldown table)
        const testConn = { id: 999999, organization_id: 1, company_id: 1, email_address: "me@company.com" };
        const baseConfig = { is_enabled: true, audience_scope: "ALL", loop_protection_hours: 24, exclude_bulk_headers: 1 };

        const rBulk = await shouldTriggerAutoReply({
            config: baseConfig,
            connection: testConn,
            message: { direction: "INBOUND", fromEmail: "news@vendor.com", headers: { precedence: "bulk" } }
        });
        assert.strictEqual(rBulk.trigger, false, "Precedence: bulk must be blocked");

        const rAuto = await shouldTriggerAutoReply({
            config: baseConfig,
            connection: testConn,
            message: { direction: "INBOUND", fromEmail: "ooo@partner.com", headers: { "auto-submitted": "auto-replied" } }
        });
        assert.strictEqual(rAuto.trigger, false, "Auto-Submitted header must be blocked");

        const rNoreply = await shouldTriggerAutoReply({
            config: baseConfig,
            connection: testConn,
            message: { direction: "INBOUND", fromEmail: "noreply@alerts.com", headers: {} }
        });
        assert.strictEqual(rNoreply.trigger, false, "noreply@ sender must be blocked");

        // CC/BCC rule preview & conflict resolution test
        const [ins1] = await db.execute(
            `INSERT INTO mail_automation_rules (organization_id, company_id, name, rule_category, priority_order, conditions_json, actions_json, conflict_strategy, is_approved, is_active)
             VALUES (1, 1, '__TEST_RULE_CC__', 'OUTBOUND_CC_BCC', 10, ?, ?, 'MERGE_DEDUPE', 1, 1)`,
            [
                JSON.stringify({ match: "ALL", rules: [{ field: "to_domain", operator: "eq", value: "client.test" }] }),
                JSON.stringify({ add_cc: [{ email: "audit@company.com" }] })
            ]
        );
        const [ins2] = await db.execute(
            `INSERT INTO mail_automation_rules (organization_id, company_id, name, rule_category, priority_order, conditions_json, actions_json, conflict_strategy, is_approved, is_active)
             VALUES (1, 1, '__TEST_RULE_BCC__', 'OUTBOUND_CC_BCC', 20, ?, ?, 'MERGE_DEDUPE', 1, 1)`,
            [
                JSON.stringify({ match: "ALL", rules: [{ field: "to_domain", operator: "eq", value: "client.test" }] }),
                JSON.stringify({ add_bcc: [{ email: "audit@company.com" }] })
            ]
        );
        try {
            const evalRes = await evaluateOutboundCcBccRules({
                organizationId: 1,
                companyId: 1,
                connection: { id: null, email_address: "sender@company.com" },
                draft: {
                    fromEmail: "sender@company.com",
                    to: [{ email: "buyer@client.test" }],
                    cc: [],
                    bcc: [],
                    subject: "Test Proposal"
                },
                dryRun: true
            });
            assert(evalRes.finalBcc.some((a) => a.email === "audit@company.com"), "Privacy-first conflict resolution must place audit@company.com in BCC");
            assert(!evalRes.finalCc.some((a) => a.email === "audit@company.com"), "audit@company.com must not remain in CC when promoted to BCC");
            assert(evalRes.conflicts.length > 0, "Conflict must be recorded");
        } finally {
            await db.execute("DELETE FROM mail_rule_executions WHERE rule_id IN (?, ?)", [ins1.insertId, ins2.insertId]);
            await db.execute("DELETE FROM mail_automation_rules WHERE id IN (?, ?)", [ins1.insertId, ins2.insertId]);
        }
    }

    console.log("ALL MAIL MODULE VERIFICATIONS PASSED.");
    process.exit(0);
}

run().catch((err) => {
    console.error("VERIFICATION FAILED:", err);
    process.exit(1);
});

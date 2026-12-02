const fs = require("fs");
const crypto = require("crypto");
const db = require("../config/db.js");

const computeFileSha256 = (filePath) => {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha256");
        const stream = fs.createReadStream(filePath);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.on("end", () => resolve(hash.digest("hex")));
        stream.on("error", (err) => reject(err));
    });
};

const findDuplicateReceiptsByHash = async (organizationId = 1, sha256Hash, excludeClaimId = null) => {
    if (!sha256Hash) return [];
    const params = [organizationId, sha256Hash];
    let excludeSql = "";
    if (excludeClaimId) {
        excludeSql = "AND (er.claim_id IS NULL OR er.claim_id <> ?)";
        params.push(excludeClaimId);
    }

    const [rows] = await db.execute(
        `SELECT er.id AS receipt_id, er.claim_id, er.claim_item_id, er.file_name, er.created_at AS uploaded_at,
                ec.claim_code, ec.title AS claim_title, ec.status AS claim_status, ec.total_base_amount, ec.base_currency,
                u.id AS uploader_id, u.name AS uploader_name
         FROM expense_receipts er
         LEFT JOIN expense_claims ec ON ec.id = er.claim_id
         LEFT JOIN users u ON u.id = er.uploaded_by
         WHERE er.organization_id = ?
           AND er.sha256_hash = ?
           AND (ec.id IS NULL OR (ec.deleted_at IS NULL AND ec.status NOT IN ('REJECTED', 'CANCELLED')))
           ${excludeSql}
         ORDER BY er.created_at DESC
         LIMIT 10`,
        params
    );
    return rows;
};

const detectDuplicatesForClaimItems = async ({
    organizationId = 1,
    userId,
    items = [],
    excludeClaimId = null
}) => {
    let hasDuplicateFlags = false;
    const enriched = [];

    for (const item of items) {
        let duplicateFlag = "NONE";
        const matches = [];

        // 1. Check exact file hash duplicates across attached receipts
        if (Array.isArray(item.receipt_ids) && item.receipt_ids.length > 0) {
            const placeholders = item.receipt_ids.map(() => "?").join(", ");
            const [receiptRows] = await db.execute(
                `SELECT id, sha256_hash, file_name FROM expense_receipts WHERE id IN (${placeholders})`,
                item.receipt_ids
            );
            for (const rec of receiptRows) {
                const hashMatches = await findDuplicateReceiptsByHash(organizationId, rec.sha256_hash, excludeClaimId);
                const otherMatches = hashMatches.filter((m) => Number(m.receipt_id) !== Number(rec.id));
                if (otherMatches.length > 0) {
                    duplicateFlag = "EXACT_FILE";
                    otherMatches.forEach((m) => {
                        matches.push({
                            type: "EXACT_FILE",
                            receipt_id: m.receipt_id,
                            claim_id: m.claim_id,
                            claim_code: m.claim_code,
                            claim_title: m.claim_title,
                            claim_status: m.claim_status,
                            uploader_name: m.uploader_name,
                            file_name: m.file_name
                        });
                    });
                }
            }
        }

        // 2. Check metadata heuristic duplicates (same user, date, amount, and category/merchant)
        if (duplicateFlag === "NONE") {
            const params = [organizationId, userId, item.expense_date, item.amount];
            let exclSql = "";
            if (excludeClaimId) {
                exclSql = "AND ec.id <> ?";
                params.push(excludeClaimId);
            }
            const [metaRows] = await db.execute(
                `SELECT eci.id AS item_id, eci.claim_id, eci.expense_date, eci.amount, eci.currency,
                        eci.category_id, eci.merchant_name, ec.claim_code, ec.title AS claim_title, ec.status AS claim_status
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 WHERE ec.organization_id = ?
                   AND ec.user_id = ?
                   AND ec.deleted_at IS NULL
                   AND ec.status NOT IN ('REJECTED', 'CANCELLED')
                   AND eci.expense_date = ?
                   AND ABS(eci.amount - ?) < 0.01
                   ${exclSql}
                 LIMIT 5`,
                params
            );

            const filteredMeta = metaRows.filter((m) => {
                if (Number(m.category_id) === Number(item.category_id)) return true;
                if (item.merchant_name && m.merchant_name) {
                    return m.merchant_name.trim().toLowerCase() === item.merchant_name.trim().toLowerCase();
                }
                return false;
            });

            if (filteredMeta.length > 0) {
                duplicateFlag = "POSSIBLE_METADATA";
                filteredMeta.forEach((m) => {
                    matches.push({
                        type: "POSSIBLE_METADATA",
                        claim_id: m.claim_id,
                        claim_code: m.claim_code,
                        claim_title: m.claim_title,
                        claim_status: m.claim_status,
                        expense_date: m.expense_date,
                        amount: Number(m.amount),
                        currency: m.currency,
                        merchant_name: m.merchant_name
                    });
                });
            }
        }

        if (duplicateFlag !== "NONE") {
            hasDuplicateFlags = true;
        }

        enriched.push({
            ...item,
            duplicate_flag: duplicateFlag,
            duplicate_details: matches.length > 0 ? matches : null
        });
    }

    return {
        has_duplicate_flags: hasDuplicateFlags,
        items: enriched
    };
};

module.exports = {
    computeFileSha256,
    findDuplicateReceiptsByHash,
    detectDuplicatesForClaimItems
};

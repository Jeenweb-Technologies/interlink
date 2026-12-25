const crypto = require("crypto");

let AdapterBase;
try {
    ({ Adapter: AdapterBase } = require("socket.io-adapter"));
} catch {
    ({ Adapter: AdapterBase } = require("socket.io/node_modules/socket.io-adapter"));
}

const WORKER_ID = crypto.randomUUID();
const POLL_INTERVAL_MS = 250;
const PRESENCE_TTL_SECONDS = 70;
const EVENT_RETENTION_SECONDS = 60;

let tablesPromise = null;

/**
 * Lazily ensures the MySQL tables used for cross-worker Socket.IO broadcasting
 * and shared user online presence exist.
 */
const ensureClusterTables = (db) => {
    if (!tablesPromise) {
        tablesPromise = (async () => {
            await db.execute(`
                CREATE TABLE IF NOT EXISTS socket_cluster_events (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    worker_id VARCHAR(64) NOT NULL,
                    nsp VARCHAR(64) NOT NULL DEFAULT '/',
                    packet_json LONGTEXT NOT NULL,
                    opts_json TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_created_at (created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await db.execute(`
                CREATE TABLE IF NOT EXISTS socket_user_presence (
                    socket_id VARCHAR(64) PRIMARY KEY,
                    worker_id VARCHAR(64) NOT NULL,
                    tenant_id INT NOT NULL DEFAULT 1,
                    user_id INT NOT NULL,
                    company_id INT NOT NULL DEFAULT 1,
                    last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_worker (worker_id),
                    INDEX idx_tenant_company_seen (tenant_id, company_id, last_seen_at),
                    INDEX idx_company_seen (company_id, last_seen_at),
                    INDEX idx_user_seen (user_id, last_seen_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            try {
                const [cols] = await db.execute(
                    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'socket_user_presence' AND COLUMN_NAME = 'tenant_id'`
                );
                if (cols.length === 0) {
                    await db.execute("ALTER TABLE socket_user_presence ADD COLUMN tenant_id INT NOT NULL DEFAULT 1 AFTER worker_id");
                }
            } catch (_) {}
        })().catch((err) => {
            tablesPromise = null;
            throw err;
        });
    }
    return tablesPromise;
};

/**
 * Builds a Socket.IO Adapter backed by MySQL so events emitted in any worker
 * process (via HTTP controllers or Socket handlers) reach clients connected to
 * any other Node.js worker process (e.g. LiteSpeed lsnode / Passenger).
 */
const createMySqlSocketAdapter = (db, workerId = WORKER_ID) => {
    class MySqlSocketAdapter extends AdapterBase {
        constructor(nsp) {
            super(nsp);
            this.lastEventId = 0;
            this.cursorReady = false;
            this.polling = false;
            this.pollTimer = null;
            this.cleanupTimer = null;
            this.closed = false;
        }

        async _syncCursorToLatest() {
            await ensureClusterTables(db);
            const [rows] = await db.execute(
                "SELECT COALESCE(MAX(id), 0) AS maxId FROM socket_cluster_events"
            );
            this.lastEventId = Number(rows[0]?.maxId || 0);
            this.cursorReady = true;
        }

        init() {
            this._syncCursorToLatest().catch(() => {});

            this.pollTimer = setInterval(() => {
                this._pollOnce();
            }, POLL_INTERVAL_MS);
            if (typeof this.pollTimer.unref === "function") {
                this.pollTimer.unref();
            }

            this.cleanupTimer = setInterval(() => {
                ensureClusterTables(db)
                    .then(() =>
                        db.execute(
                            `DELETE FROM socket_cluster_events
                             WHERE created_at < DATE_SUB(NOW(), INTERVAL ${EVENT_RETENTION_SECONDS} SECOND)`
                        )
                    )
                    .catch(() => {});
            }, 60000);
            if (typeof this.cleanupTimer.unref === "function") {
                this.cleanupTimer.unref();
            }
        }

        close() {
            this.closed = true;
            if (this.pollTimer) {
                clearInterval(this.pollTimer);
                this.pollTimer = null;
            }
            if (this.cleanupTimer) {
                clearInterval(this.cleanupTimer);
                this.cleanupTimer = null;
            }
        }

        addAll(id, rooms) {
            super.addAll(id, rooms);
            if (!this.cursorReady && this.nsp?.sockets?.size > 0) {
                this._syncCursorToLatest().catch(() => {});
            }
        }

        async _pollOnce() {
            if (this.closed || this.polling) return;
            // Skip polling when this worker has no connected clients
            if (!this.nsp?.sockets || this.nsp.sockets.size === 0) {
                this.cursorReady = false;
                return;
            }
            this.polling = true;
            try {
                if (!this.cursorReady) {
                    await this._syncCursorToLatest();
                    return;
                }
                const [rows] = await db.execute(
                    `SELECT id, packet_json, opts_json
                     FROM socket_cluster_events
                     WHERE id > ? AND nsp = ? AND worker_id <> ?
                     ORDER BY id ASC
                     LIMIT 100`,
                    [this.lastEventId, this.nsp.name, workerId]
                );
                for (const row of rows) {
                    this.lastEventId = Math.max(this.lastEventId, Number(row.id));
                    try {
                        const packet = JSON.parse(row.packet_json);
                        const rawOpts = JSON.parse(row.opts_json);
                        const opts = {
                            rooms: new Set(Array.isArray(rawOpts.rooms) ? rawOpts.rooms : []),
                            except: new Set(Array.isArray(rawOpts.except) ? rawOpts.except : []),
                            flags: rawOpts.flags || {}
                        };
                        super.broadcast(packet, opts);
                    } catch (_) {
                        // Skip malformed row without stalling cursor
                    }
                }
            } catch (_) {
                // Ignore transient DB errors while polling
            } finally {
                this.polling = false;
            }
        }

        broadcast(packet, opts) {
            super.broadcast(packet, opts);

            if (opts?.flags?.local) return;

            let packetJson;
            let optsJson;
            try {
                packetJson = JSON.stringify({
                    type: packet.type,
                    data: packet.data,
                    id: packet.id,
                    nsp: this.nsp.name
                });
                optsJson = JSON.stringify({
                    rooms: opts?.rooms ? Array.from(opts.rooms) : [],
                    except: opts?.except ? Array.from(opts.except) : [],
                    flags: opts?.flags || {}
                });
            } catch (_) {
                return;
            }

            ensureClusterTables(db)
                .then(() =>
                    db.execute(
                        `INSERT INTO socket_cluster_events (worker_id, nsp, packet_json, opts_json)
                         VALUES (?, ?, ?, ?)`,
                        [workerId, this.nsp.name, packetJson, optsJson]
                    )
                )
                .catch(() => {});
        }
    }

    return MySqlSocketAdapter;
};

/**
 * Registers a user's socket in shared MySQL presence and returns whether the
 * user just transitioned from offline -> online across all workers.
 */
const registerSharedUserPresence = async (db, socketId, userId, companyId, tenantId = 1) => {
    await ensureClusterTables(db);
    const tid = Number(tenantId || 1);
    const uid = Number(userId);
    const cid = Number(companyId || 1);
    const [existingRows] = await db.execute(
        `SELECT 1 FROM socket_user_presence
         WHERE tenant_id = ? AND user_id = ? AND last_seen_at >= DATE_SUB(NOW(), INTERVAL ${PRESENCE_TTL_SECONDS} SECOND)
         LIMIT 1`,
        [tid, uid]
    );
    const wasOffline = existingRows.length === 0;
    await db.execute(
        `INSERT INTO socket_user_presence (socket_id, worker_id, tenant_id, user_id, company_id, last_seen_at)
         VALUES (?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
            worker_id = VALUES(worker_id),
            tenant_id = VALUES(tenant_id),
            user_id = VALUES(user_id),
            company_id = VALUES(company_id),
            last_seen_at = NOW()`,
        [socketId, WORKER_ID, tid, uid, cid]
    );
    return wasOffline;
};

/**
 * Removes a socket from shared MySQL presence and returns whether the user now
 * has zero remaining active sockets across all workers.
 */
const unregisterSharedUserPresence = async (db, socketId, userId, tenantId = 1) => {
    await ensureClusterTables(db);
    await db.execute("DELETE FROM socket_user_presence WHERE socket_id = ?", [socketId]);
    const tid = Number(tenantId || 1);
    const uid = Number(userId);
    const [remainingRows] = await db.execute(
        `SELECT 1 FROM socket_user_presence
         WHERE tenant_id = ? AND user_id = ? AND last_seen_at >= DATE_SUB(NOW(), INTERVAL ${PRESENCE_TTL_SECONDS} SECOND)
         LIMIT 1`,
        [tid, uid]
    );
    return remainingRows.length === 0;
};

/**
 * Queries distinct online user IDs across all worker processes.
 */
const fetchSharedOnlineUserIds = async (db, companyId = null, tenantId = 1) => {
    await ensureClusterTables(db);
    const tid = Number(tenantId || 1);
    if (companyId === null || companyId === undefined) {
        const [rows] = await db.execute(
            `SELECT DISTINCT user_id FROM socket_user_presence
             WHERE tenant_id = ? AND last_seen_at >= DATE_SUB(NOW(), INTERVAL ${PRESENCE_TTL_SECONDS} SECOND)`,
            [tid]
        );
        return rows.map((r) => Number(r.user_id));
    }
    const [rows] = await db.execute(
        `SELECT DISTINCT user_id FROM socket_user_presence
         WHERE tenant_id = ? AND company_id = ? AND last_seen_at >= DATE_SUB(NOW(), INTERVAL ${PRESENCE_TTL_SECONDS} SECOND)`,
        [tid, Number(companyId)]
    );
    return rows.map((r) => Number(r.user_id));
};

/**
 * Keeps this worker's active sockets fresh in `socket_user_presence` and prunes
 * stale entries left behind by crashed/restarted worker processes.
 */
const startPresenceHeartbeat = (db, getLocalSocketCount) => {
    const timer = setInterval(() => {
        ensureClusterTables(db)
            .then(async () => {
                if (getLocalSocketCount() > 0) {
                    await db.execute(
                        "UPDATE socket_user_presence SET last_seen_at = NOW() WHERE worker_id = ?",
                        [WORKER_ID]
                    );
                }
                await db.execute(
                    `DELETE FROM socket_user_presence
                     WHERE last_seen_at < DATE_SUB(NOW(), INTERVAL ${PRESENCE_TTL_SECONDS} SECOND)`
                );
            })
            .catch(() => {});
    }, 25000);
    if (typeof timer.unref === "function") {
        timer.unref();
    }
    return timer;
};

module.exports = {
    WORKER_ID,
    ensureClusterTables,
    createMySqlSocketAdapter,
    registerSharedUserPresence,
    unregisterSharedUserPresence,
    fetchSharedOnlineUserIds,
    startPresenceHeartbeat
};

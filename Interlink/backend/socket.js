const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const db = require("./config/db.js");
const {
    sendMessage,
    markConversationRead,
    toggleMessageReaction,
    getChatSettings
} = require("./models/chatModel.js");
const { getMeetingByRoomCode, getMeetingParticipants, getWhiteboardByMeeting, updateMeeting } = require("./models/meetingModel.js");
const { isModuleEnabledForOrg } = require("./services/moduleService.js");
const { resolveSafeEndDate } = require("./services/meetingLifecycleService.js");
const {
    createMySqlSocketAdapter,
    registerSharedUserPresence,
    unregisterSharedUserPresence,
    fetchSharedOnlineUserIds,
    startPresenceHeartbeat
} = require("./services/mysqlSocketAdapter.js");

const isSocketModuleAllowed = async (socket, moduleKey, roomCode = null) => {
    try {
        if (socket.user) {
            const role = String(socket.user.role || "").toLowerCase();
            if (role === "super_admin" || role === "super admin" || role === "developer") {
                return true;
            }
            const orgId = socket.user.organization_id || 1;
            const ok = await isModuleEnabledForOrg(orgId, moduleKey);
            if (!ok) return false;
        }
        if (moduleKey === "meetings" && roomCode) {
            const meeting = await getMeetingByRoomCode(roomCode);
            if (meeting && meeting.organization_id) {
                return await isModuleEnabledForOrg(meeting.organization_id, "meetings");
            }
        }
        return true;
    } catch {
        return true;
    }
};

let io = null;
const onlineUserSockets = new Map(); // userId -> Set<socketId>
const onlineUserCompanyMap = new Map(); // userId -> companyId

const getLocalOnlineUserIds = (companyId = null) => {
    if (companyId === null || companyId === undefined) {
        return Array.from(onlineUserSockets.keys());
    }
    const targetCompanyId = Number(companyId);
    return Array.from(onlineUserSockets.keys()).filter(
        (uid) => Number(onlineUserCompanyMap.get(uid) || 1) === targetCompanyId
    );
};

const getOnlineUserIds = async (companyId = null) => {
    try {
        return await fetchSharedOnlineUserIds(db, companyId);
    } catch {
        return getLocalOnlineUserIds(companyId);
    }
};
const roomWhiteboards = new Map();

/**
 * Emit a chat Socket.IO event to both the active conversation room and every
 * active participant's personal `user_<id>` room so users viewing other chats
 * or other modules still receive real-time messages and unread updates.
 */
const emitToConversationParticipants = async (conversationId, eventName, payload) => {
    if (!io || !conversationId) return;
    const rooms = new Set([`conv_${conversationId}`]);
    try {
        const [rows] = await db.execute(
            "SELECT user_id FROM chat_participants WHERE conversation_id = ? AND status = 'ACTIVE'",
            [conversationId]
        );
        for (const row of rows) {
            if (row.user_id) {
                rooms.add(`user_${row.user_id}`);
            }
        }
    } catch (err) {
        console.warn(`[Socket.IO] Failed resolving participants for conv_${conversationId}:`, err.message);
    }
    io.to(Array.from(rooms)).emit(eventName, payload);
};

const clearRoomWhiteboard = (roomCode) => {
    if (roomCode) {
        roomWhiteboards.delete(roomCode);
    }
};

const checkAndAutoEndMeeting = (roomCode) => {
    if (!roomCode) return;
    setTimeout(async () => {
        try {
            const roomKey = `meeting_${roomCode}`;
            const room = io?.sockets.adapter.rooms.get(roomKey);
            const remainingCount = room ? room.size : 0;
            if (remainingCount === 0) {
                const meeting = await getMeetingByRoomCode(roomCode);
                if (meeting && meeting.status === "live") {
                    const participants = await getMeetingParticipants(meeting.id);
                    await updateMeeting(meeting.id, { status: "ended", scheduled_end: resolveSafeEndDate(meeting) });
                    clearRoomWhiteboard(roomCode);
                    if (io) {
                        io.to(`meeting_${roomCode}`).emit("meeting_ended", {
                            meetingId: meeting.id,
                            roomCode
                        });
                        participants.forEach((p) => {
                            if (p.user_id) {
                                io.to(`user_${p.user_id}`).emit("meeting_invite_cancelled", {
                                    meetingId: meeting.id,
                                    roomCode
                                });
                            }
                        });
                    }
                }
            }
        } catch (err) {
            console.warn("Auto-ending empty meeting room error:", err.message);
        }
    }, 5000);
};

const initSocket = (server, app) => {
    io = new Server(server, {
        path: "/socket.io",
        adapter: createMySqlSocketAdapter(db),
        cors: {
            origin: (origin, callback) => callback(null, true),
            credentials: true,
            methods: ["GET", "POST"]
        },
        transports: ["polling", "websocket"],
        allowEIO3: true,
        pingTimeout: 60000,
        pingInterval: 25000
    });
    startPresenceHeartbeat(db, () => onlineUserSockets.size);

    // Normalize /api/socket.io -> /socket.io AFTER `new Server(server)` so these listeners
    // sit ahead of Engine.IO's own `request` and `upgrade` listeners on `server`.
    if (server) {
        server.prependListener("request", (req, res) => {
            if (req.url && req.url.startsWith("/api/socket.io")) {
                req.url = req.url.replace(/^\/api\/socket\.io/, "/socket.io");
            }
        });

        server.prependListener("upgrade", (req, socket, head) => {
            if (req.url && req.url.startsWith("/api/socket.io")) {
                req.url = req.url.replace(/^\/api\/socket\.io/, "/socket.io");
            }
        });
    }

    // Fallback Express mount in case a reverse proxy / lsnode invokes `app` directly
    if (app) {
        app.use(["/api/socket.io", "/socket.io"], (req, res) => {
            if (res.headersSent || res.writableEnded) return;
            req.url = (req.originalUrl || req.url).replace(/^.*\/socket\.io/, "/socket.io");
            io.engine.handleRequest(req, res);
        });
    }

    // Authentication middleware
    io.use(async (socket, next) => {
        const rawAuth = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace("Bearer ", "");
        const token = rawAuth && rawAuth !== "null" && rawAuth !== "undefined" ? String(rawAuth).trim() : "";
        if (!token) {
            // Unauthenticated connections remain strictly restricted to public meeting rooms only
            socket.user = null;
            return next();
        }
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const [rows] = await db.execute(
                "SELECT id, name, username, role, organization_id, company_id, active FROM users WHERE id = ?",
                [decoded.id]
            );
            if (rows.length === 0 || !rows[0].active) {
                return next(new Error("Unauthorized: Account is deactivated or missing"));
            }
            const dbUser = rows[0];
            let resolvedCompanyId = dbUser.company_id || 1;
            const requestedCompId =
                socket.handshake.auth?.companyId ||
                socket.handshake.headers?.["x-company-id"] ||
                socket.handshake.headers?.["company-id"];
            if (requestedCompId) {
                const parsedCompId = parseInt(requestedCompId, 10);
                if (!isNaN(parsedCompId) && parsedCompId > 0 && parsedCompId !== resolvedCompanyId) {
                    const roleLower = String(dbUser.role || decoded.role || "").toLowerCase();
                    if (roleLower === "super admin" || roleLower === "super_admin" || roleLower === "developer") {
                        resolvedCompanyId = parsedCompId;
                    } else if (roleLower === "admin") {
                        const [compRows] = await db.execute(
                            "SELECT id FROM companies WHERE id = ? AND organization_id = ? LIMIT 1",
                            [parsedCompId, dbUser.organization_id || 1]
                        );
                        if (compRows.length > 0) {
                            resolvedCompanyId = parsedCompId;
                        }
                    }
                }
            }

            socket.user = {
                ...decoded,
                id: dbUser.id,
                name: dbUser.name,
                username: dbUser.username,
                role: dbUser.role || decoded.role,
                organization_id: dbUser.organization_id || 1,
                company_id: resolvedCompanyId
            };
            next();
        } catch (err) {
            console.warn("[Socket.IO] Token verification failed:", err.message);
            return next(new Error("Unauthorized: Invalid or expired token"));
        }
    });

    io.on("connection", async (socket) => {
        const userId = socket.user?.id;
        if (userId) {
            const companyId = Number(socket.user.company_id || 1);
            socket.join(`user_${userId}`);
            socket.join(`company_${companyId}`);
            const key = Number(userId);
            if (!onlineUserSockets.has(key)) {
                onlineUserSockets.set(key, new Set());
            }
            const set = onlineUserSockets.get(key);
            const wasLocallyOffline = set.size === 0;
            set.add(socket.id);
            onlineUserCompanyMap.set(key, companyId);

            try {
                let wasOffline = wasLocallyOffline;
                try {
                    wasOffline = await registerSharedUserPresence(db, socket.id, key, companyId);
                } catch (_) {}

                const chatSettings = await getChatSettings(companyId);
                if (wasOffline) {
                    db.execute("UPDATE users SET last_active_at = NOW() WHERE id = ?", [key]).catch(() => {});
                    if (chatSettings.presence_enabled) {
                        io.to(`company_${companyId}`).emit("presence_update", {
                            userId: key,
                            online: true,
                            lastActiveAt: new Date().toISOString()
                        });
                    }
                }
                const onlineIds = chatSettings.presence_enabled ? await getOnlineUserIds(companyId) : [];
                socket.emit("online_users_list", {
                    userIds: onlineIds
                });
            } catch (_) {
                socket.emit("online_users_list", { userIds: [] });
            }
        }

        socket.on("get_online_users", async (callback) => {
            if (!socket.user?.id) {
                if (typeof callback === "function") callback({ userIds: [], error: "Unauthorized" });
                return;
            }
            const companyId = Number(socket.user.company_id || 1);
            try {
                const chatSettings = await getChatSettings(companyId);
                const list = chatSettings.presence_enabled ? await getOnlineUserIds(companyId) : [];
                if (typeof callback === "function") {
                    callback({ userIds: list });
                } else {
                    socket.emit("online_users_list", { userIds: list });
                }
            } catch (_) {
                if (typeof callback === "function") callback({ userIds: [] });
            }
        });

        // Join conversation room (authenticated active participants only)
        socket.on("join_conversation", async (conversationId, callback) => {
            try {
                if (!socket.user?.id || !conversationId) {
                    if (typeof callback === "function") callback({ success: false, error: "Unauthorized" });
                    return;
                }
                if (!(await isSocketModuleAllowed(socket, "chat"))) {
                    if (typeof callback === "function") callback({ success: false, error: "Module not enabled" });
                    return;
                }
                const [partRows] = await db.execute(
                    `SELECT cp.status
                     FROM chat_participants cp
                     JOIN chat_conversations c ON c.id = cp.conversation_id
                     WHERE cp.conversation_id = ? AND cp.user_id = ? AND cp.status = 'ACTIVE'`,
                    [conversationId, socket.user.id]
                );
                if (partRows.length === 0) {
                    if (typeof callback === "function") callback({ success: false, error: "Forbidden: Not a participant" });
                    return;
                }
                socket.join(`conv_${conversationId}`);
                if (typeof callback === "function") callback({ success: true });
            } catch (err) {
                if (typeof callback === "function") callback({ success: false, error: err.message });
            }
        });

        // Join / leave ticket detail room (authenticated users only)
        socket.on("join_ticket", async (ticketId) => {
            if (socket.user?.id && ticketId && await isSocketModuleAllowed(socket, "tickets")) {
                socket.join(`ticket_${ticketId}`);
            }
        });

        socket.on("leave_ticket", (ticketId) => {
            if (ticketId) {
                socket.leave(`ticket_${ticketId}`);
            }
        });

        // Leave conversation room
        socket.on("leave_conversation", (conversationId) => {
            if (conversationId) {
                socket.leave(`conv_${conversationId}`);
            }
        });

        // Send message event (strictly uses verified JWT socket.user.id)
        socket.on("send_message", async (data, callback) => {
            try {
                const senderId = socket.user?.id;
                if (!senderId) {
                    throw new Error("Unauthorized: Authentication required to send messages");
                }
                if (!(await isSocketModuleAllowed(socket, "chat"))) {
                    throw new Error("Chat module is not enabled for your organization");
                }
                const [activeRows] = await db.execute("SELECT active FROM users WHERE id = ?", [senderId]);
                if (!activeRows.length || !activeRows[0].active) {
                    throw new Error("Account is deactivated");
                }

                const companyId = Number(socket.user.company_id || 1);
                const newMsg = await sendMessage({
                    conversationId: data.conversationId,
                    companyId,
                    senderId,
                    messageText: data.messageText,
                    messageType: data.messageType || 'TEXT',
                    fileUrl: data.fileUrl,
                    fileName: data.fileName,
                    fileSize: data.fileSize,
                    fileMime: data.fileMime,
                    parentMessageId: data.parentMessageId,
                    isAnnouncement: data.isAnnouncement,
                    announcementTitle: data.announcementTitle,
                    announcementPriority: data.announcementPriority,
                    publishAt: data.publishAt,
                    announcementExpiry: data.announcementExpiry,
                    mentions: data.mentions,
                    metadata: data.metadata
                });

                const isScheduledFuture = data.publishAt && new Date(data.publishAt).getTime() > Date.now();
                if (!isScheduledFuture) {
                    await emitToConversationParticipants(data.conversationId, "new_message", newMsg);
                }

                if (typeof callback === "function") {
                    callback({ success: true, message: newMsg });
                }
            } catch (err) {
                console.error("[Socket.IO] send_message error:", err.message);
                if (typeof callback === "function") {
                    callback({ success: false, error: err.message });
                }
            }
        });

        // Typing indicator (authenticated room members + respects typing_indicators_enabled)
        socket.on("typing", async ({ conversationId, userName }) => {
            if (!socket.user?.id || !conversationId) return;
            if (!socket.rooms.has(`conv_${conversationId}`)) return;
            try {
                const chatSettings = await getChatSettings(socket.user.company_id || 1);
                if (!chatSettings.typing_indicators_enabled) return;
            } catch (_) {}
            socket.to(`conv_${conversationId}`).emit("user_typing", {
                conversationId,
                userId: socket.user.id,
                userName: userName || socket.user.name || "Someone"
            });
        });

        socket.on("stop_typing", ({ conversationId }) => {
            if (!socket.user?.id || !conversationId) return;
            if (!socket.rooms.has(`conv_${conversationId}`)) return;
            socket.to(`conv_${conversationId}`).emit("user_stop_typing", {
                conversationId,
                userId: socket.user.id
            });
        });

        // Toggle reaction
        socket.on("toggle_reaction", async ({ messageId, emoji, conversationId }, callback) => {
            try {
                const userId = socket.user?.id;
                if (!userId) throw new Error("Unauthorized");
                const res = await toggleMessageReaction(messageId, userId, emoji, socket.user.company_id || 1);
                await emitToConversationParticipants(res.conversationId || conversationId, "reaction_updated", res);
                if (typeof callback === "function") callback({ success: true, data: res });
            } catch (err) {
                if (typeof callback === "function") callback({ success: false, error: err.message });
            }
        });

        // Mark as read
        socket.on("mark_read", async ({ conversationId }, callback) => {
            try {
                const userId = socket.user?.id;
                if (!userId) {
                    if (typeof callback === "function") callback({ success: false, error: "Unauthorized" });
                    return;
                }
                const res = await markConversationRead(conversationId, userId);
                await emitToConversationParticipants(conversationId, "conversation_read", res);
                if (typeof callback === "function") callback({ success: true });
            } catch (err) {
                if (typeof callback === "function") callback({ success: false, error: err.message });
            }
        });

        // ─── Meeting & Whiteboard Realtime Signaling ───────────
        socket.on("join_lobby", async ({ roomCode }) => {
            if (roomCode && await isSocketModuleAllowed(socket, "meetings", roomCode)) {
                socket.join(`lobby_${roomCode}`);
            }
        });

        socket.on("join_meeting_room", async ({ roomCode, participant, mediaState }) => {
            if (roomCode) {
                if (!(await isSocketModuleAllowed(socket, "meetings", roomCode))) {
                    socket.emit("meeting_error", { message: "Video meetings are not enabled for this organization." });
                    return;
                }
                const roomKey = `meeting_${roomCode}`;
                socket.leave(`lobby_${roomCode}`);

                socket.meetingRoomKey = roomKey;
                socket.meetingMediaState = mediaState || { micMuted: false, camOff: false, isScreenSharing: false };
                socket.meetingParticipant = {
                    ...(participant || {}),
                    socketId: socket.id,
                    id: participant?.id || (socket.user?.id ? `user_${socket.user.id}` : socket.id),
                    user_id: socket.user?.id || (typeof participant?.id === "string" && participant.id.startsWith("user_") ? Number(participant.id.replace("user_", "")) : undefined),
                    name: participant?.name || socket.user?.name || "Participant",
                    mediaState: socket.meetingMediaState
                };

                // Find existing peers already in this meeting room (excluding self and deduplicating by peer identity)
                const existingPeers = [];
                const seenPeerKeys = new Set();
                const room = io.sockets.adapter.rooms.get(roomKey);
                if (room) {
                    for (const sId of room) {
                        if (sId !== socket.id) {
                            const peerSocket = io.sockets.sockets.get(sId);
                            const peerPart = peerSocket?.meetingParticipant || { socketId: sId, name: "Participant" };
                            const peerKey = peerPart.id || sId;
                            if (!seenPeerKeys.has(peerKey)) {
                                seenPeerKeys.add(peerKey);
                                existingPeers.push({
                                    socketId: sId,
                                    participant: {
                                        ...peerPart,
                                        mediaState: peerSocket?.meetingMediaState || peerPart.mediaState || {}
                                    }
                                });
                            }
                        }
                    }
                }

                socket.join(roomKey);

                // Send list of existing peers to the newly joined participant
                socket.emit("existing_meeting_peers", { peers: existingPeers });

                // Notify all existing participants in the room
                socket.to(roomKey).emit("peer_joined", {
                    participant: socket.meetingParticipant,
                    socketId: socket.id
                });
            }
        });

        socket.on("participant_media_state", ({ roomCode, micMuted, camOff, isScreenSharing, screenStreamId, screenTrackId, cameraStreamId, cameraTrackId }) => {
            if (roomCode) {
                socket.meetingMediaState = {
                    micMuted: Boolean(micMuted),
                    camOff: Boolean(camOff),
                    isScreenSharing: Boolean(isScreenSharing),
                    screenStreamId: screenStreamId || null,
                    screenTrackId: screenTrackId || null,
                    cameraStreamId: cameraStreamId || null,
                    cameraTrackId: cameraTrackId || null
                };
                if (socket.meetingParticipant) {
                    socket.meetingParticipant.mediaState = socket.meetingMediaState;
                }
                socket.to(`meeting_${roomCode}`).emit("participant_media_state", {
                    socketId: socket.id,
                    participantId: socket.meetingParticipant?.id || socket.id,
                    ...socket.meetingMediaState
                });
            }
        });

        socket.on("webrtc_signal", ({ to, signal }) => {
            if (to) {
                io.to(to).emit("webrtc_signal", {
                    from: socket.id,
                    fromParticipant: socket.meetingParticipant,
                    signal
                });
            }
        });

        socket.on("leave_meeting_room", ({ roomCode, participantId }) => {
            if (roomCode) {
                const roomKey = `meeting_${roomCode}`;
                socket.leave(roomKey);
                socket.to(roomKey).emit("peer_left", {
                    participantId: participantId || socket.meetingParticipant?.id || socket.id,
                    socketId: socket.id
                });
                socket.meetingRoomKey = null;
                socket.meetingParticipant = null;
                socket.meetingMediaState = null;
                checkAndAutoEndMeeting(roomCode);
            }
        });

        socket.on("whiteboard_request_sync", async ({ roomCode }) => {
            if (!roomCode) return;
            if (roomWhiteboards.has(roomCode)) {
                socket.emit("whiteboard_sync", { elements: roomWhiteboards.get(roomCode) });
                return;
            }
            try {
                const meeting = await getMeetingByRoomCode(roomCode);
                if (meeting) {
                    const wb = await getWhiteboardByMeeting(meeting.id);
                    if (wb && wb.canvas_data) {
                        const parsed = typeof wb.canvas_data === "string" ? JSON.parse(wb.canvas_data) : wb.canvas_data;
                        if (Array.isArray(parsed)) {
                            roomWhiteboards.set(roomCode, parsed);
                            socket.emit("whiteboard_sync", { elements: parsed });
                        }
                    }
                }
            } catch (err) {
                console.warn("[Socket.IO] whiteboard_request_sync error:", err.message);
            }
        });

        socket.on("whiteboard_draw", ({ roomCode, action, element, elements }) => {
            if (roomCode) {
                if (action === "add" && element) {
                    const current = roomWhiteboards.get(roomCode) || [];
                    if (!current.some((el) => el.id === element.id)) {
                        roomWhiteboards.set(roomCode, [...current, element]);
                    }
                } else if (action === "update_all" && Array.isArray(elements)) {
                    roomWhiteboards.set(roomCode, elements);
                } else if (action === "clear") {
                    roomWhiteboards.set(roomCode, []);
                }

                socket.to(`meeting_${roomCode}`).emit("whiteboard_draw", {
                    action,
                    element,
                    elements,
                    senderId: socket.user?.id || socket.id,
                    senderSocketId: socket.id,
                    senderName: socket.meetingParticipant?.name || socket.user?.name || "Participant"
                });
            }
        });

        socket.on("whiteboard_cursor", ({ roomCode, cursor }) => {
            if (roomCode) {
                socket.to(`meeting_${roomCode}`).emit("whiteboard_cursor", {
                    ...cursor,
                    senderId: socket.user?.id || socket.id,
                    senderSocketId: socket.id,
                    senderName: cursor.senderName || socket.user?.name || "Collaborator"
                });
            }
        });

        socket.on("meeting_chat_message", ({ roomCode, message }) => {
            if (roomCode) {
                io.to(`meeting_${roomCode}`).emit("meeting_chat_message", {
                    ...message,
                    senderId: socket.user?.id || socket.id,
                    senderName: message.senderName || socket.user?.name || "Participant",
                    timestamp: new Date()
                });
            }
        });

        socket.on("meeting_raise_hand", ({ roomCode, participantId, participantName, raised }) => {
            if (roomCode) {
                io.to(`meeting_${roomCode}`).emit("meeting_raise_hand", {
                    participantId: participantId || socket.user?.id || socket.id,
                    participantName: participantName || socket.user?.name || "Participant",
                    raised
                });
            }
        });

        socket.on("host_control_action", ({ roomCode, action, targetParticipantId, payload }) => {
            if (roomCode) {
                io.to(`meeting_${roomCode}`).emit("host_control_action", {
                    action,
                    targetParticipantId,
                    payload,
                    senderId: socket.user?.id || socket.id
                });
            }
        });

        socket.on("disconnecting", () => {
            if (socket.meetingRoomKey) {
                const roomKey = socket.meetingRoomKey;
                const roomCode = roomKey.replace(/^meeting_/, "");
                socket.to(roomKey).emit("peer_left", {
                    participantId: socket.meetingParticipant?.id || socket.id,
                    socketId: socket.id
                });
                checkAndAutoEndMeeting(roomCode);
            }
        });

        socket.on("disconnect", async () => {
            const userId = socket.user?.id;
            if (userId) {
                const key = Number(userId);
                const companyId = Number(onlineUserCompanyMap.get(key) || socket.user?.company_id || 1);
                const set = onlineUserSockets.get(key);
                let isLocallyOffline = true;
                if (set) {
                    set.delete(socket.id);
                    if (set.size === 0) {
                        onlineUserSockets.delete(key);
                        onlineUserCompanyMap.delete(key);
                    } else {
                        isLocallyOffline = false;
                    }
                }
                let isGloballyOffline = isLocallyOffline;
                try {
                    isGloballyOffline = await unregisterSharedUserPresence(db, socket.id, key);
                } catch (_) {}

                if (isGloballyOffline) {
                    db.execute("UPDATE users SET last_active_at = NOW() WHERE id = ?", [key]).catch(() => {});
                    try {
                        const chatSettings = await getChatSettings(companyId);
                        if (chatSettings.presence_enabled) {
                            io.to(`company_${companyId}`).emit("presence_update", {
                                userId: key,
                                online: false,
                                lastActiveAt: new Date().toISOString()
                            });
                        }
                    } catch (_) {}
                }
            }
        });
    });

    console.log("Socket.IO initialized.");
    return io;
};

const getIO = () => io;

module.exports = {
    initSocket,
    getIO,
    getOnlineUserIds,
    clearRoomWhiteboard,
    emitToConversationParticipants
};

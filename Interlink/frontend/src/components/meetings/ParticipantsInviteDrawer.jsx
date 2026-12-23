import React, { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import { inviteMeetingParticipants } from "../../api/meetingApi";
import { getTaskMetadata } from "../../api/taskApi";

export default function ParticipantsInviteDrawer({
    isOpen,
    onClose,
    roomCode,
    meeting,
    currentUser,
    isHost = false,
    activeParticipants = [],
    dbParticipants = [],
    peerMediaStates = {},
    raisedHands = new Set(),
    localMicMuted = false,
    localCamOff = false,
    onParticipantsUpdated
}) {
    const [directoryUsers, setDirectoryUsers] = useState([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [inviting, setInviting] = useState(false);

    const isAuthenticated = Boolean(currentUser && currentUser.id);

    useEffect(() => {
        if (!isOpen || !isAuthenticated) return;

        let active = true;
        setLoadingUsers(true);
        getTaskMetadata()
            .then((res) => {
                if (active && res.data?.success && res.data.data) {
                    setDirectoryUsers(res.data.data.users || []);
                }
            })
            .catch(() => {})
            .finally(() => {
                if (active) setLoadingUsers(false);
            });

        return () => {
            active = false;
        };
    }, [isOpen, isAuthenticated]);

    const activeUserIdSet = useMemo(() => {
        const set = new Set();
        if (currentUser?.id) set.add(Number(currentUser.id));
        activeParticipants.forEach((p) => {
            if (p.user_id) set.add(Number(p.user_id));
            else if (typeof p.id === "string" && p.id.startsWith("user_")) {
                set.add(Number(p.id.replace("user_", "")));
            }
        });
        return set;
    }, [activeParticipants, currentUser?.id]);

    const invitedPendingList = useMemo(() => {
        return (dbParticipants || []).filter((p) => {
            if (p.user_id && activeUserIdSet.has(Number(p.user_id))) return false;
            return p.status === "invited" || p.invite_status === "invited" || p.invite_status === "declined";
        });
    }, [dbParticipants, activeUserIdSet]);

    const filteredDirectory = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return directoryUsers.filter((u) => {
            if (activeUserIdSet.has(Number(u.id))) return false;
            if (!q) return true;
            return (
                (u.name || "").toLowerCase().includes(q) ||
                (u.email || "").toLowerCase().includes(q) ||
                (u.department_name || "").toLowerCase().includes(q)
            );
        });
    }, [directoryUsers, activeUserIdSet, searchQuery]);

    if (!isOpen) return null;

    const handleToggleSelect = (uid) => {
        setSelectedUserIds((prev) =>
            prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
        );
    };

    const handleSendInvites = async (idsToInvite = selectedUserIds) => {
        if (!idsToInvite || idsToInvite.length === 0) return;
        setInviting(true);
        try {
            const res = await inviteMeetingParticipants(roomCode, {
                user_ids: idsToInvite
            });
            if (res.data?.success) {
                toast.success(
                    idsToInvite.length === 1
                        ? "Ring notification sent to participant!"
                        : `Invited ${idsToInvite.length} participants!`
                );
                if (res.data.participants && onParticipantsUpdated) {
                    onParticipantsUpdated(res.data.participants);
                }
                setSelectedUserIds((prev) => prev.filter((id) => !idsToInvite.includes(id)));
            } else {
                toast.error(res.data?.message || "Failed to send invite");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to send invitation");
        } finally {
            setInviting(false);
        }
    };

    const handleCopyLink = () => {
        const url = `${window.location.origin}/meetings/join/${roomCode}`;
        navigator.clipboard.writeText(url);
        toast.success("Meeting link copied to clipboard!");
    };

    return (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 md:static md:inset-auto md:z-auto md:h-full md:w-80 lg:w-96 shrink-0 bg-slate-900 border-l border-white/10 shadow-2xl flex flex-col text-white animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="p-4 border-b border-white/10 flex items-center justify-between bg-slate-950/80">
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
                        <i className="fa-solid fa-user-plus text-sm"></i>
                    </div>
                    <div>
                        <h2 className="text-sm font-bold text-white">People &amp; Invite</h2>
                        <p className="text-[11px] text-slate-400">
                            {activeParticipants.length + 1} in call
                            {invitedPendingList.length > 0 ? ` • ${invitedPendingList.length} invited` : ""}
                        </p>
                    </div>
                </div>
                <button
                    onClick={onClose}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                    <i className="fa-solid fa-xmark text-sm"></i>
                </button>
            </div>

            {/* Copy Meeting Link Banner */}
            <div className="px-4 py-2.5 bg-slate-950/40 border-b border-white/10 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 truncate font-mono">{roomCode}</span>
                <button
                    onClick={handleCopyLink}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                    <i className="fa-regular fa-copy text-[11px]"></i>
                    <span>Copy Join Link</span>
                </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* 1. Invite Someone Section */}
                {isAuthenticated && (
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                                Invite Someone to Join
                            </span>
                            {selectedUserIds.length > 0 && (
                                <button
                                    onClick={() => handleSendInvites(selectedUserIds)}
                                    disabled={inviting}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    {inviting ? (
                                        <i className="fa-solid fa-circle-notch fa-spin text-[10px]"></i>
                                    ) : (
                                        <i className="fa-solid fa-bell text-[10px]"></i>
                                    )}
                                    <span>Ring ({selectedUserIds.length})</span>
                                </button>
                            )}
                        </div>

                        <div className="relative">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search colleague by name or department..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-8 pr-8 py-2 rounded-xl bg-slate-800 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-emerald-500"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                                >
                                    <i className="fa-solid fa-xmark text-xs"></i>
                                </button>
                            )}
                        </div>

                        <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                            {loadingUsers ? (
                                <div className="py-4 text-center text-xs text-slate-400">
                                    <i className="fa-solid fa-circle-notch fa-spin mr-1.5 text-emerald-400"></i>
                                    Loading team directory...
                                </div>
                            ) : filteredDirectory.length === 0 ? (
                                <div className="py-3 text-center text-xs text-slate-500">
                                    {searchQuery ? "No matching teammates found" : "Everyone in directory is already in this call"}
                                </div>
                            ) : (
                                filteredDirectory.map((u) => {
                                    const uid = Number(u.id);
                                    const isSelected = selectedUserIds.includes(uid);
                                    return (
                                        <div
                                            key={uid}
                                            onClick={() => handleToggleSelect(uid)}
                                            className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                                                isSelected
                                                    ? "bg-emerald-600/15 border-emerald-500/40"
                                                    : "bg-white/5 border-white/5 hover:bg-white/10"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div
                                                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                                        isSelected
                                                            ? "bg-emerald-500 border-emerald-500 text-slate-950"
                                                            : "border-slate-500"
                                                    }`}
                                                >
                                                    {isSelected && <i className="fa-solid fa-check text-[9px]"></i>}
                                                </div>
                                                <div
                                                    className="w-7 h-7 rounded-full text-white flex items-center justify-center font-bold text-[11px] shrink-0"
                                                    style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                >
                                                    {(u.name || "U")[0].toUpperCase()}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-white truncate">{u.name}</div>
                                                    <div className="text-[10px] text-slate-400 truncate">
                                                        {u.department_name || u.email || "Team Member"}
                                                    </div>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                disabled={inviting}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSendInvites([uid]);
                                                }}
                                                className="px-2.5 py-1 rounded-lg hover:opacity-90 text-white text-[10px] font-bold shrink-0 transition-opacity cursor-pointer"
                                                style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                title="Send instant join notification"
                                            >
                                                Invite
                                            </button>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                )}

                {/* 2. Invited / Ringing Participants */}
                {invitedPendingList.length > 0 && (
                    <div className="pt-3 border-t border-white/10 space-y-2">
                        <span
                            className="text-xs font-bold uppercase tracking-wider block"
                            style={{ color: "color-mix(in srgb, var(--org-rail-accent) 40%, #ffffff)" }}
                        >
                            Invited ({invitedPendingList.length})
                        </span>
                        <div className="space-y-1.5">
                            {invitedPendingList.map((p) => {
                                const name = p.display_name || p.user_name || p.guest_name || "Colleague";
                                const isDeclined = p.invite_status === "declined";
                                return (
                                    <div
                                        key={p.id || `inv-${p.user_id}-${p.guest_email}`}
                                        className="p-2.5 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between gap-2 text-xs"
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            <div className="w-7 h-7 rounded-full bg-slate-700 text-slate-200 flex items-center justify-center font-bold text-[10px] shrink-0">
                                                {name[0].toUpperCase()}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="font-semibold text-white truncate">{name}</div>
                                                <span
                                                    className={`text-[10px] font-bold ${
                                                        isDeclined ? "text-rose-400" : "text-amber-300"
                                                    }`}
                                                >
                                                    {isDeclined ? "Declined" : "Calling / Invited..."}
                                                </span>
                                            </div>
                                        </div>

                                        {p.user_id && isAuthenticated && (
                                            <button
                                                type="button"
                                                disabled={inviting}
                                                onClick={() => handleSendInvites([Number(p.user_id)])}
                                                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-semibold cursor-pointer shrink-0"
                                                title="Send notification again"
                                            >
                                                Ring Again
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* 3. In This Meeting (Live Connected) */}
                <div className="pt-3 border-t border-white/10 space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                        In This Meeting ({activeParticipants.length + 1})
                    </span>

                    <div className="space-y-1.5">
                        {/* Local User */}
                        <div
                            className="p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs"
                            style={{
                                backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 12%, transparent)",
                                borderColor: "color-mix(in srgb, var(--org-rail-accent) 28%, transparent)",
                            }}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className="w-7 h-7 rounded-full text-white flex items-center justify-center font-bold text-[10px] shrink-0"
                                    style={{ backgroundColor: "var(--org-rail-accent)" }}
                                >
                                    {(currentUser?.name || "Y")[0].toUpperCase()}
                                </div>
                                <div className="truncate">
                                    <span className="font-bold text-white">{currentUser?.name || "You"} (You)</span>
                                    {isHost && (
                                        <span
                                            className="ml-1.5 px-1.5 py-0.2 rounded-sm text-[9px] font-bold uppercase"
                                            style={{
                                                backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 25%, transparent)",
                                                color: "color-mix(in srgb, var(--org-rail-accent) 35%, #ffffff)",
                                            }}
                                        >
                                            Host
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-400 shrink-0">
                                <i
                                    className={`fa-solid ${
                                        localMicMuted ? "fa-microphone-slash text-rose-400" : "fa-microphone text-emerald-400"
                                    } text-[11px]`}
                                ></i>
                                <i
                                    className={`fa-solid ${
                                        localCamOff ? "fa-video-slash text-rose-400" : "fa-video text-emerald-400"
                                    } text-[11px]`}
                                ></i>
                            </div>
                        </div>

                        {/* Remote Connected Participants */}
                        {activeParticipants.map((p) => {
                            const pKey = p.socketId || p.id || p.identity;
                            const name = p.display_name || p.user_name || p.name || p.guest_name || "Participant";
                            const media = peerMediaStates[p.socketId] || peerMediaStates[p.id] || p.mediaState || {};
                            const isRemoteHand = raisedHands.has(pKey) || (p.id && raisedHands.has(p.id));
                            return (
                                <div
                                    key={pKey}
                                    className="p-2.5 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between gap-2 text-xs"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-7 h-7 rounded-full bg-slate-700 text-white flex items-center justify-center font-bold text-[10px] shrink-0">
                                            {name[0].toUpperCase()}
                                        </div>
                                        <div className="truncate">
                                            <span className="font-semibold text-white">{name}</span>
                                            {p.role === "host" && (
                                                <span
                                                    className="ml-1.5 px-1.5 py-0.2 rounded-sm text-[9px] font-bold uppercase"
                                                    style={{
                                                        backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 25%, transparent)",
                                                        color: "color-mix(in srgb, var(--org-rail-accent) 35%, #ffffff)",
                                                    }}
                                                >
                                                    Host
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {isRemoteHand && <span title="Hand Raised">✋</span>}
                                        <i
                                            className={`fa-solid ${
                                                media.micMuted ? "fa-microphone-slash text-rose-400" : "fa-microphone text-emerald-400"
                                            } text-[11px]`}
                                        ></i>
                                        <i
                                            className={`fa-solid ${
                                                media.camOff ? "fa-video-slash text-rose-400" : "fa-video text-emerald-400"
                                            } text-[11px]`}
                                        ></i>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}

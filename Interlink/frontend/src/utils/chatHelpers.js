import { getKbArticleCard } from "../api/knowledgeBaseApi";

export const getChatDateKey = (dateValue) => {
    if (!dateValue) return "";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export const formatChatDateSeparator = (dateValue) => {
    if (!dateValue) return "";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msgDayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((todayStart.getTime() - msgDayStart.getTime()) / (24 * 60 * 60 * 1000));
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    const includeYear = d.getFullYear() !== now.getFullYear();
    return d.toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
        ...(includeYear ? { year: "numeric" } : {})
    });
};

export const formatShortChatDate = (dateValue) => {
    if (!dateValue) return "";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const includeYear = d.getFullYear() !== now.getFullYear();
    return d.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        ...(includeYear ? { year: "numeric" } : {})
    });
};

export const formatLastActiveSubtitle = ({
    conv,
    isOnline,
    lastActiveAt,
    presenceEnabled = true
}) => {
    if (!conv) return "";
    if (conv.type === "GROUP") {
        const count = Number(conv.member_count || 0);
        return count > 0 ? `${count} members` : "Group conversation";
    }
    if (conv.type === "BROADCAST") {
        return conv.target_department_name
            ? `${conv.target_department_name} Broadcast`
            : "Broadcast channel";
    }
    if (!presenceEnabled) {
        return conv.other_user_department || "Direct message";
    }
    if (isOnline) {
        return "Active now";
    }
    const ts = lastActiveAt || conv.other_user_last_active;
    if (!ts) {
        return "Never logged in";
    }
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) {
        return "Offline";
    }
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const activeDayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((todayStart.getTime() - activeDayStart.getTime()) / (24 * 60 * 60 * 1000));
    const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    if (diffDays === 0) return `Last active today at ${timeStr}`;
    if (diffDays === 1) return `Last active yesterday at ${timeStr}`;
    return `Last active ${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${timeStr}`;
};

export const getConversationDisplayName = (conv, fallback = "Conversation") => {
    if (!conv) return fallback;
    if (conv.type === "DIRECT") {
        return conv.other_user_name || conv.title || fallback;
    }
    return conv.title || conv.project_name || conv.target_department_name || fallback;
};

export const resolveKbCardForIncomingMessage = async (newMsg) => {
    if (!newMsg?.kb_card?.requires_acl_check || !newMsg.kb_card.id) {
        return newMsg;
    }
    try {
        const cardRes = await getKbArticleCard(newMsg.kb_card.id);
        if (cardRes.data?.card) {
            return {
                ...newMsg,
                message_text: cardRes.data.restricted
                    ? "Shared a restricted Knowledge Base article."
                    : `Shared a Knowledge Base ${cardRes.data.card.article_type === "faq" ? "FAQ" : "article"}`,
                kb_card: cardRes.data.card
            };
        }
    } catch {
        return {
            ...newMsg,
            kb_card: {
                id: newMsg.kb_card.id,
                restricted: true,
                message: "Restricted Knowledge Article"
            }
        };
    }
    return newMsg;
};

export const playChatNotificationChime = () => {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;

        const playTone = (freq, start, duration, peak = 0.08) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, now + start);
            gain.gain.setValueAtTime(peak, now + start);
            gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + start);
            osc.stop(now + start + duration);
        };

        playTone(587.33, 0, 0.22); // D5
        playTone(880, 0.1, 0.32);  // A5
    } catch {
        // Ignore if browser blocks audio before user gesture
    }
};

import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useFloatingChat } from "../../context/FloatingChatContext";
import { useTaskTimer } from "../../context/TaskTimerContext";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import FloatingChatBox from "./FloatingChatBox";

export default function FloatingChatDock() {
    const location = useLocation();
    const floatingChat = useFloatingChat();
    const { activeTimer } = useTaskTimer();
    const { activeRoomCode, isMinimized: isMeetingFloating } = useActiveMeeting();

    const [isMobile, setIsMobile] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth < 768 : false
    );
    const [hasRightRail, setHasRightRail] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth >= 1024 : false
    );

    useEffect(() => {
        const handleResize = () => {
            setIsMobile(window.innerWidth < 768);
            setHasRightRail(window.innerWidth >= 1024);
        };
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    if (!floatingChat) return null;
    const { openChats, canUseFloatingChat, isOnChatRoute, isLauncherOpen } = floatingChat;

    if (!canUseFloatingChat || isOnChatRoute || openChats.length === 0) {
        return null;
    }

    // On mobile viewports, display only the most recently used chat window
    const visibleChats = isMobile
        ? [[...openChats].sort((a, b) => b.lastUsedAt - a.lastUsedAt)[0]]
        : openChats;

    const onMeetingRoomRoute = location.pathname.startsWith("/meetings/room/");
    const hasFloatingMeeting = Boolean(activeRoomCode && isMeetingFloating && !onMeetingRoomRoute);
    const hasTaskTimer = Boolean(activeTimer);
    const railOffset = hasRightRail ? 72 : 0;
    const baseRight = (hasFloatingMeeting ? 364 : hasTaskTimer ? 252 : 24) + railOffset;
    // Launcher sits at right: 78px with 320px width (398px total), so dock shifts left of it
    const desktopRight = isLauncherOpen ? Math.max(baseRight, 410) : baseRight;

    const rightStyle = isMobile
        ? { right: "12px", left: "12px" }
        : {
              right: `${desktopRight}px`
          };

    return (
        <div
            data-floating-chat-dock="true"
            style={rightStyle}
            className="fixed bottom-0 z-[60] flex items-end justify-end gap-3 pointer-events-none transition-[right] duration-200"
        >
            {visibleChats.map((slot) => (
                <FloatingChatBox key={slot.conversationId} chatSlot={slot} />
            ))}
        </div>
    );
}

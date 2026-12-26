import { useEffect } from "react";
import { useParams, useLocation } from "react-router-dom";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";

export default function MeetingRoomRoute() {
    const { roomCode } = useParams();
    const location = useLocation();
    const { activeRoomCode, enterMeeting, maximizeMeeting } = useActiveMeeting();

    useEffect(() => {
        if (!roomCode) return;

        if (activeRoomCode === roomCode) {
            maximizeMeeting();
        } else {
            enterMeeting(roomCode, location.state || {}, { skipNavigate: true });
        }
    }, [roomCode, activeRoomCode, enterMeeting, maximizeMeeting, location.state]);

    return (
        <div className="min-h-screen w-screen bg-slate-950 flex flex-col items-center justify-center text-white gap-3">
            <i className="fa-solid fa-circle-notch fa-spin text-4xl" style={{ color: "var(--org-rail-accent)" }}></i>
            <p className="text-sm font-medium text-slate-300">Connecting to meeting room...</p>
        </div>
    );
}

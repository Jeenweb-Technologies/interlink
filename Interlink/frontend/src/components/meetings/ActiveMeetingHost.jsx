import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import MeetingRoom from "../../pages/meetings/MeetingRoom";

export default function ActiveMeetingHost() {
    const { activeRoomCode, joinState, isMinimized } = useActiveMeeting();

    if (!activeRoomCode) return null;

    return (
        <MeetingRoom
            key={activeRoomCode}
            roomCode={activeRoomCode}
            initialJoinState={joinState}
            isMinimized={isMinimized}
        />
    );
}

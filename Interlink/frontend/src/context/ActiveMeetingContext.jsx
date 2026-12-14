import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const ActiveMeetingContext = createContext(null);

const IGNORED_RETURN_PATHS = new Set([
    "/",
    "/register",
    "/register-org",
    "/device-registration",
    "/pending-approval",
    "/org-pending"
]);

const isNonMeetingAppPath = (pathname) => {
    if (!pathname || IGNORED_RETURN_PATHS.has(pathname)) return false;
    if (pathname.startsWith("/meetings/room/")) return false;
    if (pathname.startsWith("/meetings/join/")) return false;
    return true;
};

export function ActiveMeetingProvider({ children }) {
    const location = useLocation();
    const navigate = useNavigate();

    const [activeRoomCode, setActiveRoomCode] = useState(null);
    const [joinState, setJoinState] = useState({});
    const [isMinimized, setIsMinimized] = useState(false);
    const [drawerTarget, setDrawerTarget] = useState(null);

    const activeRoomCodeRef = useRef(activeRoomCode);
    const isMinimizedRef = useRef(isMinimized);
    const returnPathRef = useRef("/user/home");

    useEffect(() => {
        activeRoomCodeRef.current = activeRoomCode;
    }, [activeRoomCode]);

    useEffect(() => {
        isMinimizedRef.current = isMinimized;
    }, [isMinimized]);

    // Remember last non-meeting module route & sync browser Back/Forward navigation
    useEffect(() => {
        const path = location.pathname;

        if (isNonMeetingAppPath(path)) {
            returnPathRef.current = `${path}${location.search || ""}`;
        }

        const currentRoom = activeRoomCodeRef.current;
        if (!currentRoom) return;

        const onActiveRoomRoute = path === `/meetings/room/${currentRoom}` || path.startsWith(`/meetings/room/${currentRoom}/`);
        const isAuthenticated = Boolean(localStorage.getItem("token"));

        // Defer state sync to microtask to avoid synchronous setState inside effect
        queueMicrotask(() => {
            if (!isAuthenticated && path === "/") {
                activeRoomCodeRef.current = null;
                setActiveRoomCode(null);
                setJoinState({});
                setIsMinimized(false);
                setDrawerTarget(null);
                return;
            }

            if (!onActiveRoomRoute && !isMinimizedRef.current && isAuthenticated && !path.startsWith("/meetings/join/")) {
                isMinimizedRef.current = true;
                setIsMinimized(true);
            } else if (onActiveRoomRoute && isMinimizedRef.current) {
                isMinimizedRef.current = false;
                setIsMinimized(false);
            }
        });
    }, [location.pathname, location.search]);

    // Clear meeting session on explicit auth-change logout
    useEffect(() => {
        const handleAuthChange = () => {
            const token = localStorage.getItem("token");
            if (!token && activeRoomCodeRef.current) {
                activeRoomCodeRef.current = null;
                setActiveRoomCode(null);
                setJoinState({});
                setIsMinimized(false);
                setDrawerTarget(null);
            }
        };
        window.addEventListener("auth-change", handleAuthChange);
        return () => window.removeEventListener("auth-change", handleAuthChange);
    }, []);

    const enterMeeting = useCallback((roomCode, preJoinState = {}, { replace = true, skipNavigate = false } = {}) => {
        if (!roomCode) return;
        const isSameRoom = activeRoomCodeRef.current === roomCode;
        activeRoomCodeRef.current = roomCode;
        isMinimizedRef.current = false;

        setActiveRoomCode(roomCode);
        if (!isSameRoom) {
            setJoinState(preJoinState || {});
        }
        setIsMinimized(false);
        setDrawerTarget(null);

        if (!skipNavigate) {
            navigate(`/meetings/room/${roomCode}`, { replace });
        }
    }, [navigate]);

    const minimizeMeeting = useCallback(() => {
        if (!activeRoomCodeRef.current) return;
        if (!localStorage.getItem("token")) return;

        isMinimizedRef.current = true;
        setIsMinimized(true);
        setDrawerTarget(null);

        if (location.pathname.startsWith("/meetings/room/")) {
            navigate(returnPathRef.current || "/user/home");
        }
    }, [location.pathname, navigate]);

    const maximizeMeeting = useCallback((openDrawer = null) => {
        const currentRoom = activeRoomCodeRef.current;
        if (!currentRoom) return;

        isMinimizedRef.current = false;
        setIsMinimized(false);
        if (openDrawer) {
            setDrawerTarget(openDrawer);
        }

        if (!location.pathname.startsWith(`/meetings/room/${currentRoom}`)) {
            navigate(`/meetings/room/${currentRoom}`);
        }
    }, [location.pathname, navigate]);

    const clearActiveMeeting = useCallback((navigateTo = null, { replace = true } = {}) => {
        activeRoomCodeRef.current = null;
        isMinimizedRef.current = false;
        setActiveRoomCode(null);
        setJoinState({});
        setIsMinimized(false);
        setDrawerTarget(null);

        if (navigateTo) {
            navigate(navigateTo, { replace });
        }
    }, [navigate]);

    return (
        <ActiveMeetingContext.Provider
            value={{
                activeRoomCode,
                joinState,
                isMinimized,
                drawerTarget,
                setDrawerTarget,
                enterMeeting,
                minimizeMeeting,
                maximizeMeeting,
                clearActiveMeeting
            }}
        >
            {children}
        </ActiveMeetingContext.Provider>
    );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useActiveMeeting() {
    const context = useContext(ActiveMeetingContext);
    if (!context) {
        throw new Error("useActiveMeeting must be used within an ActiveMeetingProvider");
    }
    return context;
}

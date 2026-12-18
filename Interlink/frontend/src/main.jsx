import React from "react";
import ReactDOM from "react-dom/client";

import { BrowserRouter } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { PermissionProvider } from "./context/PermissionContext";
import { TenantProvider } from "./context/TenantContext";
import { TaskTimerProvider } from "./context/TaskTimerContext";
import { ActiveMeetingProvider } from "./context/ActiveMeetingContext";
import { FloatingChatProvider } from "./context/FloatingChatContext";
import TaskFloatingTimer from "./components/tasks/TaskFloatingTimer";

import App from "./App";
import "./index.css";

ReactDOM.createRoot(
    document.getElementById("root")
).render(

    <BrowserRouter>
        <TenantProvider>
            <PermissionProvider>
                <TaskTimerProvider>
                    <ActiveMeetingProvider>
                        <FloatingChatProvider>
                            <App />
                            <TaskFloatingTimer />
                            <Toaster position="top-right" />
                        </FloatingChatProvider>
                    </ActiveMeetingProvider>
                </TaskTimerProvider>
            </PermissionProvider>
        </TenantProvider>
    </BrowserRouter>
);
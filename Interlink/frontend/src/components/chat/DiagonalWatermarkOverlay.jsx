import React, { useMemo } from "react";

/**
 * Diagonal anti-leak security watermark overlay running bottom-left to top-right (-30deg).
 * Designed to sit inside the active chat messages pane or document previewer with zero pointer interference.
 */
export default function DiagonalWatermarkOverlay({
    enabled = true,
    userName = "Authorized User",
    userHandle = "",
    userId = "",
    userEmail = "",
    deviceId = "Unknown Device",
    companyName = "Interlink",
    contextRef = "",
    senderHint = "",
    dark = false,
    zIndexClass = "z-[1]"
}) {
    const svgDataUrl = useMemo(() => {
        if (!enabled) return null;

        const nowStr = new Date().toLocaleString([], {
            year: "numeric",
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
        });

        const escapeXml = (str) =>
            String(str || "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&apos;");

        const identityLine = [
            userName || "User",
            userHandle ? `@${userHandle}` : (userId ? `#${userId}` : ""),
            companyName ? `• ${companyName}` : ""
        ]
            .filter(Boolean)
            .join(" ");

        const deviceShort = deviceId && deviceId.length > 18
            ? `${deviceId.slice(0, 10)}...${deviceId.slice(-6)}`
            : (deviceId || "Device");

        const traceLine = [
            userEmail || `UID:${userId || "—"}`,
            `DEV:${deviceShort}`
        ]
            .filter(Boolean)
            .join(" • ");

        const contextLine = [
            contextRef || "CONFIDENTIAL CHAT",
            senderHint ? `(${senderHint})` : "",
            nowStr
        ]
            .filter(Boolean)
            .join(" • ");

        const colorPrimary = dark ? "rgba(255,255,255,0.085)" : "rgba(23,54,93,0.075)";
        const colorSecondary = dark ? "rgba(148,163,184,0.075)" : "rgba(40,120,199,0.065)";

        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" width="440" height="250" viewBox="0 0 440 250">
                <g transform="translate(220, 125) rotate(-30) translate(-220, -125)" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" text-anchor="middle">
                    <text x="220" y="106" font-size="12" font-weight="700" fill="${colorPrimary}" letter-spacing="0.4">${escapeXml(identityLine)}</text>
                    <text x="220" y="124" font-size="10.5" font-weight="600" fill="${colorSecondary}" letter-spacing="0.3">${escapeXml(traceLine)}</text>
                    <text x="220" y="140" font-size="9.5" font-weight="500" fill="${colorPrimary}" letter-spacing="0.2">${escapeXml(contextLine)}</text>
                </g>
            </svg>
        `.trim();

        return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }, [enabled, userName, userHandle, userId, userEmail, deviceId, companyName, contextRef, senderHint, dark]);

    if (!enabled || !svgDataUrl) return null;

    return (
        <div
            aria-hidden="true"
            className={`absolute inset-0 pointer-events-none select-none ${zIndexClass} overflow-hidden`}
            style={{
                backgroundImage: svgDataUrl,
                backgroundRepeat: "repeat",
                backgroundPosition: "0 0"
            }}
        />
    );
}

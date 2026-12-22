import React, { useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, Pattern, Rect, Text as SvgText } from 'react-native-svg';

export interface DiagonalWatermarkOverlayProps {
  enabled?: boolean;
  userName?: string;
  userHandle?: string;
  userId?: string | number;
  userEmail?: string;
  deviceId?: string;
  companyName?: string;
  contextRef?: string;
  senderHint?: string;
  dark?: boolean;
}

const truncate = (value: string, maxLen: number): string => {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
};

/**
 * Diagonal anti-leak security watermark overlay running bottom-left to top-right (-30deg).
 * Matches web DiagonalWatermarkOverlay with zero touch interference (pointerEvents="none").
 */
export const DiagonalWatermarkOverlay: React.FC<DiagonalWatermarkOverlayProps> = ({
  enabled = true,
  userName = 'Authorized User',
  userHandle = '',
  userId = '',
  userEmail = '',
  deviceId = 'Unknown Device',
  companyName = 'Interlink',
  contextRef = '',
  senderHint = '',
  dark = false,
}) => {
  const reactId = useId();
  const patternId = useMemo(
    () => `wm_${reactId.replace(/[^a-zA-Z0-9_-]/g, '') || 'tile'}`,
    [reactId]
  );

  const lines = useMemo(() => {
    if (!enabled) return null;

    const nowStr = new Date().toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    const identityLine = truncate(
      [
        userName || 'User',
        userHandle ? `@${userHandle}` : userId ? `#${userId}` : '',
        companyName ? `• ${companyName}` : '',
      ]
        .filter(Boolean)
        .join(' '),
      44
    );

    const cleanDevice = String(deviceId || '').trim();
    const deviceShort =
      cleanDevice.length > 16
        ? `${cleanDevice.slice(0, 8)}…${cleanDevice.slice(-5)}`
        : cleanDevice || 'Device';

    const traceLine = truncate(
      [userEmail || `UID:${userId || '—'}`, `DEV:${deviceShort}`]
        .filter(Boolean)
        .join(' • '),
      48
    );

    const contextLine = truncate(
      [contextRef || 'CONFIDENTIAL CHAT', senderHint ? `(${senderHint})` : '', nowStr]
        .filter(Boolean)
        .join(' • '),
      48
    );

    return { identityLine, traceLine, contextLine };
  }, [
    enabled,
    userName,
    userHandle,
    userId,
    userEmail,
    deviceId,
    companyName,
    contextRef,
    senderHint,
  ]);

  if (!enabled || !lines) return null;

  const colorPrimary = dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(23, 54, 93, 0.085)';
  const colorSecondary = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(40, 120, 199, 0.075)';

  return (
    <View pointerEvents="none" style={styles.overlay}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern
            id={patternId}
            width="310"
            height="200"
            patternUnits="userSpaceOnUse"
          >
            <G transform="translate(155, 100) rotate(-30) translate(-155, -100)">
              <SvgText
                x="155"
                y="84"
                fontSize="10.5"
                fontWeight="700"
                fill={colorPrimary}
                textAnchor="middle"
              >
                {lines.identityLine}
              </SvgText>
              <SvgText
                x="155"
                y="100"
                fontSize="9.5"
                fontWeight="600"
                fill={colorSecondary}
                textAnchor="middle"
              >
                {lines.traceLine}
              </SvgText>
              <SvgText
                x="155"
                y="115"
                fontSize="8.5"
                fontWeight="500"
                fill={colorPrimary}
                textAnchor="middle"
              >
                {lines.contextLine}
              </SvgText>
            </G>
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${patternId})`} />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    overflow: 'hidden',
  },
});

export default DiagonalWatermarkOverlay;

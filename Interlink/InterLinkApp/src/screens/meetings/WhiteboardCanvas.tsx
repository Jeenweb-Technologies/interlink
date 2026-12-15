import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  PanResponder,
  GestureResponderEvent,
  Image,
  Modal,
  Platform,
  LayoutChangeEvent,
} from 'react-native';
import Svg, { G, Path, Rect, Circle, Line, Polygon } from 'react-native-svg';
import { pick, types, isErrorWithCode, errorCodes, keepLocalCopy } from '@react-native-documents/picker';
import {
  MousePointer2,
  Hand,
  PenTool,
  Highlighter,
  Square,
  Circle as CircleIcon,
  ArrowUpRight,
  StickyNote,
  Type,
  ImagePlus,
  Eraser,
  Sparkles,
  RotateCcw,
  RotateCw,
  Trash2,
  Save,
  Check,
  X,
  Lock,
  Minus,
  Plus,
  Edit3,
} from 'lucide-react-native';
import {
  saveMeetingWhiteboard,
  getMeetingWhiteboard,
  uploadWhiteboardImage,
} from '../../api/meetingApi';
import { BASE_URL } from '../../api/apiClient';
import { getMeetingSocket } from '../../utils/meetingSocket';
import { theme } from '../../constants/theme';

export type WhiteboardTool =
  | 'select'
  | 'pan'
  | 'pen'
  | 'highlighter'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'sticky'
  | 'text'
  | 'eraser'
  | 'laser';

export interface DrawItem {
  id: string;
  type: 'line' | 'path' | 'rect' | 'circle' | 'arrow' | 'text' | 'sticky' | 'image';
  d?: string;
  points?: number[];
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  width?: number;
  height?: number;
  radius?: number;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  text?: string;
  fontSize?: number;
  bgColor?: string;
  fill?: string;
  src?: string;
  // Draft helpers during active drawing
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
}

interface RemoteCursor {
  x: number;
  y: number;
  name: string;
  color: string;
  updatedAt: number;
}

interface WhiteboardCanvasProps {
  meetingId?: number | null;
  roomCode?: string | null;
  meetingTitle?: string;
  projectId?: number | null;
  currentUserName?: string;
  canEdit?: boolean;
  isVisible?: boolean;
  initialCanvasData?: string;
  onSaveSuccess?: () => void;
  style?: any;
  showHeader?: boolean;
}

const COLOR_SWATCHES = [
  '#2563eb', // Blue
  '#dc2626', // Red
  '#16a34a', // Green
  '#f59e0b', // Amber
  '#9333ea', // Purple
  '#ffffff', // White
];

const STICKY_PASTEL_MAP: Record<string, string> = {
  '#2563eb': '#bfdbfe',
  '#dc2626': '#fecaca',
  '#16a34a': '#bbf7d0',
  '#f59e0b': '#fef08a',
  '#9333ea': '#e9d5ff',
  '#ffffff': '#ffffff',
};

const STROKE_SIZES = [2, 4, 8];

const cloneElements = (list: any): DrawItem[] =>
  JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));

const resolveWhiteboardImageUri = (src?: string): string => {
  if (!src || typeof src !== 'string') return '';
  if (
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('data:') ||
    src.startsWith('file://') ||
    src.startsWith('content://')
  ) {
    return src;
  }
  const backendOrigin = BASE_URL.replace(/\/api\/?$/, '');
  return `${backendOrigin}${src.startsWith('/') ? '' : '/'}${src}`;
};

const parsePathPoints = (d?: string): number[] => {
  if (!d) return [];
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  return nums ? nums.map(Number) : [];
};

const distToSegment = (
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

const hitTestElement = (el: DrawItem, px: number, py: number, scale: number): boolean => {
  const tol = 18 / Math.max(0.4, scale);
  if (el.type === 'sticky') {
    const x = el.x ?? 0;
    const y = el.y ?? 0;
    const w = el.width || 160;
    const h = el.height || 130;
    return px >= x - 6 && px <= x + w + 6 && py >= y - 6 && py <= y + h + 6;
  }
  if (el.type === 'image') {
    const x = el.x ?? 0;
    const y = el.y ?? 0;
    const w = Math.max(40, el.width || 280);
    const h = Math.max(40, el.height || 200);
    return px >= x - 6 && px <= x + w + 6 && py >= y - 6 && py <= y + h + 6;
  }
  if (el.type === 'text') {
    const x = el.x ?? 0;
    const y = el.y ?? 0;
    const w = el.width || 200;
    const h = el.height || 45;
    return px >= x - 8 && px <= x + w + 8 && py >= y - 8 && py <= y + h + 8;
  }
  if (el.type === 'rect') {
    const x = el.x ?? 0;
    const y = el.y ?? 0;
    const w = el.width ?? 0;
    const h = el.height ?? 0;
    const onLeft = Math.abs(px - x) <= tol && py >= y - tol && py <= y + h + tol;
    const onRight = Math.abs(px - (x + w)) <= tol && py >= y - tol && py <= y + h + tol;
    const onTop = Math.abs(py - y) <= tol && px >= x - tol && px <= x + w + tol;
    const onBottom = Math.abs(py - (y + h)) <= tol && px >= x - tol && px <= x + w + tol;
    if (onLeft || onRight || onTop || onBottom) return true;
    // Allow easy tap selection inside small/medium rects
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }
  if (el.type === 'circle') {
    const cx = el.x ?? 0;
    const cy = el.y ?? 0;
    const r = el.radius ?? el.width ?? 20;
    const d = Math.hypot(px - cx, py - cy);
    return d <= r + tol;
  }
  if (el.type === 'arrow') {
    const x1 = el.points?.[0] ?? el.x ?? 0;
    const y1 = el.points?.[1] ?? el.y ?? 0;
    const x2 = el.points?.[2] ?? el.x2 ?? x1;
    const y2 = el.points?.[3] ?? el.y2 ?? y1;
    return distToSegment(px, py, x1, y1, x2, y2) <= tol + (el.strokeWidth || 4) / 2;
  }
  if (el.type === 'line' || el.type === 'path') {
    const pts = el.points && el.points.length >= 2 ? el.points : parsePathPoints(el.d);
    if (pts.length === 2) {
      return Math.hypot(px - pts[0], py - pts[1]) <= tol + (el.strokeWidth || 4) / 2;
    }
    const threshold = tol + (el.strokeWidth || 4) / 2;
    for (let i = 0; i <= pts.length - 4; i += 2) {
      if (distToSegment(px, py, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= threshold) {
        return true;
      }
    }
  }
  return false;
};

const findTopmostElementAt = (
  list: DrawItem[],
  px: number,
  py: number,
  scale: number
): DrawItem | null => {
  for (let i = list.length - 1; i >= 0; i--) {
    if (hitTestElement(list[i], px, py, scale)) {
      return list[i];
    }
  }
  return null;
};

const shiftElementByDelta = (el: DrawItem, dx: number, dy: number): DrawItem => {
  if ((el.type === 'line' || el.type === 'arrow') && Array.isArray(el.points)) {
    return {
      ...el,
      points: el.points.map((coord, idx) => (idx % 2 === 0 ? coord + dx : coord + dy)),
    };
  }
  if (el.type === 'path' && el.d) {
    const pts = parsePathPoints(el.d);
    if (pts.length >= 2) {
      const shifted: string[] = [];
      for (let i = 0; i < pts.length; i += 2) {
        shifted.push(`${i === 0 ? 'M' : 'L'}${(pts[i] + dx).toFixed(1)},${(pts[i + 1] + dy).toFixed(1)}`);
      }
      return { ...el, d: shifted.join(' ') };
    }
  }
  return {
    ...el,
    x: (el.x ?? 0) + dx,
    y: (el.y ?? 0) + dy,
    ...(typeof el.x2 === 'number' ? { x2: el.x2 + dx } : {}),
    ...(typeof el.y2 === 'number' ? { y2: el.y2 + dy } : {}),
  };
};

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  meetingId,
  roomCode,
  meetingTitle,
  projectId = null,
  currentUserName,
  canEdit = true,
  isVisible = true,
  initialCanvasData,
  onSaveSuccess,
  style,
  showHeader = true,
}) => {
  const [elements, setElements] = useState<DrawItem[]>([]);
  const elementsRef = useRef<DrawItem[]>([]);
  const historyRef = useRef<{ entries: DrawItem[][]; step: number }>({
    entries: [[]],
    step: 0,
  });
  const [historyUi, setHistoryUi] = useState({ canUndo: false, canRedo: false });
  const hasReceivedSyncRef = useRef(false);
  const hasLocalMutationRef = useRef(false);

  const [tool, setTool] = useState<WhiteboardTool>('pen');
  const [color, setColor] = useState('#2563eb');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [stickyColor, setStickyColor] = useState('#fef08a');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Viewport Zoom & Pan
  const [scale, setScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [canvasDims, setCanvasDims] = useState({ width: 380, height: 500 });

  // Active interaction preview / transient states
  const [currentShape, setCurrentShape] = useState<DrawItem | null>(null);
  const currentShapeRef = useRef<DrawItem | null>(null);
  const [dragPreviewDelta, setDragPreviewDelta] = useState<{
    id: string;
    dx: number;
    dy: number;
    width?: number;
    height?: number;
  } | null>(null);
  const dragPreviewRef = useRef<{
    id: string;
    dx: number;
    dy: number;
    width?: number;
    height?: number;
  } | null>(null);

  const [laserPoints, setLaserPoints] = useState<Array<{ x: number; y: number; id: number }>>([]);
  const [remoteCursors, setRemoteCursors] = useState<Record<string, RemoteCursor>>({});

  // Sticky / Text Modal Editor
  const [isTextModalOpen, setIsTextModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingKind, setEditingKind] = useState<'sticky' | 'text'>('sticky');
  const [editingContent, setEditingContent] = useState('');
  const [editingBgColor, setEditingBgColor] = useState('#fef08a');

  // Keep fresh refs so PanResponder never hits stale closures
  const toolRef = useRef(tool);
  const colorRef = useRef(color);
  const strokeWidthRef = useRef(strokeWidth);
  const stickyColorRef = useRef(stickyColor);
  const scaleRef = useRef(scale);
  const stagePosRef = useRef(stagePos);
  const selectedIdRef = useRef(selectedId);
  const canEditRef = useRef(canEdit);
  const currentUserNameRef = useRef(currentUserName || 'Participant');
  const roomCodeRef = useRef(roomCode);
  const socketRef = useRef<any>(null);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  useEffect(() => {
    colorRef.current = color;
  }, [color]);
  useEffect(() => {
    strokeWidthRef.current = strokeWidth;
  }, [strokeWidth]);
  useEffect(() => {
    stickyColorRef.current = stickyColor;
  }, [stickyColor]);
  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);
  useEffect(() => {
    stagePosRef.current = stagePos;
  }, [stagePos]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => {
    canEditRef.current = canEdit;
  }, [canEdit]);
  useEffect(() => {
    currentUserNameRef.current = currentUserName || 'Participant';
  }, [currentUserName]);
  useEffect(() => {
    roomCodeRef.current = roomCode;
  }, [roomCode]);

  const syncHistoryUi = useCallback(() => {
    const cur = historyRef.current;
    setHistoryUi({
      canUndo: cur.step > 0,
      canRedo: cur.step < cur.entries.length - 1,
    });
  }, []);

  const broadcastAction = useCallback(
    (action: 'add' | 'update_all' | 'clear', element: DrawItem | null = null, allElements: DrawItem[] | null = null) => {
      if (socketRef.current && roomCodeRef.current) {
        socketRef.current.emit('whiteboard_draw', {
          roomCode: roomCodeRef.current,
          action,
          element,
          elements: allElements,
        });
      }
    },
    []
  );

  const commitElements = useCallback(
    (
      nextElements: DrawItem[],
      options: {
        recordHistory?: boolean;
        broadcast?: 'add' | 'update_all' | 'clear' | null;
        elementForAdd?: DrawItem | null;
        skipBroadcast?: boolean;
      } = {}
    ) => {
      const {
        recordHistory = true,
        broadcast = 'update_all',
        elementForAdd = null,
        skipBroadcast = false,
      } = options;
      const cloned = cloneElements(nextElements);

      if (recordHistory && JSON.stringify(cloned) === JSON.stringify(elementsRef.current)) {
        return false;
      }

      hasLocalMutationRef.current = true;
      elementsRef.current = cloned;
      setElements(cloned);

      if (recordHistory) {
        const cur = historyRef.current;
        const sliced = cur.entries.slice(0, cur.step + 1);
        let nextEntries = [...sliced, cloned];
        if (nextEntries.length > 100) {
          nextEntries = nextEntries.slice(nextEntries.length - 100);
        }
        historyRef.current = {
          entries: nextEntries,
          step: nextEntries.length - 1,
        };
        syncHistoryUi();
      }

      if (!skipBroadcast && broadcast) {
        if (broadcast === 'add' && elementForAdd) {
          broadcastAction('add', elementForAdd);
        } else if (broadcast === 'clear') {
          broadcastAction('clear');
        } else {
          broadcastAction('update_all', null, cloned);
        }
      }
      return true;
    },
    [broadcastAction, syncHistoryUi]
  );

  const handleUndo = useCallback(() => {
    if (!canEdit) return;
    const cur = historyRef.current;
    if (cur.step <= 0) return;

    const prevStep = cur.step - 1;
    const target = cloneElements(cur.entries[prevStep] || []);
    historyRef.current = { ...cur, step: prevStep };
    elementsRef.current = target;
    hasLocalMutationRef.current = true;
    setElements(target);
    syncHistoryUi();
    setSelectedId(null);
    broadcastAction('update_all', null, target);
  }, [canEdit, broadcastAction, syncHistoryUi]);

  const handleRedo = useCallback(() => {
    if (!canEdit) return;
    const cur = historyRef.current;
    if (cur.step >= cur.entries.length - 1) return;

    const nextStep = cur.step + 1;
    const target = cloneElements(cur.entries[nextStep] || []);
    historyRef.current = { ...cur, step: nextStep };
    elementsRef.current = target;
    hasLocalMutationRef.current = true;
    setElements(target);
    syncHistoryUi();
    setSelectedId(null);
    broadcastAction('update_all', null, target);
  }, [canEdit, broadcastAction, syncHistoryUi]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId || !canEdit) return;
    const updated = elementsRef.current.filter((el) => el.id !== selectedId);
    commitElements(updated, { broadcast: 'update_all' });
    setSelectedId(null);
  }, [selectedId, canEdit, commitElements]);

  const handleClearCanvas = useCallback(() => {
    if (!canEdit || elementsRef.current.length === 0) return;
    Alert.alert('Clear Whiteboard', 'Are you sure you want to clear the entire whiteboard?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear All',
        style: 'destructive',
        onPress: () => {
          commitElements([], { broadcast: 'clear' });
          setSelectedId(null);
        },
      },
    ]);
  }, [canEdit, commitElements]);

  const handleSelectColor = useCallback(
    (c: string) => {
      setColor(c);
      const pastel = STICKY_PASTEL_MAP[c] || c;
      setStickyColor(pastel);

      if (selectedId && canEdit) {
        const updated = elementsRef.current.map((item) => {
          if (item.id === selectedId) {
            if (item.type === 'sticky') return { ...item, fill: pastel, bgColor: pastel };
            if (item.type === 'text') return { ...item, fill: c, color: c };
            if (item.type === 'image') return item;
            return { ...item, stroke: c, color: c };
          }
          return item;
        });
        commitElements(updated, { broadcast: 'update_all' });
      }
    },
    [selectedId, canEdit, commitElements]
  );

  // Load initial whiteboard data from props or DB
  useEffect(() => {
    if (initialCanvasData) {
      try {
        const parsed =
          typeof initialCanvasData === 'string'
            ? JSON.parse(initialCanvasData)
            : initialCanvasData;
        if (Array.isArray(parsed)) {
          const cloned = cloneElements(parsed);
          elementsRef.current = cloned;
          setElements(cloned);
          historyRef.current =
            cloned.length > 0 ? { entries: [[], cloned], step: 1 } : { entries: [[]], step: 0 };
          syncHistoryUi();
          return;
        }
      } catch {}
    }

    if (!meetingId || meetingId <= 0) {
      elementsRef.current = [];
      setElements([]);
      historyRef.current = { entries: [[]], step: 0 };
      syncHistoryUi();
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    getMeetingWhiteboard(meetingId)
      .then((res) => {
        if (cancelled) return;
        if (
          hasReceivedSyncRef.current ||
          hasLocalMutationRef.current ||
          elementsRef.current.length > 0
        ) {
          return;
        }
        const wb = (res as any).whiteboard || res.data?.whiteboard;
        if (res.success && wb?.canvas_data) {
          try {
            const parsed =
              typeof wb.canvas_data === 'string'
                ? JSON.parse(wb.canvas_data)
                : wb.canvas_data;
            if (Array.isArray(parsed) && parsed.length > 0) {
              const cloned = cloneElements(parsed);
              elementsRef.current = cloned;
              setElements(cloned);
              historyRef.current = { entries: [[], cloned], step: 1 };
              syncHistoryUi();
            }
          } catch {}
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [meetingId, initialCanvasData, syncHistoryUi]);

  // Real-time Socket.IO Listeners (Draw, Late-Joiner Sync, Live Cursors)
  useEffect(() => {
    if (!roomCode) return;
    let mounted = true;
    let activeSocket: any = null;

    const appendRemoteHistory = (nextList: DrawItem[]) => {
      const cloned = cloneElements(nextList);
      elementsRef.current = cloned;
      setElements(cloned);
      const cur = historyRef.current;
      const base = cur.entries.slice(0, cur.step + 1);
      let nextEntries = [...base, cloned];
      if (nextEntries.length > 100) {
        nextEntries = nextEntries.slice(nextEntries.length - 100);
      }
      historyRef.current = {
        entries: nextEntries,
        step: nextEntries.length - 1,
      };
      syncHistoryUi();
    };

    const handleRemoteDraw = (data: any) => {
      if (activeSocket?.id && data?.senderSocketId === activeSocket.id) return;

      if (data?.action === 'add' && data.element) {
        if (elementsRef.current.some((item) => item.id === data.element.id)) return;
        appendRemoteHistory([...elementsRef.current, data.element]);
      } else if (data?.action === 'update_all' && Array.isArray(data.elements)) {
        appendRemoteHistory(data.elements);
      } else if (data?.action === 'clear') {
        setSelectedId(null);
        appendRemoteHistory([]);
      }
    };

    const handleRemoteSync = (data: any) => {
      hasReceivedSyncRef.current = true;
      if (!Array.isArray(data?.elements)) return;

      if (
        data.elements.length === 0 &&
        hasLocalMutationRef.current &&
        elementsRef.current.length > 0
      ) {
        return;
      }

      const cloned = cloneElements(data.elements);
      elementsRef.current = cloned;
      setElements(cloned);
      historyRef.current =
        cloned.length > 0 ? { entries: [[], cloned], step: 1 } : { entries: [[]], step: 0 };
      syncHistoryUi();
    };

    const handleRemoteCursor = (data: any) => {
      if (activeSocket?.id && data?.senderSocketId === activeSocket.id) return;
      const cursorKey = data?.senderSocketId || data?.senderId;
      if (!cursorKey || typeof data?.x !== 'number' || typeof data?.y !== 'number') return;

      setRemoteCursors((prev) => ({
        ...prev,
        [cursorKey]: {
          x: data.x,
          y: data.y,
          name: data.senderName || 'Collaborator',
          color: data.color || '#06b6d4',
          updatedAt: Date.now(),
        },
      }));
    };

    getMeetingSocket()
      .then((socket) => {
        if (!mounted || !socket) return;
        activeSocket = socket;
        socketRef.current = socket;

        socket.on('whiteboard_draw', handleRemoteDraw);
        socket.on('whiteboard_sync', handleRemoteSync);
        socket.on('whiteboard_cursor', handleRemoteCursor);
        socket.emit('whiteboard_request_sync', { roomCode });
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (activeSocket) {
        activeSocket.off('whiteboard_draw', handleRemoteDraw);
        activeSocket.off('whiteboard_sync', handleRemoteSync);
        activeSocket.off('whiteboard_cursor', handleRemoteCursor);
      }
      if (socketRef.current === activeSocket) {
        socketRef.current = null;
      }
    };
  }, [roomCode, syncHistoryUi]);

  // Cleanup stale remote cursors (> 4s)
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setRemoteCursors((prev) => {
        let changed = false;
        const next: Record<string, RemoteCursor> = { ...prev };
        for (const id of Object.keys(next)) {
          if (now - next[id].updatedAt > 4000) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Erase single element by id
  const handleEraseElement = useCallback(
    (id: string) => {
      if (!canEditRef.current) return;
      const currentList = elementsRef.current;
      const updated = currentList.filter((item) => item.id !== id);
      if (updated.length === currentList.length) return;
      commitElements(updated, { broadcast: 'update_all' });
      if (selectedIdRef.current === id) setSelectedId(null);
    },
    [commitElements]
  );

  // Open Text / Sticky Note editor modal
  const openElementEditor = useCallback((el: DrawItem) => {
    if (!canEditRef.current) return;
    setEditingItemId(el.id);
    setEditingKind(el.type === 'text' ? 'text' : 'sticky');
    setEditingContent(el.text || (el.type === 'text' ? 'Text' : 'Sticky Note'));
    setEditingBgColor(el.fill || el.bgColor || '#fef08a');
    setIsTextModalOpen(true);
  }, []);

  const handleSaveTextModal = () => {
    if (!editingItemId) {
      setIsTextModalOpen(false);
      return;
    }
    const trimmed = editingContent.trim();
    const updated = elementsRef.current.map((item) => {
      if (item.id === editingItemId) {
        return {
          ...item,
          text: trimmed || (item.type === 'sticky' ? 'Sticky Note' : 'Text'),
        };
      }
      return item;
    });
    commitElements(updated, { broadcast: 'update_all' });
    setIsTextModalOpen(false);
    setEditingItemId(null);
    setEditingContent('');
  };

  // Upload Image from Device
  const handleUploadImage = async () => {
    if (!canEdit || uploadingImage) return;
    if (!meetingId || meetingId <= 0) {
      Alert.alert(
        'Meeting Required',
        'Select or join a meeting session before uploading images to the whiteboard.'
      );
      return;
    }

    try {
      const [picked] = await pick({
        mode: 'open',
        type: [types.images],
        allowMultiSelection: false,
      });
      if (!picked || !picked.uri) return;

      if (picked.size && picked.size > 15 * 1024 * 1024) {
        Alert.alert('File Too Large', 'Image size must be 15MB or less.');
        return;
      }

      let finalUri = picked.uri;
      let fileName = picked.name || `whiteboard_${Date.now()}.jpg`;
      if (!fileName.includes('.')) fileName += '.jpg';

      if (Platform.OS === 'android') {
        try {
          const copyRes = await keepLocalCopy({
            files: [{ uri: picked.uri, fileName }],
            destination: 'cachesDirectory',
          });
          if (copyRes && copyRes[0]?.status === 'success' && copyRes[0]?.localUri) {
            finalUri = copyRes[0].localUri;
          }
        } catch {}
      }

      const readImageSize = () =>
        new Promise<{ natW: number; natH: number }>((resolve) => {
          Image.getSize(
            finalUri,
            (w, h) => resolve({ natW: w || 400, natH: h || 300 }),
            () => resolve({ natW: 400, natH: 300 })
          );
        });

      setUploadingImage(true);
      const { natW, natH } = await readImageSize();
      const maxW = 480;
      const maxH = 360;
      const ratio = Math.min(maxW / natW, maxH / natH, 1);
      const width = Math.max(80, Math.round(natW * ratio));
      const height = Math.max(60, Math.round(natH * ratio));

      const formData = new FormData();
      formData.append('image', {
        uri: finalUri,
        name: fileName,
        type: picked.type || 'image/jpeg',
      } as any);

      const res = await uploadWhiteboardImage(meetingId, formData);
      const imgPath = res.imagePath || res.data?.imagePath;
      if (!res.success || !imgPath) {
        Alert.alert('Upload Failed', res.message || 'Could not upload image.');
        return;
      }

      const centerX =
        (-stagePosRef.current.x + canvasDims.width / 2) / scaleRef.current - width / 2;
      const centerY =
        (-stagePosRef.current.y + canvasDims.height / 2) / scaleRef.current - height / 2;

      const newImgElement: DrawItem = {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'image',
        src: imgPath,
        x: Math.round(centerX),
        y: Math.round(centerY),
        width,
        height,
      };

      const updated = [...elementsRef.current, newImgElement];
      commitElements(updated, { broadcast: 'add', elementForAdd: newImgElement });
      setSelectedId(newImgElement.id);
      setTool('select');
    } catch (err: any) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert('Upload Error', err?.message || 'Failed to add image to whiteboard.');
    } finally {
      setUploadingImage(false);
    }
  };

  // Save whiteboard vector state to backend
  const handleSave = async () => {
    if (!canEdit) return;
    if (!meetingId || meetingId <= 0) {
      Alert.alert('Studio Ready', 'Select a meeting above to save your whiteboard to the workspace.');
      return;
    }

    try {
      setIsSaving(true);
      setSelectedId(null);
      const res = await saveMeetingWhiteboard(meetingId, {
        canvas_data: elementsRef.current,
        title: meetingTitle ? `${meetingTitle} - Whiteboard` : undefined,
        project_id: projectId || null,
      });

      if (res.success) {
        Alert.alert('Saved', 'Whiteboard saved to workspace.');
        onSaveSuccess?.();
      } else {
        Alert.alert('Save Failed', res.message || 'Could not save whiteboard.');
      }
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Failed to save whiteboard.');
    } finally {
      setIsSaving(false);
    }
  };

  // PanResponder Interaction Refs
  const interactionModeRef = useRef<'none' | 'pan' | 'draw' | 'erase' | 'laser' | 'move' | 'resize'>('none');
  const lastPanPointRef = useRef({ x: 0, y: 0 });
  const dragOriginRef = useRef<{
    id: string;
    startRealX: number;
    startRealY: number;
    origW?: number;
    origH?: number;
  } | null>(null);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const lastCursorEmitRef = useRef(0);
  const laserClearTimerRef = useRef<any>(null);

  const emitCursor = (realX: number, realY: number) => {
    const now = Date.now();
    if (socketRef.current && roomCodeRef.current && now - lastCursorEmitRef.current > 45) {
      lastCursorEmitRef.current = now;
      socketRef.current.emit('whiteboard_cursor', {
        roomCode: roomCodeRef.current,
        cursor: {
          x: realX,
          y: realY,
          senderName: currentUserNameRef.current,
          color: colorRef.current,
        },
      });
    }
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt: GestureResponderEvent) => {
        const { locationX, locationY } = evt.nativeEvent;
        const t = toolRef.current;
        const sc = scaleRef.current;
        const pos = stagePosRef.current;
        const realX = (locationX - pos.x) / sc;
        const realY = (locationY - pos.y) / sc;

        emitCursor(realX, realY);

        if (t === 'pan') {
          interactionModeRef.current = 'pan';
          lastPanPointRef.current = { x: locationX, y: locationY };
          return;
        }

        if (!canEditRef.current) {
          interactionModeRef.current = 'none';
          return;
        }

        if (t === 'eraser') {
          interactionModeRef.current = 'erase';
          const hit = findTopmostElementAt(elementsRef.current, realX, realY, sc);
          if (hit) handleEraseElement(hit.id);
          return;
        }

        if (t === 'laser') {
          if (laserClearTimerRef.current) clearTimeout(laserClearTimerRef.current);
          interactionModeRef.current = 'laser';
          setLaserPoints([{ x: realX, y: realY, id: Math.random() }]);
          return;
        }

        if (t === 'select') {
          // Check resize handle on selected image first
          if (selectedIdRef.current) {
            const selEl = elementsRef.current.find((el) => el.id === selectedIdRef.current);
            if (selEl && selEl.type === 'image') {
              const handleX = (selEl.x ?? 0) + Math.max(40, selEl.width || 280);
              const handleY = (selEl.y ?? 0) + Math.max(40, selEl.height || 200);
              if (Math.hypot(realX - handleX, realY - handleY) <= 24 / sc) {
                interactionModeRef.current = 'resize';
                dragOriginRef.current = {
                  id: selEl.id,
                  startRealX: realX,
                  startRealY: realY,
                  origW: Math.max(40, selEl.width || 280),
                  origH: Math.max(40, selEl.height || 200),
                };
                return;
              }
            }
          }

          const hit = findTopmostElementAt(elementsRef.current, realX, realY, sc);
          if (hit) {
            setSelectedId(hit.id);
            interactionModeRef.current = 'move';
            dragOriginRef.current = {
              id: hit.id,
              startRealX: realX,
              startRealY: realY,
            };
          } else {
            setSelectedId(null);
            interactionModeRef.current = 'none';
          }
          return;
        }

        if (t === 'sticky') {
          interactionModeRef.current = 'none';
          const newSticky: DrawItem = {
            id: `sticky_${Date.now()}`,
            type: 'sticky',
            x: Math.max(20, Math.round(realX - 80)),
            y: Math.max(20, Math.round(realY - 65)),
            width: 160,
            height: 130,
            text: 'Sticky Note',
            fill: stickyColorRef.current || '#fef08a',
          };
          const updated = [...elementsRef.current, newSticky];
          commitElements(updated, { broadcast: 'add', elementForAdd: newSticky });
          setSelectedId(newSticky.id);
          setTool('select');
          openElementEditor(newSticky);
          return;
        }

        if (t === 'text') {
          interactionModeRef.current = 'none';
          const hit = findTopmostElementAt(elementsRef.current, realX, realY, sc);
          if (hit && (hit.type === 'text' || hit.type === 'sticky')) {
            setSelectedId(hit.id);
            openElementEditor(hit);
            return;
          }
          const newText: DrawItem = {
            id: `text_${Date.now()}`,
            type: 'text',
            x: Math.max(20, Math.round(realX)),
            y: Math.max(20, Math.round(realY - 12)),
            width: 200,
            height: 45,
            text: 'Text',
            fill: colorRef.current,
            fontSize: 18,
          };
          const updated = [...elementsRef.current, newText];
          commitElements(updated, { broadcast: 'add', elementForAdd: newText });
          setSelectedId(newText.id);
          setTool('select');
          openElementEditor(newText);
          return;
        }

        // Drawing shapes / freehand
        interactionModeRef.current = 'draw';
        const c = colorRef.current;
        const sw = strokeWidthRef.current;
        let initialShape: DrawItem | null = null;

        if (t === 'pen') {
          initialShape = {
            id: `stroke_${Date.now()}`,
            type: 'line',
            points: [realX, realY],
            stroke: c,
            strokeWidth: sw,
            opacity: 1,
          };
        } else if (t === 'highlighter') {
          initialShape = {
            id: `highlighter_${Date.now()}`,
            type: 'line',
            points: [realX, realY],
            stroke: c,
            strokeWidth: sw * 3.5,
            opacity: 0.35,
          };
        } else if (t === 'rect') {
          initialShape = {
            id: `rect_${Date.now()}`,
            type: 'rect',
            startX: realX,
            startY: realY,
            endX: realX,
            endY: realY,
            stroke: c,
            strokeWidth: sw,
            fill: 'transparent',
          };
        } else if (t === 'circle') {
          initialShape = {
            id: `circle_${Date.now()}`,
            type: 'circle',
            startX: realX,
            startY: realY,
            endX: realX,
            endY: realY,
            stroke: c,
            strokeWidth: sw,
            fill: 'transparent',
          };
        } else if (t === 'arrow') {
          initialShape = {
            id: `arrow_${Date.now()}`,
            type: 'arrow',
            startX: realX,
            startY: realY,
            endX: realX,
            endY: realY,
            stroke: c,
            strokeWidth: sw,
          };
        }

        currentShapeRef.current = initialShape;
        setCurrentShape(initialShape);
      },

      onPanResponderMove: (evt: GestureResponderEvent) => {
        const { locationX, locationY } = evt.nativeEvent;
        const mode = interactionModeRef.current;
        const sc = scaleRef.current;
        const pos = stagePosRef.current;

        if (mode === 'pan') {
          const dx = locationX - lastPanPointRef.current.x;
          const dy = locationY - lastPanPointRef.current.y;
          lastPanPointRef.current = { x: locationX, y: locationY };
          setStagePos((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
          return;
        }

        const realX = (locationX - pos.x) / sc;
        const realY = (locationY - pos.y) / sc;
        emitCursor(realX, realY);

        if (!canEditRef.current) return;

        if (mode === 'erase') {
          const hit = findTopmostElementAt(elementsRef.current, realX, realY, sc);
          if (hit) handleEraseElement(hit.id);
          return;
        }

        if (mode === 'laser') {
          setLaserPoints((prev) => [...prev.slice(-15), { x: realX, y: realY, id: Math.random() }]);
          return;
        }

        if (mode === 'resize' && dragOriginRef.current) {
          const { id, startRealX, origW = 280, origH = 200 } = dragOriginRef.current;
          const aspect = origW / (origH || 1);
          const nextW = Math.max(48, Math.round(origW + (realX - startRealX)));
          const nextH = Math.max(48, Math.round(nextW / (aspect || 1)));
          const preview = { id, dx: 0, dy: 0, width: nextW, height: nextH };
          dragPreviewRef.current = preview;
          setDragPreviewDelta(preview);
          return;
        }

        if (mode === 'move' && dragOriginRef.current) {
          const { id, startRealX, startRealY } = dragOriginRef.current;
          const preview = {
            id,
            dx: realX - startRealX,
            dy: realY - startRealY,
          };
          dragPreviewRef.current = preview;
          setDragPreviewDelta(preview);
          return;
        }

        if (mode === 'draw' && currentShapeRef.current) {
          const cur = currentShapeRef.current;
          let updatedShape: DrawItem = cur;
          if (cur.type === 'line') {
            updatedShape = {
              ...cur,
              points: [...(cur.points || []), realX, realY],
            };
          } else {
            updatedShape = {
              ...cur,
              endX: realX,
              endY: realY,
            };
          }
          currentShapeRef.current = updatedShape;
          setCurrentShape(updatedShape);
        }
      },

      onPanResponderRelease: () => {
        const mode = interactionModeRef.current;
        interactionModeRef.current = 'none';

        if (mode === 'laser') {
          laserClearTimerRef.current = setTimeout(() => {
            setLaserPoints([]);
          }, 700);
          return;
        }

        if (mode === 'resize' && dragOriginRef.current) {
          const preview = dragPreviewRef.current;
          dragPreviewRef.current = null;
          setDragPreviewDelta(null);
          dragOriginRef.current = null;
          if (preview && typeof preview.width === 'number' && typeof preview.height === 'number') {
            const updated = elementsRef.current.map((item) =>
              item.id === preview.id
                ? { ...item, width: preview.width, height: preview.height }
                : item
            );
            commitElements(updated, { broadcast: 'update_all' });
          }
          return;
        }

        if (mode === 'move' && dragOriginRef.current) {
          const { id } = dragOriginRef.current;
          const preview = dragPreviewRef.current;
          dragPreviewRef.current = null;
          setDragPreviewDelta(null);
          dragOriginRef.current = null;

          const movedDist = preview ? Math.hypot(preview.dx, preview.dy) : 0;
          if (preview && movedDist > 2.5) {
            const updated = elementsRef.current.map((item) =>
              item.id === id ? shiftElementByDelta(item, preview.dx, preview.dy) : item
            );
            commitElements(updated, { broadcast: 'update_all' });
          } else {
            // Tap without drag -> check double tap to edit sticky or text
            const now = Date.now();
            const prevTap = lastTapRef.current;
            if (prevTap && prevTap.id === id && now - prevTap.time < 360) {
              lastTapRef.current = null;
              const tapped = elementsRef.current.find((el) => el.id === id);
              if (tapped && (tapped.type === 'sticky' || tapped.type === 'text')) {
                openElementEditor(tapped);
              }
            } else {
              lastTapRef.current = { id, time: now };
            }
          }
          return;
        }

        if (mode === 'draw' && currentShapeRef.current && canEditRef.current) {
          const cur = currentShapeRef.current;
          let finalized: DrawItem | null = null;

          if (cur.type === 'line') {
            const rawPts = cur.points || [];
            const pts =
              rawPts.length === 2 ? [...rawPts, rawPts[0] + 0.5, rawPts[1] + 0.5] : rawPts;
            finalized = { ...cur, points: pts };
          } else if (cur.type === 'rect') {
            const sx = cur.startX ?? 0;
            const sy = cur.startY ?? 0;
            const ex = cur.endX ?? sx;
            const ey = cur.endY ?? sy;
            const width = Math.abs(ex - sx);
            const height = Math.abs(ey - sy);
            if (width > 3 && height > 3) {
              finalized = {
                id: cur.id,
                type: 'rect',
                x: Math.min(sx, ex),
                y: Math.min(sy, ey),
                width,
                height,
                stroke: cur.stroke,
                strokeWidth: cur.strokeWidth,
                fill: 'transparent',
              };
            }
          } else if (cur.type === 'circle') {
            const sx = cur.startX ?? 0;
            const sy = cur.startY ?? 0;
            const ex = cur.endX ?? sx;
            const ey = cur.endY ?? sy;
            const radius = Math.hypot(ex - sx, ey - sy) / 2;
            if (radius > 3) {
              finalized = {
                id: cur.id,
                type: 'circle',
                x: (sx + ex) / 2,
                y: (sy + ey) / 2,
                radius,
                stroke: cur.stroke,
                strokeWidth: cur.strokeWidth,
                fill: 'transparent',
              };
            }
          } else if (cur.type === 'arrow') {
            const sx = cur.startX ?? 0;
            const sy = cur.startY ?? 0;
            const ex = cur.endX ?? sx;
            const ey = cur.endY ?? sy;
            if (Math.hypot(ex - sx, ey - sy) > 3) {
              finalized = {
                id: cur.id,
                type: 'arrow',
                points: [sx, sy, ex, ey],
                stroke: cur.stroke,
                strokeWidth: cur.strokeWidth,
              };
            }
          }

          if (finalized) {
            const updated = [...elementsRef.current, finalized];
            commitElements(updated, { broadcast: 'add', elementForAdd: finalized });
          }

          currentShapeRef.current = null;
          setCurrentShape(null);
        }
      },

      onPanResponderTerminate: () => {
        interactionModeRef.current = 'none';
        currentShapeRef.current = null;
        dragPreviewRef.current = null;
        dragOriginRef.current = null;
        setCurrentShape(null);
        setDragPreviewDelta(null);
      },
    })
  ).current;

  const selectedElement = selectedId
    ? elements.find((el) => el.id === selectedId) || null
    : null;

  const handleCanvasLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setCanvasDims({ width, height });
    }
  };

  // Merge active drag/resize delta into visual elements without mutating state until release
  const visualElements = dragPreviewDelta
    ? elements.map((el) => {
        if (el.id !== dragPreviewDelta.id) return el;
        if (typeof dragPreviewDelta.width === 'number' && typeof dragPreviewDelta.height === 'number') {
          return { ...el, width: dragPreviewDelta.width, height: dragPreviewDelta.height };
        }
        return shiftElementByDelta(el, dragPreviewDelta.dx, dragPreviewDelta.dy);
      })
    : elements;

  return (
    <View style={[styles.container, style, !isVisible && { display: 'none' }]}>
      {/* Top Studio Header */}
      {showHeader && (
        <View style={styles.headerBar}>
          <View style={styles.titleGroup}>
            <Text style={styles.canvasTitleText} numberOfLines={1}>
              {meetingTitle || 'Whiteboard Studio'}
            </Text>
            <Text style={styles.canvasSubtitleText} numberOfLines={1}>
              Shapes, Sticky Notes, Images & Live Sync
            </Text>
          </View>

          <View style={styles.headerActions}>
            {!canEdit && (
              <View style={styles.viewOnlyBadge}>
                <Lock size={11} color="#FBBF24" />
                <Text style={styles.viewOnlyText}>View Only</Text>
              </View>
            )}

            <TouchableOpacity
              style={[
                styles.actionBtn,
                (!canEdit || !historyUi.canUndo) && styles.actionBtnDisabled,
              ]}
              onPress={handleUndo}
              disabled={!canEdit || !historyUi.canUndo}
              accessibilityLabel="Undo"
            >
              <RotateCcw
                size={15}
                color={!canEdit || !historyUi.canUndo ? '#64748B' : '#E2E8F0'}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.actionBtn,
                (!canEdit || !historyUi.canRedo) && styles.actionBtnDisabled,
              ]}
              onPress={handleRedo}
              disabled={!canEdit || !historyUi.canRedo}
              accessibilityLabel="Redo"
            >
              <RotateCw
                size={15}
                color={!canEdit || !historyUi.canRedo ? '#64748B' : '#E2E8F0'}
              />
            </TouchableOpacity>

            {selectedId && canEdit ? (
              <TouchableOpacity
                style={[styles.actionBtn, styles.deleteBtn]}
                onPress={handleDeleteSelected}
                accessibilityLabel="Delete Selected"
              >
                <Trash2 size={15} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  styles.clearBtn,
                  (!canEdit || elements.length === 0) && styles.actionBtnDisabled,
                ]}
                onPress={handleClearCanvas}
                disabled={!canEdit || elements.length === 0}
                accessibilityLabel="Clear Whiteboard"
              >
                <Trash2
                  size={15}
                  color={!canEdit || elements.length === 0 ? '#64748B' : '#F87171'}
                />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.saveBtn, (isSaving || !canEdit) && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={isSaving || !canEdit}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Save size={13} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>Save</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Floating Dark Glass Toolbar (Matches Frontend Tools & Palette) */}
      <View style={styles.toolbarCard}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolsScroll}
        >
          {(
            [
              { id: 'select', label: 'Select', Icon: MousePointer2 },
              { id: 'pan', label: 'Pan', Icon: Hand },
              { id: 'pen', label: 'Pen', Icon: PenTool },
              { id: 'highlighter', label: 'Highlight', Icon: Highlighter },
              { id: 'rect', label: 'Rect', Icon: Square },
              { id: 'circle', label: 'Circle', Icon: CircleIcon },
              { id: 'arrow', label: 'Arrow', Icon: ArrowUpRight },
              { id: 'sticky', label: 'Sticky', Icon: StickyNote },
              { id: 'text', label: 'Text', Icon: Type },
              { id: 'eraser', label: 'Eraser', Icon: Eraser },
              { id: 'laser', label: 'Laser', Icon: Sparkles },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tool === id;
            const activeStyle =
              id === 'sticky' && active
                ? styles.toolChipActiveAmber
                : (id === 'eraser' || id === 'laser') && active
                  ? styles.toolChipActiveRose
                  : active
                    ? styles.toolChipActive
                    : null;
            const iconColor =
              id === 'sticky' && active
                ? '#0F172A'
                : active
                  ? '#FFFFFF'
                  : id === 'sticky'
                    ? '#FBBF24'
                    : id === 'laser'
                      ? '#FB7185'
                      : '#94A3B8';
            return (
              <TouchableOpacity
                key={id}
                style={[styles.toolChip, activeStyle]}
                onPress={() => {
                  setTool(id);
                  if (id !== 'select') setSelectedId(null);
                }}
              >
                <Icon size={13} color={iconColor} />
                <Text
                  style={[
                    styles.toolChipText,
                    active && (id === 'sticky' ? styles.toolChipTextDark : styles.toolChipTextActive),
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            style={[
              styles.toolChip,
              (!canEdit || uploadingImage) && styles.actionBtnDisabled,
            ]}
            onPress={handleUploadImage}
            disabled={!canEdit || uploadingImage}
          >
            {uploadingImage ? (
              <ActivityIndicator size="small" color="#38BDF8" />
            ) : (
              <ImagePlus size={13} color="#38BDF8" />
            )}
            <Text style={styles.toolChipText}>Image</Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Row 2: Color Swatches & Stroke Widths */}
        <View style={styles.propertiesRow}>
          <View style={styles.colorPalette}>
            {COLOR_SWATCHES.map((c) => (
              <TouchableOpacity
                key={c}
                style={[
                  styles.swatchDot,
                  { backgroundColor: c },
                  color === c && styles.swatchDotSelected,
                ]}
                onPress={() => handleSelectColor(c)}
              />
            ))}
          </View>

          <View style={styles.strokeSelector}>
            {STROKE_SIZES.map((w) => (
              <TouchableOpacity
                key={w}
                style={[
                  styles.strokeBtn,
                  strokeWidth === w && styles.strokeBtnActive,
                ]}
                onPress={() => setStrokeWidth(w)}
              >
                <Text
                  style={[
                    styles.strokeBtnText,
                    strokeWidth === w && styles.strokeBtnTextActive,
                  ]}
                >
                  {w}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* Canvas Stage */}
      <View
        style={styles.canvasContainer}
        onLayout={handleCanvasLayout}
        {...panResponder.panHandlers}
      >
        {isLoading && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color="#38BDF8" />
            <Text style={styles.loadingText}>Loading whiteboard...</Text>
          </View>
        )}

        {/* Vector SVG Layer */}
        <Svg style={StyleSheet.absoluteFill}>
          <G x={stagePos.x} y={stagePos.y} scale={scale}>
            {visualElements.map((item) => {
              const isSelected = selectedId === item.id;
              const strokeColor = isSelected
                ? '#38BDF8'
                : item.stroke || item.color || '#2563eb';
              const sw = Number(item.strokeWidth) || 4;
              const op = item.opacity ?? 1;

              if (item.type === 'line' || item.type === 'path') {
                let dPath = item.d;
                if (!dPath && Array.isArray(item.points) && item.points.length >= 2) {
                  const pts: string[] = [];
                  for (let i = 0; i < item.points.length; i += 2) {
                    pts.push(
                      `${i === 0 ? 'M' : 'L'}${Number(item.points[i]).toFixed(1)},${Number(
                        item.points[i + 1]
                      ).toFixed(1)}`
                    );
                  }
                  dPath = pts.join(' ');
                }
                if (!dPath) return null;
                return (
                  <Path
                    key={item.id}
                    d={dPath}
                    stroke={strokeColor}
                    strokeWidth={sw}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity={op}
                  />
                );
              }

              if (item.type === 'rect') {
                const fillVal =
                  item.fill && item.fill !== 'transparent' ? item.fill : 'none';
                return (
                  <Rect
                    key={item.id}
                    x={item.x ?? 0}
                    y={item.y ?? 0}
                    width={item.width ?? 0}
                    height={item.height ?? 0}
                    stroke={strokeColor}
                    strokeWidth={isSelected ? sw + 2 : sw}
                    strokeDasharray={isSelected ? '6,4' : undefined}
                    fill={fillVal}
                    rx={4}
                  />
                );
              }

              if (item.type === 'circle') {
                const r = item.radius ?? item.width ?? 20;
                const fillVal =
                  item.fill && item.fill !== 'transparent' ? item.fill : 'none';
                return (
                  <Circle
                    key={item.id}
                    cx={item.x ?? 0}
                    cy={item.y ?? 0}
                    r={r}
                    stroke={strokeColor}
                    strokeWidth={isSelected ? sw + 2 : sw}
                    strokeDasharray={isSelected ? '6,4' : undefined}
                    fill={fillVal}
                  />
                );
              }

              if (item.type === 'arrow') {
                const x1 = item.points?.[0] ?? item.x ?? 0;
                const y1 = item.points?.[1] ?? item.y ?? 0;
                const x2 = item.points?.[2] ?? item.x2 ?? x1;
                const y2 = item.points?.[3] ?? item.y2 ?? y1;
                const angle = Math.atan2(y2 - y1, x2 - x1);
                const headLen = Math.max(10, sw * 2.5);
                const hx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
                const hy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
                const hx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
                const hy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
                return (
                  <G key={item.id}>
                    <Line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={strokeColor}
                      strokeWidth={sw}
                      strokeLinecap="round"
                    />
                    <Polygon
                      points={`${x2},${y2} ${hx1},${hy1} ${hx2},${hy2}`}
                      fill={strokeColor}
                      stroke={strokeColor}
                      strokeWidth={1}
                    />
                  </G>
                );
              }

              return null;
            })}

            {/* Current In-Progress Drawing Shape */}
            {currentShape && currentShape.type === 'line' && Array.isArray(currentShape.points) && (
              <Path
                d={currentShape.points
                  .reduce<string[]>((acc, val, idx) => {
                    if (idx % 2 === 0 && typeof currentShape.points?.[idx + 1] === 'number') {
                      acc.push(
                        `${idx === 0 ? 'M' : 'L'}${val.toFixed(1)},${currentShape.points[
                          idx + 1
                        ].toFixed(1)}`
                      );
                    }
                    return acc;
                  }, [])
                  .join(' ')}
                stroke={currentShape.stroke || '#2563eb'}
                strokeWidth={currentShape.strokeWidth || 4}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                opacity={currentShape.opacity ?? 1}
              />
            )}

            {currentShape && currentShape.type === 'rect' && (
              <Rect
                x={Math.min(currentShape.startX ?? 0, currentShape.endX ?? 0)}
                y={Math.min(currentShape.startY ?? 0, currentShape.endY ?? 0)}
                width={Math.abs((currentShape.endX ?? 0) - (currentShape.startX ?? 0))}
                height={Math.abs((currentShape.endY ?? 0) - (currentShape.startY ?? 0))}
                stroke={currentShape.stroke || '#2563eb'}
                strokeWidth={currentShape.strokeWidth || 4}
                fill="none"
                rx={4}
              />
            )}

            {currentShape && currentShape.type === 'circle' && (
              <Circle
                cx={((currentShape.startX ?? 0) + (currentShape.endX ?? 0)) / 2}
                cy={((currentShape.startY ?? 0) + (currentShape.endY ?? 0)) / 2}
                r={
                  Math.hypot(
                    (currentShape.endX ?? 0) - (currentShape.startX ?? 0),
                    (currentShape.endY ?? 0) - (currentShape.startY ?? 0)
                  ) / 2
                }
                stroke={currentShape.stroke || '#2563eb'}
                strokeWidth={currentShape.strokeWidth || 4}
                fill="none"
              />
            )}

            {currentShape && currentShape.type === 'arrow' && (() => {
              const sx = currentShape.startX ?? 0;
              const sy = currentShape.startY ?? 0;
              const ex = currentShape.endX ?? sx;
              const ey = currentShape.endY ?? sy;
              const angle = Math.atan2(ey - sy, ex - sx);
              const headLen = Math.max(10, (currentShape.strokeWidth || 4) * 2.5);
              const hx1 = ex - headLen * Math.cos(angle - Math.PI / 6);
              const hy1 = ey - headLen * Math.sin(angle - Math.PI / 6);
              const hx2 = ex - headLen * Math.cos(angle + Math.PI / 6);
              const hy2 = ey - headLen * Math.sin(angle + Math.PI / 6);
              return (
                <G>
                  <Line
                    x1={sx}
                    y1={sy}
                    x2={ex}
                    y2={ey}
                    stroke={currentShape.stroke || '#2563eb'}
                    strokeWidth={currentShape.strokeWidth || 4}
                    strokeLinecap="round"
                  />
                  <Polygon
                    points={`${ex},${ey} ${hx1},${hy1} ${hx2},${hy2}`}
                    fill={currentShape.stroke || '#2563eb'}
                  />
                </G>
              );
            })()}

            {/* Transient Laser Pointer Dots */}
            {laserPoints.map((pt, idx) => (
              <Circle
                key={`${pt.id}-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={6}
                fill="#f43f5e"
                opacity={0.4 + ((idx + 1) / Math.max(1, laserPoints.length)) * 0.6}
              />
            ))}
          </G>
        </Svg>

        {/* Uploaded Images, Sticky Notes, & Text Elements (Scaled & Panned in Sync) */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {visualElements.map((el) => {
            const isSelected = selectedId === el.id;
            const left = (el.x ?? 0) * scale + stagePos.x;
            const top = (el.y ?? 0) * scale + stagePos.y;

            if (el.type === 'image') {
              const w = Math.max(40, el.width || 280) * scale;
              const h = Math.max(40, el.height || 200) * scale;
              const uri = resolveWhiteboardImageUri(el.src);
              return (
                <View
                  key={el.id}
                  style={[
                    styles.imageNode,
                    { left, top, width: w, height: h },
                    isSelected && styles.imageNodeSelected,
                  ]}
                >
                  {uri ? (
                    <Image
                      source={{ uri }}
                      style={styles.imageNodeInner}
                      resizeMode="stretch"
                    />
                  ) : (
                    <View style={styles.imagePlaceholder}>
                      <Text style={styles.imagePlaceholderText}>Image unavailable</Text>
                    </View>
                  )}
                  {isSelected && canEdit && tool === 'select' && (
                    <View style={styles.resizeHandle} />
                  )}
                </View>
              );
            }

            if (el.type === 'sticky') {
              const w = (el.width || 160) * scale;
              const h = (el.height || 130) * scale;
              const bg = el.fill || el.bgColor || '#fef08a';
              return (
                <View
                  key={el.id}
                  style={[
                    styles.stickyNoteCard,
                    {
                      left,
                      top,
                      width: w,
                      minHeight: h,
                      backgroundColor: bg,
                    },
                    isSelected && styles.stickyNoteSelected,
                  ]}
                >
                  <View style={styles.stickyAccentBar} />
                  <Text
                    style={[
                      styles.stickyNoteText,
                      { fontSize: Math.max(9, Math.round(13 * scale)) },
                    ]}
                  >
                    {el.text || 'Sticky Note'}
                  </Text>
                </View>
              );
            }

            if (el.type === 'text') {
              const w = (el.width || 200) * scale;
              const h = (el.height || 45) * scale;
              const textColor = el.fill || el.color || '#ffffff';
              const fontSize = Math.max(11, Math.round((el.fontSize || 18) * scale));
              return (
                <View
                  key={el.id}
                  style={[
                    styles.textNode,
                    { left, top, minWidth: w, minHeight: h },
                    isSelected && styles.textNodeSelected,
                  ]}
                >
                  <Text style={{ color: textColor, fontSize, fontWeight: '600' }}>
                    {el.text || 'Text'}
                  </Text>
                </View>
              );
            }

            return null;
          })}

          {/* Remote Collaborator Live Cursors */}
          {Object.entries(remoteCursors).map(([id, cursor]) => (
            <View
              key={id}
              style={[
                styles.remoteCursorWrap,
                {
                  left: cursor.x * scale + stagePos.x,
                  top: cursor.y * scale + stagePos.y,
                },
              ]}
            >
              <MousePointer2 size={14} color={cursor.color} fill={cursor.color} />
              <View style={[styles.remoteCursorBadge, { backgroundColor: cursor.color }]}>
                <Text style={styles.remoteCursorName} numberOfLines={1}>
                  {cursor.name}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Empty Canvas Guidance */}
        {elements.length === 0 && !currentShape && !isLoading && (
          <View style={styles.emptyPromptWrap} pointerEvents="none">
            <PenTool size={34} color="#334155" strokeWidth={1.6} />
            <Text style={styles.emptyPromptTitle}>Collaborative Whiteboard</Text>
            <Text style={styles.emptyPromptSubtitle}>
              Draw freely, add shapes, sticky notes, text, images, or point with the laser
            </Text>
          </View>
        )}

        {/* Contextual Selected Element Edit Pill (Bottom-Right) */}
        {selectedElement && canEdit && (
          <View style={styles.selectionActionPill}>
            {(selectedElement.type === 'sticky' || selectedElement.type === 'text') && (
              <TouchableOpacity
                style={styles.selectionActionBtn}
                onPress={() => openElementEditor(selectedElement)}
              >
                <Edit3 size={13} color="#38BDF8" />
                <Text style={styles.selectionActionText}>Edit</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.selectionActionBtn, styles.selectionDeleteBtn]}
              onPress={handleDeleteSelected}
            >
              <Trash2 size={13} color="#FCA5A5" />
              <Text style={[styles.selectionActionText, { color: '#FCA5A5' }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Bottom-Left Zoom & Reset Controls */}
        <View style={styles.zoomBar}>
          <TouchableOpacity
            style={styles.zoomBtn}
            onPress={() => setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))))}
          >
            <Minus size={13} color="#CBD5E1" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.zoomResetBtn}
            onPress={() => {
              setScale(1);
              setStagePos({ x: 0, y: 0 });
            }}
          >
            <Text style={styles.zoomResetText}>{Math.round(scale * 100)}%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.zoomBtn}
            onPress={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
          >
            <Plus size={13} color="#CBD5E1" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Sticky Note / Text Inline Editor Modal */}
      <Modal
        visible={isTextModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsTextModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.stickyDialogCard}>
            <View style={styles.stickyDialogHeader}>
              <View style={styles.stickyDialogTitleRow}>
                {editingKind === 'text' ? (
                  <Type size={18} color="#38BDF8" />
                ) : (
                  <StickyNote size={18} color="#FBBF24" />
                )}
                <Text style={styles.stickyDialogTitle}>
                  {editingKind === 'text' ? 'Edit Canvas Text' : 'Edit Sticky Note'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsTextModalOpen(false)}
                style={styles.closeBtn}
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.stickyTextInput,
                editingKind === 'sticky'
                  ? { backgroundColor: editingBgColor, color: '#1E293B', borderColor: '#F59E0B' }
                  : styles.darkTextInput,
              ]}
              placeholder={
                editingKind === 'sticky' ? 'Write note here...' : 'Type canvas text here...'
              }
              placeholderTextColor={editingKind === 'sticky' ? '#64748B' : '#94A3B8'}
              multiline
              numberOfLines={4}
              value={editingContent}
              onChangeText={setEditingContent}
              autoFocus
            />

            <View style={styles.stickyDialogFooter}>
              <TouchableOpacity
                style={styles.stickyCancelBtn}
                onPress={() => setIsTextModalOpen(false)}
              >
                <Text style={styles.stickyCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.stickyAddBtn} onPress={handleSaveTextModal}>
                <Check size={14} color="#FFFFFF" />
                <Text style={styles.stickyAddText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#020617',
  },
  headerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
    gap: 8,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
  },
  canvasTitleText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#F8FAFC',
  },
  canvasSubtitleText: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  viewOnlyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.35)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
  },
  viewOnlyText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#FCD34D',
  },
  actionBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnDisabled: {
    opacity: 0.35,
  },
  clearBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  deleteBtn: {
    backgroundColor: '#E11D48',
    borderColor: '#FB7185',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    gap: 4,
  },
  saveBtnDisabled: {
    opacity: 0.5,
  },
  saveBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  toolbarCard: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
    gap: 7,
  },
  toolsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 8,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    gap: 4,
  },
  toolChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#3B82F6',
  },
  toolChipActiveAmber: {
    backgroundColor: '#F59E0B',
    borderColor: '#FBBF24',
  },
  toolChipActiveRose: {
    backgroundColor: '#E11D48',
    borderColor: '#F43F5E',
  },
  toolChipText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#CBD5E1',
  },
  toolChipTextActive: {
    color: '#FFFFFF',
  },
  toolChipTextDark: {
    color: '#0F172A',
    fontWeight: theme.typography.weights.bold,
  },
  propertiesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  colorPalette: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  swatchDot: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  swatchDotSelected: {
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    transform: [{ scale: 1.18 }],
  },
  strokeSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  strokeBtn: {
    width: 26,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  strokeBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
    borderColor: '#38BDF8',
  },
  strokeBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#94A3B8',
  },
  strokeBtnTextActive: {
    color: '#FFFFFF',
  },
  canvasContainer: {
    flex: 1,
    backgroundColor: '#0D1527',
    position: 'relative',
    overflow: 'hidden',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(13, 21, 39, 0.85)',
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 8,
  },
  stickyNoteCard: {
    position: 'absolute',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.18)',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 2, height: 3 },
        shadowOpacity: 0.3,
        shadowRadius: 6,
      },
      android: {
        elevation: 5,
      },
    }),
  },
  stickyNoteSelected: {
    borderWidth: 2,
    borderColor: '#3B82F6',
  },
  stickyAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  stickyNoteText: {
    color: '#1E293B',
    lineHeight: 18,
    fontWeight: theme.typography.weights.medium,
  },
  textNode: {
    position: 'absolute',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  textNodeSelected: {
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    borderStyle: 'dashed',
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
  },
  imageNode: {
    position: 'absolute',
    borderRadius: 6,
    overflow: 'visible',
  },
  imageNodeSelected: {
    borderWidth: 2,
    borderColor: '#38BDF8',
    borderStyle: 'dashed',
  },
  imageNodeInner: {
    width: '100%',
    height: '100%',
    borderRadius: 5,
  },
  imagePlaceholder: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#475569',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  imagePlaceholderText: {
    color: '#94A3B8',
    fontSize: 11,
  },
  resizeHandle: {
    position: 'absolute',
    right: -7,
    bottom: -7,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#38BDF8',
    borderWidth: 2,
    borderColor: '#0F172A',
  },
  remoteCursorWrap: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  remoteCursorBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  remoteCursorName: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
    maxWidth: 100,
  },
  emptyPromptWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyPromptTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
    marginTop: 10,
  },
  emptyPromptSubtitle: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  selectionActionPill: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  selectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    gap: 4,
  },
  selectionDeleteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
  },
  selectionActionText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#38BDF8',
  },
  zoomBar: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 10,
    padding: 3,
    gap: 2,
  },
  zoomBtn: {
    width: 28,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomResetBtn: {
    paddingHorizontal: 8,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomResetText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#E2E8F0',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  stickyDialogCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  stickyDialogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  stickyDialogTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stickyDialogTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#F8FAFC',
  },
  closeBtn: {
    padding: 4,
  },
  stickyTextInput: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    height: 110,
    textAlignVertical: 'top',
  },
  darkTextInput: {
    backgroundColor: '#1E293B',
    borderColor: '#3B82F6',
    color: '#F8FAFC',
  },
  stickyDialogFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 14,
    gap: 10,
  },
  stickyCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  stickyCancelText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.medium,
    color: '#94A3B8',
  },
  stickyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 4,
  },
  stickyAddText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
});

import React, { useState, useRef, useEffect } from 'react';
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
  PanResponderGestureState,
  Modal,
  Platform,
} from 'react-native';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import {
  PenTool,
  Sparkles,
  Square,
  Circle as CircleIcon,
  StickyNote,
  RotateCcw,
  RotateCw,
  Trash2,
  Save,
  Check,
  X,
  Type,
} from 'lucide-react-native';
import { saveMeetingWhiteboard, getMeetingWhiteboard } from '../../api/meetingApi';
import { theme } from '../../constants/theme';

export interface DrawItem {
  id: string;
  type: 'path' | 'rect' | 'circle' | 'sticky';
  d?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color: string;
  strokeWidth: number;
  opacity: number;
  text?: string;
  bgColor?: string;
}

interface WhiteboardCanvasProps {
  meetingId?: number | null;
  meetingTitle?: string;
  initialCanvasData?: string;
  onSaveSuccess?: () => void;
  style?: any;
  showHeader?: boolean;
}

const COLOR_SWATCHES = [
  '#2563EB', // Blue
  '#10B981', // Green
  '#EF4444', // Red
  '#F59E0B', // Amber
  '#8B5CF6', // Purple
  '#06B6D4', // Cyan
  '#EC4899', // Pink
  '#0F172A', // Dark Slate
];

const STROKE_SIZES = [2, 4, 8, 14];

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  meetingId,
  meetingTitle,
  initialCanvasData,
  onSaveSuccess,
  style,
  showHeader = true,
}) => {
  const [elements, setElements] = useState<DrawItem[]>([]);
  const [undoStack, setUndoStack] = useState<DrawItem[][]>([]);
  const [redoStack, setRedoStack] = useState<DrawItem[][]>([]);

  // Active Tool: 'pen' | 'highlighter' | 'rect' | 'circle' | 'sticky' | 'eraser'
  const [activeTool, setActiveTool] = useState<
    'pen' | 'highlighter' | 'rect' | 'circle' | 'sticky' | 'eraser'
  >('pen');
  const [selectedColor, setSelectedColor] = useState('#2563EB');
  const [selectedWidth, setSelectedWidth] = useState(4);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Active Drawing Reference
  const currentShapeRef = useRef<{
    startX: number;
    startY: number;
    path: string;
  }>({ startX: 0, startY: 0, path: '' });

  const [previewShape, setPreviewShape] = useState<DrawItem | null>(null);

  // Sticky Note Dialog
  const [isStickyModalOpen, setIsStickyModalOpen] = useState(false);
  const [stickyText, setStickyText] = useState('');
  const [stickyCoord, setStickyCoord] = useState<{ x: number; y: number }>({ x: 100, y: 100 });
  const [editingStickyId, setEditingStickyId] = useState<string | null>(null);

  // Load existing whiteboard data if available
  useEffect(() => {
    if (initialCanvasData) {
      try {
        const parsed = JSON.parse(initialCanvasData);
        if (Array.isArray(parsed)) {
          setElements(parsed);
          setUndoStack([parsed]);
          return;
        }
      } catch {}
    }

    if (meetingId && meetingId > 0) {
      loadWhiteboard(meetingId);
    }
  }, [meetingId, initialCanvasData]);

  const loadWhiteboard = async (id: number) => {
    try {
      setIsLoading(true);
      const res = await getMeetingWhiteboard(id);
      const wb = (res as any).whiteboard || res.data?.whiteboard;
      if (res.success && wb?.canvas_data) {
        const raw = wb.canvas_data;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
          setElements(parsed);
          setUndoStack([parsed]);
        }
      }
    } catch {
      // Quiet fallback
    } finally {
      setIsLoading(false);
    }
  };

  const pushState = (newElements: DrawItem[]) => {
    setUndoStack((prev) => [...prev, elements]);
    setRedoStack([]);
    setElements(newElements);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((prev) => [...prev, elements]);
    setUndoStack((prev) => prev.slice(0, -1));
    setElements(previous);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((prev) => [...prev, elements]);
    setRedoStack((prev) => prev.slice(0, -1));
    setElements(next);
  };

  const handleClear = () => {
    if (elements.length === 0) return;
    Alert.alert('Clear Whiteboard', 'Are you sure you want to erase all drawings?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear All',
        style: 'destructive',
        onPress: () => {
          pushState([]);
        },
      },
    ]);
  };

  const handleSave = async () => {
    if (!meetingId || meetingId <= 0) {
      Alert.alert('Studio Saved', 'Canvas artwork preserved for this session.');
      return;
    }

    try {
      setIsSaving(true);
      const canvasStr = JSON.stringify(elements);
      const res = await saveMeetingWhiteboard(meetingId, {
        canvas_data: canvasStr,
        title: meetingTitle ? `${meetingTitle} - Whiteboard` : undefined,
      });

      if (res.success) {
        Alert.alert('Success', 'Whiteboard saved successfully to meeting record.');
        onSaveSuccess?.();
      } else {
        Alert.alert('Notice', res.message || 'Could not save whiteboard.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Save failed');
    } finally {
      setIsSaving(false);
    }
  };

  // Sticky Note Handler
  const handleSaveSticky = () => {
    if (!stickyText.trim()) {
      setIsStickyModalOpen(false);
      return;
    }

    if (editingStickyId) {
      const updated = elements.map((el) =>
        el.id === editingStickyId ? { ...el, text: stickyText.trim() } : el
      );
      pushState(updated);
    } else {
      const newSticky: DrawItem = {
        id: `sticky-${Date.now()}`,
        type: 'sticky',
        x: Math.max(10, stickyCoord.x - 60),
        y: Math.max(10, stickyCoord.y - 40),
        width: 130,
        height: 90,
        color: '#1E293B',
        bgColor: '#FEF08A', // Pastel yellow
        strokeWidth: 1,
        opacity: 1,
        text: stickyText.trim(),
      };
      pushState([...elements, newSticky]);
    }

    setIsStickyModalOpen(false);
    setStickyText('');
    setEditingStickyId(null);
  };

  // PanResponder for Interactive Canvas Gestures
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt: GestureResponderEvent) => {
        const { locationX, locationY } = evt.nativeEvent;
        currentShapeRef.current = {
          startX: locationX,
          startY: locationY,
          path: `M${locationX.toFixed(1)},${locationY.toFixed(1)}`,
        };

        if (activeTool === 'sticky') {
          setStickyCoord({ x: locationX, y: locationY });
          setEditingStickyId(null);
          setStickyText('');
          setIsStickyModalOpen(true);
        }
      },
      onPanResponderMove: (evt: GestureResponderEvent, _gestureState: PanResponderGestureState) => {
        const { locationX, locationY } = evt.nativeEvent;
        const { startX, startY } = currentShapeRef.current;

        if (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser') {
          currentShapeRef.current.path += ` L${locationX.toFixed(1)},${locationY.toFixed(1)}`;
          setPreviewShape({
            id: 'preview',
            type: 'path',
            d: currentShapeRef.current.path,
            color: activeTool === 'eraser' ? '#FFFFFF' : selectedColor,
            strokeWidth:
              activeTool === 'eraser' ? 24 : activeTool === 'highlighter' ? 16 : selectedWidth,
            opacity: activeTool === 'highlighter' ? 0.35 : 1,
          });
        } else if (activeTool === 'rect') {
          const x = Math.min(startX, locationX);
          const y = Math.min(startY, locationY);
          const width = Math.abs(locationX - startX);
          const height = Math.abs(locationY - startY);

          setPreviewShape({
            id: 'preview',
            type: 'rect',
            x,
            y,
            width,
            height,
            color: selectedColor,
            strokeWidth: selectedWidth,
            opacity: 1,
          });
        } else if (activeTool === 'circle') {
          const radius = Math.sqrt(
            Math.pow(locationX - startX, 2) + Math.pow(locationY - startY, 2)
          );
          setPreviewShape({
            id: 'preview',
            type: 'circle',
            x: startX,
            y: startY,
            width: radius, // Using width as radius
            height: radius,
            color: selectedColor,
            strokeWidth: selectedWidth,
            opacity: 1,
          });
        }
      },
      onPanResponderRelease: () => {
        if (previewShape && activeTool !== 'sticky') {
          const finalItem: DrawItem = {
            ...previewShape,
            id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          };
          pushState([...elements, finalItem]);
        }
        setPreviewShape(null);
        currentShapeRef.current = { startX: 0, startY: 0, path: '' };
      },
    })
  ).current;

  return (
    <View style={[styles.container, style]}>
      {/* Header bar */}
      {showHeader && (
        <View style={styles.headerBar}>
          <View style={styles.titleGroup}>
            <Text style={styles.canvasTitleText} numberOfLines={1}>
              {meetingTitle || 'Whiteboard Studio'}
            </Text>
            <Text style={styles.canvasSubtitleText}>
              Interactive Drawing, Shapes & Sticky Notes
            </Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[styles.actionBtn, undoStack.length === 0 && styles.actionBtnDisabled]}
              onPress={handleUndo}
              disabled={undoStack.length === 0}
              accessibilityLabel="Undo"
            >
              <RotateCcw size={16} color={undoStack.length === 0 ? '#94A3B8' : '#334155'} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, redoStack.length === 0 && styles.actionBtnDisabled]}
              onPress={handleRedo}
              disabled={redoStack.length === 0}
              accessibilityLabel="Redo"
            >
              <RotateCw size={16} color={redoStack.length === 0 ? '#94A3B8' : '#334155'} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, styles.clearBtn]}
              onPress={handleClear}
              accessibilityLabel="Clear"
            >
              <Trash2 size={16} color="#EF4444" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Save size={14} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>Save</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Floating Toolbar */}
      <View style={styles.toolbarCard}>
        {/* Row 1: Tool Selection Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolsScroll}
        >
          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'pen' && styles.toolChipActive]}
            onPress={() => setActiveTool('pen')}
          >
            <PenTool size={13} color={activeTool === 'pen' ? '#FFFFFF' : '#475569'} />
            <Text style={[styles.toolChipText, activeTool === 'pen' && styles.toolChipTextActive]}>
              Pen
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'highlighter' && styles.toolChipActive]}
            onPress={() => setActiveTool('highlighter')}
          >
            <Sparkles size={13} color={activeTool === 'highlighter' ? '#FFFFFF' : '#475569'} />
            <Text
              style={[
                styles.toolChipText,
                activeTool === 'highlighter' && styles.toolChipTextActive,
              ]}
            >
              Highlight
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'rect' && styles.toolChipActive]}
            onPress={() => setActiveTool('rect')}
          >
            <Square size={13} color={activeTool === 'rect' ? '#FFFFFF' : '#475569'} />
            <Text style={[styles.toolChipText, activeTool === 'rect' && styles.toolChipTextActive]}>
              Rect
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'circle' && styles.toolChipActive]}
            onPress={() => setActiveTool('circle')}
          >
            <CircleIcon size={13} color={activeTool === 'circle' ? '#FFFFFF' : '#475569'} />
            <Text
              style={[styles.toolChipText, activeTool === 'circle' && styles.toolChipTextActive]}
            >
              Circle
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'sticky' && styles.toolChipActive]}
            onPress={() => setActiveTool('sticky')}
          >
            <StickyNote size={13} color={activeTool === 'sticky' ? '#FFFFFF' : '#475569'} />
            <Text
              style={[styles.toolChipText, activeTool === 'sticky' && styles.toolChipTextActive]}
            >
              Sticky
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolChip, activeTool === 'eraser' && styles.toolChipActive]}
            onPress={() => setActiveTool('eraser')}
          >
            <Text
              style={[styles.toolChipText, activeTool === 'eraser' && styles.toolChipTextActive]}
            >
              Eraser
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Row 2: Color Swatches & Stroke Widths */}
        <View style={styles.propertiesRow}>
          {/* Swatches */}
          <View style={styles.colorPalette}>
            {COLOR_SWATCHES.map((color) => (
              <TouchableOpacity
                key={color}
                style={[
                  styles.swatchDot,
                  { backgroundColor: color },
                  selectedColor === color && styles.swatchDotSelected,
                ]}
                onPress={() => setSelectedColor(color)}
              />
            ))}
          </View>

          {/* Stroke Width Selector */}
          <View style={styles.strokeSelector}>
            {STROKE_SIZES.map((size) => (
              <TouchableOpacity
                key={size}
                style={[
                  styles.strokeCircleWrap,
                  selectedWidth === size && styles.strokeCircleWrapActive,
                ]}
                onPress={() => setSelectedWidth(size)}
              >
                <View
                  style={[
                    styles.strokeCircleInner,
                    {
                      width: Math.min(16, size * 2),
                      height: Math.min(16, size * 2),
                      borderRadius: Math.min(16, size * 2) / 2,
                    },
                  ]}
                />
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* SVG Canvas Area */}
      <View style={styles.canvasContainer} {...panResponder.panHandlers}>
        {isLoading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Loading whiteboard elements...</Text>
          </View>
        )}

        <Svg style={StyleSheet.absoluteFill}>
          {/* Render Committed Elements */}
          {elements.map((item) => {
            if (item.type === 'path' && item.d) {
              return (
                <Path
                  key={item.id}
                  d={item.d}
                  stroke={item.color}
                  strokeWidth={item.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity={item.opacity}
                />
              );
            }
            if (item.type === 'rect') {
              return (
                <Rect
                  key={item.id}
                  x={item.x}
                  y={item.y}
                  width={item.width}
                  height={item.height}
                  stroke={item.color}
                  strokeWidth={item.strokeWidth}
                  fill={item.color}
                  fillOpacity={0.08}
                  rx={8}
                />
              );
            }
            if (item.type === 'circle') {
              return (
                <Circle
                  key={item.id}
                  cx={item.x}
                  cy={item.y}
                  r={item.width}
                  stroke={item.color}
                  strokeWidth={item.strokeWidth}
                  fill={item.color}
                  fillOpacity={0.08}
                />
              );
            }
            return null;
          })}

          {/* Render Realtime Preview Shape */}
          {previewShape && (
            <>
              {previewShape.type === 'path' && previewShape.d && (
                <Path
                  d={previewShape.d}
                  stroke={previewShape.color}
                  strokeWidth={previewShape.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity={previewShape.opacity}
                />
              )}
              {previewShape.type === 'rect' && (
                <Rect
                  x={previewShape.x}
                  y={previewShape.y}
                  width={previewShape.width}
                  height={previewShape.height}
                  stroke={previewShape.color}
                  strokeWidth={previewShape.strokeWidth}
                  fill={previewShape.color}
                  fillOpacity={0.12}
                  strokeDasharray="6,4"
                  rx={8}
                />
              )}
              {previewShape.type === 'circle' && (
                <Circle
                  cx={previewShape.x}
                  cy={previewShape.y}
                  r={previewShape.width}
                  stroke={previewShape.color}
                  strokeWidth={previewShape.strokeWidth}
                  fill={previewShape.color}
                  fillOpacity={0.12}
                  strokeDasharray="6,4"
                />
              )}
            </>
          )}
        </Svg>

        {/* Sticky Notes Rendered as Native Elements Over SVG */}
        {elements
          .filter((el) => el.type === 'sticky')
          .map((sticky) => (
            <TouchableOpacity
              key={sticky.id}
              style={[
                styles.stickyNoteCard,
                {
                  left: sticky.x,
                  top: sticky.y,
                  width: sticky.width,
                  minHeight: sticky.height,
                  backgroundColor: sticky.bgColor || '#FEF08A',
                },
              ]}
              onPress={() => {
                setEditingStickyId(sticky.id);
                setStickyText(sticky.text || '');
                setIsStickyModalOpen(true);
              }}
              activeOpacity={0.9}
            >
              <Text style={styles.stickyNoteText} numberOfLines={5}>
                {sticky.text}
              </Text>
            </TouchableOpacity>
          ))}

        {/* Empty Canvas Guidance */}
        {elements.length === 0 && !previewShape && (
          <View style={styles.emptyPromptWrap} pointerEvents="none">
            <PenTool size={36} color="#CBD5E1" strokeWidth={1.5} />
            <Text style={styles.emptyPromptTitle}>Interactive Whiteboard Canvas</Text>
            <Text style={styles.emptyPromptSubtitle}>
              Draw lines, add rectangles, circles or tap Sticky to create notes
            </Text>
          </View>
        )}
      </View>

      {/* Sticky Note Edit Dialog */}
      <Modal
        visible={isStickyModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsStickyModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.stickyDialogCard}>
            <View style={styles.stickyDialogHeader}>
              <View style={styles.stickyDialogTitleRow}>
                <StickyNote size={18} color="#D97706" />
                <Text style={styles.stickyDialogTitle}>
                  {editingStickyId ? 'Edit Sticky Note' : 'New Sticky Note'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsStickyModalOpen(false)}
                style={styles.closeBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.stickyTextInput}
              placeholder="Type your thought, brainstorm or action point..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={stickyText}
              onChangeText={setStickyText}
              autoFocus
            />

            <View style={styles.stickyDialogFooter}>
              <TouchableOpacity
                style={styles.stickyCancelBtn}
                onPress={() => setIsStickyModalOpen(false)}
              >
                <Text style={styles.stickyCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.stickyAddBtn} onPress={handleSaveSticky}>
                <Check size={14} color="#FFFFFF" />
                <Text style={styles.stickyAddText}>
                  {editingStickyId ? 'Update Note' : 'Place Note'}
                </Text>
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
    backgroundColor: '#FFFFFF',
  },
  headerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  titleGroup: {
    flex: 1,
  },
  canvasTitleText: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  canvasSubtitleText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnDisabled: {
    opacity: 0.4,
  },
  clearBtn: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  toolbarCard: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  toolsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 10,
  },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  toolChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  toolChipText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  toolChipTextActive: {
    color: '#FFFFFF',
  },
  propertiesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  colorPalette: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  swatchDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  swatchDotSelected: {
    borderWidth: 2.5,
    borderColor: '#0F172A',
    transform: [{ scale: 1.2 }],
  },
  strokeSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  strokeCircleWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  strokeCircleWrapActive: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  strokeCircleInner: {
    backgroundColor: '#1E293B',
  },
  canvasContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    position: 'relative',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },
  stickyNoteCard: {
    position: 'absolute',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE047',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  stickyNoteText: {
    fontSize: 11,
    color: '#1E293B',
    lineHeight: 15,
    fontWeight: theme.typography.weights.medium,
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
    color: '#94A3B8',
    marginTop: 10,
  },
  emptyPromptSubtitle: {
    fontSize: 12,
    color: '#CBD5E1',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  stickyDialogCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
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
    color: '#0F172A',
  },
  closeBtn: {
    padding: 4,
  },
  stickyTextInput: {
    backgroundColor: '#FEF9C3',
    borderColor: '#FDE047',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    color: '#1E293B',
    height: 100,
    textAlignVertical: 'top',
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
    color: '#64748B',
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

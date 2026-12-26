import React, { useState, useRef, useEffect, useCallback } from "react";
import { Stage, Layer, Line, Rect, Circle, Arrow, Text, Group, Image as KonvaImage } from "react-konva";
import toast from "react-hot-toast";
import { saveMeetingWhiteboard, getMeetingWhiteboard, uploadWhiteboardImage } from "../../api/meetingApi";
import { apiClient } from "../../api/authApi";

const cloneElements = (list) => JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));

const resolveWhiteboardImageSrc = (src) => {
    if (!src || typeof src !== "string") return "";
    if (src.startsWith("data:") || src.startsWith("blob:")) return src;

    const apiBase = apiClient?.defaults?.baseURL || "";
    const backendOrigin = apiBase ? apiBase.replace(/\/api\/?$/, "") : "";

    if (src.startsWith("/uploads/")) {
        return backendOrigin ? `${backendOrigin}${src}` : src;
    }

    if (
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
        /^https?:\/\/interlink\.jeenhost\.in\/uploads\//i.test(src)
    ) {
        return src.replace(/^https?:\/\/interlink\.jeenhost\.in\/uploads\//i, `${backendOrigin || "http://localhost:5000"}/uploads/`);
    }

    return src;
};

function WhiteboardImageNode({
    el,
    isSelected,
    canEdit,
    tool,
    onInteract,
    onErase,
    onDragEndPos,
    onResizeEndSize
}) {
    const [imgObj, setImgObj] = useState(null);
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        const resolved = resolveWhiteboardImageSrc(el.src);
        if (!resolved) {
            setImgObj(null);
            return;
        }
        let cancelled = false;
        const img = new window.Image();
        if (/^https?:\/\//i.test(resolved)) {
            img.crossOrigin = "anonymous";
        }
        img.onload = () => {
            if (!cancelled) {
                setLoadError(false);
                setImgObj(img);
            }
        };
        img.onerror = () => {
            if (!cancelled) {
                setLoadError(true);
                setImgObj(null);
            }
        };
        img.src = resolved;
        return () => {
            cancelled = true;
        };
    }, [el.src]);

    const w = Math.max(40, Number(el.width) || 280);
    const h = Math.max(40, Number(el.height) || 200);
    const aspect = w / h;

    return (
        <Group
            x={el.x}
            y={el.y}
            draggable={canEdit && tool === "select"}
            onClick={onInteract}
            onTap={onInteract}
            onMouseEnter={() => {
                if (tool === "eraser" && onErase) {
                    onErase(el.id);
                }
            }}
            onDragEnd={(e) => {
                onDragEndPos(el.id, e.target.x(), e.target.y());
            }}
        >
            {imgObj ? (
                <KonvaImage image={imgObj} width={w} height={h} cornerRadius={6} />
            ) : (
                <Group>
                    <Rect
                        width={w}
                        height={h}
                        fill="#1e293b"
                        stroke="#475569"
                        strokeWidth={1.5}
                        dash={[6, 4]}
                        cornerRadius={6}
                    />
                    <Text
                        x={12}
                        y={h / 2 - 8}
                        width={w - 24}
                        align="center"
                        text={loadError ? "Failed to load image" : "Loading image..."}
                        fill="#94a3b8"
                        fontSize={12}
                    />
                </Group>
            )}
            {isSelected && (
                <>
                    <Rect
                        width={w}
                        height={h}
                        stroke="#38bdf8"
                        strokeWidth={2}
                        dash={[6, 4]}
                        cornerRadius={6}
                        listening={false}
                    />
                    {canEdit && tool === "select" && (
                        <Circle
                            x={w}
                            y={h}
                            radius={7}
                            fill="#38bdf8"
                            stroke="#0f172a"
                            strokeWidth={2}
                            draggable
                            onClick={(e) => {
                                e.cancelBubble = true;
                            }}
                            onDragStart={(e) => {
                                e.cancelBubble = true;
                            }}
                            onDragMove={(e) => {
                                e.cancelBubble = true;
                            }}
                            onDragEnd={(e) => {
                                e.cancelBubble = true;
                                const rawW = Math.max(48, e.target.x());
                                const rawH = Math.max(48, Math.round(rawW / (aspect || 1)));
                                e.target.position({ x: rawW, y: rawH });
                                onResizeEndSize(el.id, Math.round(rawW), Math.round(rawH));
                            }}
                        />
                    )}
                </>
            )}
        </Group>
    );
}

export default function MeetingWhiteboard({
    roomCode,
    meetingId,
    projectId,
    socket,
    currentUser,
    canEdit = true,
    isVisible = true
}) {
    const stageRef = useRef(null);
    const containerRef = useRef(null);
    const textareaRef = useRef(null);
    const fileInputRef = useRef(null);

    // Canvas Dimensions
    const [dimensions, setDimensions] = useState({ width: 1200, height: 800 });

    // Drawing Elements & Synchronous History Refs (Single Source of Truth)
    const [elements, setElements] = useState([]);
    const elementsRef = useRef([]);
    const historyRef = useRef({ entries: [[]], step: 0 });
    const [historyUi, setHistoryUi] = useState({ canUndo: false, canRedo: false });
    const hasReceivedSyncRef = useRef(false);
    const hasLocalMutationRef = useRef(false);

    // Selection & Editing State
    const [selectedId, setSelectedId] = useState(null);
    const [editingText, setEditingText] = useState(null);
    const [uploadingImage, setUploadingImage] = useState(false);

    // Active Tool State
    // tools: 'select', 'pan', 'pen', 'highlighter', 'rect', 'circle', 'arrow', 'text', 'sticky', 'eraser', 'laser'
    const [tool, setTool] = useState("pen");
    const [color, setColor] = useState("#2563eb"); // default blue
    const [strokeWidth, setStrokeWidth] = useState(4);
    const [stickyColor, setStickyColor] = useState("#fef08a"); // pastel yellow
    const [saving, setSaving] = useState(false);

    const isDrawing = useRef(false);
    const isPanning = useRef(false);
    const lastPanPoint = useRef({ x: 0, y: 0 });
    const lastCursorEmitRef = useRef(0);
    const [currentShape, setCurrentShape] = useState(null);

    // Live Remote Cursor Pointers
    const [remoteCursors, setRemoteCursors] = useState({});

    // Laser pointer transient trails
    const [laserPoints, setLaserPoints] = useState([]);

    // Zoom & Pan
    const [scale, setScale] = useState(1);
    const [stagePos, setStagePos] = useState({ x: 0, y: 0 });

    // Handle container resize (and re-measure whenever panel becomes visible again)
    useEffect(() => {
        const updateSize = () => {
            if (containerRef.current && containerRef.current.offsetWidth > 0 && containerRef.current.offsetHeight > 0) {
                setDimensions({
                    width: containerRef.current.offsetWidth,
                    height: containerRef.current.offsetHeight
                });
            }
        };
        updateSize();
        const rafId = isVisible ? requestAnimationFrame(updateSize) : null;
        window.addEventListener("resize", updateSize);

        let observer = null;
        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
            observer = new ResizeObserver(updateSize);
            observer.observe(containerRef.current);
        }

        return () => {
            if (rafId) cancelAnimationFrame(rafId);
            window.removeEventListener("resize", updateSize);
            if (observer) observer.disconnect();
        };
    }, [isVisible]);

    // Broadcast helper
    const broadcastAction = useCallback(
        (action, element = null, allElements = null) => {
            if (socket && roomCode) {
                socket.emit("whiteboard_draw", {
                    roomCode,
                    action,
                    element,
                    elements: allElements
                });
            }
        },
        [socket, roomCode]
    );

    const syncHistoryUi = useCallback(() => {
        const cur = historyRef.current;
        setHistoryUi({
            canUndo: cur.step > 0,
            canRedo: cur.step < cur.entries.length - 1
        });
    }, []);

    // Atomic state + history commit (prevents stale closures & rapid eraser/blur desync)
    const commitElements = useCallback(
        (nextElements, { recordHistory = true, broadcast = "update_all", elementForAdd = null, skipBroadcast = false } = {}) => {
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
                    step: nextEntries.length - 1
                };
                syncHistoryUi();
            }

            if (!skipBroadcast && broadcast) {
                if (broadcast === "add" && elementForAdd) {
                    broadcastAction("add", elementForAdd);
                } else if (broadcast === "clear") {
                    broadcastAction("clear");
                } else {
                    broadcastAction("update_all", null, cloned);
                }
            }
            return true;
        },
        [broadcastAction, syncHistoryUi]
    );

    // Undo action (Back)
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
        setEditingText(null);
        broadcastAction("update_all", null, target);
    }, [canEdit, broadcastAction, syncHistoryUi]);

    // Redo action (Forward)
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
        setEditingText(null);
        broadcastAction("update_all", null, target);
    }, [canEdit, broadcastAction, syncHistoryUi]);

    // Delete selected element
    const handleDeleteSelected = useCallback(() => {
        if (!selectedId || !canEdit) return;
        const updated = elementsRef.current.filter((el) => el.id !== selectedId);
        commitElements(updated, { broadcast: "update_all" });
        setSelectedId(null);
        toast.success("Element deleted");
    }, [selectedId, canEdit, commitElements]);

    // Color change handler (also recolors selected shapes/sticky notes)
    const handleSelectColor = (c) => {
        setColor(c);
        const stickyPastelMap = {
            "#2563eb": "#bfdbfe", // pastel blue
            "#dc2626": "#fecaca", // pastel red/pink
            "#16a34a": "#bbf7d0", // pastel green
            "#f59e0b": "#fef08a", // pastel yellow
            "#9333ea": "#e9d5ff", // pastel purple
            "#ffffff": "#ffffff"  // white
        };
        const pastel = stickyPastelMap[c] || c;
        setStickyColor(pastel);

        if (selectedId && canEdit) {
            const updated = elementsRef.current.map((item) => {
                if (item.id === selectedId) {
                    if (item.type === "sticky") return { ...item, fill: pastel };
                    if (item.type === "text") return { ...item, fill: c };
                    if (item.type === "image") return item;
                    return { ...item, stroke: c };
                }
                return item;
            });
            commitElements(updated, { broadcast: "update_all" });
        }
    };

    // Load initial whiteboard state from database (only if no live room state/edits exist yet)
    useEffect(() => {
        if (!meetingId) return;

        getMeetingWhiteboard(meetingId)
            .then((res) => {
                if (hasReceivedSyncRef.current || hasLocalMutationRef.current || elementsRef.current.length > 0) {
                    return;
                }
                if (res.data?.success && res.data.whiteboard?.canvas_data) {
                    try {
                        const parsed =
                            typeof res.data.whiteboard.canvas_data === "string"
                                ? JSON.parse(res.data.whiteboard.canvas_data)
                                : res.data.whiteboard.canvas_data;
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            const cloned = cloneElements(parsed);
                            elementsRef.current = cloned;
                            setElements(cloned);
                            historyRef.current = {
                                entries: [[], cloned],
                                step: 1
                            };
                            syncHistoryUi();
                        }
                    } catch (e) {
                        console.warn("Could not parse whiteboard data:", e);
                    }
                }
            })
            .catch(() => {});
    }, [meetingId, syncHistoryUi]);

    // Socket.IO Realtime Listeners & Late-Joiner Live State Sync
    useEffect(() => {
        if (!socket) return;

        const appendRemoteHistory = (nextList) => {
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
                step: nextEntries.length - 1
            };
            syncHistoryUi();
        };

        const handleRemoteDraw = (data) => {
            if (socket.id && data.senderSocketId === socket.id) return;

            if (data.action === "add" && data.element) {
                if (elementsRef.current.some((item) => item.id === data.element.id)) return;
                appendRemoteHistory([...elementsRef.current, data.element]);
            } else if (data.action === "update_all" && Array.isArray(data.elements)) {
                appendRemoteHistory(data.elements);
            } else if (data.action === "clear") {
                setSelectedId(null);
                setEditingText(null);
                appendRemoteHistory([]);
            }
        };

        const handleRemoteSync = (data) => {
            hasReceivedSyncRef.current = true;
            if (!Array.isArray(data?.elements)) return;

            // Avoid wiping unsaved local strokes on transient socket reconnects when room state is empty
            if (data.elements.length === 0 && hasLocalMutationRef.current && elementsRef.current.length > 0) {
                return;
            }

            const cloned = cloneElements(data.elements);
            elementsRef.current = cloned;
            setElements(cloned);

            if (cloned.length > 0) {
                historyRef.current = {
                    entries: [[], cloned],
                    step: 1
                };
            } else {
                historyRef.current = {
                    entries: [[]],
                    step: 0
                };
            }
            syncHistoryUi();
        };

        const handleRemoteCursor = (data) => {
            if (socket.id && data.senderSocketId === socket.id) return;
            const cursorKey = data.senderSocketId || data.senderId;

            setRemoteCursors((prev) => ({
                ...prev,
                [cursorKey]: {
                    x: data.x,
                    y: data.y,
                    name: data.senderName || "Collaborator",
                    color: data.color || "#06b6d4",
                    updatedAt: Date.now()
                }
            }));
        };

        socket.on("whiteboard_draw", handleRemoteDraw);
        socket.on("whiteboard_sync", handleRemoteSync);
        socket.on("whiteboard_cursor", handleRemoteCursor);

        if (roomCode) {
            socket.emit("whiteboard_request_sync", { roomCode });
        }

        return () => {
            socket.off("whiteboard_draw", handleRemoteDraw);
            socket.off("whiteboard_sync", handleRemoteSync);
            socket.off("whiteboard_cursor", handleRemoteCursor);
        };
    }, [socket, roomCode, syncHistoryUi]);

    // Cleanup stale remote cursors (older than 4 seconds)
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            setRemoteCursors((prev) => {
                let changed = false;
                const next = { ...prev };
                for (const id in next) {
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

    // Global Keyboard Shortcuts (Ctrl+Z, Ctrl+Y, Delete) — active only when whiteboard is visible
    useEffect(() => {
        if (!isVisible) return;

        const handleKeyDown = (e) => {
            if (["INPUT", "TEXTAREA"].includes(e.target?.tagName) || e.target?.isContentEditable) {
                return;
            }

            // Undo: Ctrl+Z / Cmd+Z
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
                e.preventDefault();
                handleUndo();
                return;
            }

            // Redo: Ctrl+Y or Ctrl+Shift+Z
            if (
                ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") ||
                ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && e.shiftKey)
            ) {
                e.preventDefault();
                handleRedo();
                return;
            }

            // Delete / Backspace selected element
            if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
                e.preventDefault();
                handleDeleteSelected();
                return;
            }

            // Tool hotkeys
            if (!e.ctrlKey && !e.metaKey && !e.altKey) {
                if (e.key === "v" || e.key === "V") setTool("select");
                else if (e.key === "m" || e.key === "M") setTool("pan");
                else if (e.key === "p" || e.key === "P") setTool("pen");
                else if (e.key === "h" || e.key === "H") setTool("highlighter");
                else if (e.key === "r" || e.key === "R") setTool("rect");
                else if (e.key === "c" || e.key === "C") setTool("circle");
                else if (e.key === "a" || e.key === "A") setTool("arrow");
                else if (e.key === "s" || e.key === "S") setTool("sticky");
                else if (e.key === "t" || e.key === "T") setTool("text");
                else if (e.key === "e" || e.key === "E") setTool("eraser");
                else if (e.key === "l" || e.key === "L") setTool("laser");
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isVisible, handleUndo, handleRedo, selectedId, handleDeleteSelected]);

    // Focus and select textarea only once upon opening editor for an element
    const prevEditingIdRef = useRef(null);

    useEffect(() => {
        if (editingText && textareaRef.current) {
            if (prevEditingIdRef.current !== editingText.id) {
                prevEditingIdRef.current = editingText.id;
                textareaRef.current.focus();
                // Select default placeholder text so initial typing replaces it
                if (editingText.text === "Sticky Note" || editingText.text === "Text") {
                    textareaRef.current.select();
                } else {
                    const len = textareaRef.current.value.length;
                    textareaRef.current.setSelectionRange(len, len);
                }
            }
        } else {
            prevEditingIdRef.current = null;
        }
    }, [editingText?.id]);

    // Start inline text editing
    const handleStartTextEdit = useCallback(
        (el) => {
            if (!canEdit) return;
            setSelectedId(el.id);
            setEditingText({
                id: el.id,
                type: el.type,
                x: el.x * scale + stagePos.x,
                y: el.y * scale + stagePos.y,
                width: (el.type === "sticky" ? el.width || 160 : el.width || 200) * scale,
                height: (el.type === "sticky" ? el.height || 130 : el.height || 45) * scale,
                text: el.text || (el.type === "sticky" ? "Sticky Note" : "Text"),
                fill: el.fill,
                textColor: el.type === "sticky" ? "#1e293b" : el.fill || "#ffffff",
                fontSize: el.fontSize || (el.type === "sticky" ? 13 : 18)
            });
        },
        [canEdit, scale, stagePos]
    );

    // Save and close inline text editing (Never deletes element on blur)
    const handleFinishTextEdit = useCallback(() => {
        if (!editingText) return;
        const finalContent = editingText.text.trim();

        const updated = elementsRef.current.map((item) => {
            if (item.id === editingText.id) {
                return {
                    ...item,
                    text: finalContent || (item.type === "sticky" ? "Sticky Note" : "Text")
                };
            }
            return item;
        });

        commitElements(updated, { broadcast: "update_all" });
        setEditingText(null);
    }, [editingText, commitElements]);

    // Handle element drag move end
    const handleElementDragEnd = useCallback(
        (id, newX, newY) => {
            const updated = elementsRef.current.map((item) => {
                if (item.id === id) {
                    return { ...item, x: newX, y: newY };
                }
                return item;
            });
            commitElements(updated, { broadcast: "update_all" });
        },
        [commitElements]
    );

    // Handle uploaded image corner resize end
    const handleImageResizeEnd = useCallback(
        (id, newWidth, newHeight) => {
            const updated = elementsRef.current.map((item) => {
                if (item.id === id) {
                    return { ...item, width: newWidth, height: newHeight };
                }
                return item;
            });
            commitElements(updated, { broadcast: "update_all" });
        },
        [commitElements]
    );

    // Handle dragging vector points (Line / Arrow) cleanly
    const handlePointsElementDragEnd = useCallback(
        (id, deltaX, deltaY) => {
            if (!deltaX && !deltaY) return;
            const updated = elementsRef.current.map((item) => {
                if (item.id === id && Array.isArray(item.points)) {
                    const shifted = item.points.map((coord, idx) =>
                        idx % 2 === 0 ? coord + deltaX : coord + deltaY
                    );
                    return { ...item, points: shifted };
                }
                return item;
            });
            commitElements(updated, { broadcast: "update_all" });
        },
        [commitElements]
    );

    // Erase a single element by id (uses synchronous elementsRef so rapid drag-erase never restores older items)
    const handleEraseElement = useCallback(
        (id) => {
            if (!canEdit) return;
            const currentList = elementsRef.current;
            const updated = currentList.filter((item) => item.id !== id);
            if (updated.length === currentList.length) return;
            commitElements(updated, { broadcast: "update_all" });
            if (selectedId === id) setSelectedId(null);
        },
        [canEdit, selectedId, commitElements]
    );

    // Upload image from local PC and place centered in current viewport
    const uploadAndPlaceImage = useCallback(
        async (file) => {
            if (!canEdit || !file) return;
            if (!file.type || !file.type.startsWith("image/")) {
                toast.error("Please select a valid image file (PNG, JPG, GIF, WebP)");
                return;
            }
            if (file.size > 15 * 1024 * 1024) {
                toast.error("Image size must be 15MB or less");
                return;
            }
            if (!meetingId) {
                toast.error("Meeting session is still loading, try again in a moment");
                return;
            }

            // Read natural aspect ratio locally
            const readImageDimensions = () =>
                new Promise((resolve) => {
                    const objectUrl = URL.createObjectURL(file);
                    const probe = new window.Image();
                    probe.onload = () => {
                        const natW = probe.naturalWidth || 400;
                        const natH = probe.naturalHeight || 300;
                        URL.revokeObjectURL(objectUrl);
                        resolve({ natW, natH });
                    };
                    probe.onerror = () => {
                        URL.revokeObjectURL(objectUrl);
                        resolve({ natW: 400, natH: 300 });
                    };
                    probe.src = objectUrl;
                });

            setUploadingImage(true);
            try {
                const { natW, natH } = await readImageDimensions();
                const maxW = 480;
                const maxH = 360;
                const ratio = Math.min(maxW / natW, maxH / natH, 1);
                const width = Math.max(80, Math.round(natW * ratio));
                const height = Math.max(60, Math.round(natH * ratio));

                const formData = new FormData();
                formData.append("image", file);
                const res = await uploadWhiteboardImage(meetingId, formData);
                if (!res.data?.success || !res.data?.imagePath) {
                    throw new Error(res.data?.message || "Image upload failed");
                }

                const centerX = (-stagePos.x + dimensions.width / 2) / scale - width / 2;
                const centerY = (-stagePos.y + dimensions.height / 2) / scale - height / 2;

                const newImgElement = {
                    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    type: "image",
                    src: res.data.imagePath,
                    x: Math.round(centerX),
                    y: Math.round(centerY),
                    width,
                    height
                };

                const updated = [...elementsRef.current, newImgElement];
                commitElements(updated, { broadcast: "add", elementForAdd: newImgElement });
                setSelectedId(newImgElement.id);
                setTool("select");
                toast.success("Image added to whiteboard");
            } catch (err) {
                toast.error(err.response?.data?.message || err.message || "Failed to upload image");
            } finally {
                setUploadingImage(false);
            }
        },
        [canEdit, meetingId, stagePos, dimensions, scale, commitElements]
    );

    const handleImageFileSelected = (e) => {
        const file = e.target.files?.[0];
        if (file) {
            uploadAndPlaceImage(file);
        }
        e.target.value = "";
    };

    // Mouse Move (Drawing, Panning & Throttled Cursor Tracking)
    const handleMouseMove = (e) => {
        const stage = e.target.getStage();
        const point = stage.getPointerPosition();
        if (!point) return;

        if (tool === "pan" && isPanning.current) {
            const dx = point.x - lastPanPoint.current.x;
            const dy = point.y - lastPanPoint.current.y;
            lastPanPoint.current = { x: point.x, y: point.y };
            setStagePos((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
            return;
        }

        const realX = (point.x - stagePos.x) / scale;
        const realY = (point.y - stagePos.y) / scale;

        const now = Date.now();
        if (socket && roomCode && now - lastCursorEmitRef.current > 45) {
            lastCursorEmitRef.current = now;
            socket.emit("whiteboard_cursor", {
                roomCode,
                cursor: {
                    x: realX,
                    y: realY,
                    senderName: currentUser?.name || "Participant",
                    color: color
                }
            });
        }

        if (!canEdit || !isDrawing.current) return;

        if (tool === "laser") {
            setLaserPoints((prev) => [...prev.slice(-15), { x: realX, y: realY, id: Math.random() }]);
            return;
        }

        if (tool === "pen" || tool === "highlighter") {
            setCurrentShape((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    points: [...prev.points, realX, realY]
                };
            });
        } else if (tool === "rect" || tool === "circle" || tool === "arrow") {
            setCurrentShape((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    endX: realX,
                    endY: realY
                };
            });
        }
    };

    // Mouse Down (Start Drawing, Panning, or Place Sticky/Text)
    const handleMouseDown = (e) => {
        if (tool === "pan") {
            const stage = e.target.getStage();
            const point = stage.getPointerPosition();
            if (point) {
                isPanning.current = true;
                lastPanPoint.current = { x: point.x, y: point.y };
            }
            return;
        }

        if (!canEdit) return;

        // Clicking on canvas background in select mode deselects
        if (e.target === e.target.getStage()) {
            setSelectedId(null);
            if (editingText) {
                handleFinishTextEdit();
            }
        }

        if (tool === "select" || tool === "eraser") {
            if (tool === "eraser") {
                isDrawing.current = true;
            }
            return;
        }

        isDrawing.current = true;
        const stage = e.target.getStage();
        const point = stage.getPointerPosition();
        if (!point) return;

        const startX = (point.x - stagePos.x) / scale;
        const startY = (point.y - stagePos.y) / scale;

        if (tool === "pen") {
            setCurrentShape({
                id: `stroke_${Date.now()}`,
                type: "line",
                points: [startX, startY],
                stroke: color,
                strokeWidth: strokeWidth,
                opacity: 1
            });
        } else if (tool === "highlighter") {
            setCurrentShape({
                id: `highlighter_${Date.now()}`,
                type: "line",
                points: [startX, startY],
                stroke: color,
                strokeWidth: strokeWidth * 3.5,
                opacity: 0.35
            });
        } else if (tool === "rect") {
            setCurrentShape({
                id: `rect_${Date.now()}`,
                type: "rect",
                startX,
                startY,
                endX: startX,
                endY: startY,
                stroke: color,
                strokeWidth: strokeWidth,
                fill: "transparent"
            });
        } else if (tool === "circle") {
            setCurrentShape({
                id: `circle_${Date.now()}`,
                type: "circle",
                startX,
                startY,
                endX: startX,
                endY: startY,
                stroke: color,
                strokeWidth: strokeWidth,
                fill: "transparent"
            });
        } else if (tool === "arrow") {
            setCurrentShape({
                id: `arrow_${Date.now()}`,
                type: "arrow",
                startX,
                startY,
                endX: startX,
                endY: startY,
                stroke: color,
                strokeWidth: strokeWidth
            });
        } else if (tool === "sticky") {
            const newSticky = {
                id: `sticky_${Date.now()}`,
                type: "sticky",
                x: Math.max(20, Math.round(startX - 80)),
                y: Math.max(20, Math.round(startY - 65)),
                width: 160,
                height: 130,
                text: "Sticky Note",
                fill: stickyColor || "#fef08a"
            };
            const updated = [...elementsRef.current, newSticky];
            commitElements(updated, { broadcast: "add", elementForAdd: newSticky });
            isDrawing.current = false;
            setSelectedId(newSticky.id);
            setTool("select");

            // Open inline text editor on short timeout to avoid mouse-up race conditions
            setTimeout(() => {
                handleStartTextEdit(newSticky);
            }, 60);
        } else if (tool === "text") {
            const newText = {
                id: `text_${Date.now()}`,
                type: "text",
                x: Math.max(20, Math.round(startX)),
                y: Math.max(20, Math.round(startY - 12)),
                width: 200,
                height: 45,
                text: "Text",
                fill: color,
                fontSize: 18
            };
            const updated = [...elementsRef.current, newText];
            commitElements(updated, { broadcast: "add", elementForAdd: newText });
            isDrawing.current = false;
            setSelectedId(newText.id);
            setTool("select");

            // Open inline text editor on short timeout
            setTimeout(() => {
                handleStartTextEdit(newText);
            }, 60);
        }
    };

    // Mouse Up (Finalize in-progress shapes or panning)
    const handleMouseUp = () => {
        if (isPanning.current) {
            isPanning.current = false;
            return;
        }
        if (!canEdit || !isDrawing.current) return;
        isDrawing.current = false;

        if (currentShape) {
            let finalizedShape = null;

            if (currentShape.type === "line") {
                const pts =
                    currentShape.points.length === 2
                        ? [...currentShape.points, currentShape.points[0] + 0.5, currentShape.points[1] + 0.5]
                        : currentShape.points;
                finalizedShape = { ...currentShape, points: pts };
            } else if (currentShape.type === "rect") {
                const x = Math.min(currentShape.startX, currentShape.endX);
                const y = Math.min(currentShape.startY, currentShape.endY);
                const width = Math.abs(currentShape.endX - currentShape.startX);
                const height = Math.abs(currentShape.endY - currentShape.startY);
                if (width > 3 && height > 3) {
                    finalizedShape = {
                        ...currentShape,
                        x,
                        y,
                        width,
                        height
                    };
                }
            } else if (currentShape.type === "circle") {
                const radius =
                    Math.hypot(
                        currentShape.endX - currentShape.startX,
                        currentShape.endY - currentShape.startY
                    ) / 2;
                if (radius > 3) {
                    finalizedShape = {
                        ...currentShape,
                        x: (currentShape.startX + currentShape.endX) / 2,
                        y: (currentShape.startY + currentShape.endY) / 2,
                        radius
                    };
                }
            } else if (currentShape.type === "arrow") {
                const dist = Math.hypot(
                    currentShape.endX - currentShape.startX,
                    currentShape.endY - currentShape.startY
                );
                if (dist > 3) {
                    finalizedShape = {
                        ...currentShape,
                        points: [currentShape.startX, currentShape.startY, currentShape.endX, currentShape.endY]
                    };
                }
            }

            if (finalizedShape) {
                const updated = [...elementsRef.current, finalizedShape];
                commitElements(updated, { broadcast: "add", elementForAdd: finalizedShape });
            }

            setCurrentShape(null);
        }
    };

    // Clear whole canvas
    const handleClearCanvas = () => {
        if (elementsRef.current.length === 0) return;
        if (!window.confirm("Are you sure you want to clear the entire whiteboard?")) return;
        commitElements([], { broadcast: "clear" });
        setSelectedId(null);
        setEditingText(null);
        toast.success("Whiteboard canvas cleared");
    };

    // Save whiteboard vector state & snapshot to backend database
    const handleSaveToProject = async () => {
        if (!meetingId || saving) return;
        setSaving(true);
        try {
            setSelectedId(null);
            let dataUrl = null;
            try {
                dataUrl = stageRef.current ? stageRef.current.toDataURL() : null;
            } catch (e) {
                dataUrl = null;
            }

            await saveMeetingWhiteboard(meetingId, {
                canvas_data: elementsRef.current,
                thumbnail_url: dataUrl && dataUrl.length <= 490 ? dataUrl : null,
                project_id: projectId || null
            });

            toast.success("Whiteboard saved to workspace! 🎨");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save whiteboard");
        } finally {
            setSaving(false);
        }
    };

    // Mouse wheel zoom around pointer
    const handleWheel = (e) => {
        e.evt.preventDefault();
        const stage = stageRef.current;
        if (!stage) return;
        const oldScale = scale;
        const pointer = stage.getPointerPosition();
        if (!pointer) return;

        const scaleBy = 1.08;
        const direction = e.evt.deltaY > 0 ? -1 : 1;
        const newScale = Math.min(2.5, Math.max(0.4, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy));

        const mousePointTo = {
            x: (pointer.x - stagePos.x) / oldScale,
            y: (pointer.y - stagePos.y) / oldScale
        };

        setScale(newScale);
        setStagePos({
            x: pointer.x - mousePointTo.x * newScale,
            y: pointer.y - mousePointTo.y * newScale
        });
    };

    // Export to High-Res PNG
    const handleExportPNG = () => {
        if (!stageRef.current) return;
        setSelectedId(null);
        setTimeout(() => {
            try {
                const uri = stageRef.current.toDataURL({ pixelRatio: 2 });
                const link = document.createElement("a");
                link.download = `interlink-whiteboard-${roomCode || "export"}.png`;
                link.href = uri;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                toast.success("Whiteboard exported as PNG");
            } catch (err) {
                toast.error("Could not export PNG due to image security restriction");
            }
        }, 50);
    };

    return (
        <div className="relative w-full h-full flex flex-col bg-slate-950 overflow-hidden select-none">
            {/* ─── Top Floating Controls Bar (Unified, Non-overlapping) ─── */}
            <div className="absolute top-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                {/* Left/Center Island: Tools, Styles & History */}
                <div className="pointer-events-auto flex items-center gap-1 bg-slate-900/95 border border-white/15 p-1.5 rounded-2xl shadow-2xl backdrop-blur-md overflow-x-auto max-w-[calc(100%-180px)] sm:max-w-none">
                    {/* Select / Move */}
                    <button
                        onClick={() => {
                            setTool("select");
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "select"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "select" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Select & Move Tool (V)"
                    >
                        <i className="fa-solid fa-arrow-pointer"></i>
                    </button>

                    {/* Hand / Pan Canvas */}
                    <button
                        onClick={() => {
                            setTool("pan");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "pan"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "pan" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Pan Canvas (M)"
                    >
                        <i className="fa-solid fa-hand"></i>
                    </button>

                    {/* Pen */}
                    <button
                        onClick={() => {
                            setTool("pen");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "pen"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "pen" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Pen Tool (P)"
                    >
                        <i className="fa-solid fa-pen"></i>
                    </button>

                    {/* Highlighter */}
                    <button
                        onClick={() => {
                            setTool("highlighter");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "highlighter"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "highlighter" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Highlighter (H)"
                    >
                        <i className="fa-solid fa-highlighter"></i>
                    </button>

                    {/* Rectangle */}
                    <button
                        onClick={() => {
                            setTool("rect");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "rect"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "rect" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Rectangle Shape (R)"
                    >
                        <i className="fa-regular fa-square"></i>
                    </button>

                    {/* Circle */}
                    <button
                        onClick={() => {
                            setTool("circle");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "circle"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "circle" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Circle Shape (C)"
                    >
                        <i className="fa-regular fa-circle"></i>
                    </button>

                    {/* Arrow */}
                    <button
                        onClick={() => {
                            setTool("arrow");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "arrow"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "arrow" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Vector Arrow (A)"
                    >
                        <i className="fa-solid fa-arrow-right"></i>
                    </button>

                    {/* Sticky Note */}
                    <button
                        onClick={() => {
                            setTool("sticky");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "sticky"
                                ? "bg-amber-500 text-slate-900 shadow-md shadow-amber-500/30 font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        title="Sticky Note (S) - Click on canvas to place"
                    >
                        <i className="fa-solid fa-note-sticky text-amber-400"></i>
                    </button>

                    {/* Text Tool */}
                    <button
                        onClick={() => {
                            setTool("text");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "text"
                                ? "text-white shadow-md font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        style={tool === "text" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="Text Tool (T) - Click on canvas to type"
                    >
                        <i className="fa-solid fa-font"></i>
                    </button>

                    {/* Upload Image from Local PC */}
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageFileSelected}
                        className="hidden"
                    />
                    <button
                        onClick={() => {
                            if (editingText) handleFinishTextEdit();
                            fileInputRef.current?.click();
                        }}
                        disabled={!canEdit || uploadingImage}
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-xs text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-all cursor-pointer"
                        title="Upload Image from PC"
                    >
                        <i className={`fa-solid ${uploadingImage ? "fa-circle-notch fa-spin text-[var(--org-rail-accent)]" : "fa-image"}`}></i>
                    </button>

                    {/* Eraser */}
                    <button
                        onClick={() => {
                            setTool("eraser");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "eraser"
                                ? "bg-rose-600 text-white shadow-md shadow-rose-600/30 font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        title="Eraser (E) - Click or drag over items to erase"
                    >
                        <i className="fa-solid fa-eraser"></i>
                    </button>

                    {/* Laser Pointer */}
                    <button
                        onClick={() => {
                            setTool("laser");
                            setSelectedId(null);
                            if (editingText) handleFinishTextEdit();
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                            tool === "laser"
                                ? "bg-rose-600 text-white shadow-md shadow-rose-600/30 font-bold"
                                : "text-slate-400 hover:text-white hover:bg-white/10"
                        }`}
                        title="Laser Pointer (L)"
                    >
                        <i className="fa-solid fa-wand-magic-sparkles text-rose-400"></i>
                    </button>

                    {/* Separator */}
                    <div className="w-px h-5 bg-white/15 mx-1"></div>

                    {/* Color Palette */}
                    {["#2563eb", "#dc2626", "#16a34a", "#f59e0b", "#9333ea", "#ffffff"].map((c) => (
                        <button
                            key={c}
                            onClick={() => handleSelectColor(c)}
                            className={`w-4.5 h-4.5 rounded-full border border-white/20 transition-transform cursor-pointer shrink-0 ${
                                color === c ? "scale-125 ring-2 ring-white" : "hover:scale-110"
                            }`}
                            style={{ backgroundColor: c }}
                        />
                    ))}

                    {/* Separator */}
                    <div className="w-px h-5 bg-white/15 mx-1"></div>

                    {/* Stroke Width Selector */}
                    {[2, 4, 8].map((w) => (
                        <button
                            key={w}
                            onClick={() => setStrokeWidth(w)}
                            className={`w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center cursor-pointer transition-colors ${
                                strokeWidth === w ? "bg-white/20 text-white" : "text-slate-400 hover:text-white"
                            }`}
                        >
                            {w}
                        </button>
                    ))}

                    {/* Separator */}
                    <div className="w-px h-5 bg-white/15 mx-1"></div>

                    {/* Undo (Ctrl+Z) */}
                    <button
                        onClick={handleUndo}
                        disabled={!canEdit || !historyUi.canUndo}
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-all"
                        title="Undo (Ctrl+Z)"
                    >
                        <i className="fa-solid fa-rotate-left text-xs"></i>
                    </button>

                    {/* Redo (Ctrl+Y) */}
                    <button
                        onClick={handleRedo}
                        disabled={!canEdit || !historyUi.canRedo}
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-all"
                        title="Redo (Ctrl+Y)"
                    >
                        <i className="fa-solid fa-rotate-right text-xs"></i>
                    </button>

                    {/* Delete Selected Item or Clear All Canvas */}
                    {selectedId ? (
                        <button
                            onClick={handleDeleteSelected}
                            className="w-8 h-8 rounded-xl flex items-center justify-center text-rose-400 hover:text-white hover:bg-rose-600 cursor-pointer transition-all"
                            title="Delete Selected Item (Delete)"
                        >
                            <i className="fa-solid fa-trash-can text-xs"></i>
                        </button>
                    ) : (
                        <button
                            onClick={handleClearCanvas}
                            disabled={elements.length === 0}
                            className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-all"
                            title="Clear Whiteboard"
                        >
                            <i className="fa-solid fa-trash text-xs"></i>
                        </button>
                    )}
                </div>

                {/* Right Island: Save & Export (Zero overlap guaranteed) */}
                <div className="pointer-events-auto shrink-0 flex items-center gap-1.5 bg-slate-900/95 border border-white/15 p-1.5 rounded-2xl shadow-2xl backdrop-blur-md">
                    {!canEdit && (
                        <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300 text-[11px] font-bold flex items-center gap-1">
                            <i className="fa-solid fa-lock text-[10px]"></i>
                            View Only
                        </span>
                    )}
                    <button
                        onClick={handleSaveToProject}
                        disabled={saving || !canEdit}
                        className="px-3 py-1.5 rounded-xl hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold shadow-md flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: "var(--org-rail-accent)" }}
                        title="Save Whiteboard to Project"
                    >
                        <i className={`fa-solid ${saving ? "fa-circle-notch fa-spin" : "fa-cloud-arrow-up"} text-xs`}></i>
                        <span className="hidden sm:inline">{saving ? "Saving..." : "Save"}</span>
                    </button>

                    <button
                        onClick={handleExportPNG}
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        title="Export High-Res PNG"
                    >
                        <i className="fa-solid fa-download text-xs"></i>
                        <span className="hidden sm:inline">Export PNG</span>
                    </button>
                </div>
            </div>

            {/* ─── Canvas Stage ─────────────────────────────────────────── */}
            <div
                ref={containerRef}
                onDragOver={(e) => {
                    if (canEdit && e.dataTransfer?.types?.includes("Files")) {
                        e.preventDefault();
                    }
                }}
                onDrop={(e) => {
                    if (!canEdit) return;
                    const file = e.dataTransfer?.files?.[0];
                    if (file && file.type?.startsWith("image/")) {
                        e.preventDefault();
                        uploadAndPlaceImage(file);
                    }
                }}
                style={{
                    backgroundImage: "radial-gradient(rgba(148, 163, 184, 0.18) 1px, transparent 1px)",
                    backgroundSize: `${24 * scale}px ${24 * scale}px`,
                    backgroundPosition: `${stagePos.x}px ${stagePos.y}px`
                }}
                className={`flex-1 w-full h-full relative bg-[#0d1527] ${
                    tool === "pan"
                        ? "cursor-grab active:cursor-grabbing"
                        : tool === "select"
                        ? "cursor-default"
                        : "cursor-crosshair"
                }`}
            >
                <Stage
                    ref={stageRef}
                    width={dimensions.width}
                    height={dimensions.height}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onTouchStart={handleMouseDown}
                    onTouchMove={handleMouseMove}
                    onTouchEnd={handleMouseUp}
                    onWheel={handleWheel}
                    scaleX={scale}
                    scaleY={scale}
                    x={stagePos.x}
                    y={stagePos.y}
                >
                    <Layer>
                        {/* Render Elements */}
                        {elements.map((el) => {
                            const isSelected = selectedId === el.id;
                            const handleElementInteract = (e) => {
                                if (tool === "eraser" && canEdit) {
                                    e.cancelBubble = true;
                                    handleEraseElement(el.id);
                                    return true;
                                }
                                if (tool === "select") {
                                    e.cancelBubble = true;
                                    setSelectedId(el.id);
                                    return true;
                                }
                                return false;
                            };

                            if (el.type === "line") {
                                return (
                                    <Line
                                        key={el.id}
                                        points={el.points}
                                        stroke={isSelected ? "#38bdf8" : el.stroke}
                                        strokeWidth={el.strokeWidth}
                                        hitStrokeWidth={Math.max(14, el.strokeWidth + 8)}
                                        tension={0.4}
                                        lineCap="round"
                                        lineJoin="round"
                                        opacity={el.opacity || 1}
                                        draggable={canEdit && tool === "select"}
                                        onClick={handleElementInteract}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDragEnd={(e) => {
                                            const dx = e.target.x();
                                            const dy = e.target.y();
                                            e.target.position({ x: 0, y: 0 });
                                            handlePointsElementDragEnd(el.id, dx, dy);
                                        }}
                                    />
                                );
                            } else if (el.type === "rect") {
                                return (
                                    <Rect
                                        key={el.id}
                                        x={el.x}
                                        y={el.y}
                                        width={el.width}
                                        height={el.height}
                                        stroke={isSelected ? "#38bdf8" : el.stroke}
                                        strokeWidth={isSelected ? el.strokeWidth + 2 : el.strokeWidth}
                                        hitStrokeWidth={12}
                                        dash={isSelected ? [6, 4] : undefined}
                                        cornerRadius={4}
                                        draggable={canEdit && tool === "select"}
                                        onClick={handleElementInteract}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDragEnd={(e) => {
                                            handleElementDragEnd(el.id, e.target.x(), e.target.y());
                                        }}
                                    />
                                );
                            } else if (el.type === "circle") {
                                return (
                                    <Circle
                                        key={el.id}
                                        x={el.x}
                                        y={el.y}
                                        radius={el.radius}
                                        stroke={isSelected ? "#38bdf8" : el.stroke}
                                        strokeWidth={isSelected ? el.strokeWidth + 2 : el.strokeWidth}
                                        hitStrokeWidth={12}
                                        dash={isSelected ? [6, 4] : undefined}
                                        draggable={canEdit && tool === "select"}
                                        onClick={handleElementInteract}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDragEnd={(e) => {
                                            handleElementDragEnd(el.id, e.target.x(), e.target.y());
                                        }}
                                    />
                                );
                            } else if (el.type === "arrow") {
                                return (
                                    <Arrow
                                        key={el.id}
                                        points={el.points}
                                        stroke={isSelected ? "#38bdf8" : el.stroke}
                                        fill={isSelected ? "#38bdf8" : el.stroke}
                                        strokeWidth={el.strokeWidth}
                                        hitStrokeWidth={Math.max(14, el.strokeWidth + 8)}
                                        pointerLength={10}
                                        pointerWidth={10}
                                        draggable={canEdit && tool === "select"}
                                        onClick={handleElementInteract}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDragEnd={(e) => {
                                            const dx = e.target.x();
                                            const dy = e.target.y();
                                            e.target.position({ x: 0, y: 0 });
                                            handlePointsElementDragEnd(el.id, dx, dy);
                                        }}
                                    />
                                );
                            } else if (el.type === "sticky") {
                                const isEditingThis = editingText?.id === el.id;

                                return (
                                    <Group
                                        key={el.id}
                                        x={el.x}
                                        y={el.y}
                                        draggable={canEdit && tool === "select"}
                                        onClick={(e) => {
                                            e.cancelBubble = true;
                                            if (tool === "eraser" && canEdit) {
                                                handleEraseElement(el.id);
                                                return;
                                            }
                                            setSelectedId(el.id);
                                            if (tool === "text") {
                                                handleStartTextEdit(el);
                                            }
                                        }}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDblClick={(e) => {
                                            e.cancelBubble = true;
                                            handleStartTextEdit(el);
                                        }}
                                        onDragEnd={(e) => {
                                            handleElementDragEnd(el.id, e.target.x(), e.target.y());
                                        }}
                                    >
                                        {/* Sticky Note Body (Always rendered and visible) */}
                                        <Rect
                                            width={el.width || 160}
                                            height={el.height || 130}
                                            fill={el.fill || "#fef08a"}
                                            shadowColor="#000000"
                                            shadowBlur={isSelected ? 16 : 10}
                                            shadowOffset={{ x: 3, y: 4 }}
                                            shadowOpacity={isSelected ? 0.45 : 0.28}
                                            stroke={isSelected ? "#3b82f6" : "rgba(0,0,0,0.15)"}
                                            strokeWidth={isSelected ? 2 : 1}
                                            cornerRadius={8}
                                        />

                                        {/* Top Header Pin/Accent Line */}
                                        <Rect
                                            width={el.width || 160}
                                            height={6}
                                            fill="rgba(0,0,0,0.06)"
                                            cornerRadius={[8, 8, 0, 0]}
                                        />

                                        {/* Note Content Text */}
                                        {!isEditingThis && (
                                            <Text
                                                text={el.text || "Sticky Note"}
                                                x={14}
                                                y={16}
                                                width={(el.width || 160) - 28}
                                                height={(el.height || 130) - 30}
                                                fill="#1e293b"
                                                fontSize={13}
                                                fontFamily="sans-serif"
                                                wrap="word"
                                                lineHeight={1.35}
                                            />
                                        )}
                                    </Group>
                                );
                            } else if (el.type === "text") {
                                const isEditingThis = editingText?.id === el.id;

                                return (
                                    <Group
                                        key={el.id}
                                        x={el.x}
                                        y={el.y}
                                        draggable={canEdit && tool === "select"}
                                        onClick={(e) => {
                                            e.cancelBubble = true;
                                            if (tool === "eraser" && canEdit) {
                                                handleEraseElement(el.id);
                                                return;
                                            }
                                            setSelectedId(el.id);
                                            if (tool === "text") {
                                                handleStartTextEdit(el);
                                            }
                                        }}
                                        onMouseEnter={() => {
                                            if (tool === "eraser" && isDrawing.current) {
                                                handleEraseElement(el.id);
                                            }
                                        }}
                                        onDblClick={(e) => {
                                            e.cancelBubble = true;
                                            handleStartTextEdit(el);
                                        }}
                                        onDragEnd={(e) => {
                                            handleElementDragEnd(el.id, e.target.x(), e.target.y());
                                        }}
                                    >
                                        {isSelected && (
                                            <Rect
                                                x={-6}
                                                y={-4}
                                                width={(el.width || 180) + 12}
                                                height={(el.height || 40) + 8}
                                                stroke="#38bdf8"
                                                strokeWidth={1.5}
                                                dash={[4, 4]}
                                                cornerRadius={4}
                                            />
                                        )}
                                        {!isEditingThis && (
                                            <Text
                                                text={el.text || "Text"}
                                                x={0}
                                                y={0}
                                                fill={el.text ? el.fill || "#ffffff" : "#94a3b8"}
                                                fontSize={el.fontSize || 18}
                                                fontFamily="sans-serif"
                                            />
                                        )}
                                    </Group>
                                );
                            } else if (el.type === "image") {
                                return (
                                    <WhiteboardImageNode
                                        key={el.id}
                                        el={el}
                                        isSelected={isSelected}
                                        canEdit={canEdit}
                                        tool={tool}
                                        onInteract={handleElementInteract}
                                        onErase={(id) => {
                                            if (isDrawing.current) {
                                                handleEraseElement(id);
                                            }
                                        }}
                                        onDragEndPos={handleElementDragEnd}
                                        onResizeEndSize={handleImageResizeEnd}
                                    />
                                );
                            }
                            return null;
                        })}

                        {/* Current In-Progress Shape */}
                        {currentShape && currentShape.type === "line" && (
                            <Line
                                points={currentShape.points}
                                stroke={currentShape.stroke}
                                strokeWidth={currentShape.strokeWidth}
                                tension={0.4}
                                lineCap="round"
                                lineJoin="round"
                                opacity={currentShape.opacity || 1}
                            />
                        )}
                        {currentShape && currentShape.type === "rect" && (
                            <Rect
                                x={Math.min(currentShape.startX, currentShape.endX)}
                                y={Math.min(currentShape.startY, currentShape.endY)}
                                width={Math.abs(currentShape.endX - currentShape.startX)}
                                height={Math.abs(currentShape.endY - currentShape.startY)}
                                stroke={currentShape.stroke}
                                strokeWidth={currentShape.strokeWidth}
                            />
                        )}
                        {currentShape && currentShape.type === "circle" && (
                            <Circle
                                x={(currentShape.startX + currentShape.endX) / 2}
                                y={(currentShape.startY + currentShape.endY) / 2}
                                radius={
                                    Math.hypot(
                                        currentShape.endX - currentShape.startX,
                                        currentShape.endY - currentShape.startY
                                    ) / 2
                                }
                                stroke={currentShape.stroke}
                                strokeWidth={currentShape.strokeWidth}
                            />
                        )}
                        {currentShape && currentShape.type === "arrow" && (
                            <Arrow
                                points={[
                                    currentShape.startX,
                                    currentShape.startY,
                                    currentShape.endX,
                                    currentShape.endY
                                ]}
                                stroke={currentShape.stroke}
                                fill={currentShape.stroke}
                                strokeWidth={currentShape.strokeWidth}
                                pointerLength={10}
                                pointerWidth={10}
                            />
                        )}

                        {/* Transient Laser Pointer Dots */}
                        {laserPoints.map((pt) => (
                            <Circle
                                key={pt.id}
                                x={pt.x}
                                y={pt.y}
                                radius={5}
                                fill="#f43f5e"
                                shadowColor="#f43f5e"
                                shadowBlur={12}
                            />
                        ))}
                    </Layer>
                </Stage>

                {/* ─── Active Inline HTML Textarea for Sticky Notes & Text ─── */}
                {editingText && (
                    <div
                        className="absolute z-50 pointer-events-auto"
                        style={{
                            left: `${editingText.x}px`,
                            top: `${editingText.y}px`,
                            width: `${Math.max(160, editingText.width)}px`,
                            minHeight: `${Math.max(60, editingText.height)}px`
                        }}
                    >
                        <textarea
                            ref={textareaRef}
                            value={editingText.text}
                            onChange={(e) => setEditingText((prev) => ({ ...prev, text: e.target.value }))}
                            onBlur={handleFinishTextEdit}
                            onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Escape") {
                                    e.preventDefault();
                                    handleFinishTextEdit();
                                } else if (
                                    e.key === "Enter" &&
                                    !e.shiftKey &&
                                    editingText.type !== "sticky"
                                ) {
                                    e.preventDefault();
                                    handleFinishTextEdit();
                                }
                            }}
                            placeholder={
                                editingText.type === "sticky"
                                    ? "Write note here..."
                                    : "Type text here..."
                            }
                            className={`w-full p-3 rounded-lg outline-hidden text-xs font-medium resize-none shadow-2xl transition-all ${
                                editingText.type === "sticky"
                                    ? "text-slate-900 placeholder:text-slate-500 border-2 border-amber-500"
                                    : "text-white placeholder:text-slate-400 bg-slate-900/95 border-2 border-[var(--org-rail-accent)]"
                            }`}
                            style={{
                                backgroundColor:
                                    editingText.type === "sticky"
                                        ? editingText.fill || "#fef08a"
                                        : undefined,
                                fontSize: `${editingText.fontSize || 13}px`,
                                lineHeight: "1.35",
                                height: `${Math.max(60, editingText.height)}px`
                            }}
                            autoFocus
                            rows={editingText.type === "sticky" ? 5 : 2}
                        />
                        <div className="text-[10px] text-slate-400 mt-1 flex items-center justify-between bg-slate-900/80 px-2 py-0.5 rounded-md backdrop-blur-xs">
                            <span>
                                {editingText.type === "sticky" ? "Shift+Enter for newline" : "Enter or click outside to save"}
                            </span>
                            <span>Esc to finish</span>
                        </div>
                    </div>
                )}

                {/* ─── HTML Overlay for Remote User Cursors ─── */}
                {Object.entries(remoteCursors).map(([id, cursor]) => (
                    <div
                        key={id}
                        className="absolute pointer-events-none transition-all duration-75 flex items-center gap-1.5"
                        style={{
                            left: cursor.x * scale + stagePos.x,
                            top: cursor.y * scale + stagePos.y
                        }}
                    >
                        <i
                            className="fa-solid fa-arrow-pointer text-xs drop-shadow-md"
                            style={{ color: cursor.color }}
                        ></i>
                        <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white shadow-md"
                            style={{ backgroundColor: cursor.color }}
                        >
                            {cursor.name}
                        </span>
                    </div>
                ))}

                {/* ─── Bottom-Left Zoom & Pan Controls ─── */}
                <div className="absolute bottom-4 left-4 z-20 flex items-center gap-1 bg-slate-900/90 border border-white/15 p-1 rounded-xl shadow-xl backdrop-blur-md text-xs text-slate-300">
                    <button
                        onClick={() => setScale((s) => Math.max(0.5, s - 0.15))}
                        className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                        title="Zoom Out"
                    >
                        <i className="fa-solid fa-minus text-[10px]"></i>
                    </button>
                    <button
                        onClick={() => {
                            setScale(1);
                            setStagePos({ x: 0, y: 0 });
                        }}
                        className="px-2 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center font-mono font-semibold cursor-pointer transition-colors"
                        title="Reset Zoom (100%)"
                    >
                        {Math.round(scale * 100)}%
                    </button>
                    <button
                        onClick={() => setScale((s) => Math.min(2.5, s + 0.15))}
                        className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                        title="Zoom In"
                    >
                        <i className="fa-solid fa-plus text-[10px]"></i>
                    </button>
                </div>
            </div>
        </div>
    );
}

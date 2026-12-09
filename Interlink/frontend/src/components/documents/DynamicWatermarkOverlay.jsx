import { useEffect, useRef } from "react";

export default function DynamicWatermarkOverlay({ watermark, onTamper }) {
    const containerRef = useRef(null);
    const patternRef = useRef(null);

    useEffect(() => {
        if (!watermark?.active || !containerRef.current || !onTamper) return;
        const target = containerRef.current;
        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === "childList" && m.removedNodes.length > 0) {
                    onTamper("watermark_node_removed");
                }
                if (m.type === "attributes" && (m.attributeName === "style" || m.attributeName === "class")) {
                    const style = window.getComputedStyle(target);
                    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
                        onTamper("watermark_style_hidden");
                    }
                }
            }
        });
        observer.observe(target, { childList: true, subtree: true, attributes: true });
        return () => observer.disconnect();
    }, [watermark?.active, onTamper]);

    if (!watermark?.active || !watermark?.text) return null;

    const tileW = watermark.density === "high" ? 320 : watermark.density === "low" ? 560 : 420;
    const tileH = watermark.density === "high" ? 130 : watermark.density === "low" ? 260 : 185;
    const opacity = Math.min(0.5, Math.max(0.1, Number(watermark.opacity ?? 0.22)));
    const rotation = Number(watermark.rotation_deg ?? -30);
    const fontSize = Number(watermark.font_size_px ?? 14);
    const color = watermark.color_hex || "#17365D";

    return (
        <div
            ref={containerRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 z-20 overflow-hidden"
        >
            <svg ref={patternRef} className="w-full h-full">
                <defs>
                    <pattern
                        id="edms-dynamic-wm"
                        width={tileW}
                        height={tileH}
                        patternUnits="userSpaceOnUse"
                        patternTransform={`rotate(${rotation})`}
                    >
                        <text
                            x="12"
                            y={tileH / 2}
                            fill={color}
                            fillOpacity={opacity}
                            fontFamily="Inter, Arial, sans-serif"
                            fontSize={fontSize}
                            fontWeight="700"
                        >
                            {watermark.text}
                        </text>
                    </pattern>
                </defs>
                <rect width="100%" height="100%" fill="url(#edms-dynamic-wm)" />
            </svg>
        </div>
    );
}

const { PDFDocument, rgb, StandardFonts, degrees } = require("pdf-lib");
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const Jimp = require("jimp");
const { readVaultBuffer, openVaultReadStream } = require("./vaultStorageService.js");

const sanitizeHtmlServer = (html = "") => {
    return String(html || "")
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
        .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
        .replace(/<(object|embed|link)[^>]*>/gi, "")
        .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/javascript:/gi, "");
};

/**
 * Strip EXIF/metadata segments from JPEG and text/EXIF chunks from PNG buffers.
 */
const stripImageMetadata = (buf, ext) => {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return buf;
    try {
        if (ext === ".jpg" || ext === ".jpeg") {
            if (buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
            const out = [buf.slice(0, 2)];
            let offset = 2;
            while (offset + 2 <= buf.length) {
                if (buf[offset] !== 0xff) break;
                const marker = buf[offset + 1];
                if (marker === 0xda || marker === 0xd9) {
                    out.push(buf.slice(offset));
                    break;
                }
                if (marker >= 0xd0 && marker <= 0xd7) {
                    out.push(buf.slice(offset, offset + 2));
                    offset += 2;
                    continue;
                }
                if (offset + 4 > buf.length) {
                    out.push(buf.slice(offset));
                    break;
                }
                const segLen = buf.readUInt16BE(offset + 2);
                const nextOffset = offset + 2 + segLen;
                // Keep everything except APP1..APP15 EXIF/XMP/IPTC markers (keep APP0 JFIF)
                if (marker < 0xe1 || marker > 0xef) {
                    out.push(buf.slice(offset, nextOffset));
                }
                offset = nextOffset;
            }
            return Buffer.concat(out);
        }

        if (ext === ".png") {
            const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
            if (!buf.slice(0, 8).equals(pngSig)) return buf;
            const out = [pngSig];
            let offset = 8;
            while (offset + 12 <= buf.length) {
                const len = buf.readUInt32BE(offset);
                const type = buf.slice(offset + 4, offset + 8).toString("ascii");
                const chunkEnd = offset + 12 + len;
                if (chunkEnd > buf.length) break;
                if (!["tEXt", "iTXt", "zTXt", "eXIf"].includes(type)) {
                    out.push(buf.slice(offset, chunkEnd));
                }
                offset = chunkEnd;
            }
            return Buffer.concat(out);
        }
    } catch {
        return buf;
    }
    return buf;
};

const hexToRgbTuple = (hex = "#17365D") => {
    const clean = String(hex || "#17365D").replace("#", "");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.09, 0.21, 0.36];
    return [
        parseInt(clean.slice(0, 2), 16) / 255,
        parseInt(clean.slice(2, 4), 16) / 255,
        parseInt(clean.slice(4, 6), 16) / 255
    ];
};

const escapeXml = (str = "") =>
    String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

/**
 * Inspect a stored document version and compute its render manifest (mode, pageCount, sheets).
 */
const getRenderManifest = async ({ storageKey, extension, mimeType, isPreviewSupported }) => {
    const ext = String(extension || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();

    if (!isPreviewSupported) {
        return { mode: "unsupported", pageCount: 0 };
    }

    const buf = await readVaultBuffer(storageKey);

    if (ext === ".pdf" || mime === "application/pdf") {
        const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
        return { mode: "pdf", pageCount: pdfDoc.getPageCount() };
    }

    if ((mime.startsWith("image/") && mime !== "image/svg+xml") || [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
        return { mode: "image", pageCount: 1 };
    }

    if (ext === ".docx") {
        const result = await mammoth.convertToHtml({ buffer: buf });
        const cleanHtml = sanitizeHtmlServer(result.value || "<p>Empty document</p>");
        const chunks = chunkHtmlString(cleanHtml, 3200);
        return { mode: "html", pageCount: Math.max(1, chunks.length) };
    }

    if ([".xlsx", ".xls", ".csv"].includes(ext)) {
        const wb = XLSX.read(buf, { type: "buffer" });
        const firstSheet = wb.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { header: 1 });
        const pageSize = 50;
        const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
        return { mode: "sheet", pageCount, sheets: wb.SheetNames };
    }

    if ([".txt", ".md"].includes(ext) || mime.startsWith("text/")) {
        const lines = buf.toString("utf8").split(/\r?\n/);
        const pageCount = Math.max(1, Math.ceil(lines.length / 80));
        return { mode: "text", pageCount };
    }

    return { mode: "unsupported", pageCount: 0 };
};

const chunkHtmlString = (html, maxChars = 3200) => {
    if (!html) return ["<p>Empty document</p>"];
    const blocks = html.split(/(?=<(?:h[1-6]|p|table|ul|ol|blockquote)\b)/i).filter(Boolean);
    if (blocks.length === 0) return [html];

    const pages = [];
    let current = "";
    for (const blk of blocks) {
        if (current.length + blk.length > maxChars && current.length > 0) {
            pages.push(current);
            current = blk;
        } else {
            current += blk;
        }
    }
    if (current) pages.push(current);
    return pages.length ? pages : [html];
};

const toWinAnsiSafeText = (text = "") =>
    String(text || "")
        .replace(/[\u2022\u2023\u25E6]/g, "-")
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const stampWatermarkOnPdfPage = (page, font, watermarkSpec) => {
    if (!watermarkSpec?.active || !watermarkSpec.text) return;
    const { width, height } = page.getSize();
    const [r, g, b] = hexToRgbTuple(watermarkSpec.color_hex);
    const fontSize = Math.max(9, Math.min(18, Number(watermarkSpec.font_size_px || 12)));
    const opacity = Math.max(0.1, Math.min(0.5, Number(watermarkSpec.opacity || 0.22)));
    const angle = Number(watermarkSpec.rotation_deg ?? -30);
    const stepY = watermarkSpec.density === "high" ? 130 : watermarkSpec.density === "low" ? 260 : 185;
    const stepX = watermarkSpec.density === "high" ? 280 : 380;
    const safeText = toWinAnsiSafeText(watermarkSpec.text).slice(0, 90);

    for (let y = 40; y < height + 100; y += stepY) {
        for (let x = -60; x < width + 80; x += stepX) {
            page.drawText(safeText, {
                x,
                y,
                size: fontSize,
                font,
                color: rgb(r, g, b),
                opacity,
                rotate: degrees(angle)
            });
        }
    }
};

/**
 * Render a single controlled page for a viewer session.
 * Never returns raw multi-page documents or unstripped/unwatermarked restricted originals.
 */
const renderControlledPage = async ({
    storageKey,
    extension,
    mimeType,
    pageNum = 1,
    sheetName = "",
    watermarkSpec
}) => {
    const ext = String(extension || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();
    const buf = await readVaultBuffer(storageKey);

    // 1. PDF -> Single-page metadata-stripped PDF with server-stamped watermark for canvas rendering
    if (ext === ".pdf" || mime === "application/pdf") {
        const srcPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
        const totalPages = srcPdf.getPageCount();
        const pageIdx = Math.min(Math.max(0, Number(pageNum) - 1), Math.max(0, totalPages - 1));

        const outPdf = await PDFDocument.create();
        outPdf.setTitle("");
        outPdf.setAuthor("");
        outPdf.setSubject("");
        outPdf.setKeywords([]);
        outPdf.setProducer("Interlink Secure Viewer");
        outPdf.setCreator("Interlink EDMS");

        const [copied] = await outPdf.copyPages(srcPdf, [pageIdx]);
        outPdf.addPage(copied);

        if (watermarkSpec?.active && watermarkSpec.text) {
            const font = await outPdf.embedFont(StandardFonts.HelveticaBold);
            stampWatermarkOnPdfPage(outPdf.getPage(0), font, watermarkSpec);
        }

        const pdfBytes = await outPdf.save();
        return {
            contentType: "application/pdf",
            body: Buffer.from(pdfBytes),
            totalPages
        };
    }

    // 2. Images -> EXIF-stripped image wrapped in watermarked SVG frame when watermark is active
    if ((mime.startsWith("image/") && mime !== "image/svg+xml") || [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
        const cleanBuf = stripImageMetadata(buf, ext);
        if (watermarkSpec?.active && watermarkSpec.text) {
            const b64 = cleanBuf.toString("base64");
            const safeMime = mime.startsWith("image/") ? mime : "image/png";
            const wmText = escapeXml(watermarkSpec.text);
            const op = Number(watermarkSpec.opacity || 0.25).toFixed(2);
            const rot = Number(watermarkSpec.rotation_deg ?? -30);
            const fSize = Number(watermarkSpec.font_size_px || 14);
            const col = escapeXml(watermarkSpec.color_hex || "#17365D");

            const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 850" width="1200" height="850">
  <rect width="1200" height="850" fill="#f8fafc"/>
  <image href="data:${safeMime};base64,${b64}" x="20" y="20" width="1160" height="810" preserveAspectRatio="xMidYMid meet"/>
  <defs>
    <pattern id="wm" width="460" height="200" patternUnits="userSpaceOnUse" patternTransform="rotate(${rot})">
      <text x="10" y="100" fill="${col}" fill-opacity="${op}" font-family="Arial, sans-serif" font-size="${fSize}" font-weight="700">${wmText}</text>
    </pattern>
  </defs>
  <rect width="1200" height="850" fill="url(#wm)" pointer-events="none"/>
</svg>`;
            return {
                contentType: "image/svg+xml; charset=utf-8",
                body: Buffer.from(svg, "utf8"),
                totalPages: 1
            };
        }

        return {
            contentType: mime || "image/png",
            body: cleanBuf,
            totalPages: 1
        };
    }

    // 3. DOCX -> Paginated sanitized HTML JSON
    if (ext === ".docx") {
        const result = await mammoth.convertToHtml({ buffer: buf });
        const cleanHtml = sanitizeHtmlServer(result.value || "<p>Empty document</p>");
        const pages = chunkHtmlString(cleanHtml, 3200);
        const idx = Math.min(Math.max(0, Number(pageNum) - 1), pages.length - 1);
        return {
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({
                mode: "html",
                page: idx + 1,
                totalPages: pages.length,
                html: pages[idx]
            })
        };
    }

    // 4. XLSX / XLS / CSV -> Paginated sanitized JSON rows
    if ([".xlsx", ".xls", ".csv"].includes(ext)) {
        const wb = XLSX.read(buf, { type: "buffer" });
        const targetSheet = sheetName && wb.SheetNames.includes(sheetName) ? sheetName : wb.SheetNames[0];
        const allRows = XLSX.utils.sheet_to_json(wb.Sheets[targetSheet], { header: 1 });
        const pageSize = 50;
        const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
        const idx = Math.min(Math.max(0, Number(pageNum) - 1), totalPages - 1);
        const headerRow = allRows[0] || [];
        const sliceStart = idx * pageSize;
        const rows = allRows.slice(sliceStart, sliceStart + pageSize);
        return {
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({
                mode: "sheet",
                sheetName: targetSheet,
                sheets: wb.SheetNames,
                page: idx + 1,
                totalPages,
                headerRow,
                rows
            })
        };
    }

    // 5. TXT / MD -> Paginated text
    if ([".txt", ".md"].includes(ext) || mime.startsWith("text/")) {
        const lines = buf.toString("utf8").split(/\r?\n/);
        const pageSize = 80;
        const totalPages = Math.max(1, Math.ceil(lines.length / pageSize));
        const idx = Math.min(Math.max(0, Number(pageNum) - 1), totalPages - 1);
        const text = lines.slice(idx * pageSize, (idx + 1) * pageSize).join("\n");
        return {
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({
                mode: "text",
                page: idx + 1,
                totalPages,
                text
            })
        };
    }

    return {
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
            mode: "unsupported",
            page: 1,
            totalPages: 0,
            message: "Controlled preview is not available for this format."
        })
    };
};

/**
 * Prepare a downloadable file payload with dynamic watermark stamped onto
 * supported formats (PDF, PNG/JPEG/GIF/BMP, TXT/MD) whenever watermarking is active.
 */
const prepareWatermarkedDownload = async ({ storageKey, extension, mimeType, watermarkSpec }) => {
    const ext = String(extension || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();

    if (!watermarkSpec?.active || !watermarkSpec.text) {
        return {
            isWatermarked: false,
            stream: await openVaultReadStream(storageKey),
            contentType: mimeType || "application/octet-stream"
        };
    }

    // 1. PDF -> Stamp diagonal watermark across all pages
    if (ext === ".pdf" || mime === "application/pdf") {
        const buf = await readVaultBuffer(storageKey);
        const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
        const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        for (const page of pdfDoc.getPages()) {
            stampWatermarkOnPdfPage(page, font, watermarkSpec);
        }
        const pdfBytes = await pdfDoc.save();
        return {
            isWatermarked: true,
            buffer: Buffer.from(pdfBytes),
            contentType: "application/pdf"
        };
    }

    // 2. Raster images -> Composite rotated watermark text using pure-JS Jimp
    if (
        [".png", ".jpg", ".jpeg", ".bmp", ".gif"].includes(ext) ||
        ["image/png", "image/jpeg", "image/bmp", "image/gif"].includes(mime)
    ) {
        const rawBuf = await readVaultBuffer(storageKey);
        const cleanBuf = stripImageMetadata(rawBuf, ext);
        const img = await Jimp.read(cleanBuf);
        const w = img.bitmap.width;
        const h = img.bitmap.height;

        const font = await Jimp.loadFont(w > 1100 ? Jimp.FONT_SANS_32_BLACK : Jimp.FONT_SANS_16_BLACK);
        const label = watermarkSpec.text.slice(0, 72);
        const textWidth = Math.max(240, Jimp.measureText(font, label) + 40);
        const textHeight = 48;

        const tile = new Jimp(textWidth, textHeight, 0x00000000);
        tile.print(font, 16, 12, label);
        tile.rotate(-(Number(watermarkSpec.rotation_deg ?? -30)), true);
        tile.opacity(Math.min(0.55, Math.max(0.18, Number(watermarkSpec.opacity || 0.25))));

        const stepX = Math.max(180, Math.round(tile.bitmap.width * 0.9));
        const stepY = Math.max(120, Math.round(tile.bitmap.height * 1.1));

        for (let y = -40; y < h; y += stepY) {
            for (let x = -40; x < w; x += stepX) {
                img.composite(tile, x, y);
            }
        }

        const outMime = ext === ".png" || mime === "image/png" ? Jimp.MIME_PNG : Jimp.MIME_JPEG;
        const outBuf = await img.getBufferAsync(outMime);
        return {
            isWatermarked: true,
            buffer: outBuf,
            contentType: outMime
        };
    }

    // 3. Plain text / Markdown -> Prepend watermark banner
    if ([".txt", ".md"].includes(ext) || mime === "text/plain" || mime === "text/markdown") {
        const buf = await readVaultBuffer(storageKey);
        const banner = `=== INTERLINK SECURE WATERMARK: ${watermarkSpec.text} ===\n\n`;
        return {
            isWatermarked: true,
            buffer: Buffer.concat([Buffer.from(banner, "utf8"), buf]),
            contentType: mimeType || "text/plain; charset=utf-8"
        };
    }

    return {
        isWatermarked: false,
        stream: await openVaultReadStream(storageKey),
        contentType: mimeType || "application/octet-stream"
    };
};

module.exports = {
    getRenderManifest,
    renderControlledPage,
    prepareWatermarkedDownload,
    stripImageMetadata
};

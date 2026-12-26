import {MERMAID_IMG_MARKER} from "./mermaidProcessor";

export type ImageCompressionFormat = "webp" | "jpeg" | "original";

export interface ImageCompressionOptions {
    /** Output format. "original" keeps the sniffed source MIME type. */
    format: ImageCompressionFormat;
    /** Lossy encoder quality percentage (50–95). Converted to [0.5, 0.95] for canvas.toBlob(). */
    quality: number;
    /** Maximum target width in pixels (0 disables resizing). */
    maxWidth: number;
}

export interface DecodedImage {
    readonly width: number;
    readonly height: number;
    close(): void;
}

export interface ImageCodecAdapter {
    decode(blob: Blob): Promise<DecodedImage>;
    encode(
        decoded: DecodedImage,
        targetWidth: number,
        targetHeight: number,
        targetMime: string,
        quality: number,
    ): Promise<Blob | null>;
}

export interface TargetDimensions {
    width: number;
    height: number;
    resized: boolean;
}

const VALID_FORMATS: ReadonlySet<string> = new Set<ImageCompressionFormat>(["webp", "jpeg", "original"]);
const DEFAULT_FORMAT: ImageCompressionFormat = "webp";
const DEFAULT_QUALITY = 82;
const MIN_QUALITY = 50;
const MAX_QUALITY = 95;
const DEFAULT_MAX_WIDTH = 1600;

const MERMAID_WEBP_QUALITY_FLOOR = 0.90;
const MERMAID_JPEG_QUALITY_FLOOR = 0.92;

export const MAX_CANVAS_DIMENSION = 16384;
export const MAX_CANVAS_AREA = 64 * 1024 * 1024;

const HEADER_SNIFF_BYTES = 64;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|ico|avif|heic|heif|tiff?)$/i;

const MIME_TO_EXT: Readonly<Record<string, string>> = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/png": "png",
};

const COMPRESSIBLE_MIMES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp"]);
const AVIF_BRANDS: ReadonlySet<string> = new Set(["avif", "avis", "avio"]);
const HEIC_BRANDS: ReadonlySet<string> = new Set([
    "heic",
    "heix",
    "hevc",
    "hevx",
    "heim",
    "heis",
    "hevm",
    "hevs",
]);

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
    let out = "";
    const end = Math.min(bytes.length, offset + length);
    for (let i = offset; i < end; i++) {
        out += String.fromCharCode(bytes[i]);
    }
    return out;
}

function hasPngSignature(bytes: Uint8Array): boolean {
    if (bytes.length < PNG_SIGNATURE.length) return false;
    for (let i = 0; i < PNG_SIGNATURE.length; i++) {
        if (bytes[i] !== PNG_SIGNATURE[i]) return false;
    }
    return true;
}

function hasWebpSignature(bytes: Uint8Array): boolean {
    return (
        bytes.length >= 12 &&
        readAscii(bytes, 0, 4) === "RIFF" &&
        readAscii(bytes, 8, 4) === "WEBP"
    );
}

function normalizeMime(mime: string): string {
    const lower = mime.toLowerCase();
    return lower === "image/jpg" ? "image/jpeg" : lower;
}

/**
 * Sniff image MIME type strictly from magic bytes.
 * Returns null if bytes do not match a known image signature.
 */
export function sniffImageMime(bytes: Uint8Array): string | null {
    if (bytes.length === 0) return null;

    // JPEG: FF D8 FF
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "image/jpeg";
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (hasPngSignature(bytes)) {
        return "image/png";
    }

    // GIF: GIF87a / GIF89a
    if (bytes.length >= 6) {
        const sig = readAscii(bytes, 0, 6);
        if (sig === "GIF87a" || sig === "GIF89a") {
            return "image/gif";
        }
    }

    // WebP: RIFF....WEBP
    if (hasWebpSignature(bytes)) {
        return "image/webp";
    }

    // ISO BMFF (AVIF / HEIC): ....ftyp<brand>
    if (bytes.length >= 12 && readAscii(bytes, 4, 4) === "ftyp") {
        const majorBrand = readAscii(bytes, 8, 4).toLowerCase();
        if (AVIF_BRANDS.has(majorBrand)) return "image/avif";
        if (HEIC_BRANDS.has(majorBrand)) return "image/heic";

        const boxSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, false);
        const searchEnd = Math.min(bytes.length, boxSize >= 16 ? boxSize : bytes.length);
        let sawGenericMif = majorBrand === "mif1" || majorBrand === "msf1";
        for (let offset = 16; offset + 4 <= searchEnd; offset += 4) {
            const brand = readAscii(bytes, offset, 4).toLowerCase();
            if (AVIF_BRANDS.has(brand)) return "image/avif";
            if (HEIC_BRANDS.has(brand)) return "image/heic";
            if (brand === "mif1" || brand === "msf1") sawGenericMif = true;
        }
        if (sawGenericMif) return "image/heic";
    }

    // SVG: leading optional UTF-8 BOM + whitespace, then <svg or <?xml ... <svg
    let start = 0;
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        start = 3;
    }
    const text = readAscii(bytes, start, Math.min(bytes.length - start, 256)).trimStart().toLowerCase();
    if (text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg")) || text.startsWith("<!doctype svg")) {
        return "image/svg+xml";
    }

    return null;
}

/**
 * Detect animated PNG (APNG) by walking PNG chunks from offset 8 until IDAT or IEND.
 */
export function isAnimatedPng(bytes: Uint8Array): boolean {
    if (!hasPngSignature(bytes)) return false;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 8;
    while (offset <= bytes.byteLength - 12) {
        const length = view.getUint32(offset, false);
        const type = readAscii(bytes, offset + 4, 4);
        if (type === "acTL") return true;
        if (type === "IDAT" || type === "IEND") return false;
        // Overflow-safe bounds check against remaining bytes (4 len + 4 type + 4 crc = 12).
        if (length > bytes.byteLength - offset - 12) return false;
        offset += 12 + length;
    }
    return false;
}

/**
 * Detect animated WebP via VP8X animation flag (bit 0x02 at offset 20)
 * plus fallback RIFF chunk walk for ANIM / ANMF chunks.
 */
export function isAnimatedWebp(bytes: Uint8Array): boolean {
    if (!hasWebpSignature(bytes)) return false;

    if (bytes.byteLength >= 21 && readAscii(bytes, 12, 4) === "VP8X" && (bytes[20] & 0x02) !== 0) {
        return true;
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 12;
    while (offset <= bytes.byteLength - 8) {
        const chunkId = readAscii(bytes, offset, 4);
        const size = view.getUint32(offset + 4, true);
        const remaining = bytes.byteLength - offset - 8;
        if (size > remaining) return false;
        if (chunkId === "ANIM" || chunkId === "ANMF") return true;
        if (chunkId === "VP8X" && size >= 1 && offset + 8 < bytes.byteLength && (bytes[offset + 8] & 0x02) !== 0) {
            return true;
        }
        const paddedSize = size + (size & 1);
        if (paddedSize > remaining) return false;
        offset += 8 + paddedSize;
    }
    return false;
}

/**
 * Check whether a filename is an Excalidraw file (case-insensitive).
 * Canvas re-encoding strips embedded Excalidraw scene JSON from exported PNG/SVG files.
 */
export function isExcalidrawFile(filename: string): boolean {
    const lower = filename.toLowerCase();
    return (
        lower.endsWith(".excalidraw") ||
        lower.endsWith(".excalidraw.png") ||
        lower.endsWith(".excalidraw.svg")
    );
}

/**
 * Check whether a filename should be skipped strictly by extension.
 */
function shouldSkipByExtension(filename: string): boolean {
    const lower = filename.toLowerCase();
    return lower.endsWith(".gif") || lower.endsWith(".svg") || isExcalidrawFile(lower);
}

/**
 * Rewrite an image filename extension to match the target MIME type.
 * - Preserves `.jpeg` when staying JPEG.
 * - Keeps non-image dots (`my.photo.2026` -> `my.photo.2026.webp`).
 * - Strips trailing dots (`trailing.` -> `trailing.webp`).
 * - Guards dotfiles (`.png` stays `.png`).
 */
export function rewriteImageFilename(filename: string, targetMime: string): string {
    const normalized = normalizeMime(targetMime);
    const defaultExt = MIME_TO_EXT[normalized];
    if (!defaultExt || filename.length === 0) {
        return filename;
    }

    const match = IMAGE_EXT_RE.exec(filename);
    if (match) {
        if (match.index === 0) {
            // Literal dotfile such as ".png" — do not turn it into ".webp".
            return filename;
        }
        const matchedExt = match[1].toLowerCase();
        const ext = normalized === "image/jpeg" && matchedExt === "jpeg" ? "jpeg" : defaultExt;
        return `${filename.slice(0, match.index)}.${ext}`;
    }

    const stripped = filename.replace(/\.+$/, "");
    if (stripped.length === 0) {
        return filename;
    }
    return `${stripped}.${defaultExt}`;
}

/**
 * Sanitize compression options loaded from persisted settings / data.json.
 */
export function sanitizeCompressionOptions(
    options: Partial<ImageCompressionOptions> | null | undefined,
): ImageCompressionOptions {
    const rawFormat = options?.format;
    const format: ImageCompressionFormat =
        typeof rawFormat === "string" && VALID_FORMATS.has(rawFormat)
            ? rawFormat
            : DEFAULT_FORMAT;

    const rawQuality = options?.quality;
    const quality =
        typeof rawQuality === "number" && Number.isFinite(rawQuality)
            ? Math.round(Math.max(MIN_QUALITY, Math.min(MAX_QUALITY, rawQuality)))
            : DEFAULT_QUALITY;

    const rawMaxWidth = options?.maxWidth;
    let maxWidth: number;
    if (rawMaxWidth === undefined || rawMaxWidth === null) {
        maxWidth = DEFAULT_MAX_WIDTH;
    } else if (typeof rawMaxWidth === "number" && Number.isFinite(rawMaxWidth) && rawMaxWidth >= 0) {
        maxWidth = Math.floor(rawMaxWidth);
    } else {
        maxWidth = 0;
    }

    return {format, quality, maxWidth};
}

/**
 * Compute target dimensions for aspect-preserving width capping.
 */
export function computeTargetDimensions(
    width: number,
    height: number,
    maxWidth: number,
): TargetDimensions {
    if (width <= 0 || height <= 0 || maxWidth <= 0 || width <= maxWidth) {
        return {width, height, resized: false};
    }
    const targetWidth = maxWidth;
    const targetHeight = Math.max(1, Math.round((height * maxWidth) / width));
    return {width: targetWidth, height: targetHeight, resized: true};
}

async function isAnimatedPngFile(file: File): Promise<boolean> {
    if (file.size < 20) return false;
    let offset = 8;
    while (offset <= file.size - 12) {
        const headerBuf = await file.slice(offset, offset + 8).arrayBuffer();
        const headerBytes = new Uint8Array(headerBuf);
        if (headerBytes.byteLength < 8) return false;
        const length = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength).getUint32(0, false);
        const type = readAscii(headerBytes, 4, 4);
        if (type === "acTL") return true;
        if (type === "IDAT" || type === "IEND") return false;
        if (length > file.size - offset - 12) return false;
        offset += 12 + length;
    }
    return false;
}

async function isAnimatedWebpFile(file: File): Promise<boolean> {
    if (file.size < 12) return false;
    const firstChunkLen = Math.min(21, file.size);
    const firstBytes = new Uint8Array(await file.slice(0, firstChunkLen).arrayBuffer());
    if (!hasWebpSignature(firstBytes)) return false;

    if (firstBytes.byteLength >= 21 && readAscii(firstBytes, 12, 4) === "VP8X" && (firstBytes[20] & 0x02) !== 0) {
        return true;
    }

    let offset = 12;
    while (offset <= file.size - 8) {
        const headerBytes = new Uint8Array(await file.slice(offset, offset + 8).arrayBuffer());
        if (headerBytes.byteLength < 8) return false;
        const chunkId = readAscii(headerBytes, 0, 4);
        const size = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength).getUint32(4, true);
        const remaining = file.size - offset - 8;
        if (size > remaining) return false;
        if (chunkId === "ANIM" || chunkId === "ANMF") return true;
        if (chunkId === "VP8X" && size >= 1 && offset + 8 < file.size) {
            const flagByte = new Uint8Array(await file.slice(offset + 8, offset + 9).arrayBuffer());
            if (flagByte.byteLength >= 1 && (flagByte[0] & 0x02) !== 0) {
                return true;
            }
        }
        const paddedSize = size + (size & 1);
        if (paddedSize > remaining) return false;
        offset += 8 + paddedSize;
    }
    return false;
}

export function createDefaultCodecAdapter(): ImageCodecAdapter {
    return {
        async decode(blob: Blob): Promise<DecodedImage> {
            return await createImageBitmap(blob, {
                // TS 4.9 lib.dom.d.ts omits "from-image" from ImageOrientation even
                // though Chromium/Electron supports it and defaults to it.
                imageOrientation: "from-image" as ImageOrientation,
                colorSpaceConversion: "default",
                premultiplyAlpha: "default",
            });
        },
        async encode(
            decoded: DecodedImage,
            targetWidth: number,
            targetHeight: number,
            targetMime: string,
            quality: number,
        ): Promise<Blob | null> {
            const canvas = activeDocument.createElement("canvas");
            canvas.width = targetWidth;
            canvas.height = targetHeight;
            try {
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    throw new Error("Failed to acquire 2D canvas context");
                }
                if (targetMime === "image/jpeg") {
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, targetWidth, targetHeight);
                }
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(decoded, 0, 0, targetWidth, targetHeight);
                return await new Promise<Blob | null>((resolve) => {
                    canvas.toBlob((blob) => resolve(blob), targetMime, quality);
                });
            } finally {
                canvas.width = 0;
                canvas.height = 0;
            }
        },
    };
}

export default class ImageCompressor {
    private readonly options: ImageCompressionOptions;
    private readonly adapter: ImageCodecAdapter;
    private mutex: Promise<void> = Promise.resolve();

    constructor(
        options: Partial<ImageCompressionOptions>,
        adapter: ImageCodecAdapter = createDefaultCodecAdapter(),
    ) {
        this.options = sanitizeCompressionOptions(options);
        this.adapter = adapter;
    }

    async compress(image: File): Promise<File> {
        try {
            if (shouldSkipByExtension(image.name)) {
                return image;
            }

            const sniffLength = Math.min(HEADER_SNIFF_BYTES, image.size);
            const headerBytes = new Uint8Array(await image.slice(0, sniffLength).arrayBuffer());
            const rawMime = sniffImageMime(headerBytes);
            if (!rawMime) {
                return image;
            }

            const sniffedMime = normalizeMime(rawMime);
            if (!COMPRESSIBLE_MIMES.has(sniffedMime)) {
                return image;
            }

            if (sniffedMime === "image/png" && await isAnimatedPngFile(image)) {
                return image;
            }
            if (sniffedMime === "image/webp" && await isAnimatedWebpFile(image)) {
                return image;
            }

            const targetMime = this.options.format === "original"
                ? sniffedMime
                : this.options.format === "jpeg"
                    ? "image/jpeg"
                    : "image/webp";

            // Pre-decode skip when resizing is disabled and format is unchanged
            if (this.options.maxWidth === 0) {
                if (sniffedMime === "image/png" && targetMime === "image/png") {
                    return image;
                }
                if (sniffedMime === "image/webp" && targetMime === "image/webp") {
                    return image;
                }
            }

            return await this.runExclusive(async () => {
                // Pass corrected MIME without copying underlying bytes
                const sourceBlob = image.slice(0, image.size, sniffedMime);
                const decoded = await this.adapter.decode(sourceBlob);
                try {
                    const {width: targetWidth, height: targetHeight, resized} = computeTargetDimensions(
                        decoded.width,
                        decoded.height,
                        this.options.maxWidth,
                    );

                    if (
                        targetWidth <= 0 ||
                        targetHeight <= 0 ||
                        targetWidth > MAX_CANVAS_DIMENSION ||
                        targetHeight > MAX_CANVAS_DIMENSION ||
                        targetWidth * targetHeight > MAX_CANVAS_AREA
                    ) {
                        console.warn(
                            `ImageCompressor: skipping "${image.name}" because target dimensions ${targetWidth}x${targetHeight} exceed canvas limits`,
                        );
                        return image;
                    }

                    // Skip lossless PNG->PNG and lossy WebP->WebP re-encoding when not resized
                    if (!resized) {
                        if (sniffedMime === "image/png" && targetMime === "image/png") {
                            return image;
                        }
                        if (sniffedMime === "image/webp" && targetMime === "image/webp") {
                            return image;
                        }
                    }

                    let effectiveQuality = this.options.quality / 100;
                    if (image.name.startsWith(MERMAID_IMG_MARKER)) {
                        if (targetMime === "image/webp") {
                            effectiveQuality = Math.max(effectiveQuality, MERMAID_WEBP_QUALITY_FLOOR);
                        } else if (targetMime === "image/jpeg") {
                            effectiveQuality = Math.max(effectiveQuality, MERMAID_JPEG_QUALITY_FLOOR);
                        }
                    }

                    const blob = await this.adapter.encode(
                        decoded,
                        targetWidth,
                        targetHeight,
                        targetMime,
                        effectiveQuality,
                    );

                    if (!blob || blob.size === 0 || normalizeMime(blob.type) !== targetMime || blob.size >= image.size) {
                        return image;
                    }

                    const newName = rewriteImageFilename(image.name, targetMime);
                    return new File([blob], newName, {
                        type: targetMime,
                        lastModified: image.lastModified,
                    });
                } finally {
                    decoded.close();
                }
            });
        } catch (err) {
            console.warn(`ImageCompressor: failed to compress "${image.name}", uploading original`, err);
            return image;
        }
    }

    private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
        const next: Promise<T> = this.mutex.then(fn, fn);
        this.mutex = next.then<void, void>(
            () => undefined,
            () => undefined,
        );
        return next;
    }
}

import {requestUrl} from "obsidian";
import ApiError from "./apiError";
import {errorMessage} from "./errorUtils";

export interface WebImageDownloadResult {
    buffer: ArrayBuffer;
    filename: string;
    contentType?: string;
}

const MAX_WEB_IMAGE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

const CONTENT_TYPE_EXTENSION_MAP: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'image/webp': '.webp'
};

function normalizeContentType(contentType?: string): string {
    if (!contentType) return '';
    return contentType.split(';')[0].trim().toLowerCase();
}

function isPrivateIpv4(host: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!match) return false;
    const octets = match.slice(1).map(Number);
    if (octets.some(n => n > 255)) return false;
    const [a, b] = octets;
    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
    );
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return true;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
        return true;
    }
    if (isPrivateIpv4(host)) {
        return true;
    }
    // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), and IPv4-mapped private addresses
    if (host === "::1" || host === "::" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
        return true;
    }
    if (/^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host)) {
        return true;
    }
    if (host.startsWith("::ffff:")) {
        const mapped = host.slice("::ffff:".length);
        if (isPrivateIpv4(mapped)) {
            return true;
        }
        // Node/WHATWG URL normalizes ::ffff:127.0.0.1 to ::ffff:7f00:1
        const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(mapped);
        if (hexMatch) {
            const hi = parseInt(hexMatch[1], 16);
            const lo = parseInt(hexMatch[2], 16);
            const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
            if (isPrivateIpv4(dotted)) {
                return true;
            }
        }
    }
    return false;
}

export function getExtensionFromContentType(contentType?: string): string {
    const base = normalizeContentType(contentType);
    if (!base) return '.jpg';
    return CONTENT_TYPE_EXTENSION_MAP[base] || '.jpg';
}

export function extractFilename(url: string, contentType?: string): string {
    const timestamp = Date.now() + "_" + Math.random().toString(36).slice(2);
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        const segments = pathname.split('/').filter(s => s.length > 0);
        let filename = segments.length > 0 ? segments[segments.length - 1] : '';

        if (filename && /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(filename)) {
            return decodeURIComponent(filename);
        }
        const extension = getExtensionFromContentType(contentType);
        return `web-image-${timestamp}${extension}`;
    } catch {
        const extension = getExtensionFromContentType(contentType);
        return `web-image-${timestamp}${extension}`;
    }
}

export class WebImageDownloader {
    /**
     * Download an image from a web URL
     * @param url The URL of the image to download
     * @returns Promise with the image buffer and metadata
     */
    static async download(url: string): Promise<WebImageDownloadResult> {
        let parsed: URL;
        try {
            parsed = new URL(url);
        } catch {
            throw new ApiError(`Invalid web image URL: ${url}`);
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new ApiError(`Blocked non-HTTP(S) URL: ${url}`);
        }
        if (isPrivateOrLocalHostname(parsed.hostname)) {
            throw new ApiError(`Blocked download from private or local address: ${parsed.hostname}`);
        }

        try {
            // Use Obsidian's requestUrl which handles CORS and authentication better
            const response = await requestUrl({
                url: url,
                method: 'GET',
                headers: {
                    'User-Agent': 'Obsidian-Image-Upload-Toolkit'
                }
            });

            if (response.status !== 200) {
                throw new ApiError(`Failed to download image: HTTP ${response.status}`);
            }

            if (response.arrayBuffer.byteLength > MAX_WEB_IMAGE_BYTES) {
                throw new ApiError(`Image exceeds maximum allowed size (${MAX_WEB_IMAGE_BYTES} bytes)`);
            }

            // Get content type from headers
            const rawContentType = response.headers['content-type'] || response.headers['Content-Type'];
            const baseContentType = normalizeContentType(rawContentType);
            
            // Validate it's an image
            if (baseContentType && !baseContentType.startsWith('image/')) {
                throw new ApiError(`URL does not point to an image (Content-Type: ${rawContentType})`);
            }

            // Extract filename from URL or generate one
            const filename = this.extractFilename(url, baseContentType || undefined);

            return {
                buffer: response.arrayBuffer,
                filename: filename,
                contentType: baseContentType || undefined
            };
        } catch (error) {
            if (error instanceof ApiError) {
                throw error;
            }
            throw new ApiError(`Failed to download image from ${url}: ${errorMessage(error)}`);
        }
    }

    private static extractFilename(url: string, contentType?: string): string {
        return extractFilename(url, contentType);
    }

    private static getExtensionFromContentType(contentType?: string): string {
        return getExtensionFromContentType(contentType);
    }

    static isWebImage(url: string): boolean {
        return url.startsWith('http://') || url.startsWith('https://');
    }
}
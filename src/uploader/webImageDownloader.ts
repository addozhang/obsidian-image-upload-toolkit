import {promises as dns} from "dns";
import {requestUrl} from "obsidian";
import ApiError from "./apiError";
import {errorMessage} from "./errorUtils";
import {UploaderUtils} from "./uploaderUtils";

export interface WebImageDownloadResult {
    buffer: ArrayBuffer;
    filename: string;
    contentType?: string;
}

export interface DnsLookupEntry {
    address: string;
    family?: number;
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

function isIpv4Literal(host: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!match) return false;
    return match.slice(1).every(n => Number(n) <= 255);
}

function isBenchmarkingIpv4(host: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!match) return false;
    const octets = match.slice(1).map(Number);
    if (octets.some(n => n > 255)) return false;
    return octets[0] === 198 && (octets[1] === 18 || octets[1] === 19);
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
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 198 && (b === 18 || b === 19)) ||
        a >= 224 // multicast (224.0.0.0/4), reserved (240.0.0.0/4), broadcast (255.255.255.255)
    );
}

function hextetsToIpv4(hi: number, lo: number): string {
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function parseIpv6Hextets(host: string): number[] | null {
    if (!host.includes(":")) return null;
    // Handle trailing dotted-quad IPv4 (e.g., ::ffff:127.0.0.1)
    let normalized = host;
    const lastColon = normalized.lastIndexOf(":");
    const tail = normalized.slice(lastColon + 1);
    if (tail.includes(".")) {
        if (!isIpv4Literal(tail)) return null;
        const [a, b, c, d] = tail.split(".").map(Number);
        const hi = ((a << 8) | b).toString(16);
        const lo = ((c << 8) | d).toString(16);
        normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
    }

    const halves = normalized.split("::");
    if (halves.length > 2) return null;

    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];

    const parseGroup = (g: string): number | null => {
        if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
        return parseInt(g, 16);
    };

    const leftNums: number[] = [];
    for (const g of left) {
        const n = parseGroup(g);
        if (n === null) return null;
        leftNums.push(n);
    }
    const rightNums: number[] = [];
    for (const g of right) {
        const n = parseGroup(g);
        if (n === null) return null;
        rightNums.push(n);
    }

    if (halves.length === 1) {
        return leftNums.length === 8 ? leftNums : null;
    }
    const fillCount = 8 - (leftNums.length + rightNums.length);
    if (fillCount < 1) return null;
    return [...leftNums, ...Array<number>(fillCount).fill(0), ...rightNums];
}

function isPrivateIpv6(hextets: number[]): boolean {
    const isAllZero = (end: number) => hextets.slice(0, end).every(h => h === 0);

    // Unspecified (::) and loopback (::1)
    if (isAllZero(7) && (hextets[7] === 0 || hextets[7] === 1)) {
        return true;
    }
    // ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    if ((hextets[0] & 0xfe00) === 0xfc00) return true;
    if ((hextets[0] & 0xffc0) === 0xfe80) return true;
    if ((hextets[0] & 0xff00) === 0xff00) return true;
    // Documentation (2001:db8::/32)
    if (hextets[0] === 0x2001 && hextets[1] === 0x0db8) return true;
    // Local-use NAT64 (64:ff9b:1::/48)
    if (hextets[0] === 0x0064 && hextets[1] === 0xff9b && hextets[2] === 0x0001) return true;
    // Well-known NAT64 (64:ff9b::/96)
    if (
        hextets[0] === 0x0064 &&
        hextets[1] === 0xff9b &&
        hextets[2] === 0 &&
        hextets[3] === 0 &&
        hextets[4] === 0 &&
        hextets[5] === 0
    ) {
        return isPrivateIpv4(hextetsToIpv4(hextets[6], hextets[7]));
    }
    // 6to4 (2002::/16) embedding an IPv4 address in hextets 1..2
    if (hextets[0] === 0x2002) {
        return isPrivateIpv4(hextetsToIpv4(hextets[1], hextets[2]));
    }
    // IPv4-compatible (::/96)
    if (isAllZero(6)) {
        return isPrivateIpv4(hextetsToIpv4(hextets[6], hextets[7]));
    }
    // IPv4-mapped (::ffff:0:0/96)
    if (isAllZero(5) && hextets[5] === 0xffff) {
        return isPrivateIpv4(hextetsToIpv4(hextets[6], hextets[7]));
    }
    // IPv4-translated (::ffff:0:0:0/96)
    if (isAllZero(4) && hextets[4] === 0xffff && hextets[5] === 0) {
        return isPrivateIpv4(hextetsToIpv4(hextets[6], hextets[7]));
    }
    return false;
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
    const host = hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.+$/, "");
    if (!host) return true;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
        return true;
    }
    if (isPrivateIpv4(host)) {
        return true;
    }
    const hextets = parseIpv6Hextets(host);
    if (hextets) {
        return isPrivateIpv6(hextets);
    }
    return false;
}

export function getExtensionFromContentType(contentType?: string): string {
    const base = normalizeContentType(contentType);
    if (!base) return '.jpg';
    return CONTENT_TYPE_EXTENSION_MAP[base] || '.jpg';
}

function stripControlChars(value: string): string {
    let out = "";
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code > 0x1f && code !== 0x7f) {
            out += value[i];
        }
    }
    return out;
}

function sanitizeExtractedFilename(raw: string): string {
    // Decode percent encoding safely, then strip separators, control chars, and
    // traversal segments so callers always receive a bare filename.
    let decoded = raw;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        decoded = raw;
    }
    const stripped = stripControlChars(decoded)
        .replace(/[\\/]/g, "_")
        .replace(/\.\.+/g, "_")
        .replace(/^_+|_+$/g, "");
    return stripped;
}

export function extractFilename(url: string, contentType?: string): string {
    const timestamp = Date.now() + "_" + Math.random().toString(36).slice(2);
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        const segments = pathname.split('/').filter(s => s.length > 0);
        const filename = segments.length > 0 ? segments[segments.length - 1] : '';

        if (filename && /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(filename)) {
            const sanitized = sanitizeExtractedFilename(filename);
            if (sanitized) {
                return sanitized;
            }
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
     * Overridable DNS lookup hook used for SSRF pre-flight checks.
     * Defaults to Node's dns.promises.lookup on desktop Obsidian.
     */
    static dnsLookup: (hostname: string) => Promise<DnsLookupEntry[]> = async (hostname: string) => {
        return dns.lookup(hostname, {all: true});
    };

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

        const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
        if (!isIpv4Literal(bareHost) && !parseIpv6Hextets(bareHost)) {
            // Pre-resolve DNS to block names pointing to private/loopback/metadata IPs.
            // If resolution fails (e.g. proxy-only or offline environments), fall through.
            let addresses: DnsLookupEntry[] = [];
            try {
                addresses = await WebImageDownloader.dnsLookup(bareHost);
            } catch {
                addresses = [];
            }
            for (const entry of addresses) {
                // Transparent Fake-IP TUN proxies (e.g. Clash/Surge/Mihomo) return
                // RFC 2544 benchmarking addresses (198.18.0.0/15) for real public domains.
                // Literal 198.18.0.0/15 URLs remain blocked by isPrivateOrLocalHostname above.
                if (isBenchmarkingIpv4(entry.address)) {
                    continue;
                }
                if (isPrivateOrLocalHostname(entry.address)) {
                    throw new ApiError(
                        `Blocked download from private or local address: ${parsed.hostname} (${entry.address})`,
                    );
                }
            }
        }

        try {
            // Note: Obsidian's requestUrl API does not expose redirect: "manual" or
            // streaming body abort, so 3xx redirect hops and mid-stream byte caps
            // cannot be intercepted at this layer. We still enforce pre-flight DNS
            // checks, Content-Length checks, and post-download buffer size checks.
            const response = await requestUrl({
                url: url,
                method: 'GET',
                headers: {
                    'User-Agent': 'Obsidian-Image-Upload-Toolkit'
                },
                throw: false,
            });

            if (response.status !== 200) {
                throw new ApiError(`Failed to download image: HTTP ${response.status}`);
            }

            const rawContentLength = UploaderUtils.getHeader(response.headers, 'content-length');
            if (rawContentLength) {
                const parsedLength = Number(rawContentLength);
                if (Number.isFinite(parsedLength) && parsedLength > MAX_WEB_IMAGE_BYTES) {
                    throw new ApiError(`Image exceeds maximum allowed size (${MAX_WEB_IMAGE_BYTES} bytes)`);
                }
            }

            if (response.arrayBuffer.byteLength > MAX_WEB_IMAGE_BYTES) {
                throw new ApiError(`Image exceeds maximum allowed size (${MAX_WEB_IMAGE_BYTES} bytes)`);
            }

            // Get content type from headers
            const rawContentType = UploaderUtils.getHeader(response.headers, 'content-type');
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

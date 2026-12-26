const EXTENSION_MIME_MAP: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    svg: "image/svg+xml",
    webp: "image/webp",
    bmp: "image/bmp",
    ico: "image/x-icon",
    avif: "image/avif",
};

export class UploaderUtils {
    static generateName(pathTmpl: string | undefined, imageName: string): string {
        const date = new Date();
        const year = date.getFullYear().toString();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        const random = this.generateRandomString(20);

        if (pathTmpl == undefined || pathTmpl.trim().length === 0) {
            return imageName;
        }

        // A template without {filename} (e.g. "images" or "images/{year}")
        // would otherwise collapse every upload onto the same remote key,
        // each upload overwriting the previous one.
        const template = pathTmpl.includes('{filename}') || pathTmpl.includes('{random}')
            ? pathTmpl
            : `${pathTmpl.replace(/\/+$/, '')}/{filename}`;

        return template
                .replaceAll('{year}', () => year)
                .replaceAll('{mon}', () => month)
                .replaceAll('{day}', () => day)
                .replaceAll('{random}', () => random)
                .replaceAll('{filename}', () => imageName)
            ;
    }

    private static generateRandomString(length: number): string {
        const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';

        for (let i = 0; i < length; i++) {
            const randomIndex = Math.floor(Math.random() * characters.length);
            result += characters.charAt(randomIndex);
        }

        return result;
    }

    static customizeDomainName(url: string, customDomainName: string): string {
        const regex = /https?:\/\/([^/]+)/i;
        const normalizedDomain = (customDomainName ?? "")
            .trim()
            .replace(/^https?:\/\//i, "")
            .replace(/\/+$/, "");
        if (normalizedDomain !== "") {
            if (regex.test(url)) {
                return url.replace(regex, (match, domain: string) => {
                    return match.replace(domain, normalizedDomain);
                });
            } else {
                const trimmedPath = url.replace(/^\/+/, "");
                return `https://${normalizedDomain}/${this.encodePath(trimmedPath)}`;
            }
        }
        return url;
    }

    /**
     * Percent-encode an object key for inclusion in a URL while preserving
     * slash separators. Each segment is encoded directly with encodeURIComponent
     * so characters like `#`, `?`, `%`, and spaces do not break the URL.
     */
    static encodePathKey(key: string): string {
        return key.split("/").map(encodeURIComponent).join("/");
    }

    /**
     * Percent-encode a path per RFC 3986 while preserving slash separators.
     * Escapes `!`, `'`, `(`, `)`, `*` in addition to encodeURIComponent so
     * filenames containing parentheses cannot break Markdown image syntax.
     */
    static encodeRfc3986Path(path: string): string {
        return path
            .split("/")
            .map(segment =>
                encodeURIComponent(segment).replace(
                    /[!'()*]/g,
                    c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
                ),
            )
            .join("/");
    }

    /**
     * Safely parse a JSON payload from an Obsidian requestUrl response without
     * letting Obsidian's throwing `.json` getter mask HTTP status codes or
     * non-JSON error bodies.
     */
    static parseJsonResponse<T>(response: { text?: string; json?: unknown }): T | undefined {
        if (typeof response.text === "string" && response.text.trim().length > 0) {
            try {
                return JSON.parse(response.text) as T;
            } catch {
                return undefined;
            }
        }
        try {
            return response.json as T | undefined;
        } catch {
            return undefined;
        }
    }

    /**
     * Case-insensitive lookup for an HTTP response header.
     */
    static getHeader(headers: Record<string, string> | undefined, name: string): string | undefined {
        if (!headers) {
            return undefined;
        }
        const target = name.toLowerCase();
        for (const [key, value] of Object.entries(headers)) {
            if (key.toLowerCase() === target) {
                return value;
            }
        }
        return undefined;
    }

    /**
     * Truncate response body text so error notices and logs stay readable.
     */
    static truncateText(text: string | undefined, maxLength = 500): string {
        if (!text) {
            return "";
        }
        if (text.length <= maxLength) {
            return text;
        }
        return `${text.slice(0, maxLength)}... (truncated)`;
    }

    /**
     * Resolve a valid MIME Content-Type for an image File, preferring its
     * explicit type and falling back to a safe extension lookup.
     */
    static resolveContentType(image: File): string {
        if (image.type) {
            return image.type;
        }
        const dotIndex = image.name.lastIndexOf(".");
        if (dotIndex !== -1) {
            const ext = image.name.slice(dotIndex + 1).toLowerCase();
            if (EXTENSION_MIME_MAP[ext]) {
                return EXTENSION_MIME_MAP[ext];
            }
        }
        return "application/octet-stream";
    }

    /**
     * Sanitize a filename for safe use inside a multipart Content-Disposition
     * header by stripping quotes, backslashes, and CR/LF characters.
     */
    static sanitizeHeaderFilename(filename: string): string {
        return filename.replace(/["\\\r\n]/g, "_");
    }

    /**
     * Extract a normalized lowercase hostname from a bare domain or full URL.
     * Returns empty string if the input cannot be parsed as a host.
     */
    static extractHostname(domainOrUrl: string | undefined | null): string {
        const trimmed = (domainOrUrl ?? "").trim();
        if (!trimmed) {
            return "";
        }
        try {
            const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
            return new URL(withScheme).hostname.toLowerCase();
        } catch {
            return "";
        }
    }

    /**
     * Check whether `url` belongs to `expectedDomainOrUrl` using strict
     * hostname equality (or subdomain suffix when `allowSubdomains` is true),
     * avoiding substring spoofing like `evil-imgur.com` or `imgur.com.evil.com`.
     */
    static matchesHost(url: string, expectedDomainOrUrl: string | undefined | null, allowSubdomains = false): boolean {
        const expectedHost = this.extractHostname(expectedDomainOrUrl);
        if (!expectedHost) {
            return false;
        }
        try {
            const actualHost = new URL(url).hostname.toLowerCase();
            if (actualHost === expectedHost) {
                return true;
            }
            return allowSubdomains && actualHost.endsWith(`.${expectedHost}`);
        } catch {
            return false;
        }
    }

    private static encodePath(path: string): string {
        return path.split('/').map((segment) => {
            try {
                return encodeURIComponent(decodeURIComponent(segment));
            } catch {
                return encodeURIComponent(segment);
            }
        }).join('/');
    }

    /**
     * Strip leading/trailing whitespace (including newlines) from a credential
     * field. Returns an empty string for null/undefined input so downstream
     * callers don't need to guard.
     *
     * Pasting credentials from the web frequently introduces trailing newlines
     * or spaces. AWS-family SDKs reject these with cryptic signing errors, so
     * we normalize at the boundary.
     */
    static trimCredential(value: string | undefined | null): string {
        return (value ?? "").trim();
    }

    /**
     * Normalize an S3/R2/B2 endpoint URL: trims whitespace and removes any
     * trailing slash so the AWS SDK's URL composition does not produce a
     * double-slashed path that hangs or 400s.
     */
    static normalizeEndpoint(endpoint: string | undefined | null): string {
        const trimmed = (endpoint ?? "").trim();
        return trimmed.replace(/\/+$/, "");
    }
}

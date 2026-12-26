import {describe, expect, it, vi} from "vitest";
import ImageCompressor, {
    computeTargetDimensions,
    isAnimatedPng,
    isAnimatedWebp,
    isExcalidrawFile,
    MAX_CANVAS_AREA,
    MAX_CANVAS_DIMENSION,
    rewriteImageFilename,
    sanitizeCompressionOptions,
    sniffImageMime,
    type DecodedImage,
    type ImageCodecAdapter,
} from "../../src/uploader/imageCompressor";
import {MERMAID_IMG_MARKER} from "../../src/uploader/mermaidProcessor";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function asciiBytes(str: string): number[] {
    return [...str].map((c) => c.charCodeAt(0));
}

function uint32BE(n: number): number[] {
    return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint32LE(n: number): number[] {
    return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

function pngChunk(type: string, data: number[]): number[] {
    return [...uint32BE(data.length), ...asciiBytes(type), ...data, 0, 0, 0, 0];
}

function buildPng(chunks: Array<[string, number[]]>): Uint8Array {
    const bytes: number[] = [...PNG_SIG];
    for (const [type, data] of chunks) {
        bytes.push(...pngChunk(type, data));
    }
    return new Uint8Array(bytes);
}

function buildWebp(chunks: Array<[string, number[]]>): Uint8Array {
    const body: number[] = [...asciiBytes("WEBP")];
    for (const [id, data] of chunks) {
        body.push(...asciiBytes(id), ...uint32LE(data.length), ...data);
        if (data.length % 2 === 1) body.push(0);
    }
    return new Uint8Array([...asciiBytes("RIFF"), ...uint32LE(body.length), ...body]);
}

function makeFakeJpeg(size = 2000): File {
    const bytes = new Uint8Array(size);
    bytes[0] = 0xff;
    bytes[1] = 0xd8;
    bytes[2] = 0xff;
    bytes[3] = 0xe0;
    return new File([bytes], "photo.jpg", {type: ""});
}

function makeFakePng(name = "shot.png", size = 2000, animated = false): File {
    const chunks: Array<[string, number[]]> = [["IHDR", new Array(13).fill(0)]];
    if (animated) chunks.push(["acTL", new Array(8).fill(0)]);
    chunks.push(["IDAT", new Array(Math.max(16, size)).fill(1)]);
    chunks.push(["IEND", []]);
    return new File([buildPng(chunks)], name, {type: ""});
}

function makeFakeWebp(name = "pic.webp", size = 2000, animated = false): File {
    const chunks: Array<[string, number[]]> = [];
    if (animated) {
        chunks.push(["VP8X", [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]]);
    }
    chunks.push(["VP8 ", new Array(Math.max(16, size)).fill(2)]);
    return new File([buildWebp(chunks)], name, {type: ""});
}

function makeAdapter(opts: {
    width?: number;
    height?: number;
    outputSize?: number;
    outputType?: string;
    returnNull?: boolean;
    decodeError?: Error;
    encodeError?: Error;
    onClose?: () => void;
    onDecode?: (blob: Blob) => Promise<void> | void;
    onEncode?: (targetWidth: number, targetHeight: number, targetMime: string, quality: number) => Promise<void> | void;
} = {}): ImageCodecAdapter {
    const close = vi.fn(() => opts.onClose?.());
    return {
        decode: vi.fn(async (blob: Blob): Promise<DecodedImage> => {
            if (opts.onDecode) await opts.onDecode(blob);
            if (opts.decodeError) throw opts.decodeError;
            return {
                width: opts.width ?? 2400,
                height: opts.height ?? 1600,
                close,
            };
        }),
        encode: vi.fn(async (_decoded, targetWidth, targetHeight, targetMime, quality) => {
            if (opts.onEncode) await opts.onEncode(targetWidth, targetHeight, targetMime, quality);
            if (opts.encodeError) throw opts.encodeError;
            if (opts.returnNull) return null;
            const size = opts.outputSize ?? 500;
            const type = opts.outputType ?? targetMime;
            return new Blob([new Uint8Array(size)], {type});
        }),
    };
}

describe("sniffImageMime", () => {
    it("identifies JPEG, PNG, GIF, WebP, SVG, AVIF, and HEIC from magic bytes", () => {
        expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
        expect(sniffImageMime(new Uint8Array([...PNG_SIG, 0x00]))).toBe("image/png");
        expect(sniffImageMime(new Uint8Array(asciiBytes("GIF87a...")))).toBe("image/gif");
        expect(sniffImageMime(new Uint8Array(asciiBytes("GIF89a...")))).toBe("image/gif");
        expect(sniffImageMime(buildWebp([["VP8 ", [0, 0, 0, 0]]]))).toBe("image/webp");
        expect(sniffImageMime(new Uint8Array(asciiBytes("  <svg xmlns='http://www.w3.org/2000/svg'></svg>")))).toBe("image/svg+xml");
        expect(sniffImageMime(new Uint8Array([0xef, 0xbb, 0xbf, ...asciiBytes("<?xml version='1.0'?><svg></svg>")]))).toBe("image/svg+xml");
        expect(sniffImageMime(new Uint8Array([...uint32BE(24), ...asciiBytes("ftypavif"), 0, 0, 0, 0, ...asciiBytes("mif1avif")]))).toBe("image/avif");
        expect(sniffImageMime(new Uint8Array([...uint32BE(24), ...asciiBytes("ftypavis"), 0, 0, 0, 0, ...asciiBytes("msf1avif")]))).toBe("image/avif");
        expect(sniffImageMime(new Uint8Array([...uint32BE(24), ...asciiBytes("ftypheic"), 0, 0, 0, 0, ...asciiBytes("mif1heic")]))).toBe("image/heic");
        expect(sniffImageMime(new Uint8Array([...uint32BE(24), ...asciiBytes("ftypmif1"), 0, 0, 0, 0, ...asciiBytes("avif")]))).toBe("image/avif");
        expect(sniffImageMime(new Uint8Array(asciiBytes('{"type":"excalidraw"}')))).toBeNull();
        expect(sniffImageMime(new Uint8Array())).toBeNull();
    });
});

describe("isAnimatedPng", () => {
    it("detects acTL before IDAT even after large metadata chunks", () => {
        const bytes = buildPng([
            ["IHDR", new Array(13).fill(0)],
            ["iCCP", new Array(4096).fill(0x41)],
            ["acTL", new Array(8).fill(0)],
            ["IDAT", [1, 2, 3, 4]],
            ["IEND", []],
        ]);
        expect(isAnimatedPng(bytes)).toBe(true);
    });

    it("ignores acTL bytes inside IDAT and handles static PNGs", () => {
        const bytes = buildPng([
            ["IHDR", new Array(13).fill(0)],
            ["IDAT", [...asciiBytes("acTL"), 1, 2, 3, 4]],
            ["IEND", []],
        ]);
        expect(isAnimatedPng(bytes)).toBe(false);
    });

    it("safely rejects truncated chunks and huge overflow lengths", () => {
        const bad = new Uint8Array([
            ...PNG_SIG,
            ...uint32BE(0xffffffff),
            ...asciiBytes("tEXt"),
            0, 0, 0, 0,
        ]);
        expect(isAnimatedPng(bad)).toBe(false);
        expect(isAnimatedPng(new Uint8Array([1, 2, 3]))).toBe(false);
    });
});

describe("isAnimatedWebp", () => {
    it("detects VP8X animation flag bit 0x02 at offset 20", () => {
        const animated = buildWebp([
            ["VP8X", [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
            ["VP8 ", [0, 0, 0, 0]],
        ]);
        const staticVp8x = buildWebp([
            ["VP8X", [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
            ["VP8 ", [0, 0, 0, 0]],
        ]);
        expect(isAnimatedWebp(animated)).toBe(true);
        expect(isAnimatedWebp(staticVp8x)).toBe(false);
    });

    it("falls back to RIFF chunk walk for ANIM and ANMF chunks with odd-size padding", () => {
        const withAnim = buildWebp([
            ["ICCP", [1, 2, 3]], // odd length -> padded by 1
            ["ANIM", [0, 0, 0, 0, 0, 0]],
        ]);
        const withAnmf = buildWebp([
            ["VP8 ", [1, 2, 3, 4, 5]], // odd length -> padded by 1
            ["ANMF", [0, 0, 0, 0]],
        ]);
        expect(isAnimatedWebp(withAnim)).toBe(true);
        expect(isAnimatedWebp(withAnmf)).toBe(true);
    });

    it("returns false for malformed/non-WebP bytes", () => {
        expect(isAnimatedWebp(new Uint8Array(asciiBytes("RIFF1234WEBPANIM\xff\xff\xff\xff")))).toBe(false);
        expect(isAnimatedWebp(new Uint8Array(asciiBytes("not-a-webp")))).toBe(false);
    });
});

describe("isExcalidrawFile", () => {
    it("matches .excalidraw, .excalidraw.png, and .excalidraw.svg case-insensitively", () => {
        expect(isExcalidrawFile("diagram.excalidraw")).toBe(true);
        expect(isExcalidrawFile("Diagram.EXCALIDRAW.PNG")).toBe(true);
        expect(isExcalidrawFile("sketch.Excalidraw.svg")).toBe(true);
        expect(isExcalidrawFile("normal.png")).toBe(false);
        expect(isExcalidrawFile("excalidraw-notes.png")).toBe(false);
    });
});

describe("rewriteImageFilename", () => {
    it("rewrites standard and uppercase extensions cleanly without suffix", () => {
        expect(rewriteImageFilename("foo.png", "image/webp")).toBe("foo.webp");
        expect(rewriteImageFilename("PHOTO.PNG", "image/webp")).toBe("PHOTO.webp");
        expect(rewriteImageFilename("IMG.JPG", "image/jpeg")).toBe("IMG.jpg");
        expect(rewriteImageFilename("foo.tar.png", "image/webp")).toBe("foo.tar.webp");
        expect(rewriteImageFilename("pic.webp", "image/jpg")).toBe("pic.jpg");
    });

    it("preserves .jpeg when staying JPEG", () => {
        expect(rewriteImageFilename("photo.jpeg", "image/jpeg")).toBe("photo.jpeg");
        expect(rewriteImageFilename("IMG.JPEG", "image/jpeg")).toBe("IMG.jpeg");
        expect(rewriteImageFilename("photo.jpeg", "image/webp")).toBe("photo.webp");
    });

    it("keeps non-image dots, strips trailing dots, and guards dotfiles", () => {
        expect(rewriteImageFilename("my.photo.2026", "image/webp")).toBe("my.photo.2026.webp");
        expect(rewriteImageFilename("avatar", "image/webp")).toBe("avatar.webp");
        expect(rewriteImageFilename("trailing.", "image/webp")).toBe("trailing.webp");
        expect(rewriteImageFilename("trailing...", "image/jpeg")).toBe("trailing.jpg");
        expect(rewriteImageFilename(".png", "image/webp")).toBe(".png");
        expect(rewriteImageFilename(".JPG", "image/webp")).toBe(".JPG");
    });
});

describe("sanitizeCompressionOptions", () => {
    it("applies defaults and clamps corrupted values", () => {
        expect(sanitizeCompressionOptions(undefined)).toEqual({
            format: "webp",
            quality: 82,
            maxWidth: 1600,
        });
        expect(sanitizeCompressionOptions({maxWidth: null as any})).toEqual({
            format: "webp",
            quality: 82,
            maxWidth: 1600,
        });
        expect(sanitizeCompressionOptions({
            format: "avif" as any,
            quality: 10,
            maxWidth: -50,
        })).toEqual({
            format: "webp",
            quality: 50,
            maxWidth: 0,
        });
        expect(sanitizeCompressionOptions({
            format: "jpeg",
            quality: 999,
            maxWidth: Number.NaN,
        })).toEqual({
            format: "jpeg",
            quality: 95,
            maxWidth: 0,
        });
        expect(sanitizeCompressionOptions({
            format: "original",
            quality: 75.6,
            maxWidth: 1200.9,
        })).toEqual({
            format: "original",
            quality: 76,
            maxWidth: 1200,
        });
    });
});

describe("computeTargetDimensions", () => {
    it("preserves aspect ratio when exceeding maxWidth and leaves smaller images alone", () => {
        expect(computeTargetDimensions(3200, 1800, 1600)).toEqual({width: 1600, height: 900, resized: true});
        expect(computeTargetDimensions(1200, 800, 1600)).toEqual({width: 1200, height: 800, resized: false});
        expect(computeTargetDimensions(3200, 1800, 0)).toEqual({width: 3200, height: 1800, resized: false});
        expect(computeTargetDimensions(5000, 1, 100)).toEqual({width: 100, height: 1, resized: true});
    });
});

describe("ImageCompressor", () => {
    it("compresses and resizes a PNG with empty File.type to WebP and closes bitmap", async () => {
        let seenMime = "";
        const close = vi.fn();
        const adapter = makeAdapter({
            width: 2400,
            height: 1200,
            outputSize: 400,
            onDecode: (blob) => {
                seenMime = blob.type;
            },
            onClose: close,
        });
        const compressor = new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, adapter);
        const input = makeFakePng("hero.png", 3000);
        const output = await compressor.compress(input);

        expect(seenMime).toBe("image/png");
        expect(output).not.toBe(input);
        expect(output.name).toBe("hero.webp");
        expect(output.type).toBe("image/webp");
        expect(output.size).toBe(400);
        expect(adapter.encode).toHaveBeenCalledWith(expect.anything(), 1600, 800, "image/webp", 0.82);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("skips GIF, SVG, Excalidraw, AVIF, APNG, and animated WebP without decoding", async () => {
        const adapter = makeAdapter();
        const compressor = new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, adapter);

        const files = [
            new File([new Uint8Array(asciiBytes("GIF89a123456"))], "anim.gif"),
            new File([new Uint8Array(asciiBytes("GIF89a123456"))], "disguised.png"),
            new File([new Uint8Array(asciiBytes("<svg></svg>"))], "icon.svg"),
            new File([new Uint8Array(asciiBytes("<svg></svg>"))], "vector.png"),
            new File([buildPng([["IHDR", new Array(13).fill(0)], ["IDAT", [1]]])], "draw.excalidraw.png"),
            new File([new Uint8Array(asciiBytes("<svg></svg>"))], "draw.excalidraw.svg"),
            new File([new Uint8Array(asciiBytes("{}"))], "draw.excalidraw"),
            new File([new Uint8Array([...uint32BE(24), ...asciiBytes("ftypavif"), 0, 0, 0, 0, ...asciiBytes("avif")])], "pic.avif"),
            makeFakePng("anim.png", 1000, true),
            makeFakeWebp("anim.webp", 1000, true),
        ];

        for (const f of files) {
            expect(await compressor.compress(f)).toBe(f);
        }
        expect(adapter.decode).not.toHaveBeenCalled();
    });

    it("skips PNG under original and WebP under webp/original when maxWidth is 0 or not resized", async () => {
        const adapterNoResize = makeAdapter({width: 1200, height: 800});

        const pngOrigNoCap = new ImageCompressor({format: "original", quality: 82, maxWidth: 0}, adapterNoResize);
        const pngFile = makeFakePng("keep.png", 2000);
        expect(await pngOrigNoCap.compress(pngFile)).toBe(pngFile);
        expect(adapterNoResize.decode).not.toHaveBeenCalled();

        const webpSameNoCap = new ImageCompressor({format: "webp", quality: 82, maxWidth: 0}, adapterNoResize);
        const webpFile = makeFakeWebp("keep.webp", 2000);
        expect(await webpSameNoCap.compress(webpFile)).toBe(webpFile);
        expect(adapterNoResize.decode).not.toHaveBeenCalled();

        const pngOrigWithCap = new ImageCompressor({format: "original", quality: 82, maxWidth: 1600}, adapterNoResize);
        expect(await pngOrigWithCap.compress(pngFile)).toBe(pngFile);
        expect(adapterNoResize.decode).toHaveBeenCalledTimes(1);
        expect(adapterNoResize.encode).not.toHaveBeenCalled();

        const webpOrigWithCap = new ImageCompressor({format: "original", quality: 82, maxWidth: 1600}, adapterNoResize);
        expect(await webpOrigWithCap.compress(webpFile)).toBe(webpFile);
        expect(adapterNoResize.decode).toHaveBeenCalledTimes(2);
        expect(adapterNoResize.encode).not.toHaveBeenCalled();
    });

    it("applies Mermaid quality floor (>=0.90 WebP, >=0.92 JPEG) without overriding higher user quality", async () => {
        const adapter = makeAdapter({width: 1000, height: 600, outputSize: 200});
        const mermaidPng = makeFakePng(`${MERMAID_IMG_MARKER}123-0.png`, 2000);

        await new ImageCompressor({format: "webp", quality: 65, maxWidth: 1600}, adapter).compress(mermaidPng);
        expect(adapter.encode).toHaveBeenLastCalledWith(expect.anything(), 1000, 600, "image/webp", 0.90);

        await new ImageCompressor({format: "webp", quality: 94, maxWidth: 1600}, adapter).compress(mermaidPng);
        expect(adapter.encode).toHaveBeenLastCalledWith(expect.anything(), 1000, 600, "image/webp", 0.94);

        await new ImageCompressor({format: "jpeg", quality: 70, maxWidth: 1600}, adapter).compress(mermaidPng);
        expect(adapter.encode).toHaveBeenLastCalledWith(expect.anything(), 1000, 600, "image/jpeg", 0.92);
    });

    it("enforces strict output validation and no-bloat rollback even when resized", async () => {
        const input = makeFakeJpeg(1000);

        // Null blob
        expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, makeAdapter({returnNull: true})).compress(input)).toBe(input);
        // Empty blob
        expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, makeAdapter({outputSize: 0})).compress(input)).toBe(input);
        // Silent fallback to image/png when image/webp requested
        expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, makeAdapter({outputSize: 200, outputType: "image/png"})).compress(input)).toBe(input);
        // Same or larger size even when resized down
        expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 800}, makeAdapter({width: 1600, height: 1000, outputSize: 1000})).compress(input)).toBe(input);
        expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 800}, makeAdapter({width: 1600, height: 1000, outputSize: 1200})).compress(input)).toBe(input);
    });

    it("skips images exceeding MAX_CANVAS_DIMENSION or MAX_CANVAS_AREA with warning", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        try {
            const tallAdapter = makeAdapter({width: 800, height: MAX_CANVAS_DIMENSION + 1});
            const tallFile = makeFakePng("tall.png", 2000);
            expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, tallAdapter).compress(tallFile)).toBe(tallFile);
            expect(tallAdapter.encode).not.toHaveBeenCalled();

            const hugeAreaAdapter = makeAdapter({width: 9000, height: Math.ceil(MAX_CANVAS_AREA / 9000) + 10});
            const hugeFile = makeFakePng("huge.png", 2000);
            expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 0}, hugeAreaAdapter).compress(hugeFile)).toBe(hugeFile);
            expect(hugeAreaAdapter.encode).not.toHaveBeenCalled();

            expect(warnSpy).toHaveBeenCalledTimes(2);
        } finally {
            warnSpy.mockRestore();
        }
    });

    it("catches decode/encode errors, closes bitmap, and returns original File", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        try {
            const input = makeFakeJpeg(2000);
            const close = vi.fn();
            const decodeFail = makeAdapter({decodeError: new Error("bad image")});
            expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, decodeFail).compress(input)).toBe(input);

            const encodeFail = makeAdapter({encodeError: new Error("canvas failure"), onClose: close});
            expect(await new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, encodeFail).compress(input)).toBe(input);
            expect(close).toHaveBeenCalledTimes(1);
            expect(warnSpy).toHaveBeenCalledTimes(2);
        } finally {
            warnSpy.mockRestore();
        }
    });

    it("serializes decode/encode behind a mutex with concurrency 1", async () => {
        let active = 0;
        let maxActive = 0;
        const adapter = makeAdapter({
            width: 2000,
            height: 1000,
            outputSize: 300,
            onDecode: async () => {
                active++;
                maxActive = Math.max(maxActive, active);
                await new Promise((r) => setTimeout(r, 10));
            },
            onEncode: async () => {
                await new Promise((r) => setTimeout(r, 10));
            },
            onClose: () => {
                active--;
            },
        });
        const compressor = new ImageCompressor({format: "webp", quality: 82, maxWidth: 1600}, adapter);
        const inputs = [makeFakeJpeg(2000), makeFakeJpeg(2000), makeFakeJpeg(2000)];
        const results = await Promise.all(inputs.map((f) => compressor.compress(f)));

        expect(maxActive).toBe(1);
        expect(results.every((r) => r.name === "photo.webp")).toBe(true);
    });
});

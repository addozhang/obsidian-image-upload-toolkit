import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import ApiError from "../../src/uploader/apiError";
import {
  extractFilename,
  getExtensionFromContentType,
  isPrivateOrLocalHostname,
  WebImageDownloader,
} from "../../src/uploader/webImageDownloader";

describe("WebImageDownloader.isWebImage", () => {
  it("returns true for http and https URLs", () => {
    expect(WebImageDownloader.isWebImage("http://example.com/img.png")).toBe(true);
    expect(WebImageDownloader.isWebImage("https://example.com/img.jpg")).toBe(true);
  });

  it("returns false for local ftp and empty paths", () => {
    expect(WebImageDownloader.isWebImage("./local.png")).toBe(false);
    expect(WebImageDownloader.isWebImage("path/to/image.jpg")).toBe(false);
    expect(WebImageDownloader.isWebImage("ftp://server/img.png")).toBe(false);
    expect(WebImageDownloader.isWebImage("")).toBe(false);
  });
});

describe("extractFilename", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns filename when URL already has image extension", () => {
    expect(extractFilename("https://example.com/path/photo.png")).toBe("photo.png");
  });

  it("decodes encoded filename", () => {
    expect(extractFilename("https://example.com/path/%E5%9B%BE%E7%89%87.png")).toBe("图片.png");
  });

  it("generates png filename from content type when extension missing", () => {
    vi.spyOn(Date, "now").mockReturnValue(1710000000000);

    expect(extractFilename("https://example.com/path/image", "image/png")).toMatch(
      /^web-image-1710000000000_[a-z0-9]+\.png$/,
    );
  });

  it("generates jpg filename when extension and content type missing", () => {
    vi.spyOn(Date, "now").mockReturnValue(1710000000001);

    expect(extractFilename("https://example.com/path/image")).toMatch(
      /^web-image-1710000000001_[a-z0-9]+\.jpg$/,
    );
  });

  it("falls back to generated filename for invalid URL", () => {
    vi.spyOn(Date, "now").mockReturnValue(1710000000002);

    expect(extractFilename("not-a-valid-url")).toMatch(
      /^web-image-1710000000002_[a-z0-9]+\.jpg$/,
    );
  });
});

describe("getExtensionFromContentType", () => {
  it("maps known image content types", () => {
    expect(getExtensionFromContentType("image/png")).toBe(".png");
    expect(getExtensionFromContentType("image/jpeg")).toBe(".jpg");
    expect(getExtensionFromContentType("image/gif")).toBe(".gif");
    expect(getExtensionFromContentType("image/svg+xml")).toBe(".svg");
    expect(getExtensionFromContentType("image/webp")).toBe(".webp");
  });

  it("returns jpg for undefined and unknown content types", () => {
    expect(getExtensionFromContentType(undefined)).toBe(".jpg");
    expect(getExtensionFromContentType("image/bmp")).toBe(".jpg");
  });

  it("is case insensitive", () => {
    expect(getExtensionFromContentType("IMAGE/PNG")).toBe(".png");
  });

  it("strips charset and other parameters from content type", () => {
    expect(getExtensionFromContentType("image/png; charset=utf-8")).toBe(".png");
    expect(getExtensionFromContentType("image/svg+xml; charset=UTF-8")).toBe(".svg");
    expect(getExtensionFromContentType("image/webp; quality=80")).toBe(".webp");
  });
});

describe("WebImageDownloader.download", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects loopback, private, and invalid URLs (SSRF protection)", async () => {
    await expect(WebImageDownloader.download("http://127.0.0.1/secret.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://localhost:8080/secret.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://192.168.1.1/cam.jpg")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://10.0.0.1/internal.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://172.16.0.5/internal.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://[::1]/local.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://[::ffff:127.0.0.1]/local.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://[fe80::1]/local.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("http://[fc00::1]/local.png")).rejects.toThrow(/private|local|blocked/i);
    await expect(WebImageDownloader.download("file:///etc/passwd")).rejects.toThrow(/non-HTTP/i);
    await expect(WebImageDownloader.download("not-a-url")).rejects.toThrow(/Invalid web image URL/i);
  });

  it("identifies public vs private hostnames accurately", () => {
    expect(isPrivateOrLocalHostname("example.com")).toBe(false);
    expect(isPrivateOrLocalHostname("8.8.8.8")).toBe(false);
    expect(isPrivateOrLocalHostname("172.32.0.1")).toBe(false);
    expect(isPrivateOrLocalHostname("sub.localhost")).toBe(true);
    expect(isPrivateOrLocalHostname("printer.local")).toBe(true);
    expect(isPrivateOrLocalHostname("100.64.0.1")).toBe(true);
    expect(isPrivateOrLocalHostname("")).toBe(true);
  });

  it("downloads a valid remote image and normalizes content type", async () => {
    const buf = new Uint8Array([137, 80, 78, 71]).buffer;
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: { "Content-Type": "image/png; charset=utf-8" },
      arrayBuffer: buf,
    } as any);

    const result = await WebImageDownloader.download("https://cdn.example.com/pic");
    expect(result.buffer).toBe(buf);
    expect(result.contentType).toBe("image/png");
    expect(result.filename).toMatch(/^web-image-.*\.png$/);
  });

  it("throws ApiError for non-200 HTTP status", async () => {
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 404,
      headers: {},
      arrayBuffer: new ArrayBuffer(0),
    } as any);

    await expect(WebImageDownloader.download("https://cdn.example.com/missing.png"))
      .rejects.toThrow(/HTTP 404/);
  });

  it("throws ApiError when response Content-Type is not an image", async () => {
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      arrayBuffer: new ArrayBuffer(10),
    } as any);

    await expect(WebImageDownloader.download("https://cdn.example.com/page"))
      .rejects.toThrow(/does not point to an image/);
  });

  it("throws ApiError when image exceeds the 50 MB size cap", async () => {
    vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
      status: 200,
      headers: { "content-type": "image/png" },
      arrayBuffer: { byteLength: 51 * 1024 * 1024 },
    } as any);

    await expect(WebImageDownloader.download("https://cdn.example.com/huge.png"))
      .rejects.toThrow(/exceeds maximum allowed size/);
  });

  it("wraps unexpected transport errors in ApiError", async () => {
    vi.spyOn(obsidian, "requestUrl").mockRejectedValue(new Error("ECONNRESET"));

    const err = await WebImageDownloader.download("https://cdn.example.com/flaky.png").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain("ECONNRESET");
  });
});

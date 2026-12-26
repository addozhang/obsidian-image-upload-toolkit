import {afterEach, describe, expect, it, vi} from "vitest";
import * as obsidian from "obsidian";
import R2Uploader from "../../src/uploader/r2/r2Uploader";

afterEach(() => {
    vi.restoreAllMocks();
});

describe("R2Uploader", () => {
    it("trims whitespace from accessKeyId, secretAccessKey, bucket, and strips trailing slash from endpoint", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new R2Uploader({
            accessKeyId: "  AKIA-test-key  ",
            secretAccessKey: "secret-key\n",
            endpoint: "https://acct.r2.cloudflarestorage.com/",
            bucketName: "  blog\n",
            path: "{filename}",
            customDomainName: "cdn.example.com",
        });

        const url = await uploader.upload(new File([new Uint8Array([1, 2, 3])], "a.png", {type: "image/png"}), "a.png");

        expect(url).toBe("https://cdn.example.com/a.png");
        expect(requestSpy).toHaveBeenCalledTimes(1);
        const req = requestSpy.mock.calls[0][0];
        expect(req.method).toBe("PUT");
        expect(req.url).toBe("https://acct.r2.cloudflarestorage.com/blog/a.png");
        expect(req.headers.Authorization).toContain("Credential=AKIA-test-key/");
        expect(req.headers.Authorization).toContain("/auto/s3/aws4_request");
        expect(req.headers.Host).toBeUndefined();
        expect(req.throw).toBe(false);
    });

    it("sets proper MIME ContentType for svg and jpg files", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new R2Uploader({
            accessKeyId: "k",
            secretAccessKey: "s",
            endpoint: "https://acct.r2.cloudflarestorage.com",
            bucketName: "blog",
            path: "{filename}",
            customDomainName: "cdn.example.com",
        });

        await uploader.upload(new File(["<svg/>"], "diagram.svg"), "diagram.svg");
        expect(requestSpy.mock.calls[0][0].headers["Content-Type"]).toBe("image/svg+xml");

        await uploader.upload(new File(["jpeg"], "photo.jpg"), "photo.jpg");
        expect(requestSpy.mock.calls[1][0].headers["Content-Type"]).toBe("image/jpeg");
    });

    it("throws with status code on failed upload", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 403, text: "AccessDenied"} as any);

        const uploader = new R2Uploader({
            accessKeyId: "k",
            secretAccessKey: "s",
            endpoint: "https://acct.r2.cloudflarestorage.com",
            bucketName: "blog",
            path: "",
            customDomainName: "cdn.example.com",
        });

        await expect(uploader.upload(new File(["x"], "a.png"), "a.png")).rejects.toThrow(/Cloudflare R2.*403/);
    });

    it("throws a clear error when customDomainName is empty or whitespace", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl");
        const uploader = new R2Uploader({
            accessKeyId: "k",
            secretAccessKey: "s",
            endpoint: "https://acct.r2.cloudflarestorage.com",
            bucketName: "blog",
            path: "{filename}",
            customDomainName: "   ",
        });

        await expect(uploader.upload(new File(["x"], "a.png"), "a.png"))
            .rejects.toThrow(/custom domain/i);
        expect(requestSpy).not.toHaveBeenCalled();
    });

    it("returns an RFC-3986 encoded URL matching the uploaded S3 key (literal %20 and parentheses)", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);
        const uploader = new R2Uploader({
            accessKeyId: "k",
            secretAccessKey: "s",
            endpoint: "https://acct.r2.cloudflarestorage.com",
            bucketName: "blog",
            path: "{filename}",
            customDomainName: "https://cdn.example.com/",
        });

        const url1 = await uploader.upload(new File(["x"], "a%20b.png"), "a%20b.png");
        expect(requestSpy.mock.calls[0][0].url).toBe("https://acct.r2.cloudflarestorage.com/blog/a%2520b.png");
        expect(url1).toBe("https://cdn.example.com/a%2520b.png");

        const url2 = await uploader.upload(new File(["x"], "img(1).png"), "img(1).png");
        expect(requestSpy.mock.calls[1][0].url).toBe("https://acct.r2.cloudflarestorage.com/blog/img%281%29.png");
        expect(url2).toBe("https://cdn.example.com/img%281%29.png");
    });

    it("preserves explicit http scheme in customDomainName and strips trailing slashes", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);
        const uploader = new R2Uploader({
            accessKeyId: "k",
            secretAccessKey: "s",
            endpoint: "https://acct.r2.cloudflarestorage.com",
            bucketName: "blog",
            path: "{filename}",
            customDomainName: "http://cdn.local///",
        });

        const url = await uploader.upload(new File(["x"], "a.png"), "a.png");
        expect(url).toBe("http://cdn.local/a.png");
    });
});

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
});

import {afterEach, describe, expect, it, vi} from "vitest";
import * as obsidian from "obsidian";
import AwsS3Uploader, {AwsS3Setting} from "../../src/uploader/s3/awsS3Uploader";
import B2Uploader, {B2Setting} from "../../src/uploader/b2/b2Uploader";

afterEach(() => {
    vi.restoreAllMocks();
});

describe("AwsS3Uploader", () => {
    function setting(overrides: Partial<AwsS3Setting> = {}): AwsS3Setting {
        return {
            accessKeyId: "k",
            secretAccessKey: "s",
            region: "us-east-1",
            bucketName: "blog",
            path: "",
            customDomainName: "",
            ...overrides,
        };
    }

    it("uploads via SigV4 PUT to the virtual-hosted URL", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new AwsS3Uploader(setting({path: "{year}/{filename}"}));
        const url = await uploader.upload(new File(["x"], "a.png", {type: "image/png"}), "a.png");

        const req = requestSpy.mock.calls[0][0];
        expect(req.method).toBe("PUT");
        expect(req.url).toMatch(/^https:\/\/blog\.s3\.us-east-1\.amazonaws\.com\/\d{4}\/a\.png$/);
        expect(req.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=k\/\d{8}\/us-east-1\/s3\/aws4_request/);
        expect(req.headers.Host).toBeUndefined();
        expect(req.throw).toBe(false);
        expect(url).toMatch(/^https:\/\/blog\.s3\.us-east-1\.amazonaws\.com\/\d{4}\/a\.png$/);
    });

    it("swaps in the custom domain when configured", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new AwsS3Uploader(setting({customDomainName: "cdn.example.com"}));
        const url = await uploader.upload(new File(["x"], "a.png"), "a.png");

        expect(url).toBe("https://cdn.example.com/a.png");
    });

    it("trims whitespace from credentials, region, and bucket", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new AwsS3Uploader(setting({
            accessKeyId: " k ",
            secretAccessKey: "s\n",
            region: " us-east-1 ",
            bucketName: " blog ",
        }));
        await uploader.upload(new File(["x"], "a.png"), "a.png");

        const req = requestSpy.mock.calls[0][0];
        expect(req.url).toBe("https://blog.s3.us-east-1.amazonaws.com/a.png");
        expect(req.headers.Authorization).toContain("Credential=k/");
        expect(req.headers.Authorization).toContain("/us-east-1/s3/aws4_request");
    });

    it("sets ContentType and RFC 3986 percent-encodes spaces/special chars in default S3 URL", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new AwsS3Uploader(setting({path: "img/{filename}"}));
        const url = await uploader.upload(new File(["x"], "my photo #1.svg"), "my photo #1.svg");

        expect(requestSpy.mock.calls[0][0].headers["Content-Type"]).toBe("image/svg+xml");
        expect(url).toBe("https://blog.s3.us-east-1.amazonaws.com/img/my%20photo%20%231.svg");
    });

    it("throws with status code on failed upload", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 403, text: "SignatureDoesNotMatch"} as any);

        const uploader = new AwsS3Uploader(setting());
        await expect(uploader.upload(new File(["x"], "a.png"), "a.png")).rejects.toThrow(/AWS S3.*403/);
    });
});

describe("B2Uploader", () => {
    function setting(overrides: Partial<B2Setting> = {}): B2Setting {
        return {
            accessKeyId: "k",
            secretAccessKey: "s",
            region: "us-west-004",
            bucketName: "blog",
            path: "",
            customDomainName: "",
            ...overrides,
        };
    }

    it("targets the B2 region endpoint with path-style PUT and returns virtual-hosted URL", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new B2Uploader(setting({path: "{filename}"}));
        const url = await uploader.upload(new File(["x"], "a.png", {type: "image/png"}), "a.png");

        const req = requestSpy.mock.calls[0][0];
        expect(req.method).toBe("PUT");
        expect(req.url).toBe("https://s3.us-west-004.backblazeb2.com/blog/a.png");
        expect(req.headers["Content-Type"]).toBe("image/png");
        expect(req.headers.Authorization).toContain("/us-west-004/s3/aws4_request");
        expect(req.headers.Host).toBeUndefined();
        expect(url).toBe("https://blog.s3.us-west-004.backblazeb2.com/a.png");
    });

    it("falls back to extension-derived content type when file type is empty", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new B2Uploader(setting());
        await uploader.upload(new File(["x"], "a.webp"), "a.webp");

        expect(requestSpy.mock.calls[0][0].headers["Content-Type"]).toBe("image/webp");
    });

    it("swaps in the custom domain when configured", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new B2Uploader(setting({customDomainName: "cdn.example.com"}));
        const url = await uploader.upload(new File(["x"], "a.png"), "a.png");

        expect(url).toBe("https://cdn.example.com/a.png");
    });

    it("percent-encodes spaces and special characters in default B2 URL", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 200, text: ""} as any);

        const uploader = new B2Uploader(setting({path: "img/{filename}"}));
        const url = await uploader.upload(new File(["x"], "my photo #1.png"), "my photo #1.png");

        expect(url).toBe("https://blog.s3.us-west-004.backblazeb2.com/img/my%20photo%20%231.png");
    });

    it("throws with status code on failed upload", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 401, text: "Unauthorized"} as any);

        const uploader = new B2Uploader(setting());
        await expect(uploader.upload(new File(["x"], "a.png"), "a.png")).rejects.toThrow(/Backblaze B2.*401/);
    });
});

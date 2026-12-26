import {afterEach, describe, expect, it, vi} from "vitest";
import * as obsidian from "obsidian";
import KodoUploader, {KodoSetting} from "../../src/uploader/qiniu/kodoUploader";
import {DEFAULT_QINIU_ZONE, QiniuZoneList, resolveQiniuUploadHost} from "../../src/uploader/qiniu/common";

function baseSetting(overrides: Partial<KodoSetting> = {}): KodoSetting {
    return {
        accessKey: "ak",
        secretKey: "sk",
        bucket: "blog",
        customDomainName: "cdn.example.com",
        path: "",
        ...overrides,
    };
}

function getBodyText(body: unknown): string {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body as ArrayBuffer);
    return new TextDecoder().decode(bytes);
}

describe("KodoUploader", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("requires a custom domain name", async () => {
        const uploader = new KodoUploader(baseSetting({customDomainName: ""}));
        await expect(uploader.upload(new File(["x"], "a.png"), "a.png")).rejects.toThrow(/Custom domain/);
    });

    it("uploads multipart and joins the custom domain with the returned key", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
            status: 200,
            json: {key: "2026/a.png"},
            text: "",
        } as any);

        const uploader = new KodoUploader(baseSetting());
        const url = await uploader.upload(new File(["x"], "a.png", {type: "image/png"}), "a.png");

        expect(url).toBe("https://cdn.example.com/2026/a.png");
        const body = getBodyText(requestSpy.mock.calls[0][0].body);
        expect(body).toContain('name="token"');
        expect(body).toContain('name="key"');
        expect(requestSpy.mock.calls[0][0].url).toBe("https://upload.qiniup.com");
    });

    it("replaces spaces with underscores in the object key", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
            status: 200,
            json: {},
            text: "",
        } as any);

        const uploader = new KodoUploader(baseSetting({path: "{filename}"}));
        await uploader.upload(new File(["x"], "my photo.png"), "my photo.png");

        const body = getBodyText(requestSpy.mock.calls[0][0].body);
        expect(body).toContain("my_photo.png");
    });

    it("issues an upload token scoped to the bucket with a one-hour deadline", () => {
        const uploader = new KodoUploader(baseSetting());
        const before = Math.floor(Date.now() / 1000);
        uploader.updateToken();

        const [accessKey, , encodedPolicy] = uploader["uploadToken"].split(":");
        expect(accessKey).toBe("ak");
        const policy = JSON.parse(
            Buffer.from(encodedPolicy.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
        );
        expect(policy.scope).toBe("blog");
        expect(policy.deadline).toBeGreaterThanOrEqual(before + 3600);
    });

    it("throws with the status code on failed upload", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({status: 401, text: "bad token", json: undefined} as any);

        const uploader = new KodoUploader(baseSetting());
        await expect(uploader.upload(new File(["x"], "a.png"), "a.png")).rejects.toThrow(/401/);
    });

    it("percent-encodes special chars, strips trailing slash from domain, and trims credentials", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
            status: 200,
            json: {key: "2026/图片#1.png"},
            text: "",
        } as any);

        const uploader = new KodoUploader(baseSetting({
            accessKey: " ak\n",
            secretKey: " sk ",
            bucket: " blog ",
            customDomainName: "https://cdn.example.com/ ",
        }));
        const url = await uploader.upload(new File(["x"], "图片#1.png"), "图片#1.png");

        expect(url).toBe("https://cdn.example.com/2026/%E5%9B%BE%E7%89%87%231.png");
        const body = getBodyText(requestSpy.mock.calls[0][0].body);
        expect(body).toContain("ak:");
    });

    it("falls back to requested key when 200 response.json throws SyntaxError", async () => {
        vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
            status: 200,
            text: "not json",
            get json() {
                throw new SyntaxError("Unexpected token n");
            },
        } as any);

        const uploader = new KodoUploader(baseSetting({path: "images/{filename}"}));
        const url = await uploader.upload(new File(["x"], "a.png", {type: "image/png"}), "a.png");

        expect(url).toBe("https://cdn.example.com/images/a.png");
    });

    it("uses valid returnBody without undefined custom variables", () => {
        const uploader = new KodoUploader(baseSetting());
        uploader.updateToken();

        const [, , encodedPolicy] = uploader["uploadToken"].split(":");
        const policy = JSON.parse(
            Buffer.from(encodedPolicy.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
        );
        expect(policy.returnBody).toBe('{"key":"$(key)"}');
    });

    it("refreshes token when within 60 seconds of expiry", () => {
        const uploader = new KodoUploader(baseSetting());
        uploader.updateToken();
        const firstToken = uploader["uploadToken"];

        uploader["tokenExpireTime"] = Date.now() + 30_000;
        uploader.updateToken();

        expect(uploader["tokenExpireTime"]).toBeGreaterThan(Date.now() + 3000_000);
        expect(typeof uploader["uploadToken"]).toBe("string");
        expect(firstToken.length).toBeGreaterThan(0);
    });

    it("sanitizes multipart filename and sets resolved Content-Type", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
            status: 200,
            json: {key: "a.png"},
            text: "",
        } as any);

        const uploader = new KodoUploader(baseSetting());
        await uploader.upload(new File(["x"], 'bad"name\r\n.png', {type: "image/png"}), "a.png");

        const body = getBodyText(requestSpy.mock.calls[0][0].body);
        expect(body).toContain('filename="bad_name__.png"');
        expect(body).toContain("Content-Type: image/png");
    });

    it("routes uploads to the regional host matching the configured zone", async () => {
        const expectedHosts: Record<string, string> = {
            z0: "https://upload.qiniup.com",
            "cn-east-2": "https://upload-cn-east-2.qiniup.com",
            z1: "https://upload-z1.qiniup.com",
            z2: "https://upload-z2.qiniup.com",
            na0: "https://upload-na0.qiniup.com",
            as0: "https://upload-as0.qiniup.com",
            "ap-southeast-2": "https://upload-ap-southeast-2.qiniup.com",
            "ap-southeast-3": "https://upload-ap-southeast-3.qiniup.com",
        };

        expect(DEFAULT_QINIU_ZONE).toBe("z0");
        expect(Object.keys(QiniuZoneList)).toEqual(Object.keys(expectedHosts));
        expect(resolveQiniuUploadHost(undefined)).toBe("https://upload.qiniup.com");
        expect(resolveQiniuUploadHost("")).toBe("https://upload.qiniup.com");
        expect(resolveQiniuUploadHost("unknown-zone")).toBe("https://upload.qiniup.com");
        expect(resolveQiniuUploadHost("constructor")).toBe("https://upload.qiniup.com");

        for (const [zone, expectedHost] of Object.entries(expectedHosts)) {
            expect(resolveQiniuUploadHost(zone)).toBe(expectedHost);
            const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValueOnce({
                status: 200,
                json: {key: "a.png"},
                text: "",
            } as any);
            const uploader = new KodoUploader(baseSetting({zone}));
            await uploader.upload(new File(["x"], "a.png"), "a.png");
            expect(requestSpy.mock.calls[0][0].url).toBe(expectedHost);
            vi.restoreAllMocks();
        }
    });
});

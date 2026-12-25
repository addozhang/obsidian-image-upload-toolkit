import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {evalInObsidian} from "obsidian-integration-testing";
import {getTemporaryVault} from "obsidian-integration-testing/vitest-global-setup-plugin";

const PLUGIN_ID = "image-upload-toolkit";
const ONE_BY_ONE_PNG_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

interface StoreSpec {
    id: string;
    settingKey: string;
    requiredFields: string[];
    /** Some S3 buckets block unauthenticated public GET (served via CDN/private policy). */
    allowPrivateRead?: boolean;
}

const STORE_SPECS: StoreSpec[] = [
    {id: "ALIYUN_OSS", settingKey: "ossSetting", requiredFields: ["region", "accessKeyId", "accessKeySecret", "bucket"]},
    {id: "TENCENTCLOUD_COS", settingKey: "cosSetting", requiredFields: ["region", "bucket", "secretId", "secretKey"]},
    {id: "AWS_S3", settingKey: "awsS3Setting", requiredFields: ["accessKeyId", "secretAccessKey", "region", "bucketName"], allowPrivateRead: true},
    {id: "CLOUDFLARE_R2", settingKey: "r2Setting", requiredFields: ["accessKeyId", "secretAccessKey", "endpoint", "bucketName"]},
    {id: "BACKBLAZE_B2", settingKey: "b2Setting", requiredFields: ["accessKeyId", "secretAccessKey", "region", "bucketName"], allowPrivateRead: true},
    {id: "Imagekit", settingKey: "imagekitSetting", requiredFields: ["privateKey"]},
    {id: "QINIU_KUDO", settingKey: "kodoSetting", requiredFields: ["accessKey", "secretKey", "bucket", "customDomainName"]},
    {id: "GYAZO", settingKey: "gyazoSetting", requiredFields: ["accessToken"]},
    {id: "IMGUR", settingKey: "imgurAnonymousSetting", requiredFields: ["clientId"]},
];

function loadLiveData(): Record<string, any> | null {
    const filePath = process.env.IUT_E2E_DATA_JSON;
    if (!filePath) return null;
    return JSON.parse(readFileSync(filePath, "utf8")) as Record<string, any>;
}

const liveData = loadLiveData();
const vault = getTemporaryVault();

describe("multi-provider live smoke tests (IUT_E2E_DATA_JSON)", () => {
    for (const spec of STORE_SPECS) {
        const providerCfg = liveData?.[spec.settingKey];
        const isConfigured = Boolean(
            providerCfg &&
            spec.requiredFields.every((field) => typeof providerCfg[field] === "string" && providerCfg[field].trim().length > 0),
        );

        it.skipIf(!isConfigured)(`uploads a 1x1 PNG sentinel to ${spec.id} in real Obsidian`, async () => {
            const stamp = Date.now();
            const fileName = `iut-live-${spec.id.toLowerCase()}-${stamp}.png`;

            const url = await evalInObsidian({
                vaultPath: vault.path,
                input: {
                    pluginId: PLUGIN_ID,
                    storeId: spec.id,
                    settingKey: spec.settingKey,
                    providerCfg,
                    b64: ONE_BY_ONE_PNG_BASE64,
                    fileName,
                },
                callback: async ({app, pluginId, storeId, settingKey, providerCfg, b64, fileName}) => {
                    const plugin = (app as any).plugins.plugins[pluginId];
                    const origStore = plugin.settings.imageStore;
                    const origProviderCfg = JSON.parse(JSON.stringify(plugin.settings[settingKey]));

                    try {
                        plugin.settings.imageStore = storeId;
                        plugin.settings[settingKey] = {...origProviderCfg, ...providerCfg};
                        plugin.setupImageUploader();

                        const bin = atob(b64);
                        const bytes = new Uint8Array(bin.length);
                        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                        const file = new File([bytes], fileName, {type: "image/png"});
                        return await plugin.imageUploader.upload(file, fileName);
                    } finally {
                        plugin.settings.imageStore = origStore;
                        plugin.settings[settingKey] = origProviderCfg;
                        plugin.setupImageUploader();
                    }
                },
            });

            expect(typeof url).toBe("string");
            expect(url).toMatch(/^https?:\/\//);

            if (!spec.allowPrivateRead) {
                const resp = await fetch(url);
                expect(resp.status, `${spec.id} returned non-200 for ${url}`).toBe(200);
            }
            if (spec.id === "CLOUDFLARE_R2") {
                console.log(`[R2-SENTINEL] ${url}`);
            }
        });
    }

    const r2Cfg = liveData?.r2Setting;
    const r2Configured = Boolean(
        r2Cfg &&
        ["accessKeyId", "secretAccessKey", "endpoint", "bucketName"].every(
            (field) => typeof r2Cfg[field] === "string" && r2Cfg[field].trim().length > 0,
        ),
    );

    it.skipIf(!r2Configured)("compresses a 2000x1200 PNG to resized WebP and uploads live to CLOUDFLARE_R2", async () => {
        const stamp = Date.now();
        const fileName = `iut-live-compress-${stamp}.png`;

        const outcome = await evalInObsidian({
            vaultPath: vault.path,
            input: {
                pluginId: PLUGIN_ID,
                r2Cfg,
                fileName,
            },
            callback: async ({app, pluginId, r2Cfg, fileName}) => {
                const plugin = (app as any).plugins.plugins[pluginId];
                const origSettings = JSON.parse(JSON.stringify(plugin.settings));

                try {
                    const canvas = activeDocument.createElement("canvas");
                    canvas.width = 2000;
                    canvas.height = 1200;
                    const ctx = canvas.getContext("2d");
                    if (!ctx) throw new Error("2D context unavailable");
                    const grad = ctx.createLinearGradient(0, 0, 2000, 1200);
                    grad.addColorStop(0, "#1d4ed8");
                    grad.addColorStop(0.5, "#10b981");
                    grad.addColorStop(1, "#f59e0b");
                    ctx.fillStyle = grad;
                    ctx.fillRect(0, 0, 2000, 1200);
                    for (let i = 0; i < 60; i++) {
                        ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)";
                        ctx.beginPath();
                        ctx.arc((i * 173) % 2000, (i * 97) % 1200, 40 + (i % 5) * 20, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    const pngBlob = await new Promise<Blob>((resolve, reject) => {
                        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png");
                    });
                    canvas.width = 0;
                    canvas.height = 0;
                    const inputPng = new File([pngBlob], fileName, {type: "image/png"});

                    plugin.settings.imageStore = "CLOUDFLARE_R2";
                    plugin.settings.r2Setting = {...origSettings.r2Setting, ...r2Cfg};
                    plugin.settings.compressImages = true;
                    plugin.settings.imageFormat = "webp";
                    plugin.settings.imageQuality = 82;
                    plugin.settings.imageMaxWidth = 1600;
                    plugin.setupImageUploader();

                    const url = await plugin.imageUploader.upload(inputPng, fileName);
                    return {url, originalSize: inputPng.size};
                } finally {
                    Object.assign(plugin.settings, origSettings);
                    plugin.setupImageUploader();
                }
            },
        });

        console.log(`[R2-SENTINEL] ${outcome.url}`);
        expect(outcome.url).toMatch(/\.webp$/);
        if (r2Cfg.customDomainName) {
            expect(new URL(outcome.url).hostname).toBe(new URL(r2Cfg.customDomainName).hostname);
        }

        const resp = await fetch(outcome.url);
        expect(resp.status).toBe(200);
        expect(resp.headers.get("content-type") || "").toContain("image/webp");
        const bytes = new Uint8Array(await resp.arrayBuffer());
        const toAscii = (start: number, len: number) =>
            String.fromCharCode(...Array.from(bytes.slice(start, start + len)));
        expect(toAscii(0, 4)).toBe("RIFF");
        expect(toAscii(8, 4)).toBe("WEBP");
        expect(bytes.byteLength).toBeLessThan(outcome.originalSize);
        console.log(`[R2-COMPRESS] ${outcome.originalSize} B -> ${bytes.byteLength} B (${((1 - bytes.byteLength / outcome.originalSize) * 100).toFixed(1)}% smaller)`);
    });
});

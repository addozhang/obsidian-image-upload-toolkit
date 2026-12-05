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
        });
    }
});

import {
    MarkdownView,
    Notice,
    Plugin,
} from "obsidian";

import ImageTagProcessor, {ACTION_PUBLISH} from "./uploader/imageTagProcessor";
import ImageUploader from "./uploader/imageUploader";
import type {ImgurAnonymousSetting} from "./uploader/imgur/imgurAnonymousUploader";
import ImageStore from "./imageStore";
import buildUploader from "./uploader/imageUploaderBuilder";
import {errorMessage} from "./uploader/errorUtils";
import PublishSettingTab from "./ui/publishSettingTab";
import type {OssSetting} from "./uploader/oss/ossUploader";
import type {ImagekitSetting} from "./uploader/imagekit/imagekitUploader";
import type {AwsS3Setting} from "./uploader/s3/awsS3Uploader";
import type {CosSetting} from "./uploader/cos/cosUploader";
import type {KodoSetting} from "./uploader/qiniu/kodoUploader";
import {DEFAULT_QINIU_ZONE} from "./uploader/qiniu/common";
import type {GitHubSetting} from "./uploader/github/gitHubUploader";
import type {R2Setting} from "./uploader/r2/r2Uploader";
import type {B2Setting} from "./uploader/b2/b2Uploader";
import type {GyazoSetting} from "./uploader/gyazo/gyazoUploader";
import {sanitizeCompressionOptions, type ImageCompressionFormat} from "./uploader/imageCompressor";

export interface PublishSettings {
    imageAltText: boolean;
    replaceOriginalDoc: boolean;
    ignoreProperties: boolean;
    imageStore: string;
    showProgressModal: boolean; // New setting to control progress modal display
    uploadWebImages: boolean; // New setting to enable web image upload
    compressImages: boolean; // Compress images locally before uploading
    imageFormat: ImageCompressionFormat; // Output format: webp, jpeg, or original
    imageQuality: number; // Lossy compression quality (50–95, default 82)
    imageMaxWidth: number; // Maximum width in pixels (0 = no resize, default 1600)
    convertMermaid: boolean; // Convert mermaid code blocks to PNG images on publish
    mermaidScale: number; // Canvas scale factor for mermaid PNG export (1–4, default 2)
    mermaidTheme: string; // Mermaid render theme: default, dark, forest, neutral, base
    //Imgur Anonymous setting
    imgurAnonymousSetting: ImgurAnonymousSetting;
    gyazoSetting: GyazoSetting;
    ossSetting: OssSetting;
    imagekitSetting: ImagekitSetting;
    awsS3Setting: AwsS3Setting;
    cosSetting: CosSetting;
    kodoSetting: KodoSetting;
    githubSetting: GitHubSetting;
    r2Setting: R2Setting;
    b2Setting: B2Setting;
}

const DEFAULT_SETTINGS: PublishSettings = {
    imageAltText: true,
    replaceOriginalDoc: false,
    ignoreProperties: true,
    imageStore: ImageStore.IMGUR.id,
    showProgressModal: true, // Default to showing the modal
    uploadWebImages: false, // Default to disabled for backward compatibility
    compressImages: false, // Default to disabled for backward compatibility
    imageFormat: "webp",
    imageQuality: 82,
    imageMaxWidth: 1600,
    convertMermaid: false, // Default to disabled
    mermaidScale: 2, // 2x for crisp output on retina displays
    mermaidTheme: "default",
    // Imgur no longer bundles a shared anonymous client_id: Imgur rate-limits
    // widely-shared ids (see issue #75), so each user must register their own.
    imgurAnonymousSetting: {clientId: ""},
    gyazoSetting: {
        accessToken: "",
        accessPolicy: "anyone",
        desc: "",
    },
    ossSetting: {
        region: "oss-cn-hangzhou",
        accessKeyId: "",
        accessKeySecret: "",
        bucket: "",
        endpoint: "https://oss-cn-hangzhou.aliyuncs.com/",
        path: "",
        customDomainName: "",
    },
    imagekitSetting: {
        endpoint: "",
        imagekitID: "",
        privateKey: "",
        publicKey: "",
        folder: "",
    },
    awsS3Setting: {
        accessKeyId: "",
        secretAccessKey: "",
        region: "",
        bucketName: "",
        path: "",
        customDomainName: "",
    },
    cosSetting: {
        region: "",
        bucket: "",
        secretId: "",
        secretKey: "",
        path: "",
        customDomainName: "",
    },
    kodoSetting: {
        accessKey: "",
        secretKey: "",
        bucket: "",
        customDomainName: "",
        path: "",
        zone: DEFAULT_QINIU_ZONE,
    },
    githubSetting: {
        repositoryName: "",
        branchName: "main",
        token: "",
        path: ""
    },
    r2Setting: {
        accessKeyId: "",
        secretAccessKey: "",
        endpoint: "",
        bucketName: "",
        path: "",
        customDomainName: "",
    },
    b2Setting: {
        accessKeyId: "",
        secretAccessKey: "",
        region: "",
        bucketName: "",
        path: "",
        customDomainName: "",
    },
};
// Assignment to these keys via bracket access would mutate the object's
// prototype chain, so data.json content carrying them is dropped.
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Deep-merge persisted settings over their defaults. Nested provider
 * settings are merged per-field so a data.json written by an older plugin
 * version (missing newly added fields) falls back to the defaults instead
 * of wiping them. Nested default objects are deep-cloned so in-place
 * edits by the settings UI never leak into DEFAULT_SETTINGS. Arrays and
 * non-plain values are replaced wholesale; explicit undefined values and
 * prototype-polluting keys are ignored.
 */
export function mergeSettings<D extends object>(defaults: D, loaded: Partial<D> | null | undefined): D {
    const result = {} as Record<string, unknown>;
    const defaultRecord = defaults as Record<string, unknown>;
    for (const [key, value] of Object.entries(defaultRecord)) {
        result[key] = isPlainObject(value) ? mergeSettings(value, null) : value;
    }
    if (!loaded) {
        return result as D;
    }
    for (const [key, value] of Object.entries(loaded as Record<string, unknown>)) {
        if (UNSAFE_KEYS.has(key)) {
            continue;
        }
        const defaultValue = defaultRecord[key];
        if (isPlainObject(defaultValue)) {
            if (isPlainObject(value)) {
                result[key] = mergeSettings(defaultValue, value);
            }
            continue;
        }
        if (value === undefined || value === null) {
            continue;
        }
        if (defaultValue !== undefined) {
            if (Array.isArray(defaultValue)) {
                if (Array.isArray(value)) {
                    result[key] = value;
                }
                continue;
            }
            if (typeof value !== typeof defaultValue) {
                continue;
            }
            if (typeof value === "number" && !Number.isFinite(value)) {
                continue;
            }
        }
        result[key] = value;
    }
    return result as D;
}

export default class ObsidianPublish extends Plugin {
    settings: PublishSettings;
    imageTagProcessor: ImageTagProcessor | null = null;
    imageUploader: ImageUploader | null = null;
    statusBarItem: HTMLElement;

    async onload() {
        await this.loadSettings();
        // Create status bar item that will be used if modal is disabled
        this.statusBarItem = this.addStatusBarItem();
        this.setupImageUploader();
        
        this.addCommand({
            id: "publish-page",
            name: "Publish page",
            checkCallback: (checking: boolean) => {
                const hasEditor = Boolean(this.app.workspace.getActiveViewOfType(MarkdownView));
                if (!hasEditor) {
                    return false;
                }
                if (!checking) {
                    this.publish();
                }
                return true;
            }
        });
        this.addSettingTab(new PublishSettingTab(this.app, this));
    }

    onunload() {
        // console.log("unloading plugin");
    }

    async loadSettings() {
        const loadedData = (await this.loadData()) as Partial<PublishSettings> | null;
        this.settings = mergeSettings(DEFAULT_SETTINGS, loadedData);
        this.settings.imageStore = ImageStore.normalizeId(this.settings.imageStore);
        const compression = sanitizeCompressionOptions({
            format: this.settings.imageFormat,
            quality: this.settings.imageQuality,
            maxWidth: this.settings.imageMaxWidth,
        });
        this.settings.imageFormat = compression.format;
        this.settings.imageQuality = compression.quality;
        this.settings.imageMaxWidth = compression.maxWidth;
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    private publish(): void {
        if (!this.imageUploader || !this.imageTagProcessor) {
            new Notice("Image uploader setup failed, please check setting.")
        } else {
            this.imageTagProcessor.process(ACTION_PUBLISH).catch((err: unknown) => {
                console.error("Image upload toolkit: publish failed", err);
                new Notice(`Publish failed: ${errorMessage(err)}`, 8000);
            });
        }
    }

    setupImageUploader(): void {
        this.imageUploader = null;
        this.imageTagProcessor = null;
        try {
            this.imageUploader = buildUploader(this.settings);
            // Create ImageTagProcessor with the user's preference for modal vs status bar
            this.imageTagProcessor = new ImageTagProcessor(
                this.app,
                this.settings,
                this.imageUploader,
                this.settings.showProgressModal, // Use modal based on setting
                this.statusBarItem,
            );
        } catch (e) {
            console.error(`Failed to setup image uploader: ${e}`)
        }
    }
}

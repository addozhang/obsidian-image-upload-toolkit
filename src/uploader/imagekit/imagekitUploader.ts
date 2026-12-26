import ImageUploader from "../imageUploader";
import { requestUrl } from "obsidian";
import { randomBytes } from "crypto";
import ApiError from "../apiError";
import { UploaderUtils } from "../uploaderUtils";

export default class ImagekitUploader implements ImageUploader {
    private readonly setting!: ImagekitSetting;

    constructor(setting: ImagekitSetting) {
        this.setting = {
            ...setting,
            privateKey: UploaderUtils.trimCredential(setting.privateKey),
            publicKey: UploaderUtils.trimCredential(setting.publicKey),
            imagekitID: UploaderUtils.trimCredential(setting.imagekitID),
        };
    }

    async upload(image: File, fullPath: string): Promise<string> {
        // Use Obsidian's requestUrl instead of the imagekit SDK.
        // The SDK uses Node.js native HTTP which conflicts with Obsidian's Electron sandbox,
        // causing AsyncResource wild pointer access → SIGSEGV crash on upload.
        const arrayBuffer = await image.arrayBuffer();
        const base64 = Buffer.from(arrayBuffer).toString("base64");
        const mimeType = UploaderUtils.resolveContentType(image);
        const fileData = `data:${mimeType};base64,${base64}`;
        const authHeader =
            "Basic " + Buffer.from(this.setting.privateKey + ":").toString("base64");

        const boundary = "----ObsidianImageKit" + randomBytes(12).toString("hex");
        const fields: Record<string, string> = {
            file: fileData,
            fileName: UploaderUtils.sanitizeHeaderFilename(image.name),
        };

        if (this.setting.folder?.trim()) {
            fields.folder = this.setting.folder.trim().replace(/[\r\n]/g, "");
        }

        let body = "";
        for (const [key, value] of Object.entries(fields)) {
            body += `--${boundary}\r\n`;
            body += `Content-Disposition: form-data; name="${key}"\r\n\r\n`;
            body += `${value}\r\n`;
        }
        body += `--${boundary}--\r\n`;

        const response = await requestUrl({
            url: "https://upload.imagekit.io/api/v1/files/upload",
            method: "POST",
            headers: {
                Authorization: authHeader,
                "Content-Type": `multipart/form-data; boundary=${boundary}`,
            },
            body: body,
            throw: false,
        });

        const json = UploaderUtils.parseJsonResponse<ImagekitUploadResponse>(response);
        if (response.status !== 200) {
            const errMsg = json?.message || UploaderUtils.truncateText(response.text) || "no response body";
            throw new ApiError(`ImageKit upload failed (${response.status}): ${errMsg}`);
        }

        const url = json?.url;
        if (!url) {
            throw new ApiError("ImageKit upload succeeded but response missing 'url' field");
        }
        return url;
    }
}

interface ImagekitUploadResponse {
    url?: string;
    message?: string;
}

export interface ImagekitSetting {
    folder: string;
    imagekitID: string;
    publicKey: string;
    privateKey: string;
    endpoint: string;
}

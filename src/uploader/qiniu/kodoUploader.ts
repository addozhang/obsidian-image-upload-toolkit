import {requestUrl} from "obsidian";
import {createHmac, randomBytes} from "crypto";
import ImageUploader from "../imageUploader";
import {UploaderUtils} from "../uploaderUtils";
import {resolveQiniuUploadHost} from "./common";

const TOKEN_LIFETIME_SECONDS = 3600;
const TOKEN_REFRESH_BUFFER_MS = 60_000;

export default class KodoUploader implements ImageUploader {

    private uploadToken: string;
    private tokenExpireTime: number;
    private setting: KodoSetting;

    constructor(setting: KodoSetting) {
        this.setting = {
            ...setting,
            accessKey: UploaderUtils.trimCredential(setting.accessKey),
            secretKey: UploaderUtils.trimCredential(setting.secretKey),
            bucket: UploaderUtils.trimCredential(setting.bucket),
            customDomainName: UploaderUtils.trimCredential(setting.customDomainName),
            zone: UploaderUtils.trimCredential(setting.zone),
        };
    }

    async upload(image: File, path: string): Promise<string> {
        //check custom domain name
        if (!this.setting.customDomainName || this.setting.customDomainName.trim() === "") {
            throw new Error("Custom domain name is required for Qiniu Kodo.");
        }
        this.updateToken();
        const key = UploaderUtils.generateName(this.setting.path, image.name.replaceAll(" ", "_")).replace(/^\/+/, "");
        const buffer = Buffer.from(await image.arrayBuffer());

        const boundary = `----ObsidianFormBoundary${randomBytes(12).toString("hex")}`;
        const body = this.buildMultipartBody(boundary, this.uploadToken, key, image, buffer);

        const response = await requestUrl({
            url: resolveQiniuUploadHost(this.setting.zone),
            method: "POST",
            headers: {
                "Content-Type": `multipart/form-data; boundary=${boundary}`,
            },
            body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
            throw: false,
        });

        if (response.status !== 200) {
            throw new Error(`Qiniu Kodo upload failed (${response.status}): ${UploaderUtils.truncateText(response.text) || "no response body"}`);
        }

        const data = UploaderUtils.parseJsonResponse<{key?: string}>(response);
        const returnedKey = (data?.key ?? key).replace(/^\/+/, "");
        // users often enter the domain without a scheme or with a trailing slash;
        // normalize the domain and percent-encode each key segment.
        const domain = this.setting.customDomainName.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        return `https://${domain}/${UploaderUtils.encodePathKey(returnedKey)}`;
    }

    updateToken(): void {
        if (this.tokenExpireTime && this.tokenExpireTime - TOKEN_REFRESH_BUFFER_MS > Date.now()) {
            return;
        }
        const deadline = Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS;
        this.tokenExpireTime = deadline * 1000;
        const policy = {
            scope: this.setting.bucket,
            deadline,
            returnBody: '{"key":"$(key)"}',
        };
        const encodedPolicy = urlSafeBase64(Buffer.from(JSON.stringify(policy), "utf8"));
        const signature = urlSafeBase64(createHmac("sha1", this.setting.secretKey).update(encodedPolicy).digest());
        this.uploadToken = `${this.setting.accessKey}:${signature}:${encodedPolicy}`;
    }

    private buildMultipartBody(
        boundary: string,
        token: string,
        key: string,
        image: File,
        file: Buffer,
    ): Buffer {
        const CRLF = "\r\n";
        const parts: Buffer[] = [];
        const fieldHeader = (name: string) =>
            `--${boundary}${CRLF}Content-Disposition: form-data; name="${name}"${CRLF}${CRLF}`;

        parts.push(Buffer.from(fieldHeader("token") + token + CRLF, "utf8"));
        parts.push(Buffer.from(fieldHeader("key") + key + CRLF, "utf8"));

        const sanitizedName = UploaderUtils.sanitizeHeaderFilename(image.name);
        const contentType = UploaderUtils.resolveContentType(image);
        const fileHeader =
            `--${boundary}${CRLF}` +
            `Content-Disposition: form-data; name="file"; filename="${sanitizedName}"${CRLF}` +
            `Content-Type: ${contentType}${CRLF}${CRLF}`;
        parts.push(Buffer.from(fileHeader, "utf8"));
        parts.push(file);
        parts.push(Buffer.from(`${CRLF}--${boundary}--${CRLF}`, "utf8"));

        return Buffer.concat(parts);
    }
}

function urlSafeBase64(input: Buffer): string {
    return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
}

export interface KodoSetting {
    accessKey: string;
    secretKey: string;
    bucket: string;
    customDomainName: string;
    path: string;
    zone?: string;
}

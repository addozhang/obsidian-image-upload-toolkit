import ImageUploader from "../imageUploader";
import {IMGUR_API_BASE} from "./constants";
import {ImgurPostData} from "./imgurResponseTypes";
import {requestUrl, RequestUrlResponse} from "obsidian";
import ApiError from "../apiError";
import {UploaderUtils} from "../uploaderUtils";

interface ImgurFlexibleErrorData {
    data?: {
        error?: string | { message?: string } | null;
    };
}

export default class ImgurAnonymousUploader implements ImageUploader {
    private readonly clientId!: string;

    constructor(clientId: string) {
        this.clientId = UploaderUtils.trimCredential(clientId);
    }

    async upload(image: File, path: string): Promise<string> {
        // Imgur /3/image accepts base64-encoded image bytes when the request
        // body is application/x-www-form-urlencoded with the `image` field.
        // requestUrl() does not support multipart/form-data, so use base64.
        const buf = await image.arrayBuffer();
        const b64 = Buffer.from(buf).toString("base64");
        const body = `image=${encodeURIComponent(b64)}&type=base64`;

        const resp = await requestUrl({
            body,
            headers: {
                Authorization: `Client-ID ${this.clientId}`,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            method: "POST",
            throw: false,
            url: `${IMGUR_API_BASE}image`,
        });

        if (resp.status !== 200) {
            handleImgurErrorResponse(resp);
        }
        const data = UploaderUtils.parseJsonResponse<ImgurPostData>(resp);
        const link = data?.data?.link;
        if (!link) {
            throw new ApiError("Imgur upload succeeded but response missing 'data.link' field");
        }
        return link;
    }
}

export interface ImgurAnonymousSetting {
    clientId: string;
}

export function handleImgurErrorResponse(resp: RequestUrlResponse): void {
    const contentType = UploaderUtils.getHeader(resp.headers, "content-type");
    if (contentType && contentType.toLowerCase().startsWith("application/json")) {
        const parsed = UploaderUtils.parseJsonResponse<ImgurFlexibleErrorData>(resp);
        const rawErr = parsed?.data?.error;
        if (typeof rawErr === "string" && rawErr.length > 0) {
            throw new ApiError(rawErr);
        }
        if (rawErr !== null && typeof rawErr === "object" && typeof rawErr.message === "string" && rawErr.message.length > 0) {
            throw new ApiError(rawErr.message);
        }
    }
    const text = UploaderUtils.truncateText(resp.text);
    throw new Error(text ? `Imgur upload failed (${resp.status}): ${text}` : `Imgur upload failed: HTTP ${resp.status}`);
}

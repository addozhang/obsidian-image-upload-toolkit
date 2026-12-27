import {createHash, createHmac} from "crypto";
import {requestUrl} from "obsidian";

/**
 * RFC 3986 percent-encoding required by AWS Signature Version 4.
 * Unlike standard encodeURIComponent, SigV4 also requires encoding `! ' ( ) *`.
 */
export function encodeRfc3986(value: string): string {
    return encodeURIComponent(value).replace(
        /[!'()*]/g,
        ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );
}

/**
 * Encode an S3 object key or path for both the request URL and SigV4 canonical
 * URI while preserving `/` separators.
 */
export function encodeS3Path(path: string): string {
    return path.split("/").map(encodeRfc3986).join("/");
}

function sha256Hex(data: string | Uint8Array): string {
    return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: string | Uint8Array, data: string): Uint8Array {
    return createHmac("sha256", key).update(data).digest();
}

function hmacSha256Hex(key: string | Uint8Array, data: string): string {
    return createHmac("sha256", key).update(data).digest("hex");
}

export function formatAmzDate(date: Date): {amzDate: string; dateStamp: string} {
    const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
    return {
        amzDate: iso,
        dateStamp: iso.slice(0, 8),
    };
}

export interface SigV4PutParams {
    url: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    body: ArrayBuffer | Uint8Array;
    contentType: string;
    date?: Date;
    service?: string;
}

export interface SigV4SignedHeaders {
    Authorization: string;
    "Content-Type": string;
    "x-amz-content-sha256": string;
    "x-amz-date": string;
}

/**
 * Compute AWS Signature Version 4 headers for an S3-compatible PUT Object request.
 *
 * NOTE: `host` is included in the canonical & signed headers (derived from `url`),
 * but intentionally omitted from the returned header map: Electron/Chromium rejects
 * explicit `Host` headers in `requestUrl()` with `net::ERR_INVALID_ARGUMENT` and
 * populates `Host` automatically from the request URL.
 */
export function signS3PutRequest(params: SigV4PutParams): SigV4SignedHeaders {
    const parsedUrl = new URL(params.url);
    const host = parsedUrl.host.toLowerCase();
    const canonicalUri = parsedUrl.pathname || "/";
    const service = params.service ?? "s3";

    const bytes = params.body instanceof Uint8Array ? params.body : new Uint8Array(params.body);
    const payloadHash = sha256Hex(bytes);
    const {amzDate, dateStamp} = formatAmzDate(params.date ?? new Date());

    const canonicalHeaders =
        `host:${host}\n` +
        `x-amz-content-sha256:${payloadHash}\n` +
        `x-amz-date:${amzDate}\n`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

    const canonicalRequest = [
        "PUT",
        canonicalUri,
        "", // no query string on PutObject
        canonicalHeaders,
        signedHeaders,
        payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${params.region}/${service}/aws4_request`;
    const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, params.region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = hmacSha256Hex(kSigning, stringToSign);

    return {
        Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
        "Content-Type": params.contentType,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
    };
}

/**
 * Execute an S3-compatible PutObject via Obsidian's `requestUrl` with AWS SigV4.
 */
export async function s3PutObject(params: SigV4PutParams & {providerLabel: string}): Promise<void> {
    const headers = signS3PutRequest(params);
    const body = params.body instanceof Uint8Array
        ? params.body.buffer.slice(params.body.byteOffset, params.body.byteOffset + params.body.byteLength)
        : params.body;

    const response = await requestUrl({
        url: params.url,
        method: "PUT",
        headers: {...headers},
        body,
        throw: false,
    });

    if (response.status < 200 || response.status >= 300) {
        throw new Error(
            `${params.providerLabel} upload failed (${response.status}): ${response.text || "no response body"}`,
        );
    }
}

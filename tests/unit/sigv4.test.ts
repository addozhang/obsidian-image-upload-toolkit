import {describe, expect, it} from "vitest";
import {encodeRfc3986, encodeS3Path, formatAmzDate, signS3PutRequest} from "../../src/uploader/s3/sigv4";

describe("AWS SigV4 helper", () => {
    it("encodes RFC 3986 reserved characters including ! ' ( ) *", () => {
        expect(encodeRfc3986("hello world! 'a' (1) *2*.png"))
            .toBe("hello%20world%21%20%27a%27%20%281%29%20%2A2%2A.png");
        expect(encodeRfc3986("AZaz09-_.~")).toBe("AZaz09-_.~");
    });

    it("preserves slash separators in S3 paths", () => {
        expect(encodeS3Path("2026/05/my photo (1)#v2.png"))
            .toBe("2026/05/my%20photo%20%281%29%23v2.png");
    });

    it("formats UTC timestamps into ISO8601 basic amzDate and dateStamp", () => {
        const {amzDate, dateStamp} = formatAmzDate(new Date("2013-05-24T00:00:00.000Z"));
        expect(amzDate).toBe("20130524T000000Z");
        expect(dateStamp).toBe("20130524");
    });

    it("matches a deterministic AWS SigV4 signature vector and omits explicit Host header", () => {
        // Known-answer test for PUT https://examplebucket.s3.us-east-1.amazonaws.com/test%24file.text
        // with empty/known payload and fixed AWS documentation credentials.
        const headers = signS3PutRequest({
            url: "https://examplebucket.s3.us-east-1.amazonaws.com/test%24file.text",
            region: "us-east-1",
            accessKeyId: "AKIAIOSFODNN7EXAMPLE",
            secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            body: new TextEncoder().encode("Welcome to Amazon S3."),
            contentType: "text/plain",
            date: new Date("2013-05-24T00:00:00.000Z"),
        });

        expect(headers["x-amz-date"]).toBe("20130524T000000Z");
        expect(headers["x-amz-content-sha256"]).toBe(
            "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
        );
        // Verified bit-for-bit identical against @smithy/signature-v4
        expect(headers.Authorization).toBe(
            "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=67df5e3b3bbc1cce47b9479a00276b09765f4226ac48d16e52119dc4bd050c80",
        );
        // Must NOT include explicit Host header (Electron/Chromium rejects it)
        expect((headers as Record<string, string>).Host).toBeUndefined();
        expect((headers as Record<string, string>).host).toBeUndefined();
    });
});

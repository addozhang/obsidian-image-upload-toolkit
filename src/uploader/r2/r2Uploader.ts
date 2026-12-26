import ImageUploader from "../imageUploader";
import {UploaderUtils} from "../uploaderUtils";
import {encodeRfc3986, encodeS3Path, s3PutObject} from "../s3/sigv4";

export default class R2Uploader implements ImageUploader {
    private readonly accessKeyId: string;
    private readonly secretAccessKey: string;
    private readonly endpoint: string;
    private readonly bucket: string;
    private readonly pathTmpl: string;
    private readonly customDomainName: string;

    constructor(setting: R2Setting) {
        this.accessKeyId = UploaderUtils.trimCredential(setting.accessKeyId);
        this.secretAccessKey = UploaderUtils.trimCredential(setting.secretAccessKey);
        this.endpoint = UploaderUtils.normalizeEndpoint(setting.endpoint);
        this.bucket = UploaderUtils.trimCredential(setting.bucketName);
        this.pathTmpl = setting.path;
        this.customDomainName = UploaderUtils.trimCredential(setting.customDomainName);
    }

    async upload(image: File, fullPath: string): Promise<string> {
        if (!this.customDomainName) {
            throw new Error("Custom domain name (or R2.dev URL) is required for Cloudflare R2.");
        }
        const arrayBuffer = await image.arrayBuffer();
        const key = UploaderUtils.generateName(this.pathTmpl, image.name).replace(/^\/+/, "");
        const encodedKey = encodeS3Path(key);
        // Cloudflare R2 uses path-style S3 requests with region "auto".
        const uploadUrl = `${this.endpoint}/${encodeRfc3986(this.bucket)}/${encodedKey}`;

        await s3PutObject({
            url: uploadUrl,
            region: "auto",
            accessKeyId: this.accessKeyId,
            secretAccessKey: this.secretAccessKey,
            body: arrayBuffer,
            contentType: UploaderUtils.resolveContentType(image),
            providerLabel: "Cloudflare R2",
        });

        const baseDomain = (/^https?:\/\//i.test(this.customDomainName)
            ? this.customDomainName
            : `https://${this.customDomainName}`).replace(/\/+$/, "");
        return `${baseDomain}/${encodedKey}`;
    }
}

export interface R2Setting {
    accessKeyId: string;
    secretAccessKey: string;
    endpoint: string;
    bucketName: string;
    path: string;
    customDomainName: string;
}

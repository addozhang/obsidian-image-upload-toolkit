import ImageUploader from "../imageUploader";
import {UploaderUtils} from "../uploaderUtils";
import {encodeRfc3986, encodeS3Path, s3PutObject} from "../s3/sigv4";

export default class B2Uploader implements ImageUploader {
    private readonly accessKeyId: string;
    private readonly secretAccessKey: string;
    private readonly bucket: string;
    private readonly region: string;
    private readonly pathTmpl: string;
    private readonly customDomainName: string;

    constructor(setting: B2Setting) {
        this.accessKeyId = UploaderUtils.trimCredential(setting.accessKeyId);
        this.secretAccessKey = UploaderUtils.trimCredential(setting.secretAccessKey);
        this.region = UploaderUtils.trimCredential(setting.region);
        this.bucket = UploaderUtils.trimCredential(setting.bucketName);
        this.pathTmpl = setting.path;
        this.customDomainName = setting.customDomainName;
    }

    async upload(image: File, fullPath: string): Promise<string> {
        const arrayBuffer = await image.arrayBuffer();
        const key = UploaderUtils.generateName(this.pathTmpl, image.name).replace(/^\/+/, "");
        const encodedKey = encodeS3Path(key);
        // Backblaze B2 S3-compatible endpoint uses path-style uploads.
        const uploadUrl = `https://s3.${this.region}.backblazeb2.com/${encodeRfc3986(this.bucket)}/${encodedKey}`;

        await s3PutObject({
            url: uploadUrl,
            region: this.region,
            accessKeyId: this.accessKeyId,
            secretAccessKey: this.secretAccessKey,
            body: arrayBuffer,
            contentType: UploaderUtils.resolveContentType(image),
            providerLabel: "Backblaze B2",
        });

        const publicUrl = `https://${this.bucket}.s3.${this.region}.backblazeb2.com/${encodedKey}`;
        return UploaderUtils.customizeDomainName(publicUrl, this.customDomainName);
    }
}

export interface B2Setting {
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
    bucketName: string;
    path: string;
    customDomainName: string;
}

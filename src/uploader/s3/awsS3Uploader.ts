import ImageUploader from "../imageUploader";
import {UploaderUtils} from "../uploaderUtils";
import {encodeS3Path, s3PutObject} from "./sigv4";

export default class AwsS3Uploader implements ImageUploader {
    private readonly accessKeyId: string;
    private readonly secretAccessKey: string;
    private readonly bucket: string;
    private readonly region: string;
    private readonly pathTmpl: string;
    private readonly customDomainName: string;

    constructor(setting: AwsS3Setting) {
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
        const location = `https://${this.bucket}.s3.${this.region}.amazonaws.com/${encodedKey}`;

        await s3PutObject({
            url: location,
            region: this.region,
            accessKeyId: this.accessKeyId,
            secretAccessKey: this.secretAccessKey,
            body: arrayBuffer,
            contentType: UploaderUtils.resolveContentType(image),
            providerLabel: "AWS S3",
        });

        return UploaderUtils.customizeDomainName(location, this.customDomainName);
    }
}

export interface AwsS3Setting {
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
    bucketName: string;
    path: string;
    customDomainName: string;
}

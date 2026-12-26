export const DEFAULT_QINIU_ZONE = "z0";

export const QiniuZoneList: Record<string, string> = {
    "z0": "East China - Zhejiang (z0)",
    "cn-east-2": "East China - Zhejiang 2 (cn-east-2)",
    "z1": "North China - Hebei (z1)",
    "z2": "South China - Guangdong (z2)",
    "na0": "North America - Los Angeles (na0)",
    "as0": "Asia Pacific - Singapore (as0)",
    "ap-southeast-2": "Asia Pacific - Hanoi (ap-southeast-2)",
    "ap-southeast-3": "Asia Pacific - Ho Chi Minh City (ap-southeast-3)",
};

export const QINIU_UPLOAD_HOSTS: Record<string, string> = {
    "z0": "https://upload.qiniup.com",
    "cn-east-2": "https://upload-cn-east-2.qiniup.com",
    "z1": "https://upload-z1.qiniup.com",
    "z2": "https://upload-z2.qiniup.com",
    "na0": "https://upload-na0.qiniup.com",
    "as0": "https://upload-as0.qiniup.com",
    "ap-southeast-2": "https://upload-ap-southeast-2.qiniup.com",
    "ap-southeast-3": "https://upload-ap-southeast-3.qiniup.com",
};

export function resolveQiniuUploadHost(zone?: string): string {
    const normalized = (zone ?? "").trim();
    if (normalized && Object.prototype.hasOwnProperty.call(QINIU_UPLOAD_HOSTS, normalized)) {
        return QINIU_UPLOAD_HOSTS[normalized];
    }
    return QINIU_UPLOAD_HOSTS[DEFAULT_QINIU_ZONE];
}

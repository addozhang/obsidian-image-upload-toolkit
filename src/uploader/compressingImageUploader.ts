import ImageUploader from "./imageUploader";
import ImageCompressor from "./imageCompressor";

function rewriteFullPath(fullPath: string, newName: string): string {
    const slashIndex = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
    if (slashIndex === -1) {
        return newName;
    }
    return `${fullPath.slice(0, slashIndex + 1)}${newName}`;
}

export default class CompressingImageUploader implements ImageUploader {
    private readonly inner: ImageUploader;
    private readonly compressor: Pick<ImageCompressor, "compress">;

    constructor(inner: ImageUploader, compressor: Pick<ImageCompressor, "compress">) {
        this.inner = inner;
        this.compressor = compressor;
    }

    async upload(image: File, fullPath: string): Promise<string> {
        const processed = await this.compressor.compress(image);
        const nextFullPath = processed !== image && processed.name !== image.name
            ? rewriteFullPath(fullPath, processed.name)
            : fullPath;
        return this.inner.upload(processed, nextFullPath);
    }
}

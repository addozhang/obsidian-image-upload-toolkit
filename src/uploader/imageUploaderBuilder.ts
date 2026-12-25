import {PublishSettings} from "../publish";
import ImageStore from "../imageStore";
import {requireProvider} from "../providers/registry";
import ImageUploader from "./imageUploader";
import CompressingImageUploader from "./compressingImageUploader";
import ImageCompressor from "./imageCompressor";

export default function buildUploader(settings: PublishSettings): ImageUploader {
    const uploader = requireProvider(ImageStore.normalizeId(settings.imageStore)).build(settings);
    if (settings.compressImages === true) {
        return new CompressingImageUploader(
            uploader,
            new ImageCompressor({
                format: settings.imageFormat,
                quality: settings.imageQuality,
                maxWidth: settings.imageMaxWidth,
            }),
        );
    }
    return uploader;
}

import {describe, expect, it, vi} from "vitest";
import CompressingImageUploader from "../../src/uploader/compressingImageUploader";
import type ImageUploader from "../../src/uploader/imageUploader";

describe("CompressingImageUploader", () => {
    it("delegates compressed file and updates trailing filename in fullPath when renamed", async () => {
        const inner: ImageUploader = {
            upload: vi.fn(async (file, fullPath) => `https://cdn.example/${fullPath}:${file.name}`),
        };
        const compressed = new File([new Uint8Array(10)], "diagram.webp", {type: "image/webp"});
        const compressor = {
            compress: vi.fn(async () => compressed),
        };

        const uploader = new CompressingImageUploader(inner, compressor);
        const original = new File([new Uint8Array(100)], "diagram.png", {type: "image/png"});
        const url = await uploader.upload(original, "assets/sub/diagram.png");

        expect(compressor.compress).toHaveBeenCalledWith(original);
        expect(inner.upload).toHaveBeenCalledWith(compressed, "assets/sub/diagram.webp");
        expect(url).toBe("https://cdn.example/assets/sub/diagram.webp:diagram.webp");
    });

    it("keeps fullPath unchanged when compressor returns original file", async () => {
        const inner: ImageUploader = {
            upload: vi.fn(async () => "https://cdn.example/keep.gif"),
        };
        const original = new File([new Uint8Array(50)], "keep.gif", {type: "image/gif"});
        const compressor = {
            compress: vi.fn(async () => original),
        };

        const uploader = new CompressingImageUploader(inner, compressor);
        await uploader.upload(original, "folder/keep.gif");

        expect(inner.upload).toHaveBeenCalledWith(original, "folder/keep.gif");
    });

    it("handles bare fullPath without directory separator", async () => {
        const inner: ImageUploader = {
            upload: vi.fn(async () => "https://cdn.example/pic.webp"),
        };
        const compressed = new File([new Uint8Array(10)], "pic.webp", {type: "image/webp"});
        const uploader = new CompressingImageUploader(inner, {
            compress: vi.fn(async () => compressed),
        });
        await uploader.upload(new File([new Uint8Array(100)], "pic.png"), "pic.png");

        expect(inner.upload).toHaveBeenCalledWith(compressed, "pic.webp");
    });

    it("does not duplicate directory prefix when original filename contains a slash", async () => {
        const inner: ImageUploader = {
            upload: vi.fn(async () => "https://cdn.example/pic.webp"),
        };
        const compressed = new File([new Uint8Array(10)], "dir/pic.webp", {type: "image/webp"});
        const uploader = new CompressingImageUploader(inner, {
            compress: vi.fn(async () => compressed),
        });
        await uploader.upload(new File([new Uint8Array(100)], "dir/pic.png"), "dir/pic.png");

        expect(inner.upload).toHaveBeenCalledWith(compressed, "dir/pic.webp");
    });

    it("preserves backslash separators when updating trailing filename", async () => {
        const inner: ImageUploader = {
            upload: vi.fn(async () => "https://cdn.example/pic.webp"),
        };
        const compressed = new File([new Uint8Array(10)], "pic.webp", {type: "image/webp"});
        const uploader = new CompressingImageUploader(inner, {
            compress: vi.fn(async () => compressed),
        });
        await uploader.upload(new File([new Uint8Array(100)], "pic.png"), "C:\\vault\\pic.png");

        expect(inner.upload).toHaveBeenCalledWith(compressed, "C:\\vault\\pic.webp");
    });
});

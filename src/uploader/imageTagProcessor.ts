import {App, Editor, FileSystemAdapter, MarkdownView, normalizePath, Notice} from "obsidian";
import path from "path";
import ImageUploader from "./imageUploader";
import {PublishSettings} from "../publish";
import UploadProgressModal from "../ui/uploadProgressModal";
import {WebImageDownloader} from "./webImageDownloader";
import MermaidProcessor from "./mermaidProcessor";
import ImageStore from "../imageStore";
import {errorMessage} from "./errorUtils";
import {getProvider} from "../providers/registry";

export const MD_REGEX = /!\[([^\]]*)\]\(((?:[^()\n]|\([^()\n]*\))+?)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;
// The size suffix `|NNN` may be escaped as `\|NNN` when the embed sits inside
// a table (unescaped `|` would break the table row), so both forms are accepted.
export const WIKI_REGEX = /!\[\[([^\]|#]*\.(png|jpg|jpeg|gif|svg|webp|excalidraw))(#[^\]|]*)?(\\?\|[^\]]*)?\]\]/gi;
export const PROPERTIES_REGEX = /^---\r?\n(?:[\s\S]*?\r?\n)?---\r?\n?/;
// Matches YAML frontmatter, fenced code blocks (``` or ~~~), and inline code spans.
const PROTECTED_REGION_REGEX = /(^---\r?\n(?:[\s\S]*?\r?\n)?---\r?\n?)|((?:```|~~~)[\s\S]*?(?:```|~~~)|`[^`\n]+`)/g;

/**
 * Replace protected regions (YAML frontmatter, fenced code blocks, inline code)
 * with same-length placeholders while preserving line breaks, or run a callback
 * only on unprotected Markdown prose.
 */
function mapOutsideProtectedRegions(text: string, transform: (segment: string) => string): string {
    const frontmatterMatch = PROPERTIES_REGEX.exec(text);
    const frontmatter = frontmatterMatch ? frontmatterMatch[0] : "";
    const body = frontmatter ? text.slice(frontmatter.length) : text;

    const codePattern = new RegExp(PROTECTED_REGION_REGEX.source, "g");
    let result = frontmatter;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = codePattern.exec(body)) !== null) {
        if (match.index > lastIndex) {
            result += transform(body.slice(lastIndex, match.index));
        }
        result += match[0];
        lastIndex = match.index + match[0].length;
    }
    if (lastIndex < body.length) {
        result += transform(body.slice(lastIndex));
    }
    return result;
}

function escapeAltText(name: string): string {
    return name.replaceAll("[", "\\[").replaceAll("]", "\\]");
}

const UPLOAD_CONCURRENCY = 5;

export function isAlreadyHosted(url: string, settings: PublishSettings): boolean {
    try {
        new URL(url);
        return getProvider(ImageStore.normalizeId(settings.imageStore))?.isHosted(url, settings) ?? false;
    } catch {
        return false;
    }
}

interface Image {
    name: string;
    path: string;
    url: string;
    source: string;
    sources: string[];
    isWebImage?: boolean; // Flag to indicate if this is a web image
}

/** Minimal shape needed to rewrite a matched image tag with its remote URL. */
export interface ReplacementImage {
    name: string;
    source: string;
    sources?: string[];
    url: string;
}

/**
 * Replace every matched image tag with its uploaded remote URL, deriving the
 * alt text from the original filename when enabled (dashes and underscores
 * become spaces).
 */
export function applyReplacements(text: string, images: ReplacementImage[], imageAltText: boolean): string {
    if (images.length === 0) {
        return text;
    }
    return mapOutsideProtectedRegions(text, segment => {
        let result = segment;
        for (const image of images) {
            const rawAlt = imageAltText
                ? path.parse(image.name)?.name?.replaceAll("-", " ")?.replaceAll("_", " ")
                : '';
            const altText = rawAlt ? escapeAltText(rawAlt) : '';
            const replacement = `![${altText}](${image.url})`;
            const sources = image.sources && image.sources.length > 0 ? image.sources : [image.source];
            for (const src of sources) {
                // Use a callback so `$` sequences in filenames/URLs (`$$`, `$&`, etc.)
                // are inserted literally rather than interpreted as replacement patterns.
                result = result.replaceAll(src, () => replacement);
            }
        }
        return result;
    });
}

// Return type for resolveImagePath method
interface ResolvedImagePath {
    resolvedPath: string;
    name: string;
}

export const ACTION_PUBLISH: string = "PUBLISH";

export default class ImageTagProcessor {
    private readonly app: App;
    private readonly imageUploader: ImageUploader;
    private settings: PublishSettings;
    private adapter: FileSystemAdapter;
    private readonly useModal: boolean = true; // Set to true to use modal, false to use status bar
    private readonly statusBarItem?: HTMLElement;

    constructor(
        app: App,
        settings: PublishSettings,
        imageUploader: ImageUploader,
        useModal: boolean = true,
        statusBarItem?: HTMLElement,
    ) {
        this.app = app;
        this.adapter = this.app.vault.adapter as FileSystemAdapter;
        this.settings = settings;
        this.imageUploader = imageUploader;
        this.useModal = useModal;
        this.statusBarItem = statusBarItem;
    }

    public async process(action: string): Promise<void> {
        // Lock onto the active editor/file at the start of publish so switching
        // tabs mid-upload never mutates a different note.
        const targetEditor = this.getEditor();
        if (!targetEditor) {
            new Notice("No active Markdown editor.");
            return;
        }
        const sourceFilePath = this.app.workspace.getActiveFile()?.path || "";
        let value = targetEditor.getValue();
        const basePath = this.adapter.getBasePath();

        // Convert mermaid code blocks to images if enabled
        let mermaidUrls = new Set<string>();
        if (this.settings.convertMermaid) {
            const mermaidProcessor = new MermaidProcessor(this.imageUploader, this.settings.mermaidScale, this.settings.mermaidTheme);
            const result = await mermaidProcessor.process(value);
            value = result.value;
            mermaidUrls = result.generatedUrls;
        }

        const images = this.getImageLists(value, mermaidUrls, sourceFilePath);
        const uploader = this.imageUploader;

        // Keep modal local to this invocation so overlapping publishes cannot
        // cross-contaminate progress counters.
        let progressModal: UploadProgressModal | null = null;
        if (this.useModal && images.length > 0) {
            progressModal = new UploadProgressModal(this.app);
            progressModal.open();
            progressModal.initialize(images);
        }

        let completedCount = 0;
        let failedCount = 0;
        const updateStatusBar = (done = false): void => {
            if (this.useModal || !this.statusBarItem || images.length === 0) return;
            if (!done) {
                this.statusBarItem.setText(`Uploading images (${completedCount}/${images.length})...`);
            } else if (failedCount > 0) {
                this.statusBarItem.setText(`Uploaded ${completedCount - failedCount}/${images.length} images (${failedCount} failed)`);
                activeWindow.setTimeout(() => this.statusBarItem?.setText(""), 5000);
            } else {
                this.statusBarItem.setText(`Uploaded ${images.length} image(s)`);
                activeWindow.setTimeout(() => this.statusBarItem?.setText(""), 5000);
            }
        };

        const reportProgress = (image: Image, success: boolean): void => {
            completedCount++;
            if (!success) failedCount++;
            if (progressModal) {
                progressModal.updateProgress(image.path, success);
            }
            updateStatusBar(completedCount >= images.length);
        };

        if (images.length > 0) {
            updateStatusBar(false);
        }

        const uploadOne = async (image: Image): Promise<Image | null> => {
            if (image.isWebImage) {
                try {
                    const downloadResult = await WebImageDownloader.download(image.path);
                    const fileOptions = downloadResult.contentType ? {type: downloadResult.contentType} : undefined;
                    const file = new File([downloadResult.buffer], downloadResult.filename, fileOptions);
                    const imgUrl = await uploader.upload(file, downloadResult.filename);
                    image.url = imgUrl;
                    reportProgress(image, true);
                    return image;
                } catch (e) {
                    reportProgress(image, false);
                    const errorMessageText = `Upload web image ${image.path} failed: ${errorMessage(e)}`;
                    new Notice(errorMessageText, 10000);
                    console.error('Web image upload error:', e);
                    return null;
                }
            }

            if (this.app.vault.getAbstractFileByPath(normalizePath(image.path)) == null) {
                new Notice(`Can NOT locate ${image.name} with ${image.path}, please check image path or attachment option in plugin setting!`, 10000);
                console.warn(`${normalizePath(image.path)} not exist`);
                reportProgress(image, false);
                return null;
            }

            let buf: ArrayBuffer;
            try {
                buf = await this.adapter.readBinary(image.path);
            } catch (error) {
                console.error(`Failed to read file: ${image.path}`, error);
                new Notice(`Failed to read file: ${image.path}`, 5000);
                reportProgress(image, false);
                return null;
            }

            try {
                const imgUrl = await uploader.upload(new File([buf], image.name), basePath + '/' + image.path);
                image.url = imgUrl;
                reportProgress(image, true);
                return image;
            } catch (e) {
                reportProgress(image, false);
                const errorMessageText = `Upload ${image.path} failed, remote server returned an error: ${errorMessage(e)}`;
                new Notice(errorMessageText, 10000);
                console.error(errorMessageText);
                return null;
            }
        };

        let successfulImages: Image[] = [];
        if (images.length > 0) {
            const results = await this.runWithConcurrency(images, UPLOAD_CONCURRENCY, uploadOne);
            successfulImages = results.filter((img): img is Image => img !== null);
            value = applyReplacements(value, successfulImages, this.settings.imageAltText);
        }

        if (targetEditor) {
            const replacementTargets = this.settings.replaceOriginalDoc
                ? successfulImages
                : successfulImages.filter(img => img.isWebImage);
            if (replacementTargets.length > 0) {
                const docValue = applyReplacements(targetEditor.getValue(), replacementTargets, this.settings.imageAltText);
                targetEditor.setValue(docValue);
            }
        }

        if (this.settings.ignoreProperties) {
            value = value.replace(PROPERTIES_REGEX, '');
        }

        switch (action) {
            case ACTION_PUBLISH:
                await navigator.clipboard.writeText(value);
                new Notice("Copied to clipboard");
                break;
            default:
                throw new Error("invalid action!");
        }
    }

    private async runWithConcurrency<T, R>(
        items: T[],
        limit: number,
        worker: (item: T) => Promise<R>,
    ): Promise<R[]> {
        const results = new Array<R>(items.length);
        let nextIndex = 0;
        const workerCount = Math.min(Math.max(1, limit), items.length);
        const runners = Array.from({length: workerCount}, async () => {
            while (nextIndex < items.length) {
                const currentIndex = nextIndex++;
                results[currentIndex] = await worker(items[currentIndex]);
            }
        });
        await Promise.all(runners);
        return results;
    }

    private getImageLists(value: string, mermaidUrls: Set<string> = new Set(), sourceFilePath?: string): Image[] {
        const images: Image[] = [];
        
        try {
            // Mask YAML frontmatter, fenced code blocks, and inline code spans so
            // example tags inside them are neither uploaded nor replaced.
            const chunks: string[] = [];
            mapOutsideProtectedRegions(value, segment => {
                chunks.push(segment);
                return segment;
            });
            const scannable = chunks.join("\n");

            const wikiMatches = scannable.matchAll(WIKI_REGEX);
            for (const match of wikiMatches) {
                this.processMatched(match[1], match[0], images, sourceFilePath);
            }
            
            const mdMatches = scannable.matchAll(MD_REGEX);
            for (const match of mdMatches) {
                const imageUrl = match[2];
                
                // Check if it's a web image and if upload web images is enabled
                if (WebImageDownloader.isWebImage(imageUrl)) {
                    if (this.settings.uploadWebImages && !this.isAlreadyHosted(imageUrl) && !mermaidUrls.has(imageUrl)) {
                        // Add as web image to be downloaded and uploaded
                        this.processWebImage(imageUrl, match[0], images);
                    }
                    // Skip if setting is disabled or already hosted
                    continue;
                }
                
                // Skip non-image local files (e.g., .pdf, .txt) to prevent invalid uploads
                const localPath = imageUrl.split(/[?#]/)[0];
                if (!/\.(png|jpg|jpeg|gif|svg|webp|excalidraw)$/i.test(localPath)) {
                    continue;
                }

                let decodedName = localPath;
                try {
                    decodedName = decodeURI(localPath);
                } catch {
                    // Keep raw path when filename contains a literal unencoded `%`
                    decodedName = localPath;
                }
                this.processMatched(decodedName, match[0], images, sourceFilePath);
            }
        } catch (error) {
            console.error("Error processing image lists:", error);
        }
        
        return images;
    }

    private processMatched(imagePath: string, src: string, images: Image[], sourceFilePath?: string) {
        try {
            const {resolvedPath, name} = this.resolveImagePath(imagePath, sourceFilePath);
            // Deduplicate uploads by resolvedPath while keeping every distinct
            // source tag (e.g. `![[a.png]]` and `![[a.png|300]]`) for replacement.
            const existingImage = images.find(image => image.path === resolvedPath);
            if (existingImage) {
                if (!existingImage.sources.includes(src)) {
                    existingImage.sources.push(src);
                }
            } else {
                images.push({
                    name,
                    path: resolvedPath,
                    source: src,
                    sources: [src],
                    url: '',
                });
            }
        } catch (error) {
            console.error(`Failed to process image: ${src}`, error);
        }
    }

    /**
     * Process web image URL
     */
    private processWebImage(url: string, src: string, images: Image[]) {
        try {
            // Extract a friendly name from URL
            const urlObj = new URL(url);
            const pathname = urlObj.pathname;
            const segments = pathname.split('/').filter(s => s.length > 0);
            const name = segments.length > 0 ? segments[segments.length - 1] : `web-image-${Date.now()}`;
            
            // Deduplicate uploads by URL while keeping every distinct source tag
            const existingImage = images.find(image => image.path === url);
            if (existingImage) {
                if (!existingImage.sources.includes(src)) {
                    existingImage.sources.push(src);
                }
            } else {
                let decodedName = name;
                try {
                    decodedName = decodeURIComponent(name);
                } catch {
                    decodedName = name;
                }
                images.push({
                    name: decodedName,
                    path: url, // Store the URL as path for web images
                    source: src,
                    sources: [src],
                    url: '',
                    isWebImage: true
                });
            }
        } catch (error) {
            console.error(`Failed to process web image: ${url}`, error);
        }
    }

    private isAlreadyHosted(url: string): boolean {
        return isAlreadyHosted(url, this.settings);
    }

    private resolveImagePath(imageName: string, sourceFilePath?: string): ResolvedImagePath {
        // Obsidian attachment folder options:
        // 1. Vault folder: "/image.png"
        // 2. In the folder specified below: such as "Attachments", then "Attachments/image.png"
        // 3. Same folder as current file: "./image.png"
        // 4. In subfolder under current folder: such as "attachments", then "attachments/image.png"
        const sourcePath = sourceFilePath ?? this.app.workspace.getActiveFile()?.path ?? "";
        const targetFile = this.app.metadataCache.getFirstLinkpathDest(imageName, sourcePath);
        // `name` must stay a bare filename: it is what feeds the {filename} path
        // variable, so any directory part of the link text (notably the `../`
        // segments Obsidian emits for relative links) would leak into the remote
        // object key. See resolveImagePath callers and PathTemplateUtils.
        if (targetFile) {
            return {resolvedPath: targetFile.path, name: targetFile.name};
        }
        return {resolvedPath: imageName, name: path.basename(imageName)};

    }

    private getEditor(): Editor | null {
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        return activeView ? activeView.editor : null;
    }
}

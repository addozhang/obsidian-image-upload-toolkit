import {afterAll, describe, expect, it} from "vitest";
import {evalInObsidian, pollInObsidian} from "obsidian-integration-testing";
import {getTemporaryVault} from "obsidian-integration-testing/vitest-global-setup-plugin";
import {readIntegrationSettings} from "./global-setup";

const PLUGIN_ID = "image-upload-toolkit";
const ONE_BY_ONE_PNG_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

const settings = readIntegrationSettings();
const hasCreds = settings.githubToken.length > 0;
const vault = getTemporaryVault();

// Repo-relative paths of files uploaded by this run, pruned in afterAll.
const sentinelPaths: string[] = [];

/**
 * Extract the decoded repo-relative path from a raw.githubusercontent URL.
 * Raw URL shape: /{owner}/{repo}/{branch}/{path} — assumes a single-segment
 * branch, which holds for the 'main' branch configured in global-setup.
 */
function repoPathFromRawUrl(url: string): string {
    const parts = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean);
    return parts.slice(3).join("/");
}

/** Prune a sentinel from the GitHub repo. Best-effort: failures must not fail tests. */
async function pruneGithubFile(remotePath: string): Promise<void> {
    const apiPath = remotePath.split("/").map(encodeURIComponent).join("/");
    const headers = {
        Authorization: `token ${settings.githubToken}`,
        Accept: "application/vnd.github+json",
    };
    try {
        const head = await fetch(`https://api.github.com/repos/${settings.githubRepo}/contents/${apiPath}`, {headers});
        if (!head.ok) return;
        const {sha} = (await head.json()) as {sha: string};
        await fetch(`https://api.github.com/repos/${settings.githubRepo}/contents/${apiPath}`, {
            method: "DELETE",
            headers: {...headers, "Content-Type": "application/json"},
            body: JSON.stringify({sha, message: "chore: prune integration test sentinel"}),
        });
    } catch {
        // leftover sentinel files are harmless
    }
}

afterAll(async () => {
    if (!hasCreds) return;
    for (const p of sentinelPaths) {
        await pruneGithubFile(p);
    }
});

describe("image-upload-toolkit (integration)", () => {
    it("plugin loads with GitHub store configured", async () => {
        const info = await evalInObsidian({
            input: {pluginId: PLUGIN_ID},
            callback: ({app, pluginId}) => {
                const plugins = (app as any).plugins;
                const plugin = plugins.plugins[pluginId];
                return {
                    enabled: plugins.enabledPlugins.has(pluginId),
                    version: plugin?.manifest?.version ?? null,
                    store: plugin?.settings?.imageStore ?? null,
                    hasUploader: !!plugin?.imageUploader,
                };
            },
            vaultPath: vault.path,
        });

        expect(info.enabled).toBe(true);
        expect(info.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(info.store).toBe("GITHUB");
        expect(info.hasUploader).toBe(true);
    });

    it("deduplicates uploads and rewrites all syntax variants + mermaid dark theme in real Obsidian", async () => {
        const stamp = Date.now();
        const imageName = `iut-local-${stamp}.png`;
        const noteName = `iut-local-note-${stamp}.md`;

        const outcome = await evalInObsidian({
            input: {pluginId: PLUGIN_ID, b64: ONE_BY_ONE_PNG_BASE64, imageName, noteName},
            callback: async ({app, pluginId, b64, imageName, noteName}) => {
                const a = app as any;
                const plugin = a.plugins.plugins[pluginId];
                const origSettings = JSON.parse(JSON.stringify(plugin.settings));
                const origWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);

                const uploaded: Array<{name: string; size: number; type: string}> = [];
                let copiedText = "";

                try {
                    const bin = atob(b64);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    await a.vault.adapter.writeBinary(imageName, bytes.buffer.slice(0));

                    const markdown = [
                        "---",
                        "title: crlf test",
                        "---",
                        `![[${imageName}]]`,
                        `![[${imageName}|200]]`,
                        `![alt one](${imageName})`,
                        "```mermaid",
                        "flowchart LR",
                        "  A-->B",
                        "```",
                    ].join("\r\n");

                    await a.vault.create(noteName, markdown);
                    const note = a.vault.getAbstractFileByPath(noteName);
                    const leaf = a.workspace.getLeaf(true);
                    await leaf.openFile(note);
                    leaf.view.editor.setValue(markdown);

                    for (let i = 0; i < 20; i++) {
                        if (a.metadataCache.getFirstLinkpathDest(imageName, noteName)) break;
                        await new Promise((r: (v: void) => void) => setTimeout(r, 200));
                    }

                    plugin.settings.convertMermaid = true;
                    plugin.settings.mermaidTheme = "dark";
                    plugin.settings.ignoreProperties = true;
                    plugin.settings.replaceOriginalDoc = true;
                    plugin.settings.showProgressModal = false;
                    plugin.setupImageUploader();

                    // Stub uploader and clipboard inside renderer so this runs offline with zero cloud creds
                    const stubUploader = {
                        upload: async (file: File) => {
                            uploaded.push({name: file.name, size: file.size, type: file.type});
                            return `https://cdn.example.test/${encodeURIComponent(file.name)}`;
                        },
                    };
                    plugin.imageUploader = stubUploader;
                    plugin.imageTagProcessor.imageUploader = stubUploader;
                    navigator.clipboard.writeText = async (text: string) => {
                        copiedText = text;
                    };

                    await plugin.imageTagProcessor.process("PUBLISH");
                    const editorAfter = leaf.view.editor.getValue() as string;

                    // Also verify setupImageUploader clears stale uploader on invalid store
                    plugin.settings.imageStore = "NON_EXISTENT_STORE";
                    plugin.setupImageUploader();
                    const clearedOnInvalidStore = plugin.imageUploader === null;

                    return {
                        uploaded,
                        copiedText,
                        editorAfter,
                        clearedOnInvalidStore,
                    };
                } finally {
                    navigator.clipboard.writeText = origWriteText;
                    Object.assign(plugin.settings, origSettings);
                    plugin.setupImageUploader();
                    for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                        if (leaf.view?.getFile?.()?.path === noteName) leaf.detach();
                    }
                    const note = a.vault.getAbstractFileByPath(noteName);
                    if (note) await a.vault.delete(note, true);
                    const img = a.vault.getAbstractFileByPath(imageName);
                    if (img) await a.vault.delete(img, true);
                }
            },
            vaultPath: vault.path,
        });

        // 1 mermaid PNG + 1 deduplicated local PNG (referenced 3 ways!)
        expect(outcome.uploaded).toHaveLength(2);
        const mermaidUpload = outcome.uploaded.find((u: any) => u.name.startsWith("mermaid-export-"));
        const localUpload = outcome.uploaded.find((u: any) => u.name === imageName);
        expect(mermaidUpload).toBeDefined();
        expect(mermaidUpload.size).toBeGreaterThan(100);
        expect(localUpload).toBeDefined();

        // CRLF frontmatter stripped from clipboard output
        expect(outcome.copiedText).not.toContain("title: crlf test");
        // Mermaid block converted to image in clipboard output
        expect(outcome.copiedText).not.toContain("```mermaid");
        expect(outcome.copiedText).toContain("![mermaid](https://cdn.example.test/mermaid-export-");
        // All 3 syntax variants of the same image rewritten in both clipboard and editor
        const expectedUrl = `https://cdn.example.test/${encodeURIComponent(imageName)}`;
        expect(outcome.copiedText.split(expectedUrl).length - 1).toBe(3);
        expect(outcome.editorAfter.split(expectedUrl).length - 1).toBe(3);
        expect(outcome.editorAfter).not.toContain(`![[${imageName}`);
        // Invalid store cleared stale uploader
        expect(outcome.clearedOnInvalidStore).toBe(true);
    });

    it("compresses a large synthetic PNG to resized WebP and handles Mermaid exports in real Electron", async () => {
        const outcome = await evalInObsidian({
            input: {pluginId: PLUGIN_ID},
            callback: async ({app, pluginId}) => {
                const a = app as any;
                const plugin = a.plugins.plugins[pluginId];
                const origSettings = JSON.parse(JSON.stringify(plugin.settings));
                const origWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
                const noteName = `iut-compress-note-${Date.now()}.md`;

                const uploaded: Array<{
                    name: string;
                    type: string;
                    size: number;
                    fullPath: string;
                    headerRiff: string;
                    headerWebp: string;
                    decodedWidth: number;
                    decodedHeight: number;
                }> = [];

                try {
                    // Build a >1600px synthetic PNG with rich gradients/patterns so WebP compresses smaller
                    const srcCanvas = activeDocument.createElement("canvas");
                    srcCanvas.width = 2000;
                    srcCanvas.height = 1200;
                    const sctx = srcCanvas.getContext("2d");
                    if (!sctx) throw new Error("2D context unavailable");
                    const grad = sctx.createLinearGradient(0, 0, 2000, 1200);
                    grad.addColorStop(0, "#1d4ed8");
                    grad.addColorStop(0.5, "#10b981");
                    grad.addColorStop(1, "#f59e0b");
                    sctx.fillStyle = grad;
                    sctx.fillRect(0, 0, 2000, 1200);
                    for (let i = 0; i < 60; i++) {
                        sctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)";
                        sctx.beginPath();
                        sctx.arc((i * 173) % 2000, (i * 97) % 1200, 40 + (i % 5) * 20, 0, Math.PI * 2);
                        sctx.fill();
                    }
                    const pngBlob = await new Promise<Blob>((resolve, reject) => {
                        srcCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png");
                    });
                    srcCanvas.width = 0;
                    srcCanvas.height = 0;
                    const inputPng = new File([pngBlob], "wide-photo.png", {type: "image/png"});

                    plugin.settings.compressImages = true;
                    plugin.settings.imageFormat = "webp";
                    plugin.settings.imageQuality = 82;
                    plugin.settings.imageMaxWidth = 1600;
                    plugin.settings.convertMermaid = true;
                    plugin.settings.mermaidScale = 2;
                    plugin.settings.mermaidTheme = "default";
                    plugin.settings.replaceOriginalDoc = false;
                    plugin.settings.showProgressModal = false;
                    plugin.setupImageUploader();

                    // Intercept the inner provider uploader so real CompressingImageUploader + ImageCompressor run offline
                    const recordUpload = async (file: File, fullPath: string) => {
                        const buf = new Uint8Array(await file.arrayBuffer());
                        const toAscii = (start: number, len: number) =>
                            String.fromCharCode(...Array.from(buf.slice(start, start + len)));
                        const bmp = await createImageBitmap(file);
                        const w = bmp.width;
                        const h = bmp.height;
                        bmp.close();
                        uploaded.push({
                            name: file.name,
                            type: file.type,
                            size: file.size,
                            fullPath,
                            headerRiff: toAscii(0, 4),
                            headerWebp: toAscii(8, 4),
                            decodedWidth: w,
                            decodedHeight: h,
                        });
                        return `https://cdn.example.test/${encodeURIComponent(file.name)}`;
                    };
                    (plugin.imageUploader as any).inner = {upload: recordUpload};

                    // 1. Direct upload through real CompressingImageUploader
                    await plugin.imageUploader.upload(inputPng, "attachments/wide-photo.png");

                    // 2. Mermaid publish path through real CompressingImageUploader
                    const markdown = [
                        "```mermaid",
                        "flowchart LR",
                        "  A[Start Process] --> B{Validate Input}",
                        "  B -->|Valid| C[Compress Image]",
                        "  B -->|Invalid| D[Return Error]",
                        "```",
                    ].join("\n");
                    await a.vault.create(noteName, markdown);
                    const note = a.vault.getAbstractFileByPath(noteName);
                    const leaf = a.workspace.getLeaf(true);
                    await leaf.openFile(note);
                    leaf.view.editor.setValue(markdown);
                    navigator.clipboard.writeText = async () => {};
                    await plugin.imageTagProcessor.process("PUBLISH");

                    return {
                        originalSize: inputPng.size,
                        uploaded,
                    };
                } finally {
                    navigator.clipboard.writeText = origWriteText;
                    Object.assign(plugin.settings, origSettings);
                    plugin.setupImageUploader();
                    for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                        if (leaf.view?.getFile?.()?.path === noteName) leaf.detach();
                    }
                    const note = a.vault.getAbstractFileByPath(noteName);
                    if (note) await a.vault.delete(note, true);
                }
            },
            vaultPath: vault.path,
        });

        const photo = outcome.uploaded.find((u: any) => u.name.startsWith("wide-photo."));
        expect(photo).toBeDefined();
        expect(photo.name).toBe("wide-photo.webp");
        expect(photo.fullPath).toBe("attachments/wide-photo.webp");
        expect(photo.type).toBe("image/webp");
        expect(photo.headerRiff).toBe("RIFF");
        expect(photo.headerWebp).toBe("WEBP");
        expect(photo.decodedWidth).toBe(1600);
        expect(photo.decodedHeight).toBe(960);
        expect(photo.size).toBeLessThan(outcome.originalSize);

        const mermaid = outcome.uploaded.find((u: any) => u.name.startsWith("mermaid-export-"));
        expect(mermaid).toBeDefined();
        expect(mermaid.size).toBeGreaterThan(100);
        // Mermaid exports are compressed to WebP when smaller (with >=0.90 quality floor)
        expect(mermaid.name).toMatch(/^mermaid-export-.*\.(webp|png)$/);
        if (mermaid.name.endsWith(".webp")) {
            expect(mermaid.type).toBe("image/webp");
            expect(mermaid.headerRiff).toBe("RIFF");
            expect(mermaid.headerWebp).toBe("WEBP");
        }
    });

    it.skipIf(!hasCreds)("uploads a sentinel with the path template applied", async () => {
        const result = await evalInObsidian({
            input: {pluginId: PLUGIN_ID, b64: ONE_BY_ONE_PNG_BASE64},
            callback: async ({app, pluginId, b64}) => {
                const plugin = (app as any).plugins.plugins[pluginId];
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                const name = `iut-it-sentinel-${Date.now()}.png`;
                const url = await plugin.imageUploader.upload(new File([bytes], name, {type: "image/png"}), name);
                return {url, name};
            },
            vaultPath: vault.path,
        });





        // record the sentinel before asserting so a failed assertion still
        // leaves it scheduled for afterAll cleanup
        sentinelPaths.push(repoPathFromRawUrl(result.url));

        const escaped = settings.githubRepo.replaceAll("/", "\\/");
        const pattern = new RegExp(
            `^https:\\/\\/raw\\.githubusercontent\\.com\\/${escaped}\\/main\\/\\d{4}\\/\\d{2}\\/\\d{2}\\/iut-it-sentinel-\\d+\\.png$`,
        );
        expect(result.url).toMatch(pattern);

        // unauthenticated fetch works because the target repo must be public
        const remote = await fetch(result.url);
        expect(remote.status).toBe(200);
    });

    it.skipIf(!hasCreds)("full publish flow rewrites the editor with an encoded remote URL", async () => {
        const stamp = Date.now();
        const imageName = `iut-it-图片 测试-${stamp}.png`;
        const noteName = `iut-it-note-${stamp}.md`;

        const editorValue = await pollInObsidian({
            vaultPath: vault.path,
            input: {pluginId: PLUGIN_ID, b64: ONE_BY_ONE_PNG_BASE64, imageName, noteName},
            start: async ({app, pluginId, imageName, noteName, b64}) => {
                const a = app as any;
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                await a.vault.adapter.writeBinary(imageName, bytes.buffer.slice(0));

                await a.vault.create(noteName, `![](${imageName})\n`);
                const note = a.vault.getAbstractFileByPath(noteName);
                const leaf = a.workspace.getLeaf(true);
                await leaf.openFile(note);
                leaf.view.editor.setValue(`![](${imageName})\n`);

                // wait for the metadata index so the embed resolves to a vault file
                for (let i = 0; i < 20; i++) {
                    const resolved = a.metadataCache.getFirstLinkpathDest(imageName, noteName);
                    if (resolved) break;
                    await new Promise((r: (v: void) => void) => setTimeout(r, 250));
                }

                await a.commands.executeCommandById(`${pluginId}:publish-page`);
            },
            poll: async ({app, noteName}) => {
                const a = app as any;
                for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                    const file = leaf.view?.getFile?.();
                    if (file?.path === noteName) {
                        return leaf.view.editor.getValue() as string;
                    }
                }
                return "";
            },
            until: (value) => typeof value === "string" && value.includes("raw.githubusercontent.com"),
            // fail with a clear poll timeout before vitest's 120s testTimeout
            timeoutInMilliseconds: 90_000,
            timeoutMessage: "publish flow did not rewrite the editor with a raw.githubusercontent URL in time",
        });

        const match = editorValue.match(/!\[[^\]]*\]\((https:[^)]+)\)/);
        expect(match).not.toBeNull();
        const remoteUrl = match![1];
        sentinelPaths.push(repoPathFromRawUrl(remoteUrl));

        expect(remoteUrl).toContain(encodeURIComponent("图片 测试"));
        // alt text derives from the filename (dashes -> spaces), stamp included
        const escapedUrl = remoteUrl.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
        expect(editorValue).toMatch(new RegExp(`!\\[[^\\]]*图片 测试[^\\]]*\\]\\(${escapedUrl}\\)`));

        const remote = await fetch(remoteUrl);
        expect(remote.status).toBe(200);

        await evalInObsidian({
            input: {imageName, noteName},
            callback: async ({app, imageName, noteName}) => {
                const a = app as any;
                for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                    if (leaf.view?.getFile?.()?.path === noteName) leaf.detach();
                }
                const note = a.vault.getAbstractFileByPath(noteName);
                if (note) await a.vault.delete(note, true);
                const image = a.vault.getAbstractFileByPath(imageName);
                if (image) await a.vault.delete(image, true);
            },
            vaultPath: vault.path,
        });
    });

    it.skipIf(!hasCreds)("publish flow uploads table embeds with escaped pipe size suffix (issue #92)", async () => {
        const stamp = Date.now();
        const imageName = `iut-it-92-${stamp}.png`;
        const noteName = `iut-it-92-note-${stamp}.md`;

        const editorValue = await pollInObsidian({
            vaultPath: vault.path,
            input: {pluginId: PLUGIN_ID, b64: ONE_BY_ONE_PNG_BASE64, imageName, noteName},
            start: async ({app, pluginId, imageName, noteName, b64}) => {
                const a = app as any;
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                await a.vault.adapter.writeBinary(imageName, bytes.buffer.slice(0));

                // Inside a table Obsidian requires the size separator to be
                // escaped as `\|`, so the note contains a literal backslash.
                const embed = `![[${imageName}\\|236]]`;

                await a.vault.create(noteName, "");
                const note = a.vault.getAbstractFileByPath(noteName);
                const leaf = a.workspace.getLeaf(true);
                await leaf.openFile(note);
                leaf.view.editor.setValue(`| # | group |\n| --- | --- |\n| 1 | ${embed} |\n`);

                // wait for the metadata index so the embed resolves to a vault file
                for (let i = 0; i < 20; i++) {
                    const resolved = a.metadataCache.getFirstLinkpathDest(imageName, noteName);
                    if (resolved) break;
                    await new Promise((r: (v: void) => void) => setTimeout(r, 250));
                }

                await a.commands.executeCommandById(`${pluginId}:publish-page`);
            },
            poll: async ({app, noteName}) => {
                const a = app as any;
                for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                    const file = leaf.view?.getFile?.();
                    if (file?.path === noteName) {
                        return leaf.view.editor.getValue() as string;
                    }
                }
                return "";
            },
            until: (value) => typeof value === "string" && value.includes("raw.githubusercontent.com"),
            timeoutInMilliseconds: 90_000,
            timeoutMessage: "table embed with escaped pipe was not uploaded/rewritten in time",
        });

        const match = editorValue.match(/!\[[^\]]*\]\((https:[^)]+)\)/);
        expect(match).not.toBeNull();
        const remoteUrl = match![1];
        sentinelPaths.push(repoPathFromRawUrl(remoteUrl));

        // the embed (backslash-size suffix included) is fully replaced
        expect(editorValue).not.toContain("\\|236");
        expect(editorValue).not.toContain("]]");
        // the surrounding table structure survives (Obsidian's table editor may pad columns)
        expect(editorValue).toMatch(/\|\s*1\s*\|/);
        expect(editorValue).toMatch(/\|\s*#\s*\|\s*group\s*\|/);

        const remote = await fetch(remoteUrl);
        expect(remote.status).toBe(200);

        await evalInObsidian({
            input: {imageName, noteName},
            callback: async ({app, imageName, noteName}) => {
                const a = app as any;
                for (const leaf of a.workspace.getLeavesOfType("markdown")) {
                    if (leaf.view?.getFile?.()?.path === noteName) leaf.detach();
                }
                const note = a.vault.getAbstractFileByPath(noteName);
                if (note) await a.vault.delete(note, true);
                const image = a.vault.getAbstractFileByPath(imageName);
                if (image) await a.vault.delete(image, true);
            },
            vaultPath: vault.path,
        });
    });
});

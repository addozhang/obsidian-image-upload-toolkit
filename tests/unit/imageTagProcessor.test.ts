import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import ImageTagProcessor, { ACTION_PUBLISH, applyReplacements, ReplacementImage } from "../../src/uploader/imageTagProcessor";
import { WebImageDownloader } from "../../src/uploader/webImageDownloader";
import type ImageUploader from "../../src/uploader/imageUploader";
import type { PublishSettings } from "../../src/publish";
import ImageStore from "../../src/imageStore";

const makeSettings = (overrides: any = {}) =>
  ({
    imageAltText: true,
    replaceOriginalDoc: false,
    ignoreProperties: false,
    imageStore: ImageStore.TENCENTCLOUD_COS.id,
    uploadWebImages: false,
    convertMermaid: false,
    ...overrides,
  }) as any as PublishSettings;

/**
 * Wires an ImageTagProcessor onto a stub vault.
 *
 * @param markdown       editor content to process
 * @param resolvedLinks  link text -> vault-relative path, as metadataCache would resolve it
 */
function setup(markdown: string, resolvedLinks: Record<string, string>) {
  const app = new App() as any;
  app.workspace.getActiveFile = () => ({ path: "notes/2026/09/note.md", name: "note.md" });
  app.workspace.getActiveViewOfType = () => ({
    editor: { getValue: () => markdown, setValue: vi.fn() },
  });
  app.metadataCache.getFirstLinkpathDest = (link: string) => {
    const resolved = resolvedLinks[link];
    return resolved ? { path: resolved, name: resolved.split("/").pop() } : null;
  };
  app.vault.getAbstractFileByPath = (p: string) => ({ path: p });

  const uploadedNames: string[] = [];
  const uploader: ImageUploader = {
    upload: async (image: File) => {
      uploadedNames.push(image.name);
      return `https://cdn.example.com/${image.name}`;
    },
  };

  return {
    processor: new ImageTagProcessor(app, makeSettings(), uploader, false),
    uploadedNames,
  };
}

describe("ImageTagProcessor object keys", () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  it("strips the ../ segments Obsidian emits for relative links", async () => {
    const { processor, uploadedNames } = setup("![](../../../_tmp/pic.png)", {
      "../../../_tmp/pic.png": "_tmp/pic.png",
    });

    await processor.process(ACTION_PUBLISH);

    // A key carrying `../` is normalized away by the HTTP layer before the
    // request leaves Electron, which breaks pre-signed keys (e.g. COS returns
    // SignatureDoesNotMatch because it signs the collapsed path).
    expect(uploadedNames).toEqual(["pic.png"]);
    expect(writeText).toHaveBeenCalledWith("![pic](https://cdn.example.com/pic.png)");
  });

  it("keeps the directory part out of keys for plain relative links", async () => {
    const { processor, uploadedNames } = setup("![](attachments/pic.png)", {
      "attachments/pic.png": "notes/2026/09/attachments/pic.png",
    });

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toEqual(["pic.png"]);
  });

  it("uses the basename for wiki links", async () => {
    const { processor, uploadedNames } = setup("![[pic.png]]", { "pic.png": "_tmp/pic.png" });

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toEqual(["pic.png"]);
  });

  it("falls back to the basename when the link does not resolve", async () => {
    const { processor, uploadedNames } = setup("![](../_tmp/pic.png)", {});

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toEqual(["pic.png"]);
  });
});

describe("applyReplacements", () => {
  const image = (overrides: Partial<ReplacementImage> = {}): ReplacementImage => ({
    name: "my-photo.png",
    source: "![orig](attachments/my-photo.png)",
    url: "https://cdn.example.com/2026/09/my-photo.png",
    ...overrides,
  });

  it("rewrites the source tag with the remote url and filename-derived alt text", () => {
    const result = applyReplacements("before ![orig](attachments/my-photo.png) after", [image()], true);
    expect(result).toBe("before ![my photo](https://cdn.example.com/2026/09/my-photo.png) after");
  });

  it("replaces every occurrence of the same tag", () => {
    const text = "![orig](a.png) middle ![orig](a.png)";
    const result = applyReplacements(text, [image({name: "a.png", source: "![orig](a.png)", url: "https://cdn/a.png"})], true);
    expect(result).toBe("![a](https://cdn/a.png) middle ![a](https://cdn/a.png)");
  });

  it("derives alt text from underscores as well", () => {
    const result = applyReplacements("![orig](x.png)", [image({name: "some_long-name.png", source: "![orig](x.png)"})], true);
    expect(result).toContain("![some long name]");
  });

  it("uses empty alt text when the setting is off", () => {
    const result = applyReplacements("![orig](a.png)", [image({source: "![orig](a.png)", url: "https://cdn/a.png"})], false);
    expect(result).toBe("![](https://cdn/a.png)");
  });

  it("leaves text without matches untouched", () => {
    const text = "no images here";
    expect(applyReplacements(text, [image()], true)).toBe(text);
  });

  it("does not interpret $-patterns in filename alt text or URLs", () => {
    const result = applyReplacements(
      "![orig](price_$&_100.png)",
      [image({
        name: "price_$&_$$_100.png",
        source: "![orig](price_$&_100.png)",
        url: "https://cdn.example.com/a$$b$&c.png",
      })],
      true,
    );
    expect(result).toBe("![price $& $$ 100](https://cdn.example.com/a$$b$&c.png)");
  });

  it("escapes brackets in filename-derived alt text", () => {
    const result = applyReplacements(
      "![orig](img[1].png)",
      [image({ name: "img[1].png", source: "![orig](img[1].png)", url: "https://cdn.example.com/img%5B1%5D.png" })],
      true,
    );
    expect(result).toBe("![img\\[1\\]](https://cdn.example.com/img%5B1%5D.png)");
  });

  it("does not replace image tags inside fenced code blocks or inline code spans", () => {
    const text = [
      "Real: ![](a.png)",
      "Inline: `![](a.png)`",
      "```markdown",
      "![](a.png)",
      "```",
    ].join("\n");
    const result = applyReplacements(
      text,
      [image({ name: "a.png", source: "![](a.png)", url: "https://cdn.example.com/a.png" })],
      true,
    );
    expect(result).toBe([
      "Real: ![a](https://cdn.example.com/a.png)",
      "Inline: `![](a.png)`",
      "```markdown",
      "![](a.png)",
      "```",
    ].join("\n"));
  });
});

describe("ImageTagProcessor edge cases", () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  it("replaces all syntax variants referencing the same local image while uploading only once", async () => {
    const markdown = "![[pic.png]] and ![[pic.png|300]] and ![alt1](pic.png) and ![alt2](pic.png)";
    const { processor, uploadedNames } = setup(markdown, { "pic.png": "_tmp/pic.png" });

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toEqual(["pic.png"]);
    expect(writeText).toHaveBeenCalledWith(
      "![pic](https://cdn.example.com/pic.png) and ![pic](https://cdn.example.com/pic.png) and ![pic](https://cdn.example.com/pic.png) and ![pic](https://cdn.example.com/pic.png)",
    );
  });

  it("continues processing remaining images when one markdown link contains malformed percent encoding", async () => {
    const markdown = "![](100%.png)\n![](valid.png)";
    const { processor, uploadedNames } = setup(markdown, {
      "100%.png": "100%.png",
      "valid.png": "valid.png",
    });

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toContain("valid.png");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("https://cdn.example.com/valid.png"));
  });

  it("does not mutate a different note if the active editor switches mid-upload", async () => {
    const app = new App() as any;
    const origSetValue = vi.fn();
    const otherSetValue = vi.fn();
    const origView = { file: { path: "notes/orig.md" }, editor: { getValue: () => "![](pic.png)", setValue: origSetValue } };
    const otherView = { file: { path: "notes/other.md" }, editor: { getValue: () => "![](pic.png)", setValue: otherSetValue } };
    let currentView = origView;

    app.workspace.getActiveFile = () => currentView.file;
    app.workspace.getActiveViewOfType = () => currentView;
    app.metadataCache.getFirstLinkpathDest = () => ({ path: "pic.png", name: "pic.png" });
    app.vault.getAbstractFileByPath = (p: string) => ({ path: p });

    const uploader: ImageUploader = {
      upload: async () => {
        // User switches to another note while upload is in flight
        currentView = otherView;
        return "https://cdn.example.com/pic.png";
      },
    };

    const processor = new ImageTagProcessor(
      app,
      makeSettings({ replaceOriginalDoc: true }),
      uploader,
      false,
    );

    await processor.process(ACTION_PUBLISH);

    expect(otherSetValue).not.toHaveBeenCalled();
    expect(origSetValue).toHaveBeenCalledWith("![pic](https://cdn.example.com/pic.png)");
  });

  it("bounds concurrent uploads so large notes do not flood the provider", async () => {
    const count = 12;
    const markdown = Array.from({ length: count }, (_, i) => `![](img-${i}.png)`).join("\n");
    const resolvedLinks: Record<string, string> = {};
    for (let i = 0; i < count; i++) resolvedLinks[`img-${i}.png`] = `img-${i}.png`;

    const app = new App() as any;
    app.workspace.getActiveFile = () => ({ path: "note.md", name: "note.md" });
    app.workspace.getActiveViewOfType = () => ({
      editor: { getValue: () => markdown, setValue: vi.fn() },
    });
    app.metadataCache.getFirstLinkpathDest = (link: string) =>
      resolvedLinks[link] ? { path: resolvedLinks[link], name: link } : null;
    app.vault.getAbstractFileByPath = (p: string) => ({ path: p });

    let active = 0;
    let peak = 0;
    const uploader: ImageUploader = {
      upload: async (image: File) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise(r => setTimeout(r, 15));
        active--;
        return `https://cdn.example.com/${image.name}`;
      },
    };

    const processor = new ImageTagProcessor(app, makeSettings(), uploader, false);
    await processor.process(ACTION_PUBLISH);

    expect(peak).toBeLessThanOrEqual(5);
    expect(peak).toBeGreaterThan(1);
  });

  it("reports failure to progress modal when readBinary throws so modal finishes cleanly", async () => {
    const app = new App() as any;
    app.workspace.getActiveFile = () => ({ path: "note.md", name: "note.md" });
    app.workspace.getActiveViewOfType = () => ({
      editor: { getValue: () => "![](ok.png)\n![](unreadable.png)", setValue: vi.fn() },
    });
    app.metadataCache.getFirstLinkpathDest = (link: string) => ({ path: link, name: link });
    app.vault.getAbstractFileByPath = (p: string) => ({ path: p });
    app.vault.adapter.readBinary = async (p: string) => {
      if (p === "unreadable.png") throw new Error("EACCES");
      return new ArrayBuffer(4);
    };

    const uploader: ImageUploader = {
      upload: async (image: File) => `https://cdn.example.com/${image.name}`,
    };

    const processor = new ImageTagProcessor(app, makeSettings(), uploader, true);
    let modalEl: Element | null = null;
    try {
      await processor.process(ACTION_PUBLISH);
      modalEl = document.body.querySelector(".upload-progress-modal");
      expect(modalEl?.textContent).toContain("2/2 (100%)");
      expect(modalEl?.textContent).toContain("Completed with errors");
    } finally {
      modalEl?.remove();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("downloads and re-uploads external web images, skipping hosted ones and deduplicating variants", async () => {
    const dlSpy = vi.spyOn(WebImageDownloader, "download").mockResolvedValue({
      buffer: new Uint8Array([1, 2, 3]).buffer,
      filename: "ext.png",
      contentType: "image/png",
    });

    const app = new App() as any;
    const setValue = vi.fn();
    const markdown = [
      "![a](https://external.example.com/ext.png)",
      "![b](https://external.example.com/ext.png)",
      "![hosted](https://bucket.cos.ap-guangzhou.myqcloud.com/already.png)",
      "![doc](notes/manual.pdf)",
    ].join("\n");

    app.workspace.getActiveFile = () => ({ path: "note.md", name: "note.md" });
    app.workspace.getActiveViewOfType = () => ({
      editor: { getValue: () => markdown, setValue },
    });

    const uploadedFiles: File[] = [];
    const uploader: ImageUploader = {
      upload: async (file: File) => {
        uploadedFiles.push(file);
        return "https://bucket.cos.ap-guangzhou.myqcloud.com/ext.png";
      },
    };

    const processor = new ImageTagProcessor(
      app,
      makeSettings({ uploadWebImages: true, replaceOriginalDoc: false }),
      uploader,
      false,
    );
    await processor.process(ACTION_PUBLISH);

    expect(dlSpy).toHaveBeenCalledTimes(1);
    expect(uploadedFiles).toHaveLength(1);
    expect(uploadedFiles[0].type).toBe("image/png");
    expect(setValue).toHaveBeenCalledTimes(1);
    const updatedDoc = setValue.mock.calls[0][0] as string;
    expect(updatedDoc.split("https://bucket.cos.ap-guangzhou.myqcloud.com/ext.png").length - 1).toBe(2);
    expect(updatedDoc).toContain("https://bucket.cos.ap-guangzhou.myqcloud.com/already.png");
    expect(updatedDoc).toContain("![doc](notes/manual.pdf)");
  });

  it("updates status bar when progress modal is disabled and handles missing/failing uploads", async () => {
    const app = new App() as any;
    const statusBar = document.createElement("div");
    app.workspace.getActiveFile = () => ({ path: "note.md", name: "note.md" });
    app.workspace.getActiveViewOfType = () => ({
      editor: {
        getValue: () => "---\r\ntitle: demo\r\n---\r\n![](ok.png)\n![](missing.png)\n![](err.png)",
        setValue: vi.fn(),
      },
    });
    app.metadataCache.getFirstLinkpathDest = (link: string) => ({ path: link, name: link });
    app.vault.getAbstractFileByPath = (p: string) => (p === "missing.png" ? null : { path: p });

    const uploader: ImageUploader = {
      upload: async (file: File) => {
        if (file.name === "err.png") throw new Error("500 server error");
        return `https://cdn.example.com/${file.name}`;
      },
    };

    const processor = new ImageTagProcessor(
      app,
      makeSettings({ ignoreProperties: true }),
      uploader,
      false,
      statusBar,
    );

    await processor.process(ACTION_PUBLISH);

    expect(statusBar.textContent).toContain("Uploaded 1/3 images (2 failed)");
    expect(writeText).toHaveBeenCalledWith(
      "![ok](https://cdn.example.com/ok.png)\n![](missing.png)\n![](err.png)",
    );
  });

  it("throws on invalid action", async () => {
    const { processor } = setup("no images", {});
    await expect(processor.process("UNKNOWN_ACTION")).rejects.toThrow(/invalid action/i);
  });

  it("does not wipe the clipboard when there is no active Markdown editor", async () => {
    const app = new App() as any;
    app.workspace.getActiveViewOfType = () => null;
    app.workspace.getActiveFile = () => null;
    const uploader: ImageUploader = { upload: vi.fn() };
    const processor = new ImageTagProcessor(app, makeSettings(), uploader, false);

    await processor.process(ACTION_PUBLISH);

    expect(writeText).not.toHaveBeenCalled();
    expect(uploader.upload).not.toHaveBeenCalled();
  });

  it("strips #fragment from local markdown image paths and skips code blocks, inline code, and frontmatter", async () => {
    const markdown = [
      "---",
      "cover: ![](frontmatter.png)",
      "---",
      "Real: ![](pic.png#center)",
      "Inline: `![](inline.png)`",
      "```md",
      "![](fenced.png)",
      "```",
    ].join("\n");
    const { processor, uploadedNames } = setup(markdown, {
      "pic.png": "attachments/pic.png",
      "frontmatter.png": "frontmatter.png",
      "inline.png": "inline.png",
      "fenced.png": "fenced.png",
    });

    await processor.process(ACTION_PUBLISH);

    expect(uploadedNames).toEqual(["pic.png"]);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("![pic](https://cdn.example.com/pic.png)"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("`![](inline.png)`"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("![](fenced.png)"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("![](frontmatter.png)"));
  });
});

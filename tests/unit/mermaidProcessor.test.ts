import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import MermaidProcessor, { VALID_THEMES } from "../../src/uploader/mermaidProcessor";
import type ImageUploader from "../../src/uploader/imageUploader";

const mockUploader: ImageUploader = {
  upload: async () => "https://example.com/test.png",
};

describe("MermaidProcessor constructor scale clamping", () => {
  it("clamps 0 to 1", () => {
    const processor = new MermaidProcessor(mockUploader, 0, "default");
    expect((processor as unknown as { scale: number }).scale).toBe(1);
  });

  it("clamps 5 to 4", () => {
    const processor = new MermaidProcessor(mockUploader, 5, "default");
    expect((processor as unknown as { scale: number }).scale).toBe(4);
  });

  it("rounds 2.7 to 3", () => {
    const processor = new MermaidProcessor(mockUploader, 2.7, "default");
    expect((processor as unknown as { scale: number }).scale).toBe(3);
  });

  it("clamps -1 to 1", () => {
    const processor = new MermaidProcessor(mockUploader, -1, "default");
    expect((processor as unknown as { scale: number }).scale).toBe(1);
  });

  it("keeps 3 as 3", () => {
    const processor = new MermaidProcessor(mockUploader, 3, "default");
    expect((processor as unknown as { scale: number }).scale).toBe(3);
  });
});

describe("MermaidProcessor constructor theme validation", () => {
  it("accepts dark", () => {
    const processor = new MermaidProcessor(mockUploader, 2, "dark");
    expect((processor as unknown as { theme: string }).theme).toBe("dark");
  });

  it("falls back invalid theme to default", () => {
    const processor = new MermaidProcessor(mockUploader, 2, "invalid");
    expect((processor as unknown as { theme: string }).theme).toBe("default");
  });

  it("falls back empty theme to default", () => {
    const processor = new MermaidProcessor(mockUploader, 2, "");
    expect((processor as unknown as { theme: string }).theme).toBe("default");
  });

  it("accepts forest", () => {
    const processor = new MermaidProcessor(mockUploader, 2, "forest");
    expect((processor as unknown as { theme: string }).theme).toBe("forest");
  });
});

describe("VALID_THEMES", () => {
  it("contains expected theme list", () => {
    expect(VALID_THEMES).toEqual(["default", "dark", "forest", "neutral", "base"]);
  });
});

describe("MermaidProcessor svgToPng canvas scaling and theme background", () => {
  const OrigImage = globalThis.Image;

  afterEach(() => {
    globalThis.Image = OrigImage;
    vi.restoreAllMocks();
  });

  function stubImageAndCanvas(naturalWidth: number, naturalHeight: number) {
    const scaleSpy = vi.fn();
    const fillRectSpy = vi.fn();
    const drawImageSpy = vi.fn();
    const ctx = {
      fillStyle: "",
      fillRect: fillRectSpy,
      scale: scaleSpy,
      drawImage: drawImageSpy,
    };

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreateElement(tag);
      if (tag === "canvas") {
        (el as any).getContext = () => ctx;
        (el as any).toBlob = (cb: (b: Blob) => void) => cb(new Blob(["png"], { type: "image/png" }));
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      naturalWidth = naturalWidth;
      naturalHeight = naturalHeight;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = FakeImage as unknown as typeof Image;

    return { ctx, scaleSpy, fillRectSpy, drawImageSpy };
  }

  it("downscales drawing transform proportionally when canvas exceeds MAX_CANVAS_DIMENSION", async () => {
    const { scaleSpy, drawImageSpy } = stubImageAndCanvas(10000, 5000);
    const processor = new MermaidProcessor(mockUploader, 4, "default");

    await (processor as any).svgToPng('<svg width="10000" height="5000"></svg>');

    // 10000 * 4 = 40000 > 16384 -> downscale = 16384 / 40000 = 0.4096
    // Effective draw scale must NOT remain un-downscaled (4), otherwise diagram is cropped.
    const usedScale = scaleSpy.mock.calls.length > 0 ? scaleSpy.mock.calls[0][0] : null;
    const drewWithExplicitDims = drawImageSpy.mock.calls[0]?.length === 5;
    if (drewWithExplicitDims) {
      expect(drawImageSpy.mock.calls[0][3]).toBeLessThanOrEqual(16384);
      expect(drawImageSpy.mock.calls[0][4]).toBeLessThanOrEqual(16384);
    } else {
      expect(usedScale).not.toBeNull();
      expect(usedScale).toBeCloseTo(16384 / 10000, 3);
    }
  });

  it("uses a dark canvas background when mermaidTheme is dark", async () => {
    const { ctx } = stubImageAndCanvas(400, 200);
    const processor = new MermaidProcessor(mockUploader, 2, "dark");

    await (processor as any).svgToPng('<svg width="400" height="200"></svg>');

    expect(ctx.fillStyle.toLowerCase()).not.toBe("#ffffff");
  });

  it("rejects when canvas 2D context is unavailable or toBlob returns null", async () => {
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreateElement(tag);
      if (tag === "canvas") {
        (el as any).getContext = () => null;
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      naturalWidth = 100;
      naturalHeight = 100;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) { queueMicrotask(() => this.onload?.()); }
    }
    globalThis.Image = FakeImage as unknown as typeof Image;

    const processor = new MermaidProcessor(mockUploader, 2, "default");
    await expect((processor as any).svgToPng('<svg width="100" height="100"></svg>'))
      .rejects.toThrow(/2D canvas context/);
  });

  it("sanitizes foreignObject (single-line, multi-line <br>, empty), <switch>, :root CSS, and missing dimensions", () => {
    const processor = new MermaidProcessor(mockUploader, 2, "default");
    const rawSvg = [
      '<svg viewBox="0 0 640 480" style="max-width: 100%">',
      "<style>:root { --a: red; } .node { fill: #fff; }</style>",
      "<switch>",
      '<foreignObject x="10" y="20" width="100" height="40"><div><span>Line 1<br/>Line 2</span></div></foreignObject>',
      '<foreignObject x="10" y="80" width="100" height="40"><span>Single</span></foreignObject>',
      '<foreignObject x="10" y="140" width="100" height="40"><span>   </span></foreignObject>',
      "</switch>",
      "</svg>",
    ].join("");

    const sanitized = (processor as any).sanitizeSvg(rawSvg) as string;
    expect(sanitized).not.toContain("foreignObject");
    expect(sanitized).not.toContain("<switch");
    expect(sanitized).not.toContain(":root");
    expect(sanitized).toContain(".node { fill: #fff; }");
    expect(sanitized).toContain('width="640"');
    expect(sanitized).toContain('height="480"');
    expect(sanitized).toContain("Line 1");
    expect(sanitized).toContain("Line 2");
    expect(sanitized).toContain("Single");
    expect(sanitized).not.toContain("max-width");

    // Fallback dimensions when neither width/height nor viewBox exist
    const fallbackSvg = (processor as any).sanitizeSvg("<svg><rect/></svg>") as string;
    expect(fallbackSvg).toContain('width="1200"');
    expect(fallbackSvg).toContain('height="800"');
  });

  it("processes mermaid blocks, tracks generated URLs, and replaces failed blocks with comments", async () => {
    stubImageAndCanvas(300, 200);
    const render = vi.fn()
      .mockResolvedValueOnce({ svg: '<svg width="300" height="200"><rect/></svg>' })
      .mockRejectedValueOnce(new Error("syntax error"));
    const initialize = vi.fn();
    vi.spyOn(obsidian, "loadMermaid").mockResolvedValue({ initialize, render } as any);

    const upload = vi.fn().mockResolvedValue("https://cdn.example.com/m$$1.png");
    const processor = new MermaidProcessor({ upload }, 2, "forest");

    const input = [
      "before",
      "```mermaid",
      "flowchart LR",
      "  A-->B",
      "```",
      "```mermaid",
      "invalid syntax",
      "```",
      "after",
    ].join("\n");

    const result = await processor.process(input);

    expect(initialize).toHaveBeenCalledWith({ startOnLoad: false, theme: "forest" });
    expect(render).toHaveBeenCalledTimes(2);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(result.generatedUrls.has("https://cdn.example.com/m$$1.png")).toBe(true);
    expect(result.value).toContain("![mermaid](https://cdn.example.com/m$$1.png)");
    expect(result.value).toContain("<!-- mermaid render failed: block 2 -->");
    expect(result.value).not.toContain("```mermaid");
  });

  it("returns original content unchanged when loadMermaid fails or no blocks exist", async () => {
    const processor = new MermaidProcessor(mockUploader, 2, "default");
    expect(await processor.process("plain markdown")).toEqual({
      value: "plain markdown",
      generatedUrls: new Set(),
    });

    vi.spyOn(obsidian, "loadMermaid").mockRejectedValue(new Error("mermaid unavailable"));
    const withBlock = "```mermaid\ngraph TD\nA-->B\n```";
    const res = await processor.process(withBlock);
    expect(res.value).toBe(withBlock);
    expect(res.generatedUrls.size).toBe(0);
  });

  it("preserves spaces between inline elements in extractTextLines and uses light fallback text in dark theme", () => {
    const darkProcessor = new MermaidProcessor(mockUploader, 2, "dark");
    const rawSvg = [
      '<svg viewBox=" 0 0 400 300 ">',
      '<foreignObject x="10" y="20" width="120" height="40"><div><span>Hello </span><b>world</b></div></foreignObject>',
      "</svg>",
    ].join("");

    const sanitized = (darkProcessor as any).sanitizeSvg(rawSvg) as string;
    expect(sanitized).toContain("Hello world");
    expect(sanitized).toContain('width="400"');
    expect(sanitized).toContain('height="300"');
    expect(sanitized).not.toContain('fill="#333"');
    expect(sanitized).not.toContain('fill="rgb(0, 0, 0)"');
  });

  it("clamps downscaled canvas dimensions to at least 1 pixel on extreme aspect ratios", async () => {
    const origCreateElement = document.createElement.bind(document);
    let capturedHeight = -1;
    const ctx = { fillStyle: "", fillRect: vi.fn(), scale: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreateElement(tag);
      if (tag === "canvas") {
        (el as any).getContext = () => ctx;
        (el as any).toBlob = (cb: (b: Blob) => void) => {
          capturedHeight = (el as HTMLCanvasElement).height;
          cb(new Blob(["png"], { type: "image/png" }));
        };
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      naturalWidth = 100000;
      naturalHeight = 1;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) { queueMicrotask(() => this.onload?.()); }
    }
    const OrigImg = globalThis.Image;
    globalThis.Image = FakeImage as unknown as typeof Image;
    try {
      const processor = new MermaidProcessor(mockUploader, 2, "default");
      await (processor as any).svgToPng('<svg width="100000" height="1"></svg>');
      expect(capturedHeight).toBeGreaterThanOrEqual(1);
    } finally {
      globalThis.Image = OrigImg;
    }
  });
});

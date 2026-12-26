import { afterEach, describe, expect, it, vi } from "vitest";
import { UploaderUtils } from "../../src/uploader/uploaderUtils";

describe("UploaderUtils.generateName", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("replaces year month day variables", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-17T08:00:00.000Z"));

    const result = UploaderUtils.generateName("/{year}/{mon}/{day}/{filename}", "image.png");

    expect(result).toBe("/2024/01/17/image.png");
  });

  it("replaces random variable deterministically", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);

    const result = UploaderUtils.generateName("{random}", "ignored.png");

    expect(result).toBe("A".repeat(20));
  });

  it("replaces filename variable", () => {
    const result = UploaderUtils.generateName("uploads/{filename}", "photo.jpg");

    expect(result).toBe("uploads/photo.jpg");
  });

  it("replaces all variables together", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-17T08:00:00.000Z"));
    vi.spyOn(Math, "random").mockReturnValue(0);

    const result = UploaderUtils.generateName("{year}/{mon}/{day}/{random}/{filename}", "image.webp");

    expect(result).toBe(`2024/01/17/${"A".repeat(20)}/image.webp`);
  });

  it("appends {filename} to a folder-only template so uploads don't overwrite each other", () => {
    expect(UploaderUtils.generateName("images", "a.png")).toBe("images/a.png");
    expect(UploaderUtils.generateName("images/", "a.png")).toBe("images/a.png");
  });

  it("appends {filename} to a partial template missing only the filename", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-17T08:00:00.000Z"));

    expect(UploaderUtils.generateName("images/{year}/{mon}", "a.png")).toBe("images/2024/01/a.png");
  });

  it("returns image name when template is undefined", () => {
    const result = UploaderUtils.generateName(undefined as unknown as string, "keep.png");

    expect(result).toBe("keep.png");
  });

  it("returns image name when template is whitespace", () => {
    const result = UploaderUtils.generateName("   ", "keep.png");

    expect(result).toBe("keep.png");
  });

  it("replaces repeated template variables", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-17T08:00:00.000Z"));

    const result = UploaderUtils.generateName("{year}/{year}-{mon}/{filename}", "pic.png");

    expect(result).toBe("2024/2024-01/pic.png");
  });

  it("does not interpret $-patterns in filenames", () => {
    expect(UploaderUtils.generateName("/{filename}", "price_$&_$$_test.png")).toBe("/price_$&_$$_test.png");
    expect(UploaderUtils.generateName("uploads/{filename}", "a$`b$'c.png")).toBe("uploads/a$`b$'c.png");
  });
});

describe("UploaderUtils.customizeDomainName", () => {
  it("replaces domain for normal URL", () => {
    const result = UploaderUtils.customizeDomainName(
      "https://old.example.com/path/file.png",
      "cdn.example.com",
    );

    expect(result).toBe("https://cdn.example.com/path/file.png");
  });

  it("strips https prefix from custom domain before replacing", () => {
    const result = UploaderUtils.customizeDomainName(
      "https://old.example.com/path/file.png",
      "https://cdn.example.com",
    );

    expect(result).toBe("https://cdn.example.com/path/file.png");
  });

  it("returns original URL for empty custom domain", () => {
    const result = UploaderUtils.customizeDomainName("https://old.example.com/path/file.png", "");

    expect(result).toBe("https://old.example.com/path/file.png");
  });

  it("returns original URL for whitespace custom domain", () => {
    const result = UploaderUtils.customizeDomainName("https://old.example.com/path/file.png", "   ");

    expect(result).toBe("https://old.example.com/path/file.png");
  });

  it("wraps key-like URL with https and custom domain", () => {
    const result = UploaderUtils.customizeDomainName("path/to/file.png", "cdn.example.com");

    expect(result).toBe("https://cdn.example.com/path/to/file.png");
  });

  it("encodes key-like URL path segments when wrapping with custom domain", () => {
    const result = UploaderUtils.customizeDomainName(
      "2026-07-04/Pasted image 20260704164521.png",
      "cdn.example.com",
    );

    expect(result).toBe("https://cdn.example.com/2026-07-04/Pasted%20image%2020260704164521.png");
  });

  it("does not double encode already encoded key-like URL path segments", () => {
    const result = UploaderUtils.customizeDomainName(
      "2026-07-04/Pasted%20image%2020260704164521.png",
      "cdn.example.com",
    );

    expect(result).toBe("https://cdn.example.com/2026-07-04/Pasted%20image%2020260704164521.png");
  });

  it("strips trailing slash and http prefix from custom domain", () => {
    expect(
      UploaderUtils.customizeDomainName("https://old.example.com/path/file.png", "cdn.example.com/"),
    ).toBe("https://cdn.example.com/path/file.png");

    expect(
      UploaderUtils.customizeDomainName("path/file.png", "http://cdn.example.com/"),
    ).toBe("https://cdn.example.com/path/file.png");

    expect(
      UploaderUtils.customizeDomainName("https://old.example.com/path/file.png", "  https://cdn.example.com/  "),
    ).toBe("https://cdn.example.com/path/file.png");
  });
});

describe("UploaderUtils.trimCredential", () => {
  it("strips trailing newline (the #58 footgun)", () => {
    expect(UploaderUtils.trimCredential("secret-key\n")).toBe("secret-key");
  });

  it("strips leading and trailing whitespace", () => {
    expect(UploaderUtils.trimCredential("  AKIA1234  ")).toBe("AKIA1234");
  });

  it("strips internal-edge tabs and CRLF", () => {
    expect(UploaderUtils.trimCredential("\tdeadbeef\r\n")).toBe("deadbeef");
  });

  it("returns empty string for undefined input", () => {
    expect(UploaderUtils.trimCredential(undefined)).toBe("");
  });

  it("returns empty string for null input", () => {
    expect(UploaderUtils.trimCredential(null)).toBe("");
  });

  it("returns empty string for empty input", () => {
    expect(UploaderUtils.trimCredential("")).toBe("");
  });

  it("preserves internal whitespace (does not collapse)", () => {
    // unlikely for AWS keys but spec the behavior
    expect(UploaderUtils.trimCredential("  a b  ")).toBe("a b");
  });
});

describe("UploaderUtils.normalizeEndpoint", () => {
  it("strips a single trailing slash", () => {
    expect(UploaderUtils.normalizeEndpoint("https://account.r2.cloudflarestorage.com/"))
      .toBe("https://account.r2.cloudflarestorage.com");
  });

  it("strips multiple trailing slashes", () => {
    expect(UploaderUtils.normalizeEndpoint("https://account.r2.cloudflarestorage.com///"))
      .toBe("https://account.r2.cloudflarestorage.com");
  });

  it("leaves endpoint without trailing slash unchanged", () => {
    expect(UploaderUtils.normalizeEndpoint("https://account.r2.cloudflarestorage.com"))
      .toBe("https://account.r2.cloudflarestorage.com");
  });

  it("trims whitespace and trailing slash together", () => {
    expect(UploaderUtils.normalizeEndpoint("  https://s3.example.com/  "))
      .toBe("https://s3.example.com");
  });

  it("returns empty string for undefined", () => {
    expect(UploaderUtils.normalizeEndpoint(undefined)).toBe("");
  });

  it("returns empty string for null", () => {
    expect(UploaderUtils.normalizeEndpoint(null)).toBe("");
  });
});

describe("UploaderUtils.parseJsonResponse", () => {
  it("parses JSON from response.text without invoking a throwing json getter", () => {
    const resp = {
      text: '{"url":"https://cdn.example/a.png"}',
      get json() {
        throw new Error("should not be called when text is present");
      },
    };
    expect(UploaderUtils.parseJsonResponse<{ url: string }>(resp)).toEqual({
      url: "https://cdn.example/a.png",
    });
  });

  it("returns undefined on non-JSON response.text without throwing", () => {
    const resp = {
      text: "<html>502 Bad Gateway</html>",
      get json() {
        throw new SyntaxError("Unexpected token <");
      },
    };
    expect(UploaderUtils.parseJsonResponse(resp)).toBeUndefined();
  });

  it("falls back to response.json when response.text is empty and catches getter throws", () => {
    expect(UploaderUtils.parseJsonResponse({ text: "", json: { ok: true } })).toEqual({ ok: true });
    expect(UploaderUtils.parseJsonResponse({
      text: "",
      get json() {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    })).toBeUndefined();
  });
});

describe("UploaderUtils.getHeader", () => {
  it("matches header names case-insensitively", () => {
    expect(UploaderUtils.getHeader({ "Content-type": "application/json" }, "content-type")).toBe("application/json");
    expect(UploaderUtils.getHeader({ "RETRY-AFTER": "30" }, "retry-after")).toBe("30");
    expect(UploaderUtils.getHeader(undefined, "content-type")).toBeUndefined();
  });
});

describe("UploaderUtils.truncateText", () => {
  it("leaves short strings intact and truncates long strings", () => {
    expect(UploaderUtils.truncateText("hello", 10)).toBe("hello");
    expect(UploaderUtils.truncateText(undefined, 10)).toBe("");
    const long = "a".repeat(600);
    const truncated = UploaderUtils.truncateText(long, 500);
    expect(truncated.length).toBeLessThan(600);
    expect(truncated).toContain("truncated");
  });
});

describe("UploaderUtils.encodeRfc3986Path", () => {
  it("preserves slashes and encodes parentheses and RFC 3986 sub-delims per segment", () => {
    expect(UploaderUtils.encodeRfc3986Path("images/my pic(1)!*' .png")).toBe("images/my%20pic%281%29%21%2A%27%20.png");
    expect(UploaderUtils.encodeRfc3986Path("a%20b/c#d.png")).toBe("a%2520b/c%23d.png");
  });
});

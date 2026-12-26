import { describe, expect, it } from "vitest";
import manifest from "../../manifest.json";
import pkg from "../../package.json";
import versions from "../../versions.json";

describe("version metadata consistency", () => {
    it("keeps package.json version in sync with manifest.json", () => {
        expect(pkg.version).toBe(manifest.version);
    });

    it("maps the current manifest version to minAppVersion in versions.json", () => {
        expect((versions as Record<string, string>)[manifest.version]).toBe(manifest.minAppVersion);
    });
});

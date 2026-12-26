import {afterEach, describe, expect, it, vi} from "vitest";
import * as obsidian from "obsidian";
import GitHubUploader from "../../src/uploader/github/gitHubUploader";

function createUploader(path = ""): GitHubUploader {
    return new GitHubUploader({
        repositoryName: "owner/repo",
        branchName: "main",
        token: "token",
        path,
    });
}

describe("GitHubUploader", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("serializes concurrent uploads to the same branch", async () => {
        let finishFirstPut: () => void;
        const firstPutGate = new Promise<void>(resolve => {
            finishFirstPut = resolve;
        });

        let putCount = 0;
        let getCount = 0;
        vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") {
                getCount++;
                return {status: 404, json: {message: "Not Found"}, text: ""};
            }
            putCount++;
            if (putCount === 1) {
                await firstPutGate;
            }
            return {status: 201, json: {content: {}}, text: ""};
        }) as any);

        const uploader = createUploader();
        const first = uploader.upload(new File(["first"], "first.png"), "/first.png");
        const second = uploader.upload(new File(["second"], "second.png"), "/second.png");

        await vi.waitFor(() => {
            expect(putCount).toBe(1);
        });
        expect(getCount).toBe(1);

        finishFirstPut!();
        await expect(Promise.all([first, second])).resolves.toEqual([
            "https://raw.githubusercontent.com/owner/repo/main/first.png",
            "https://raw.githubusercontent.com/owner/repo/main/second.png",
        ]);
        expect(putCount).toBe(2);
    });

    it("continues the queue after an upload fails", async () => {
        let putCount = 0;
        vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") {
                return {status: 404, json: {message: "Not Found"}, text: ""};
            }
            putCount++;
            if (putCount === 1) {
                return {status: 409, json: {message: "Conflict"}, text: "Conflict"};
            }
            return {status: 201, json: {}, text: ""};
        }) as any);

        const uploader = createUploader();
        const first = uploader.upload(new File(["first"], "first.png"), "/first.png");
        const second = uploader.upload(new File(["second"], "second.png"), "/second.png");

        await expect(first).rejects.toThrow(/409.*Conflict/);
        await expect(second).resolves.toBe(
            "https://raw.githubusercontent.com/owner/repo/main/second.png",
        );
        expect(putCount).toBe(2);
    });

    it("uses the configured path template for the remote file path", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const uploader = createUploader("images/{year}/{filename}");
        const url = await uploader.upload(new File(["data"], "pic v1.png"), "/pic v1.png");

        const putCall = requestSpy.mock.calls.find(c => c[0].method === "PUT")![0];
        expect(putCall.url).toMatch(/^https:\/\/api\.github\.com\/repos\/owner\/repo\/contents\/images\/\d{4}\/pic%20v1\.png$/);
        expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/owner\/repo\/main\/images\/\d{4}\/pic%20v1\.png$/);
        expect(url).not.toContain("pic v1.png");
    });

    it("encodes special characters in both the API path and returned raw URL", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const uploader = createUploader();
        const url = await uploader.upload(new File(["data"], "图片 名.png"), "/图片 名.png");

        const putCall = requestSpy.mock.calls.find(c => c[0].method === "PUT")![0];
        expect(putCall.url).toBe(
            "https://api.github.com/repos/owner/repo/contents/%E5%9B%BE%E7%89%87%20%E5%90%8D.png",
        );
        expect(url).toBe(
            "https://raw.githubusercontent.com/owner/repo/main/%E5%9B%BE%E7%89%87%20%E5%90%8D.png",
        );
    });

    it("appends {filename} to a plain-folder path so uploads don't overwrite each other", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const folderUploader = createUploader("images");
        const nestedUploader = createUploader("images/{year}/{mon}");

        await folderUploader.upload(new File(["data"], "pic.png"), "/pic.png");
        await nestedUploader.upload(new File(["data"], "pic.png"), "/pic.png");

        const putUrls = requestSpy.mock.calls.filter(c => c[0].method === "PUT").map(c => c[0].url);
        expect(putUrls[0]).toMatch(/\/contents\/images\/pic\.png$/);
        expect(putUrls[1]).toMatch(/\/contents\/images\/\d{4}\/\d{2}\/pic\.png$/);
    });

    it("passes the existing file sha when updating", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") {
                return {status: 200, json: {sha: "abc123"}, text: ""};
            }
            return {status: 200, json: {}, text: ""};
        }) as any);

        const uploader = createUploader();
        await uploader.upload(new File(["data"], "first.png"), "/first.png");

        const putCall = requestSpy.mock.calls.find(c => c[0].method === "PUT")![0];
        const body = JSON.parse(putCall.body);
        expect(body.sha).toBe("abc123");
        expect(body.branch).toBe("main");
        expect(body.content).toBe(Buffer.from("data").toString("base64"));
    });

    it("trims whitespace from repositoryName, branchName, and token", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const uploader = new GitHubUploader({
            repositoryName: " owner/repo ",
            branchName: " main\n",
            token: " token\n",
            path: "",
        });

        const url = await uploader.upload(new File(["data"], "first.png"), "/first.png");

        const putCall = requestSpy.mock.calls.find(c => c[0].method === "PUT")![0];
        expect(putCall.url).toBe("https://api.github.com/repos/owner/repo/contents/first.png");
        expect(putCall.headers.Authorization).toBe("Bearer token");
        expect(JSON.parse(putCall.body).branch).toBe("main");
        expect(url).toBe("https://raw.githubusercontent.com/owner/repo/main/first.png");
    });

    it("surfaces HTTP status and HTML body when non-2xx PUT response.json throws SyntaxError", async () => {
        vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {
                status: 502,
                text: "<html>Bad Gateway</html>",
                get json() {
                    throw new SyntaxError("Unexpected token < in JSON at position 0");
                },
            };
        }) as any);

        const uploader = createUploader();
        await expect(uploader.upload(new File(["data"], "a.png"), "/a.png"))
            .rejects.toThrow(/502.*Bad Gateway/);
    });

    it("encodes branch segments and parentheses in API and raw URLs", async () => {
        const requestSpy = vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const uploader = new GitHubUploader({
            repositoryName: "owner/repo",
            branchName: "feature/my branch#1",
            token: "token",
            path: "{filename}",
        });

        const url = await uploader.upload(new File(["data"], "img(1).png"), "/img(1).png");
        const putCall = requestSpy.mock.calls.find(c => c[0].method === "PUT")![0];
        expect(putCall.url).toBe("https://api.github.com/repos/owner/repo/contents/img%281%29.png");
        expect(url).toBe("https://raw.githubusercontent.com/owner/repo/feature/my%20branch%231/img%281%29.png");
    });

    it("normalizes leading/trailing slashes in repositoryName and rejects malformed repo or empty token", async () => {
        vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, json: {}, text: ""};
            return {status: 201, json: {}, text: ""};
        }) as any);

        const valid = new GitHubUploader({
            repositoryName: " /owner/repo/ ",
            branchName: "main",
            token: "token",
            path: "",
        });
        await expect(valid.upload(new File(["data"], "a.png"), "/a.png"))
            .resolves.toBe("https://raw.githubusercontent.com/owner/repo/main/a.png");

        for (const badRepo of ["only-owner", "a/b/c", "https://github.com/a/b", ""]) {
            const bad = new GitHubUploader({
                repositoryName: badRepo,
                branchName: "main",
                token: "token",
                path: "",
            });
            await expect(bad.upload(new File(["data"], "a.png"), "/a.png"))
                .rejects.toThrow(/repository/i);
        }

        const noToken = new GitHubUploader({
            repositoryName: "owner/repo",
            branchName: "main",
            token: "   ",
            path: "",
        });
        await expect(noToken.upload(new File(["data"], "a.png"), "/a.png"))
            .rejects.toThrow(/token/i);
    });

    it("fails fast on non-404 GET lookup errors and surfaces Retry-After on rate limits", async () => {
        for (const status of [401, 403, 429, 500]) {
            const requestSpy = vi.spyOn(obsidian, "requestUrl").mockResolvedValueOnce({
                status,
                headers: status === 429 ? {"Retry-After": "42"} : {},
                text: `error-${status}`,
            } as any);

            const uploader = createUploader();
            const err = await uploader.upload(new File(["data"], "a.png"), "/a.png").catch((e: unknown) => e);
            expect(err).toBeInstanceOf(Error);
            expect((err as Error).message).toContain(String(status));
            if (status === 429) {
                expect((err as Error).message).toContain("42");
            }
            expect(requestSpy).toHaveBeenCalledTimes(1);
            vi.restoreAllMocks();
        }

        vi.spyOn(obsidian, "requestUrl").mockImplementation((async (req: any) => {
            if (req.method === "GET") return {status: 404, text: ""};
            return {
                status: 429,
                headers: {"retry-after": "17"},
                text: '{"message":"rate limited"}',
            };
        }) as any);
        const uploader = createUploader();
        await expect(uploader.upload(new File(["data"], "a.png"), "/a.png"))
            .rejects.toThrow(/429.*17/);
    });
});

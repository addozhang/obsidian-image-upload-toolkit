import {requestUrl} from "obsidian";
import ImageUploader from "../imageUploader";
import {UploaderUtils} from "../uploaderUtils";

const GITHUB_API_BASE = "https://api.github.com";

interface GitHubContentResponse {
    sha?: string;
    message?: string;
}

export default class GitHubUploader implements ImageUploader {
    private readonly token: string;
    private readonly owner: string;
    private readonly repo: string;
    private readonly branch: string;
    private readonly path: string;
    private uploadQueue: Promise<void> = Promise.resolve();

    constructor(setting: GitHubSetting) {
        this.token = UploaderUtils.trimCredential(setting.token);
        const repoSpec = UploaderUtils.trimCredential(setting.repositoryName).replace(/^\/+|\/+$/g, "");
        const parts = repoSpec.split("/");
        if (parts.length === 2) {
            this.owner = parts[0].trim();
            this.repo = parts[1].trim();
        } else {
            this.owner = "";
            this.repo = "";
        }
        this.branch = UploaderUtils.trimCredential(setting.branchName) || "main";
        this.path = setting.path;
    }

    upload(image: File, fullPath: string): Promise<string> {
        const result: Promise<string> = this.uploadQueue.then(
            async (): Promise<string> => await this.uploadFile(image, fullPath),
        );
        this.uploadQueue = result.then(
            (): void => undefined,
            (): void => undefined,
        );
        return result;
    }

    private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
        const headers: Record<string, string> = {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            ...extra,
        };
        if (this.token) {
            headers.Authorization = `Bearer ${this.token}`;
        }
        return headers;
    }

    private async uploadFile(image: File, fullPath: string): Promise<string> {
        try {
            if (!this.owner || !this.repo || this.owner.includes(":")) {
                throw new Error("Invalid GitHub repository name. Expected format: owner/repo.");
            }
            if (!this.token) {
                throw new Error("GitHub access token is required.");
            }

            const arrayBuffer = await image.arrayBuffer();
            const base64Content = Buffer.from(arrayBuffer).toString("base64");

            const filePath = UploaderUtils.generateName(this.path, image.name).replace(/^\/+/, "");
            const encodedPath = UploaderUtils.encodeRfc3986Path(filePath);
            const encodedOwner = encodeURIComponent(this.owner);
            const encodedRepo = encodeURIComponent(this.repo);
            const encodedBranch = UploaderUtils.encodeRfc3986Path(this.branch);
            const contentsUrl =
                `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/contents/${encodedPath}`;

            // Get the SHA of the file if it exists (needed for updating)
            let fileSha: string | undefined;
            const existing = await requestUrl({
                url: `${contentsUrl}?ref=${encodeURIComponent(this.branch)}`,
                method: "GET",
                headers: this.buildHeaders(),
                throw: false,
            });
            if (existing.status === 200) {
                const data = UploaderUtils.parseJsonResponse<GitHubContentResponse | GitHubContentResponse[]>(existing);
                if (data && !Array.isArray(data) && typeof data.sha === "string") {
                    fileSha = data.sha;
                }
            } else if (existing.status !== 404) {
                const errData = UploaderUtils.parseJsonResponse<GitHubContentResponse>(existing);
                const retryAfter = UploaderUtils.getHeader(existing.headers, "retry-after");
                const retryHint = retryAfter ? ` (Retry-After: ${retryAfter}s)` : "";
                const message = errData?.message || UploaderUtils.truncateText(existing.text) || "no response body";
                throw new Error(`GitHub lookup failed (${existing.status})${retryHint}: ${message}`);
            }

            const payload: Record<string, string> = {
                message: `Upload image: ${image.name}`,
                content: base64Content,
                branch: this.branch,
            };
            if (fileSha) {
                payload.sha = fileSha;
            }

            const response = await requestUrl({
                url: contentsUrl,
                method: "PUT",
                headers: this.buildHeaders({"Content-Type": "application/json"}),
                body: JSON.stringify(payload),
                throw: false,
            });

            if (response.status < 200 || response.status >= 300) {
                const errData = UploaderUtils.parseJsonResponse<GitHubContentResponse>(response);
                const retryAfter = UploaderUtils.getHeader(response.headers, "retry-after");
                const retryHint = retryAfter && (response.status === 403 || response.status === 429)
                    ? ` (Retry-After: ${retryAfter}s)`
                    : "";
                const message = errData?.message || UploaderUtils.truncateText(response.text) || "no response body";
                throw new Error(`GitHub upload failed (${response.status})${retryHint}: ${message}`);
            }

            // Return the URL to the uploaded image
            // Format: https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{path}
            return `https://raw.githubusercontent.com/${encodedOwner}/${encodedRepo}/${encodedBranch}/${encodedPath}`;
        } catch (error) {
            console.error("Error uploading to GitHub:", error);
            throw error;
        }
    }
}

export interface GitHubSetting {
    repositoryName: string; // Format: owner/repo
    branchName: string;
    token: string;
    path: string;
}

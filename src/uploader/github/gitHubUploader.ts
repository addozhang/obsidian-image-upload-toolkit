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
        const repoSpec = UploaderUtils.trimCredential(setting.repositoryName);
        const [owner = "", repo = ""] = repoSpec.split("/");
        this.owner = owner.trim();
        this.repo = repo.trim();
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
            const arrayBuffer = await image.arrayBuffer();
            const base64Content = Buffer.from(arrayBuffer).toString("base64");

            const filePath = UploaderUtils.generateName(this.path, image.name).replace(/^\/+/, "");
            const encodedPath = UploaderUtils.encodePathKey(filePath);
            const contentsUrl =
                `${GITHUB_API_BASE}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`;

            // Get the SHA of the file if it exists (needed for updating)
            let fileSha: string | undefined;
            try {
                const existing = await requestUrl({
                    url: `${contentsUrl}?ref=${encodeURIComponent(this.branch)}`,
                    method: "GET",
                    headers: this.buildHeaders(),
                    throw: false,
                });
                if (existing.status === 200) {
                    const data = existing.json as GitHubContentResponse | GitHubContentResponse[] | undefined;
                    if (data && !Array.isArray(data) && typeof data.sha === "string") {
                        fileSha = data.sha;
                    }
                }
            } catch {
                // File lookup failure should not prevent attempting a create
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
                const errData = response.json as GitHubContentResponse | undefined;
                const message = errData?.message || response.text || "no response body";
                throw new Error(`GitHub upload failed (${response.status}): ${message}`);
            }

            // Return the URL to the uploaded image
            // Format: https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{path}
            return `https://raw.githubusercontent.com/${this.owner}/${this.repo}/${this.branch}/${encodedPath}`;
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

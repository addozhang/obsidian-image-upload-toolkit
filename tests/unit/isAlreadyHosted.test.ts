import { describe, expect, it } from "vitest";
import { isAlreadyHosted } from "../../src/uploader/imageTagProcessor";
import type { PublishSettings } from "../../src/publish";
import ImageStore from "../../src/imageStore";

const makeSettings = (overrides: any) =>
  ({
    imageStore: ImageStore.IMGUR.id,
    gyazoSetting: { desc: "", accessToken: "", accessPolicy: "anyone" },
    githubSetting: { repositoryName: "" },
    ossSetting: { customDomainName: "" },
    awsS3Setting: { customDomainName: "" },
    cosSetting: { customDomainName: "" },
    kodoSetting: { customDomainName: "" },
    r2Setting: { customDomainName: "" },
    ...overrides,
  }) as any as PublishSettings;

describe("isAlreadyHosted", () => {
  it("imgur provider", () => {
    const settings = makeSettings({ imageStore: "imgur" });

    expect(isAlreadyHosted("https://i.imgur.com/abc123.png", settings)).toBe(true);
    expect(isAlreadyHosted("https://example.com/img.png", settings)).toBe(false);
  });

  it("gyazo provider supports alias and canonical ids", () => {
    const aliasSettings = makeSettings({ imageStore: "gyazo" });
    const canonicalSettings = makeSettings({ imageStore: ImageStore.GYAZO.id });

    expect(isAlreadyHosted("https://i.gyazo.com/abc123.png", aliasSettings)).toBe(true);
    expect(isAlreadyHosted("https://gyazo.com/abc123", canonicalSettings)).toBe(true);
    expect(isAlreadyHosted("https://thumb.gyazo.com/thumb/200/abc123.png", canonicalSettings)).toBe(true);
  });

  it("github provider with repository name", () => {
    const settings = makeSettings({
      imageStore: "github",
      githubSetting: { repositoryName: "user/my-images" },
    });

    expect(isAlreadyHosted("https://github.com/user/my-images/blob/main/img.png", settings)).toBe(true);
    // the raw host the uploader actually returns — no "github.com" substring
    expect(isAlreadyHosted("https://raw.githubusercontent.com/user/my-images/main/img.png", settings)).toBe(true);
    expect(isAlreadyHosted("https://raw.githubusercontent.com/other/repo/main/img.png", settings)).toBe(false);
  });

  it("github provider without repository name", () => {
    const settings = makeSettings({
      imageStore: "github",
      githubSetting: { repositoryName: "" },
    });

    expect(isAlreadyHosted("https://githubusercontent.com/img.png", settings)).toBe(true);
  });

  it("oss provider default and custom domain", () => {
    const defaultSettings = makeSettings({ imageStore: "oss" });
    const customSettings = makeSettings({ imageStore: "oss", ossSetting: { customDomainName: "cdn.oss.local" } });

    expect(isAlreadyHosted("https://bucket.oss-cn-hangzhou.aliyuncs.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.oss.local/img.png", customSettings)).toBe(true);
  });

  it("s3 provider default and custom domain and s3 hostname", () => {
    const defaultSettings = makeSettings({ imageStore: "s3" });
    const customSettings = makeSettings({ imageStore: "s3", awsS3Setting: { customDomainName: "cdn.s3.local" } });

    expect(isAlreadyHosted("https://bucket.s3.us-east-1.amazonaws.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://s3.amazonaws.com/bucket/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.s3.local/img.png", customSettings)).toBe(true);
    // the uploader only ever returns amazonaws hosts or the configured
    // custom domain — unrelated ".s3." hosts are not ours
    expect(isAlreadyHosted("https://images.s3.local/img.png", defaultSettings)).toBe(false);
    expect(isAlreadyHosted("https://s3rver.example.com/img.png", defaultSettings)).toBe(false);
    // custom domain matches exactly, not by substring
    expect(isAlreadyHosted("https://evil-cdn.s3.local/img.png", customSettings)).toBe(false);
  });

  it("cos provider default and custom domain", () => {
    const defaultSettings = makeSettings({ imageStore: "cos" });
    const customSettings = makeSettings({ imageStore: "cos", cosSetting: { customDomainName: "cdn.cos.local" } });

    expect(isAlreadyHosted("https://bucket-123.cos.ap-guangzhou.myqcloud.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.cos.local/img.png", customSettings)).toBe(true);
  });

  it("qiniu provider default domains and custom domain", () => {
    const defaultSettings = makeSettings({ imageStore: "qiniu" });
    const customSettings = makeSettings({ imageStore: "qiniu", kodoSetting: { customDomainName: "cdn.qiniu.local" } });

    expect(isAlreadyHosted("https://abc.qiniudn.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://abc.clouddn.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.qiniu.local/img.png", customSettings)).toBe(true);
  });

  it("imagekit provider", () => {
    const settings = makeSettings({ imageStore: "imagekit" });

    expect(isAlreadyHosted("https://ik.imagekit.io/account/img.png", settings)).toBe(true);
  });

  it("r2 provider defaults and custom domain", () => {
    const defaultSettings = makeSettings({ imageStore: "r2" });
    const customSettings = makeSettings({ imageStore: "r2", r2Setting: { customDomainName: "cdn.r2.local" } });

    expect(isAlreadyHosted("https://bucket.r2.dev/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://bucket.r2.cloudflarestorage.com/img.png", defaultSettings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.r2.local/img.png", customSettings)).toBe(true);
  });

  it("b2 provider detects backblazeb2 hosts and custom domains", () => {
    const settings = makeSettings({ imageStore: "b2" });
    const custom = makeSettings({ imageStore: "b2", b2Setting: { accessKeyId: "", secretAccessKey: "", region: "", bucketName: "", path: "", customDomainName: "cdn.b2.local" } });

    expect(isAlreadyHosted("https://f004.backblazeb2.com/file/bucket/img.png", settings)).toBe(true);
    expect(isAlreadyHosted("https://cdn.b2.local/img.png", custom)).toBe(true);
    expect(isAlreadyHosted("https://example.com/img.png", settings)).toBe(false);
  });

  it("unknown provider returns false", () => {
    const settings = makeSettings({ imageStore: "unknown-store" });

    expect(isAlreadyHosted("https://example.com/img.png", settings)).toBe(false);
  });

  it("invalid URL returns false", () => {
    const settings = makeSettings({ imageStore: "imgur" });

    expect(isAlreadyHosted("not a valid url", settings)).toBe(false);
  });

  it("rejects spoofed lookalike domains for all providers", () => {
    expect(isAlreadyHosted("https://evil-imgur.com/a.png", makeSettings({ imageStore: "imgur" }))).toBe(false);
    expect(isAlreadyHosted("https://imgur.com.attacker.com/a.png", makeSettings({ imageStore: "imgur" }))).toBe(false);
    expect(isAlreadyHosted("https://evil-gyazo.com/a.png", makeSettings({ imageStore: "gyazo" }))).toBe(false);
    expect(isAlreadyHosted("https://aliyuncs.com.evil.com/a.png", makeSettings({ imageStore: "oss" }))).toBe(false);
    expect(isAlreadyHosted("https://myqcloud.com.evil.com/a.png", makeSettings({ imageStore: "cos" }))).toBe(false);
    expect(isAlreadyHosted("https://qiniudn.com.evil.com/a.png", makeSettings({ imageStore: "qiniu" }))).toBe(false);
    expect(isAlreadyHosted("https://evil-imagekit.io/a.png", makeSettings({ imageStore: "imagekit" }))).toBe(false);
    expect(isAlreadyHosted("https://r2.dev.evil.com/a.png", makeSettings({ imageStore: "r2" }))).toBe(false);
    expect(isAlreadyHosted("https://backblazeb2.com.evil.com/a.png", makeSettings({ imageStore: "b2" }))).toBe(false);
    expect(isAlreadyHosted("https://evil-github.com/user/my-images/a.png", makeSettings({
      imageStore: "github",
      githubSetting: { repositoryName: "user/my-images" },
    }))).toBe(false);
    // Query string spoofing must not fool GitHub repo matching
    expect(isAlreadyHosted("https://raw.githubusercontent.com/attacker/repo/main/a.png?ref=user/my-images", makeSettings({
      imageStore: "github",
      githubSetting: { repositoryName: "user/my-images" },
    }))).toBe(false);
  });

  it("matches customDomainName even when configured with scheme or trailing slash, and rejects lookalikes", () => {
    const ossCustom = makeSettings({ imageStore: "oss", ossSetting: { customDomainName: "https://cdn.oss.local/" } });
    expect(isAlreadyHosted("https://cdn.oss.local/a.png", ossCustom)).toBe(true);
    expect(isAlreadyHosted("https://evil-cdn.oss.local/a.png", ossCustom)).toBe(false);

    const s3Custom = makeSettings({ imageStore: "s3", awsS3Setting: { customDomainName: "https://cdn.s3.local/" } });
    expect(isAlreadyHosted("https://cdn.s3.local/a.png", s3Custom)).toBe(true);

    const r2Custom = makeSettings({ imageStore: "r2", r2Setting: { customDomainName: "https://pub-123.r2.dev/" } });
    expect(isAlreadyHosted("https://pub-123.r2.dev/a.png", r2Custom)).toBe(true);
    expect(isAlreadyHosted("https://evil-pub-123.r2.dev/a.png", r2Custom)).toBe(false);

    const b2Custom = makeSettings({ imageStore: "b2", b2Setting: { accessKeyId: "", secretAccessKey: "", region: "", bucketName: "", path: "", customDomainName: "https://cdn.b2.local/" } });
    expect(isAlreadyHosted("https://cdn.b2.local/a.png", b2Custom)).toBe(true);
    expect(isAlreadyHosted("https://evil-cdn.b2.local/a.png", b2Custom)).toBe(false);

    const cosCustom = makeSettings({ imageStore: "cos", cosSetting: { customDomainName: "https://cdn.cos.local/" } });
    expect(isAlreadyHosted("https://cdn.cos.local/a.png", cosCustom)).toBe(true);
    expect(isAlreadyHosted("https://evil-cdn.cos.local/a.png", cosCustom)).toBe(false);

    const kodoCustom = makeSettings({ imageStore: "qiniu", kodoSetting: { customDomainName: "https://cdn.qiniu.local/" } });
    expect(isAlreadyHosted("https://cdn.qiniu.local/a.png", kodoCustom)).toBe(true);
    expect(isAlreadyHosted("https://evil-cdn.qiniu.local/a.png", kodoCustom)).toBe(false);
  });

  it("falls back to default hosts when customDomainName is whitespace-only", () => {
    expect(isAlreadyHosted("https://bucket.s3.us-east-1.amazonaws.com/a.png", makeSettings({
      imageStore: "s3",
      awsS3Setting: { customDomainName: "   " },
    }))).toBe(true);
    expect(isAlreadyHosted("https://bucket.r2.dev/a.png", makeSettings({
      imageStore: "r2",
      r2Setting: { customDomainName: "   " },
    }))).toBe(true);
    expect(isAlreadyHosted("https://f004.backblazeb2.com/file/b/a.png", makeSettings({
      imageStore: "b2",
      b2Setting: { accessKeyId: "", secretAccessKey: "", region: "", bucketName: "", path: "", customDomainName: "   " },
    }))).toBe(true);
    expect(isAlreadyHosted("https://bucket.oss-cn-hangzhou.aliyuncs.com/a.png", makeSettings({
      imageStore: "oss",
      ossSetting: { customDomainName: "   " },
    }))).toBe(true);
    expect(isAlreadyHosted("https://bucket-123.cos.ap-guangzhou.myqcloud.com/a.png", makeSettings({
      imageStore: "cos",
      cosSetting: { customDomainName: "   " },
    }))).toBe(true);
    expect(isAlreadyHosted("https://abc.qiniudn.com/a.png", makeSettings({
      imageStore: "qiniu",
      kodoSetting: { customDomainName: "   " },
    }))).toBe(true);
  });
});

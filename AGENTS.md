# Obsidian Image Upload Toolkit

An Obsidian plugin for uploading local images to multiple cloud storage providers (Imgur, Gyazo, GitHub, AWS S3, Aliyun OSS, TencentCloud COS, Qiniu Kodo, ImageKit, Cloudflare R2, Backblaze B2). Also supports automatic mermaid diagram conversion to images during publish.

## Project Overview

This is a TypeScript-based Obsidian plugin that processes markdown documents, detects local images, uploads them to configured cloud storage, and replaces image references with remote URLs. The plugin supports multiple storage backends with a unified uploader interface. It also converts mermaid code blocks to PNG images during publish.

## Tech Stack

- **Language**: TypeScript 4.x
- **Target**: ES2021, CommonJS modules
- **Framework**: Obsidian Plugin API (minAppVersion 0.12.16)
- **Build Tool**: esbuild via custom `esbuild.config.mjs` (externals: `obsidian`, `electron`)
- **Test Runner**: Vitest 4.x
- **Platform**: Desktop only (Windows/macOS/Linux)

## Project Structure

```
src/
├── publish.ts                      # Main plugin entry point
├── imageStore.ts                   # ImageStore ids + legacy alias normalization (see providers/registry.ts)
├── providers/                      # Provider descriptor registry (single registration point)
│   ├── types.ts                    # ProviderDescriptor interface
│   └── registry.ts                 # PROVIDERS list + lookups + load-time completeness check
├── styles.css                      # Plugin styles
├── ui/
│   ├── publishSettingTab.ts        # Settings UI
│   └── uploadProgressModal.ts      # Progress display modal
└── uploader/
    ├── imageUploader.ts            # Base uploader interface
    ├── imageCompressor.ts          # Client-side Canvas compression + magic-byte/animation sniffing
    ├── compressingImageUploader.ts # ImageUploader decorator applying ImageCompressor
    ├── imageUploaderBuilder.ts     # Thin registry-backed factory (wraps with CompressingImageUploader when enabled)
    ├── imageTagProcessor.ts        # Markdown image parser & processor
    ├── mermaidProcessor.ts         # Mermaid-to-PNG conversion (v1.3.0)
    ├── webImageDownloader.ts       # Web image download utility (v1.2.0)
    ├── uploaderUtils.ts            # Shared utilities
    ├── apiError.ts                 # Error handling
    ├── imgur/                      # Imgur implementation (each dir: uploader + provider.ts descriptor)
    ├── gyazo/                      # Gyazo implementation (v1.6.0)
    ├── github/                     # GitHub implementation
    ├── s3/                         # AWS S3 implementation
    ├── r2/                         # Cloudflare R2 implementation
    ├── oss/                        # Aliyun OSS implementation
    ├── cos/                        # TencentCloud COS implementation
    ├── qiniu/                      # Qiniu Kodo implementation
    ├── imagekit/                   # ImageKit implementation
    └── b2/                         # Backblaze B2 implementation
```

## Build & Commands

### Development
```bash
npm install              # Install dependencies
npm run dev             # Watch mode with hot reload
npm run build           # Production build
```

### Plugin Testing
1. Build the plugin: `npm run build`
2. Copy `main.js`, `manifest.json`, and `styles.css` to your vault's `.obsidian/plugins/image-upload-toolkit/` directory
3. Reload Obsidian and enable the plugin

## Key Concepts

### Storage Provider Architecture

Each storage provider implements the [`ImageUploader`](src/uploader/imageUploader.ts) interface:
```typescript
interface ImageUploader {
    upload(image: File, fullPath: string): Promise<string>;
}
```

Each provider also ships a descriptor (`src/uploader/<provider>/provider.ts`) bundling its `ImageStore` entry, uploader construction, hosted-URL detection (`isHosted`) and settings-UI section (`drawSettings`). Descriptors are registered in the single list at [`src/providers/registry.ts`](src/providers/registry.ts), which validates at load time that every `ImageStore` entry has exactly one descriptor; [`buildUploader()`](src/uploader/imageUploaderBuilder.ts) and `isAlreadyHosted()` are thin lookups over it.

### Image Processing Flow

1. **Detection**: [`ImageTagProcessor`](src/uploader/imageTagProcessor.ts) parses markdown for local and web images
2. **Mermaid Conversion** (v1.3.0): [`MermaidProcessor`](src/uploader/mermaidProcessor.ts) renders mermaid code blocks to PNG images and uploads them, replacing code blocks with image references in the clipboard output
3. **Web Image Handling** (v1.2.0): [`WebImageDownloader`](src/uploader/webImageDownloader.ts) downloads external images if `uploadWebImages` is enabled
4. **Optional Compression**: When `compressImages` is `true`, [`buildUploader()`](src/uploader/imageUploaderBuilder.ts) wraps the provider uploader in [`CompressingImageUploader`](src/uploader/compressingImageUploader.ts), which delegates local, web, and Mermaid images to [`ImageCompressor`](src/uploader/imageCompressor.ts) (serialized decode/canvas/encode mutex with concurrency `1`, magic-byte sniffing, skip rules for GIF/SVG/Excalidraw/APNG/animated WebP, Mermaid quality floor `>= 0.90` WebP / `>= 0.92` JPEG, strict MIME + no-bloat validation, clean extension rewrite)
5. **Upload**: Images are uploaded via the configured provider's `upload()` method
6. **Replace**: Local/web paths are replaced with remote URLs
7. **Output**: Updated markdown is copied to clipboard

#### Mermaid Diagram Conversion (v1.3.0)
- Converts mermaid code blocks (``` ```mermaid ``` ```) to PNG images during publish
- Uses Obsidian's built-in `loadMermaid()` API (no bundled mermaid dependency)
- Configurable scale factor (1-4x, default 2) for image quality
- Configurable theme (default/dark/forest/neutral/base)
- Mermaid source blocks are preserved in the original document — only the clipboard output gets image replacements
- Generated images are tracked via a `Set<string>` to prevent double-upload when "Upload web images" is enabled

#### Web Image Upload Feature (v1.2.0)
- Automatically downloads web images (http/https URLs) when enabled
- Skips images already hosted on configured storage (via `isAlreadyHosted()`)
- Prevents link rot from external sources
- Configurable via `uploadWebImages` setting (default: disabled)

### Path Variables

Support dynamic path generation using these variables:
- `{year}` - Current year (4 digits)
- `{mon}` - Current month (2 digits)
- `{day}` - Current day (2 digits)
- `{filename}` - Original filename
- `{random}` - Random string

Example: `/{year}/{mon}/{day}/{filename}` → `/2024/01/17/image.jpg`

## Code Style & Conventions

### TypeScript Guidelines
- TypeScript strict mode is **not** currently enabled in [`tsconfig.json`](tsconfig.json); the lint suite covers most type-safety gaps via `typescript-eslint`. New code should still be written as if strict were on
- Prefer interfaces over type aliases for public APIs
- Use async/await over raw promises
- Handle errors gracefully with try-catch blocks

### Naming Conventions
- Classes: PascalCase (e.g., `ImageUploader`, `PublishSettingTab`)
- Interfaces: PascalCase with descriptive names (e.g., `PublishSettings`)
- Files: camelCase (e.g., `imageUploader.ts`, `publishSettingTab.ts`)
- Constants: UPPER_SNAKE_CASE (e.g., `IMGUR_PLUGIN_CLIENT_ID`)

### File Organization
- One class per file
- Group related functionality in subdirectories (e.g., `uploader/imgur/`)
- Keep UI components in `ui/` directory
- Shared utilities in root or dedicated `utils/` directory

## Adding a New Storage Provider

To add a new storage provider:

1. **Create provider directory**: `src/uploader/your-provider/`

2. **Implement uploader class**:
   ```typescript
   // src/uploader/your-provider/yourProviderUploader.ts
   import ImageUploader from "../imageUploader";

   export interface YourProviderSetting {
       apiKey: string;
       bucket: string;
       // ... other settings
   }

   export default class YourProviderUploader implements ImageUploader {
       constructor(private settings: YourProviderSetting) {}

       async upload(image: File, fullPath: string): Promise<string> {
           // Implementation
           return remoteUrl;
       }
   }
   ```

3. **Add the provider descriptor** (`src/uploader/your-provider/provider.ts`):
   ```typescript
   import {Setting} from "obsidian";
   import type ObsidianPublish from "../../publish";
   import ImageStore from "../../imageStore";
   import type {ProviderDescriptor} from "../../providers/types";
   import YourProviderUploader from "./yourProviderUploader";

   function drawSettings(parentEl: HTMLElement, plugin: ObsidianPublish): void {
       new Setting(parentEl)
           .setName("API key")
           .addText(text => text
               .setPlaceholder("Enter API key")
               .setValue(plugin.settings.yourProviderSetting.apiKey)
               .onChange(value => plugin.settings.yourProviderSetting.apiKey = value));
   }

   export const YOUR_PROVIDER_DESCRIPTOR: ProviderDescriptor = {
       store: ImageStore.YOUR_PROVIDER,
       build: settings => new YourProviderUploader(settings.yourProviderSetting),
       isHosted: url => new URL(url).hostname.endsWith("your-provider.example.com"),
       drawSettings,
   };
   ```

4. **Register the ImageStore entry** ([`src/imageStore.ts`](src/imageStore.ts)) — add the `static readonly YOUR_PROVIDER = new ImageStore("YOUR_PROVIDER", "Your Provider")` constant (and any legacy aliases). The registry validation fails fast if a descriptor is missing.

5. **Update settings interface** ([`src/publish.ts`](src/publish.ts)):
   ```typescript
   export interface PublishSettings {
       // ... existing settings
       yourProviderSetting: YourProviderSetting;
   }
   ```
   and add its defaults to `DEFAULT_SETTINGS` (the deep merge keeps older data.json files compatible).

6. **Register the descriptor** ([`src/providers/registry.ts`](src/providers/registry.ts)) — append `YOUR_PROVIDER_DESCRIPTOR` to `PROVIDERS`. That is the only registration list; builder and settings-UI dispatch are registry lookups.

## Testing

### Automated Tests

Unit tests are located in `tests/unit/` and run via [Vitest](https://vitest.dev/):

```bash
npm test                # Run all tests
npm run test:watch      # Watch mode
npm run test:coverage   # Coverage report
```

Current test files:
- `compressingImageUploader.test.ts` — Decorator delegation and trailing `fullPath` filename rewriting
- `cosUploader.test.ts` — TencentCloud COS uploader
- `errorUtils.test.ts` — Error formatting helper
- `gitHubUploader.test.ts` — GitHub uploader (upload queue serialization, path template, URL encoding, error handling)
- `gyazoUploader.test.ts` — Gyazo uploader (upload success, error handling, field omission)
- `imageCompressor.test.ts` — Magic-byte/animation sniffing, Excalidraw check, filename rewrite, option sanitization, resize math, codec adapter, mutex, fallbacks, and Mermaid quality floor
- `imagekitUploader.test.ts` — ImageKit uploader
- `imageStore.test.ts` — Provider registry and `normalizeId()` alias resolution
- `imageTagProcessor.test.ts` — Image processing pipeline, dedupe, concurrency, editor locking, protected regions
- `imageTagRegex.test.ts` — Markdown/Wiki image tag and frontmatter regex matching
- `imageUploaderBuilder.test.ts` — Builder wrapping with `CompressingImageUploader`
- `imgurUploader.test.ts` — Imgur anonymous uploader and error parsing
- `isAlreadyHosted.test.ts` — Hosted-URL detection for all providers
- `kodoUploader.test.ts` — Qiniu Kodo uploader, token policy, and response parsing
- `mergeSettings.test.ts` — Settings deep-merge, prototype-pollution and wrong-type guards
- `mermaidProcessor.test.ts` — Mermaid-to-PNG conversion, sanitization, dark theme, and scaling
- `mermaidRegex.test.ts` — Mermaid code block regex matching
- `ossUploader.test.ts` — Aliyun OSS uploader
- `providerRegistry.test.ts` — Provider descriptor registry completeness checks
- `r2Uploader.test.ts` — Cloudflare R2 uploader
- `s3FamilyUploaders.test.ts` — AWS S3 / R2 / B2 shared SigV4 uploader behavior
- `sigv4.test.ts` — AWS SigV4 signing vector verification
- `uploadProgressModal.test.ts` — Progress modal
- `uploaderUtils.test.ts` — Path templates, domain customization, safe JSON/header helpers, RFC 3986 encoding
- `versions.test.ts` — `package.json`, `manifest.json`, and `versions.json` version sync
- `webImageDownloader.test.ts` — Web image download, SSRF/DNS/IPv6 protection, size cap, filename sanitization

### Integration Tests (real Obsidian, automated)

`tests/integration/` runs against a **real, isolated Obsidian instance** via [`obsidian-integration-testing`](https://www.npmjs.com/package/obsidian-integration-testing) (Vitest + CDP). The harness launches its own Obsidian with a temporary user-data-dir and temporary vault — your running Obsidian and vaults are never touched. Requires Node 22+ and the Obsidian desktop app.

```bash
npm run test:integration                                            # no credentials: plugin-load smoke test only
IUT_E2E_GITHUB_TOKEN=$(gh auth token) npm run test:integration      # full suite (~8s + build)
```

| Env var | Purpose | Default |
|---------|---------|---------|
| `IUT_E2E_GITHUB_TOKEN` | GitHub PAT with `repo` scope for the target repo | unset (live tests skip) |
| `IUT_E2E_GITHUB_REPO` | public `owner/repo` receiving test uploads | `addozhang/image-repo` |

The global setup mirrors the production build into `dist/dev/` and seeds the temp vault's `data.json` (`imageStore: GITHUB`, path template, `replaceOriginalDoc: true` — so the publish-flow test asserts on the editor buffer instead of the clipboard, which is unreliable in off-screen windows). Live tests upload `iut-it-*` sentinels and prune them via the GitHub API in `afterAll`. Callbacks passed to `evalInObsidian` must be self-contained (no closures over test-file variables, no `require`); arguments and return values cross a JSON boundary.

### End-to-End Testing via Chrome DevTools Protocol

Unit tests can't catch Electron-specific runtime issues (e.g. Chromium rejecting an explicit `Host` header in `requestUrl`, which broke COS in the 1.6.2 release candidate). The repo ships a small suite of CDP-driven scripts under [`scripts/e2e/`](scripts/e2e/) that drive a **real Obsidian instance** to exercise the full publish flow against live cloud credentials.

See [`scripts/e2e/README.md`](scripts/e2e/README.md) for the full workflow. Quick summary:

1. Launch Obsidian with `--remote-debugging-port=9223` (e.g. `open -a Obsidian --args --remote-debugging-port=9223`).
2. Install the built plugin into a test vault that has live credentials for the providers you want to exercise. macOS TCC blocks `~/Documents` for non-Obsidian processes; place the test vault under `~/iCloud Drive/` or another accessible location.
3. Run a script via the helper:
   ```bash
   ./scripts/e2e/cdp.sh "$(cat scripts/e2e/cdp-e2e-all.js)"
   ```

The helper (`scripts/e2e/cdp.sh`) requires `websocat` and `python3` on `PATH`. The expression runs in the Obsidian renderer with full access to `app`, `app.plugins.plugins["image-upload-toolkit"]`, `app.vault`, `app.commands.executeCommandById(...)`, `navigator.clipboard`, and `activeDocument`.

Footguns worth knowing without opening the README:

- `require("obsidian")` and dynamic `import()` of the bundle don't work inside CDP — `obsidian` is an esbuild external and resolves to nothing at runtime in this context. Use the plugin instance.
- `editor.setValue()` does NOT persist to disk. When asserting on `replaceOriginalDoc`, read `leaf.view.editor.getValue()`, not `app.vault.read(file)`.
- Commands are `checkCallback`-based — use `app.commands.executeCommandById(...)`, not `.callback()`.
- The progress modal opens asynchronously; poll `activeDocument.querySelector(".modal.upload-progress-modal")` for a few hundred ms.

The scripts upload to **real buckets**. They prefix sentinel filenames (`iut-*`, `__iut-*`), snapshot/restore `plugin.settings`, and delete temp notes via `app.vault.delete(file)`.

### Manual Testing Checklist

1. Test each storage provider with sample images
2. Verify path variable substitution works correctly
3. Test with different image formats (PNG, JPG, GIF, SVG, WebP)
4. Verify progress modal and status bar indicators
5. Test with relative paths (`./`, `../`)
6. Check error handling for invalid credentials
7. Verify clipboard copy functionality
8. Test mermaid conversion with various diagram types (flowchart, sequence, class, etc.)
9. Verify mermaid scale factor produces correct image resolution (1x-4x)
10. Verify mermaid theme setting applies correctly (default/dark/forest/neutral/base)
11. Confirm mermaid source blocks are preserved when "Update original document" is enabled
12. Verify mermaid-generated images are not double-uploaded when "Upload web images" is enabled
13. Verify wiki-link image syntax (`![[image.png]]`) is uploaded and rewritten
14. Verify `ignoreProperties` strips YAML frontmatter from the clipboard output when enabled
15. Verify `imageAltText` populates alt text from the original filename when enabled
16. Verify client-side compression converts PNG/JPEG to WebP/JPEG/original, preserves alpha on WebP, flattens alpha to white on JPEG, respects `imageMaxWidth` (and `0` = no resize), and keeps Mermaid exports crisp (quality floor `>= 90` WebP / `>= 92` JPEG)
17. Verify compression skips GIF, SVG, `.excalidraw`, `.excalidraw.png`, `.excalidraw.svg`, APNG, and animated WebP, and falls back to the original file when output is not smaller

## Common Issues & Solutions

### Image Upload Failures
- **Check credentials**: Verify API keys/tokens are correct in settings
- **Check permissions**: Ensure storage bucket has proper read/write permissions
- **Check network**: Test with simple curl/postman requests first
- **Check file paths**: Use absolute paths for debugging

### Build Issues
- Clear `node_modules/` and reinstall: `rm -rf node_modules && npm install`
- Ensure TypeScript version matches: `npm ls typescript`
- Check Obsidian API version compatibility

### Adding Dependencies
```bash
npm install <package>           # Runtime dependency
npm install -D <package>        # Dev dependency
```

Update [`package.json`](package.json) dependencies and run `npm install`.

## Security Considerations

- **API Keys**: Never commit API keys or tokens to git
- **Credentials**: Stored in Obsidian's `data.json` (plain JSON — exclude `.obsidian/plugins/image-upload-toolkit/data.json` if syncing vault config with Git)
- **HTTPS**: Always use HTTPS endpoints for cloud providers
- **Minimal Permissions**: Request only necessary permissions for storage access

## Git Workflow

### Commit Messages
Follow conventional commit format:
- `feat:` New features
- `fix:` Bug fixes
- `docs:` Documentation changes
- `refactor:` Code refactoring
- `chore:` Maintenance tasks

### Branch Strategy
- `main` - Stable releases
- Feature branches: `feature/add-provider-x`
- Bug fixes: `fix/issue-123`

### Pull Request Guidelines
- Update README.md with new features
- Ensure code builds without errors
- Test with multiple storage providers
- Include clear description of changes

## Release Process

**IMPORTANT**: When creating a new release tag, you MUST update the version in both files to match the tag version:

1. **Update version in [`package.json`](package.json)**:
   ```json
   {
     "version": "1.2.0"
   }
   ```

2. **Update version in [`manifest.json`](manifest.json)**:
   ```json
   {
     "version": "1.2.0"
   }
   ```

3. **Commit the version changes**:
   ```bash
   git add package.json manifest.json
   git commit -m "chore: bump version to 1.2.0"
   ```

4. **Create git tag with descriptive message** (without `v` prefix):
   ```bash
   git tag -a 1.2.0 -m "Release 1.2.0 - Brief description of changes"
   git push origin 1.2.0
   ```

**Version Format**: Use semantic versioning without the `v` prefix (e.g., `1.2.0`, not `v1.2.0`). The version must be identical in both `package.json` and `manifest.json`.

**Tag Message Format**: Use the format "Release X.Y.Z - Brief description" (e.g., "Release 1.1.4 - Fix relative path resolution" or "add CloudFlare R2 support"). Keep it concise and describe the key changes.

## Dependencies

### Runtime
- `obsidian` (external, provided by the host; also exposes `requestUrl` and `loadMermaid`)

> **Note**: Zero runtime npm dependencies are bundled. All 10 storage providers (AWS S3, Cloudflare R2, Backblaze B2 via shared inline AWS SigV4; GitHub via REST API; plus Aliyun OSS, Tencent COS, Qiniu Kodo, ImageKit, Gyazo, and Imgur) use Obsidian's built-in `requestUrl` API, and Mermaid rendering uses `loadMermaid()`. Minified bundle size is ~56 KB (down from ~16 MB originally, and ~587 KB before dropping `@aws-sdk/client-s3` and `@octokit/rest`).

### Development
- `typescript` — TypeScript compiler
- `esbuild` — JavaScript bundler (config in `esbuild.config.mjs`)
- `vitest` — Test runner
- `eslint` + `typescript-eslint` + `eslint-plugin-obsidianmd` — Linting (Obsidian-specific rules)
- `@types/node` — Node.js type definitions
- `jsdom` — DOM environment for unit tests

## Plugin Configuration

Settings are stored in `.obsidian/plugins/image-upload-toolkit/data.json`:
```json
{
  "imageAltText": true,
  "replaceOriginalDoc": false,
  "ignoreProperties": true,
  "imageStore": "imgur",
  "showProgressModal": true,
  "uploadWebImages": false,
  "compressImages": false,
  "imageFormat": "webp",
  "imageQuality": 82,
  "imageMaxWidth": 1600,
  "convertMermaid": false,
  "mermaidScale": 2,
  "mermaidTheme": "default",
  "imgurAnonymousSetting": { "clientId": "..." },
  "gyazoSetting": {
    "accessToken": "...",
    "accessPolicy": "anyone",
    "desc": ""
  },
  "b2Setting": {
    "accessKeyId": "...",
    "secretAccessKey": "...",
    "region": "...",
    "bucketName": "...",
    "path": "",
    "customDomainName": ""
  },
  // ... other provider-specific settings
}
```

## Boundaries

### Do Not Modify
- [`manifest.json`](manifest.json) - Only update version and description during releases
- [`package.json`](package.json) - Only update version, dependencies, and scripts as needed
- Build configuration in [`package.json`](package.json) scripts
- TypeScript compiler options in [`tsconfig.json`](tsconfig.json)

### Version Sync Required
- When updating version for a release, BOTH [`package.json`](package.json) and [`manifest.json`](manifest.json) must have the same version number
- Version format: `X.Y.Z` (without `v` prefix)

### Careful With
- [`src/publish.ts`](src/publish.ts) - Core plugin logic, changes affect all providers
- [`src/uploader/imageTagProcessor.ts`](src/uploader/imageTagProcessor.ts) - Image parsing, affects all workflows
- [`src/imageStore.ts`](src/imageStore.ts) - Provider registry, maintain backward compatibility

### Safe to Modify
- Individual provider implementations in `src/uploader/*/`
- UI components in `src/ui/`
- Utility functions in `src/uploader/uploaderUtils.ts`
- Web image downloader in `src/uploader/webImageDownloader.ts`
- Mermaid processor in `src/uploader/mermaidProcessor.ts`

## Resources

- [Obsidian Plugin Developer Docs](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin)
- [Obsidian API Reference](https://github.com/obsidianmd/obsidian-api)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)

## Current Version

1.10.0 — Optional client-side image compression before upload (`ImageCompressor` + `CompressingImageUploader`): WebP/JPEG/original output, alpha preservation/flattening, resize capping, GIF/SVG/Excalidraw/APNG/animated-WebP skipping, Mermaid quality floor, no-bloat fallback, and concurrency-1 decode/encode mutex. Builds on 1.9.0's zero-dependency runtime (~65 KB bundle) with shared inline AWS SigV4 + `requestUrl` across all 10 providers.

# 📸 Obsidian Image Upload Toolkit

> Seamlessly upload and manage images for your Obsidian notes across multiple cloud platforms

## 📋 Table of Contents
- [🚀 Quick Start](#-quick-start)
- [✨ Features](#-features)
- [🛠️ Installation & Configuration](#️-installation--configuration)
- [📖 Usage Guide](#-usage-guide)
- [🔧 Storage Service Configuration](#-storage-service-configuration)
- [🔒 Privacy & Network Use](#-privacy--network-use)
- [🔍 Troubleshooting](#-troubleshooting)
- [📈 Best Practices](#-best-practices)
- [👥 Contributing](#-contributing)
- [📝 Changelog](#-changelog)
- [🙏 Acknowledgements](#-acknowledgements)

## 🚀 Quick Start

### 5-Minute Setup
1. **Install Plugin** - Search for "Image Upload Toolkit" in Obsidian Community Plugins
2. **Basic Configuration** - Select Imgur and register your own Client ID (required, see [Imgur setup](#-imgur-recommended-for-beginners))
3. **Start Using** - Run the "Publish Page" command in any note
4. **View Results** - Images are automatically uploaded and URLs are copied to clipboard

### System Requirements
- Obsidian version ≥ 0.12.16
- Desktop platforms only (Windows/macOS/Linux)
- ⚠️ Mobile not supported

## ✨ Features

### Core Functionality
- ✅ **Smart Image Detection** - Automatically recognizes Markdown and Wiki link formats
- ✅ **Multi-Format Support** - PNG, JPG, JPEG, GIF, SVG, WebP, Excalidraw
- ✅ **Batch Processing** - Upload multiple images simultaneously
- ✅ **Real-Time Progress** - Optional progress modal with detailed feedback
- ✅ **Flexible Paths** - Support for relative paths and dynamic path variables
- ✅ **Web Image Upload** - Download and re-upload web images to your storage (optional)
- ✅ **Client-Side Image Compression** - Resize and compress images locally (WebP, JPEG, or original format) before upload (optional)
- ✅ **Mermaid Conversion** - Automatically convert mermaid diagrams to images during publish (optional)

### Supported Storage Services (10 providers)
| Service | Rating | Best For |
|---------|---------|----------|
| Imgur | ⭐⭐⭐ | Personal blogs |
| GitHub | ⭐⭐⭐⭐ | Open source projects |
| Cloudflare R2 | ⭐⭐⭐⭐⭐ | Professional use |
| AWS S3 | ⭐⭐⭐⭐ | Enterprise |
| Aliyun OSS | ⭐⭐⭐⭐ | Chinese users |
| TencentCloud COS | ⭐⭐⭐⭐ | Chinese users |
| Qiniu Kodo | ⭐⭐⭐⭐ | Chinese users |
| ImageKit | ⭐⭐⭐⭐ | CDN optimization |
| Backblaze B2 | ⭐⭐⭐⭐ | Cost-effective storage |
| Gyazo | ⭐⭐⭐⭐ | Fast sharing workflows |

Perfect for publishing to static sites like [GitHub Pages](https://pages.github.com) or any platform requiring externally hosted images.

## 🛠️ Installation & Configuration

### Step 1: Install Plugin
1. Open Obsidian Settings → Community Plugins
2. Search for "Image Upload Toolkit"
3. Click Install and Enable

### Step 2: Basic Settings
- **Use image name as Alt Text**: ✅ Recommended (uses filename as alt text)
- **Update original document**: ❌ Suggested disabled (preserves original notes)
- **Ignore note properties**: ✅ Recommended (removes frontmatter when publishing)
- **Show progress modal**: ✅ Recommended (better user experience)
- **Upload web images**: ❌ Optional (downloads and re-uploads web images to prevent link rot)
- **Compress images before upload**: ❌ Optional (resizes and compresses local, web, and Mermaid images locally before uploading; original vault files are untouched)
- **Output format**: `webp` (options: `webp` recommended, `jpeg`, or `original`)
- **Compression quality**: `82` (slider `50–95`, step `1`; PNG under `original` remains lossless; Mermaid exports use a minimum floor of `90` for WebP and `92` for JPEG)
- **Maximum width**: `1600` (pixels, `0` disables resizing; aspect ratio is preserved)
- **Convert mermaid diagrams**: ❌ Optional (converts mermaid code blocks to images during publish)
- **Mermaid scale**: 2 (image resolution multiplier, 1-4x)
- **Mermaid theme**: default (options: default/dark/forest/neutral/base)

### Step 3: Choose Storage Service
Select your preferred storage service from the dropdown. See [Storage Service Configuration](#-storage-service-configuration) for detailed setup instructions.

## 📖 Usage Guide

### Basic Usage
1. Open any note with local images
2. Use Command Palette (Ctrl/Cmd + P)
3. Type "Publish Page" and select the command
4. All local images will be uploaded to your configured storage
5. Updated markdown with new URLs is copied to clipboard

![screenshot](https://github.com/user-attachments/assets/d20abcac-78a3-4275-b391-818ad781c219)

### Advanced Usage
- **Custom Paths**: Use variables like `{year}/{mon}/{day}/{filename}` in path settings
- **Relative Paths**: Support for `./` and `../` relative path formats
- **Dynamic Attachments**: Works with Obsidian's attachment folder settings
- **Web Image Upload**: Enable in settings to automatically download and re-upload web images (http/https URLs) to your storage service. Images already hosted on your configured storage are automatically skipped.

## 🔧 Storage Service Configuration

### Service Selection Guide
- **Personal Use**: Imgur (simple and free)
- **Open Source**: GitHub (version control integration)
- **Quick Sharing**: Gyazo (simple token-based upload)
- **Professional**: Cloudflare R2 (high performance)
- **Enterprise**: AWS S3 (full-featured)
- **Chinese Users**: Aliyun OSS (optimized for China)
- **Budget-Friendly**: Backblaze B2 (low-cost with generous free tier)

### Detailed Configuration

#### Imgur (Recommended for Beginners)
```markdown
1. Visit https://api.imgur.com/oauth2/addclient
2. Create application (select "OAuth 2 authorization without a callback URL")
3. Copy Client ID to plugin settings
4. No additional keys required
```
> **Note**: A self-registered Client ID is **required** — the plugin no longer bundles a shared anonymous client_id. Imgur rate-limits widely-shared ids, which caused intermittent 403 errors for all users of a shared id (#75).

#### GitHub (Recommended for Developers)
```markdown
1. Create Personal Access Token with 'repo' scope
2. Prepare a public repository for image storage
3. Configure repository information and access token
Note: Images are committed as regular files to the repository
```

#### Gyazo
```markdown
1. Visit https://gyazo.com/oauth/applications
2. Create a Gyazo application
3. Issue an access token from the application dashboard
4. No OAuth callback server is required for this plugin. It uses the issued access token directly.
5. Configure in plugin:
   - Access Token
   - Access Policy: anyone or only_me
   - Common Description: optional shared desc value for every upload
Note: only_me uploads may not be usable for public publishing workflows
```

#### Cloudflare R2 (Recommended for Professional Use)
```markdown
1. Sign up at https://dash.cloudflare.com/sign-up
2. Enable R2 storage in your Cloudflare dashboard
3. Create an R2 bucket for images
4. Generate API credentials:
   - Go to R2 → Overview → Manage R2 API Tokens
   - Create token with read/write permissions
5. Configure in plugin:
   - Access Key ID and Secret Access Key
   - Endpoint: https://<account-id>.r2.cloudflarestorage.com
   - Bucket Name: Your bucket name
   - Custom Domain: Optional (R2.dev URL or custom domain)
```

#### AWS S3
```markdown
1. Create AWS account at https://aws.amazon.com
2. Create S3 bucket with public read access
3. Generate IAM credentials with S3 permissions
4. Configure in plugin:
   - Access Key ID and Secret Access Key
   - Region: AWS region of your bucket
   - Bucket Name: Your S3 bucket name
   - Custom Domain: Optional CDN domain
```

#### Aliyun OSS (阿里云对象存储)
```markdown
1. Create Alibaba Cloud account
2. Create OSS bucket with appropriate permissions
3. Generate AccessKey pair from RAM console
4. Configure in plugin:
   - Access Key ID and Secret
   - Region: e.g., oss-cn-hangzhou
   - Bucket Name: Your OSS bucket
   - Custom Domain: Optional CDN domain
```

#### ImageKit
```markdown
1. Create account at https://imagekit.io/registration/
2. Get API credentials from dashboard
3. Configure in plugin:
   - Public Key and Private Key
   - URL Endpoint: https://ik.imagekit.io/your_imagekit_id/
   - Folder: Optional organization folder
```

#### TencentCloud COS (腾讯云对象存储)
```markdown
1. Create Tencent Cloud account
2. Create COS bucket with appropriate permissions
3. Generate SecretId and SecretKey from CAM console
4. Configure in plugin:
   - Secret ID and Secret Key
   - Region: e.g., ap-guangzhou
   - Bucket Name: Your COS bucket
   - Custom Domain: Optional CDN domain
```

#### Qiniu Kodo (七牛云存储)
```markdown
1. Create Qiniu Cloud account
2. Create Kodo bucket
3. Generate Access Key and Secret Key
4. Configure in plugin:
   - Zone: Your Kodo bucket storage region (e.g., `z0`, `cn-east-2`, `z1`, `z2`, `na0`, `as0`, `ap-southeast-2`, `ap-southeast-3`)
   - Access Key and Secret Key
   - Bucket Name: Your Kodo bucket
   - Target Path: Optional path template (e.g., `/{year}/{mon}/{day}/{filename}`)
   - Custom Domain: Domain bound to your bucket
```

#### Backblaze B2
```markdown
1. Create Backblaze account at https://www.backblaze.com/b2/sign-up.html
2. Create a B2 bucket for images
3. Generate Application Key from App Keys page
4. Configure in plugin:
   - Access Key ID: Your application key ID
   - Secret Access Key: Your application key
   - Region: Your B2 region (e.g., `us-west-004`)
   - Bucket Name: Your B2 bucket name
   - Target Path: Optional path template (e.g., `/{year}/{mon}/{day}/{filename}`)
   - Custom Domain: Optional (Cloudflare CDN or custom domain)
```

## 🔒 Privacy & Network Use

This plugin makes outbound network requests **only** to the storage service you explicitly select and configure in the settings tab. No telemetry, analytics, or tracking requests are sent anywhere. All requests are made through Obsidian's built-in `requestUrl` API (zero runtime SDK dependencies).

### Endpoints contacted

The plugin will contact one of the following hostnames depending on which storage service is configured. If a service is not configured, no requests are made to its endpoint.

| Service | Endpoint(s) |
|---|---|
| Imgur | `api.imgur.com` |
| Gyazo | `upload.gyazo.com` |
| Aliyun OSS | `<bucket>.<region>.aliyuncs.com` (region you configure) |
| ImageKit | `upload.imagekit.io` |
| AWS S3 | `s3.<region>.amazonaws.com` (region you configure) |
| Tencent COS | `<bucket>.cos.<region>.myqcloud.com` (region you configure) |
| Qiniu Kodo | `upload.qiniup.com` / `upload-<zone>.qiniup.com` (zone you configure) |
| GitHub | `api.github.com` |
| Cloudflare R2 | `<account-id>.r2.cloudflarestorage.com` (account you configure) |
| Backblaze B2 | `s3.<region>.backblazeb2.com` (region you configure) |

### Optional features that make additional requests

- **Upload web images** (off by default): when enabled, the plugin downloads images referenced by `http(s)://` URLs in your note before re-uploading them to your configured storage. Requests go to whichever hostnames those URLs point to.
- **Compress images before upload** (off by default): compression and resizing run entirely locally using the Chromium/Electron Canvas API inside Obsidian; no extra network requests are made and your original vault files are never modified.
- **Convert Mermaid diagrams to images** (off by default): Mermaid rendering happens entirely in the local Obsidian renderer; no network requests are made for diagram rendering itself. The resulting image is uploaded through your configured storage like any other image.

### Credentials & data handling

- API keys, tokens, and secrets you enter are stored in Obsidian's plugin data file (`.obsidian/plugins/image-upload-toolkit/data.json`) on your device only.
- Credentials are sent only to the corresponding storage service's official endpoint, using the request signing required by that service.
- The plugin does not transmit your note contents to any service beyond the images you upload.

## 🔍 Troubleshooting

### Common Issues

#### "Cannot locate image" Error
**Cause**: Incorrect image path configuration or missing files
**Solution**:
1. Check Obsidian's attachment folder settings
2. Verify image files exist at specified paths
3. Try using absolute paths for testing

#### Imgur Upload Failures
**Cause**: API limits or network issues
**Solution**:
1. Verify Client ID is correct
2. Wait a few minutes and retry (Imgur has rate limits)
3. HTTP 403 usually means the Client ID is rate-limited or revoked — register a fresh one at https://api.imgur.com/oauth2/addclient
4. Consider alternative storage services

#### Relative Paths Not Working
**Cause**: Plugin version or path resolution issues
**Solution**:
1. Update to latest version
2. Use relative paths starting with `./` or `../`
3. Check Obsidian's attachment settings

#### Progress Modal Not Showing
**Cause**: Settings issue or plugin conflicts
**Solution**:
1. Verify "Show progress modal" setting is enabled
2. Restart Obsidian
3. Check for conflicting plugins

#### Upload Errors with Special Characters
**Cause**: Filename encoding issues
**Solution**:
1. Avoid special characters in filenames
2. Use only alphanumeric characters, hyphens, and underscores
3. Check filename encoding in your file system

#### Web Image Download Failures
**Cause**: Network issues, CORS restrictions, or authentication requirements
**Solution**:
1. Check your internet connection
2. Verify the web image URL is accessible
3. Some images may require authentication and cannot be downloaded
4. Disable "Upload web images" if you only want to process local images

#### Image Compression Skips a File or Keeps Original Size
**Cause**: By design, compression skips files when re-encoding would be destructive or larger
**Solution**:
1. **Skipped formats**: GIF, SVG, `.excalidraw`, `.excalidraw.png`, `.excalidraw.svg`, AVIF/HEIC, animated PNG (APNG), and animated WebP are always uploaded untouched.
2. **No-bloat fallback**: If the compressed output is equal to or larger than the original file (or exceeds canvas limits), the original file is uploaded instead.
3. **PNG under `Original format`**: Canvas PNG output is lossless and ignores the quality setting, so unresized PNGs are skipped. Choose `WebP` or `JPEG` to shrink PNG screenshots.
4. **Same-stem filename collisions**: Format conversion keeps clean filenames (e.g. `foo.png` → `foo.webp`, `foo.jpg` → `foo.webp`). On path-based providers (S3, R2, B2, OSS, COS, GitHub, Qiniu Kodo), two files with the same base name and different extensions in the same folder can collide on the remote key. Include `{random}` in your storage path template (e.g. `{year}/{mon}/{day}/{random}-{filename}`) to avoid collisions.

## 📈 Best Practices

### Workflow Recommendations
1. **Backup Important Data** - Always backup before uploading
2. **Test Configuration** - Use test images to verify setup
3. **Choose Appropriate Storage** - Match service to your use case
4. **Monitor Links** - Regularly check uploaded image URLs

### Performance Optimization
- Process smaller files first when batch uploading
- Use local storage services when network is unstable
- Regularly clean up unused configuration cache

### Security Guidelines
- Never share API keys publicly
- Rotate access credentials regularly
- Use minimum required permissions for storage services

### File Organization
- Use consistent naming conventions
- Organize images by date or project
- Consider using path variables for automatic organization

## 👥 Contributing

### How to Contribute
1. Fork this repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

### Development Setup
```bash
git clone https://github.com/addozhang/obsidian-image-upload-toolkit.git
cd obsidian-image-upload-toolkit
npm install
npm run dev
```

### Code Standards
- Write TypeScript as if strict mode were enabled (note: `tsconfig.json` currently keeps strict mode off; ESLint rules cover type-safety checks)
- Follow existing code style
- Include proper error handling
- Add meaningful commit messages

### Testing Requirements
- Test on multiple platforms if possible
- Verify functionality with different storage services
- Ensure backward compatibility

## 📝 Changelog

### v1.11.1 (Latest)
- 🔧 Resolved Obsidian plugin review scanner findings: removed undescribed ESLint directive in `WebImageDownloader` filename sanitization, switched timer calls from `activeWindow` to `window`, replaced `activeDocument.createElement("canvas")` with Obsidian's `createEl("canvas")`, and replaced `Buffer` with `Uint8Array` in SigV4 HMAC helpers

### v1.11.0
- ✨ Added Qiniu Kodo Zone selector supporting 8 official regions (`z0`, `cn-east-2`, `z1`, `z2`, `na0`, `as0`, `ap-southeast-2`, `ap-southeast-3`)
- 🛡️ Hardened uploader response parsing, R2/GitHub URL encoding, GitHub rate-limit handling, and `isHosted` domain trimming
- 🛡️ Hardened `WebImageDownloader` SSRF checks (DNS pre-resolution, IPv6/IPv4 special ranges, Fake-IP TUN compatibility, `Content-Length` check, filename sanitization)
- 🐛 Fixed `mergeSettings` null/wrong-type overwrites, Markdown balanced-paren/code-block/frontmatter parsing, Mermaid dark-theme/inline spacing, and empty-editor clipboard wiping
- 🔧 Restored clean TypeScript typechecking, backfilled `versions.json`, and hardened CI/release workflows

### v1.10.0
- ✨ Added optional client-side image compression before upload (WebP / JPEG / original format, configurable quality and max width)
- 🛡️ Skips GIF, SVG, Excalidraw, APNG, and animated WebP files; falls back to original file when output is not smaller
- 🎨 Preserves high quality for Mermaid exports (quality floor ≥ 90 WebP / ≥ 92 JPEG)

### v1.9.0
- 🔧 Zero runtime dependencies: migrated AWS S3, Cloudflare R2, Backblaze B2 to inline AWS SigV4 + `requestUrl` and GitHub to REST API + `requestUrl`
- 🛡️ Hardened `isHosted` hostname matching, SSRF & size checks in `WebImageDownloader`, password-masked secret inputs, bounded upload concurrency, and Mermaid dark-theme/scaling fixes
- 🔧 Added Qiniu Kodo Target path setting and removed bundled shared Imgur anonymous `client_id` (#75)

### v1.8.x
- ♻️ Consolidated provider registration into a single descriptor registry (v1.8.0)
- 🐛 Fixed wiki embeds with escaped pipe size suffix in tables (#92, v1.8.1)

### v1.7.0
- 🛡️ Path template hardening, generic settings deep-merge with prototype-pollution protection, and core refactoring

### v1.6.x
- ✨ Added Gyazo support (v1.6.0)
- 🐛 Fixed concurrent GitHub uploads, path encoding, and same-line wiki embeds (#87)

### v1.4.0
- 🔖 Version bump release — same features as v1.3.0 with corrected release tagging

### v1.3.0
- ✨ Added mermaid diagram conversion to PNG images during publish
- ✨ Added Backblaze B2 storage support
- ✨ Configurable mermaid scale factor (1-4x) and theme (default/dark/forest/neutral/base)
- 🐛 Fixed double-upload of mermaid-generated images when "Upload web images" is enabled
- 🐛 Mermaid source blocks are preserved when "Update original document" is enabled
- 🔧 Migrated ImageKit from SDK to Obsidian's built-in `requestUrl` API
- 🔧 Improved B2 MIME type detection and URL derivation

### v1.2.0
- ✨ Added web image upload feature (addresses #37)
- ✨ Smart detection to skip images already hosted on your storage
- 📝 Improved documentation and error messages

### v1.1.3
- ✨ Added Cloudflare R2 support
- 🐛 Fixed relative path handling issues
- 📝 Improved error messages

### v1.1.2
- ✨ Added Qiniu Kodo support
- 🐛 Fixed subfolder attachment path issues
- 🎨 Enhanced progress display interface

### v1.1.1
- ✨ Added GitHub repository storage support
- 🐛 Fixed dynamic path variable issues
- 📖 Updated configuration documentation

### v1.1.0
- ✨ Added TencentCloud COS support
- 🐛 Fixed various upload issues
- 🎨 Improved user interface

### v1.0.0
- 🚀 Initial release
- ✨ Support for Imgur, Aliyun OSS, ImageKit, AWS S3
- 📖 Basic documentation

## 🙏 Acknowledgements

This plugin was inspired by the powerful markdown editor [MWeb Pro](https://www.mweb.im) and builds upon the work of several exceptional projects:

- [obsidian-imgur-plugin](https://github.com/gavvvr/obsidian-imgur-plugin) - Reference implementation for Imgur upload functionality
- [obsidian-image-auto-upload-plugin](https://github.com/renmu123/obsidian-image-auto-upload-plugin) - Inspiration for additional features
- [create-obsidian-plugin](https://www.npmjs.com/package/create-obsidian-plugin) - Tooling for plugin development

---

<div align="center">

**Made with ❤️ by [Addo Zhang](https://github.com/addozhang)**

[🌟 Star this repo](https://github.com/addozhang/obsidian-image-upload-toolkit) | [🐛 Report Issues](https://github.com/addozhang/obsidian-image-upload-toolkit/issues) | [📖 Documentation](https://github.com/addozhang/obsidian-image-upload-toolkit#readme)

*Seamlessly upload and manage images for your Obsidian notes across multiple cloud platforms*

</div>

import { describe, expect, it } from 'vitest';
import {
  buildDesktopReleaseDownloads,
  compareSemver,
  formatByteSize,
  formatTransferSpeed,
  isUpdateAvailable,
  normalizeReleasePayload,
  parseReleaseNotes,
  parseSemver,
  resolveAppUpdateViewFlags,
  resolveReleaseCheckUrls,
  selectPlatformReleaseAsset,
  shouldAutoPresentUpdate,
  splitReleaseBullet,
} from '../platform/appUpdate';
import { GITHUB_RELEASES_URL } from '../platform/appInstall';

describe('appUpdate semver & comparison', () => {
  it('parses standard, v-prefixed, prerelease, and android -debug versions', () => {
    expect(parseSemver('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseSemver('1.1.0-debug')).toEqual({ major: 1, minor: 1, patch: 0, prerelease: [] });
    expect(parseSemver('2.0.0-beta.2')).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: ['beta', '2'],
    });
    expect(parseSemver('invalid')).toBeNull();
  });

  it('compares semantic versions accurately', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('v1.1.0', '1.1.0')).toBe(0);
    expect(compareSemver('1.1.0-debug', '1.1.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.2.0-beta.1')).toBe(1);
    expect(compareSemver('1.2.0-beta.2', '1.2.0-beta.10')).toBe(-1);
    expect(isUpdateAvailable('1.1.0', '1.2.0')).toBe(true);
    expect(isUpdateAvailable('1.2.0', '1.1.0')).toBe(false);
    expect(isUpdateAvailable('1.1.0-debug', '1.1.0')).toBe(false);
  });
});

describe('appUpdate release normalization & asset matching', () => {
  const sampleAssets = [
    {
      name: 'ebbinghaus-vocab-1.2.0-win-x64-setup.exe.blockmap',
      size: 120_000,
      downloadUrl: 'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/setup.exe.blockmap',
    },
    {
      name: 'ebbinghaus-vocab-1.2.0-win-x64-setup.exe',
      size: 82_000_000,
      downloadUrl: 'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/ebbinghaus-vocab-1.2.0-win-x64-setup.exe',
    },
    {
      name: 'ebbinghaus-vocab_1.2.0_amd64.deb',
      size: 76_000_000,
      downloadUrl: 'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/ebbinghaus-vocab_1.2.0_amd64.deb',
    },
    {
      name: 'ebbinghaus-vocab-v1.2.0.apk',
      size: 18_000_000,
      downloadUrl: 'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/ebbinghaus-vocab-v1.2.0.apk',
    },
  ];

  it('matches the right installer asset per target platform', () => {
    expect(selectPlatformReleaseAsset(sampleAssets, 'win32')?.name).toBe(
      'ebbinghaus-vocab-1.2.0-win-x64-setup.exe'
    );
    expect(selectPlatformReleaseAsset(sampleAssets, 'linux')?.name).toBe(
      'ebbinghaus-vocab_1.2.0_amd64.deb'
    );
    expect(selectPlatformReleaseAsset(sampleAssets, 'android')?.name).toBe(
      'ebbinghaus-vocab-v1.2.0.apk'
    );
  });

  it('normalizes both Worker proxy JSON and raw GitHub Releases API JSON', () => {
    const fromGitHub = normalizeReleasePayload(
      {
        tag_name: 'v1.2.0',
        name: 'v1.2.0 正式版',
        body: '## 新特性\n- 新增应用内自动更新弹窗',
        published_at: '2026-12-30T04:00:00Z',
        html_url: 'https://github.com/ruian31/ebbinghaus-vocab/releases/tag/v1.2.0',
        assets: [
          {
            name: 'ebbinghaus-vocab-v1.2.0.apk',
            size: 18_500_000,
            browser_download_url:
              'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/ebbinghaus-vocab-v1.2.0.apk',
          },
        ],
      },
      'android'
    );

    expect(fromGitHub?.version).toBe('1.2.0');
    expect(fromGitHub?.tagName).toBe('v1.2.0');
    expect(fromGitHub?.matchedAsset?.name).toBe('ebbinghaus-vocab-v1.2.0.apk');
  });

  it('builds desktop release downloads prioritized by current OS with Releases fallback', () => {
    const linuxFirst = buildDesktopReleaseDownloads(
      {
        assets: sampleAssets,
        htmlUrl: 'https://github.com/ruian31/ebbinghaus-vocab/releases/tag/v1.2.0',
      },
      'linux'
    );
    expect(linuxFirst.map((item) => item.os)).toEqual(['linux', 'windows']);
    expect(linuxFirst[0]).toMatchObject({
      os: 'linux',
      formatLabel: '.deb',
      isDirectDownload: true,
      recommended: true,
      fileName: 'ebbinghaus-vocab_1.2.0_amd64.deb',
      sizeBytes: 76_000_000,
    });
    expect(linuxFirst[1]).toMatchObject({
      os: 'windows',
      formatLabel: '.exe',
      isDirectDownload: true,
      recommended: false,
      fileName: 'ebbinghaus-vocab-1.2.0-win-x64-setup.exe',
    });

    const fallback = buildDesktopReleaseDownloads(null, 'windows');
    expect(fallback.map((item) => item.os)).toEqual(['windows', 'linux']);
    expect(fallback[0]).toMatchObject({
      os: 'windows',
      url: GITHUB_RELEASES_URL,
      isDirectDownload: false,
      recommended: true,
    });
    expect(fallback[1]).toMatchObject({
      os: 'linux',
      url: GITHUB_RELEASES_URL,
      isDirectDownload: false,
      recommended: false,
    });
  });
});

describe('appUpdate release notes, gating & formatting', () => {
  it('parses markdown and HTML release notes cleanly while dropping Full Changelog noise', () => {
    const blocks = parseReleaseNotes(`
## 新功能
- 支持 **Electron 自动更新** 与 \`latest.yml\` 增量校验
- 支持 Android [应用内下载 APK](https://example.com)

---
**Full Changelog**: https://github.com/ruian31/ebbinghaus-vocab/compare/v1.1.0...v1.2.0
    `);

    expect(blocks).toEqual([
      { type: 'heading', text: '新功能' },
      { type: 'bullet', text: '支持 Electron 自动更新 与 latest.yml 增量校验' },
      { type: 'bullet', text: '支持 Android 应用内下载 APK' },
    ]);

    const htmlBlocks = parseReleaseNotes(
      '<h2>新增功能</h2><ul><li><strong>词根查词</strong> &amp; <code>Ctrl+K</code></li></ul><h2>安装说明</h2><p>sudo apt install ...</p><h2>校验信息</h2><p>sha256: abc123</p>'
    );
    expect(htmlBlocks).toEqual([
      { type: 'heading', text: '新增功能' },
      { type: 'bullet', text: '词根查词 & Ctrl+K' },
    ]);

    expect(splitReleaseBullet('全域词根查词：支持点击单词查看词根')).toEqual({
      lead: '全域词根查词',
      body: '支持点击单词查看词根',
    });
    expect(splitReleaseBullet('这是一条没有冒号的普通说明')).toEqual({
      lead: null,
      body: '这是一条没有冒号的普通说明',
    });
  });

  it('respects skipped versions and remind-later cooldown', () => {
    const now = 1_700_000_000_000;
    expect(
      shouldAutoPresentUpdate({
        version: '1.2.0',
        skippedVersion: '1.2.0',
        remindLaterUntil: null,
        now,
      })
    ).toBe(false);

    expect(
      shouldAutoPresentUpdate({
        version: '1.3.0',
        skippedVersion: '1.2.0',
        remindLaterUntil: null,
        now,
      })
    ).toBe(true);

    expect(
      shouldAutoPresentUpdate({
        version: '1.2.0',
        skippedVersion: null,
        remindLaterUntil: now + 60_000,
        now,
      })
    ).toBe(false);
  });

  it('formats byte sizes, speeds, and release check endpoints', () => {
    expect(formatByteSize(0)).toBe('0 B');
    expect(formatByteSize(512 * 1024)).toBe('512.0 KB');
    expect(formatByteSize(18 * 1024 * 1024)).toBe('18.0 MB');
    expect(formatTransferSpeed(2.5 * 1024 * 1024)).toBe('2.5 MB/s');

    const urls = resolveReleaseCheckUrls('https://app.ebbinghaus-vocab.workers.dev/', true);
    expect(urls[0]).toBe('https://app.ebbinghaus-vocab.workers.dev/api/releases/latest?refresh=1');
    expect(urls[1]).toContain('api.github.com/repos/ruian31/ebbinghaus-vocab/releases/latest');
  });

  it('never classifies installing or install-error with downloaded file as paused download', () => {
    const fullProgress = {
      percent: 100,
      transferred: 112_785_272,
      total: 112_785_272,
      bytesPerSecond: 0,
    };

    expect(
      resolveAppUpdateViewFlags({
        status: 'installing',
        progress: fullProgress,
        downloadedFilePath: '/tmp/ebbinghaus-vocab_1.4.0_amd64.deb',
      })
    ).toMatchObject({
      isInstalling: true,
      isDownloaded: false,
      hasDownloadedFile: true,
      hasInstallError: false,
      hasPausedProgress: false,
    });

    expect(
      resolveAppUpdateViewFlags({
        status: 'error',
        progress: fullProgress,
        downloadedFilePath: '/tmp/ebbinghaus-vocab_1.4.0_amd64.deb',
      })
    ).toMatchObject({
      isError: true,
      hasDownloadedFile: true,
      hasInstallError: true,
      hasPausedProgress: false,
    });

    expect(
      resolveAppUpdateViewFlags({
        status: 'available',
        progress: { percent: 45, transferred: 50_000_000, total: 112_785_272, bytesPerSecond: 0 },
        downloadedFilePath: null,
      })
    ).toMatchObject({
      hasInstallError: false,
      hasPausedProgress: true,
    });

    expect(
      resolveAppUpdateViewFlags({
        status: 'error',
        progress: { percent: 45, transferred: 50_000_000, total: 112_785_272, bytesPerSecond: 0 },
        downloadedFilePath: null,
      })
    ).toMatchObject({
      isError: true,
      hasInstallError: false,
      hasPausedProgress: true,
    });
  });
});

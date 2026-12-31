import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compareDesktopSemver,
  createDesktopUpdater,
  downloadFileResumable,
  extractReleaseNotesText,
  formatDesktopInstallError,
  parseContentRangeTotal,
  pickDesktopAsset,
} from '../updater.mjs';

const tempDirs = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('electron updater helpers', () => {
  it('compares desktop semantic versions', () => {
    expect(compareDesktopSemver('1.2.0', '1.1.0')).toBe(1);
    expect(compareDesktopSemver('v1.1.0', '1.1.0')).toBe(0);
    expect(compareDesktopSemver('1.1.0', '1.2.0')).toBe(-1);
    expect(compareDesktopSemver('1.2.0', '1.2.0-rc.1')).toBe(1);
  });

  it('picks matching installer asset for win32 and linux', () => {
    const assets = [
      { name: 'ebbinghaus-vocab-1.2.0-win-x64-setup.exe.blockmap', downloadUrl: 'https://example.com/a' },
      { name: 'ebbinghaus-vocab-1.2.0-win-x64-setup.exe', downloadUrl: 'https://example.com/b' },
      { name: 'ebbinghaus-vocab_1.2.0_amd64.deb', downloadUrl: 'https://example.com/c' },
    ];
    expect(pickDesktopAsset(assets, 'win32')?.name).toBe('ebbinghaus-vocab-1.2.0-win-x64-setup.exe');
    expect(pickDesktopAsset(assets, 'linux')?.name).toBe('ebbinghaus-vocab_1.2.0_amd64.deb');
  });

  it('extracts string and array releaseNotes formats from electron-updater', () => {
    expect(extractReleaseNotesText('## 优化\n- 更流畅')).toBe('## 优化\n- 更流畅');
    expect(
      extractReleaseNotesText([
        { version: '1.2.0', note: '- 新增自动更新' },
        { version: '1.1.1', note: '- 修复小问题' },
      ])
    ).toContain('### v1.2.0');
  });

  it('parses Content-Range total bytes accurately', () => {
    expect(parseContentRangeTotal('bytes 100-199/500')).toBe(500);
    expect(parseContentRangeTotal('bytes 0-99/*')).toBe(0);
    expect(parseContentRangeTotal('')).toBe(0);
  });

  it('resumes download from existing .part file using HTTP Range 206 and reuses completed cache', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ebbinghaus-resume-test-'));
    tempDirs.push(dir);
    const targetPath = path.join(dir, 'update.deb');
    const partPath = `${targetPath}.part`;

    const fullPayload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    // 模拟之前下载到一半被暂停，磁盘上已缓存前 10 个字节
    fs.writeFileSync(partPath, fullPayload.subarray(0, 10));

    const fetchImpl = vi.fn(async (_url, init) => {
      const rangeHeader = init?.headers?.Range || init?.headers?.range;
      expect(rangeHeader).toBe('bytes=10-');
      const rest = fullPayload.subarray(10);
      return new Response(rest, {
        status: 206,
        headers: {
          'Content-Length': String(rest.length),
          'Content-Range': `bytes 10-${fullPayload.length - 1}/${fullPayload.length}`,
        },
      });
    });

    const res = await downloadFileResumable({
      url: 'https://example.com/update.deb',
      targetPath,
      expectedSize: fullPayload.length,
      fetchImpl,
    });

    expect(res.resumed).toBe(true);
    expect(res.cached).toBe(false);
    expect(res.size).toBe(fullPayload.length);
    expect(fs.readFileSync(targetPath).equals(fullPayload)).toBe(true);
    expect(fs.existsSync(partPath)).toBe(false);

    // 再次调用应直接命中已完成文件缓存，不再发请求
    const cached = await downloadFileResumable({
      url: 'https://example.com/update.deb',
      targetPath,
      expectedSize: fullPayload.length,
      fetchImpl,
    });
    expect(cached.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('recovers cleanly from HTTP 416 by resetting stale .part and downloading from byte 0', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ebbinghaus-resume-416-'));
    tempDirs.push(dir);
    const targetPath = path.join(dir, 'update.exe');
    const partPath = `${targetPath}.part`;
    const fullPayload = Buffer.from('hello-resumable-installer');

    fs.writeFileSync(partPath, Buffer.from('stale-bytes'));

    let calls = 0;
    const fetchImpl = vi.fn(async (_url, init) => {
      calls += 1;
      if (calls === 1) {
        expect(init?.headers?.Range).toBe('bytes=11-');
        return new Response(null, { status: 416 });
      }
      expect(init?.headers?.Range).toBeUndefined();
      return new Response(fullPayload, {
        status: 200,
        headers: { 'Content-Length': String(fullPayload.length) },
      });
    });

    const res = await downloadFileResumable({
      url: 'https://example.com/update.exe',
      targetPath,
      fetchImpl,
    });

    expect(calls).toBe(2);
    expect(res.resumed).toBe(false);
    expect(fs.readFileSync(targetPath).equals(fullPayload)).toBe(true);
  });

  it('formats Linux pkexec/polkit and dpkg install errors into actionable Chinese messages', () => {
    expect(
      formatDesktopInstallError(new Error('Command pkexec exited with code 127'), 'linux')
    ).toContain('Polkit');
    expect(
      formatDesktopInstallError(new Error('Command pkexec exited with code 126'), 'linux')
    ).toContain('取消管理员授权');
    expect(
      formatDesktopInstallError(new Error('dpkg: dependency problems'), 'linux')
    ).toContain('sudo apt install');
    expect(formatDesktopInstallError(new Error('NSIS failed'), 'win32')).toBe(
      '启动自动安装失败：NSIS failed'
    );
  });

  it('surfaces Linux .deb install errors, preserves downloadedFilePath, and never resets downloaded state on download()', async () => {
    vi.useFakeTimers();
    try {
      const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ebbinghaus-updater-state-'));
      tempDirs.push(rootDir);
      const userDataDir = path.join(rootDir, 'userData');
      const downloadsDir = path.join(rootDir, 'downloads');
      const pendingDir = path.join(rootDir, 'pending');
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.mkdirSync(downloadsDir, { recursive: true });
      fs.mkdirSync(pendingDir, { recursive: true });

      const payload = Buffer.from('fake-deb-installer-binary-content');
      const sha512 = crypto.createHash('sha512').update(payload).digest('base64');
      const fileName = 'ebbinghaus-vocab_1.4.0_amd64.deb';
      const pendingFile = path.join(pendingDir, fileName);
      fs.writeFileSync(pendingFile, payload);
      fs.writeFileSync(
        path.join(pendingDir, 'update-info.json'),
        JSON.stringify({ fileName, sha512, isAdminRightsRequired: false }),
        'utf8'
      );

      const mockAutoUpdater = new EventEmitter();
      mockAutoUpdater.autoDownload = true;
      mockAutoUpdater.autoInstallOnAppQuit = true;
      mockAutoUpdater.allowPrerelease = false;
      mockAutoUpdater.logger = console;
      mockAutoUpdater.getOrCreateDownloadHelper = vi.fn(async () => ({
        cacheDirForPendingUpdate: pendingDir,
        file: pendingFile,
      }));
      mockAutoUpdater.downloadUpdate = vi.fn(async () => {
        mockAutoUpdater.emit('update-downloaded', { downloadedFile: pendingFile });
        return [pendingFile];
      });
      mockAutoUpdater.quitAndInstall = vi.fn(() => {
        mockAutoUpdater.emit('error', new Error('Command pkexec exited with code 127'));
      });

      const onBeforeQuitForUpdate = vi.fn();
      const onCancelQuitForUpdate = vi.fn();
      const sentStates = [];

      const updater = createDesktopUpdater({
        app: {
          isPackaged: true,
          getVersion: () => '1.3.0',
          getPath: (key) => (key === 'downloads' ? downloadsDir : userDataDir),
        },
        shell: {
          openPath: vi.fn(async () => ''),
          showItemInFolder: vi.fn(),
        },
        getMainWindow: () => ({
          isDestroyed: () => false,
          webContents: {
            isDestroyed: () => false,
            send: (_ch, nextState) => sentStates.push(nextState),
          },
        }),
        onBeforeQuitForUpdate,
        onCancelQuitForUpdate,
        autoUpdaterOverride: mockAutoUpdater,
        platformOverride: 'linux',
        isPackagedOverride: true,
      });

      expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false);

      // 模拟自动更新下载完成后进入 downloaded 态
      mockAutoUpdater.emit('update-downloaded', { downloadedFile: pendingFile });
      expect(updater.getState().status).toBe('downloaded');
      expect(updater.getState().downloadedFilePath).toBe(pendingFile);
      expect(updater.getState().progress?.percent).toBe(100);

      // 已经 downloaded 时误触发 download() 应直接复用，不应清零或重下
      const afterRedundantDownload = await updater.download();
      expect(afterRedundantDownload.status).toBe('downloaded');
      expect(afterRedundantDownload.progress?.percent).toBe(100);
      expect(mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled();

      // 点击安装并重启：先切 installing，150ms 后执行 quitAndInstall，pkexec 失败应切 error 且保留文件
      const installRes = await updater.installAndRestart();
      expect(installRes.ok).toBe(true);
      expect(onBeforeQuitForUpdate).toHaveBeenCalledTimes(1);
      expect(updater.getState().status).toBe('installing');

      vi.advanceTimersByTime(200);
      expect(mockAutoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
      expect(onCancelQuitForUpdate).toHaveBeenCalledTimes(1);
      expect(updater.getState().status).toBe('error');
      expect(updater.getState().errorMessage).toContain('Polkit');
      expect(updater.getState().downloadedFilePath).toBe(pendingFile);

      // 安装失败后允许直接重试安装，不会报「更新包尚未下载完成」
      const retryRes = await updater.installAndRestart();
      expect(retryRes.ok).toBe(true);
      expect(updater.getState().status).toBe('installing');
    } finally {
      vi.useRealTimers();
    }
  });

  it('includes all statically imported worker/*.mjs modules in electron-builder.yml', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const builderConfig = fs.readFileSync(path.join(repoRoot, 'electron-builder.yml'), 'utf8');
    const workerFiles = fs
      .readdirSync(path.join(repoRoot, 'worker'))
      .filter((name) => name.endsWith('.mjs'));

    const hasWildcard = /^\s*-\s*worker\/\*\.mjs\s*$/m.test(builderConfig);
    for (const file of workerFiles) {
      const includedExplicitly = new RegExp(`^\\s*-\\s*worker/${file.replace('.', '\\.')}\\s*$`, 'm').test(
        builderConfig
      );
      expect(hasWildcard || includedExplicitly, `missing worker/${file} in electron-builder.yml`).toBe(
        true
      );
    }
  });
});

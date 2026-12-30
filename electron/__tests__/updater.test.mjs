import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compareDesktopSemver,
  downloadFileResumable,
  extractReleaseNotesText,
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
});

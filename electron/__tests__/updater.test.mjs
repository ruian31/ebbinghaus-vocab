import { describe, expect, it } from 'vitest';
import {
  compareDesktopSemver,
  extractReleaseNotesText,
  pickDesktopAsset,
} from '../updater.mjs';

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
});

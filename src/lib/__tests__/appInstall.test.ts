import { describe, expect, it } from 'vitest';
import {
  GITHUB_RELEASES_URL,
  detectInstallEnvironment,
  getPwaInstallStrategy,
  resolveAndroidApkDownload,
} from '../platform/appInstall';

describe('appInstall helpers', () => {
  describe('resolveAndroidApkDownload', () => {
    it('falls back to GitHub Releases when env URL is empty or invalid', () => {
      expect(resolveAndroidApkDownload(undefined)).toEqual({
        url: GITHUB_RELEASES_URL,
        isDirectApk: false,
        isCustom: false,
        sourceLabel: 'GitHub Releases',
      });

      expect(resolveAndroidApkDownload('   ')).toEqual({
        url: GITHUB_RELEASES_URL,
        isDirectApk: false,
        isCustom: false,
        sourceLabel: 'GitHub Releases',
      });

      expect(resolveAndroidApkDownload('javascript:alert(1)')).toEqual({
        url: GITHUB_RELEASES_URL,
        isDirectApk: false,
        isCustom: false,
        sourceLabel: 'GitHub Releases',
      });

      expect(resolveAndroidApkDownload('//evil.example.com/app.apk')).toEqual({
        url: GITHUB_RELEASES_URL,
        isDirectApk: false,
        isCustom: false,
        sourceLabel: 'GitHub Releases',
      });
    });

    it('accepts custom HTTPS direct APK URLs and custom download pages', () => {
      expect(
        resolveAndroidApkDownload('https://dl.example.com/ebbinghaus-vocab-latest.apk?v=1')
      ).toEqual({
        url: 'https://dl.example.com/ebbinghaus-vocab-latest.apk?v=1',
        isDirectApk: true,
        isCustom: true,
        sourceLabel: '官方直链',
      });

      expect(resolveAndroidApkDownload('https://pan.example.com/s/abc123')).toEqual({
        url: 'https://pan.example.com/s/abc123',
        isDirectApk: false,
        isCustom: true,
        sourceLabel: '下载页面',
      });

      expect(resolveAndroidApkDownload('/downloads/app-release.apk')).toEqual({
        url: '/downloads/app-release.apk',
        isDirectApk: true,
        isCustom: true,
        sourceLabel: '官方直链',
      });
    });
  });

  describe('detectInstallEnvironment & getPwaInstallStrategy', () => {
    it('detects iOS Safari and selects ios-safari guide strategy', () => {
      const env = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      });
      expect(env.isIos).toBe(true);
      expect(env.isIosSafari).toBe(true);
      expect(env.isInAppBrowser).toBe(false);
      expect(getPwaInstallStrategy({ env, hasDeferredPrompt: false })).toBe('ios-safari');
    });

    it('detects iPadOS desktop-class Safari via touch points', () => {
      const env = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      });
      expect(env.isIos).toBe(true);
      expect(env.isIosSafari).toBe(true);
      expect(getPwaInstallStrategy({ env, hasDeferredPrompt: false })).toBe('ios-safari');
    });

    it('detects WeChat / Bilibili / Xiaohongshu in-app browsers', () => {
      const wechatEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50 Safari/604.1',
      });
      expect(wechatEnv.isInAppBrowser).toBe(true);
      expect(wechatEnv.isIosSafari).toBe(false);
      expect(getPwaInstallStrategy({ env: wechatEnv, hasDeferredPrompt: false })).toBe(
        'in-app-browser'
      );

      const biliEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36 BiliApp/7800000',
      });
      expect(biliEnv.isInAppBrowser).toBe(true);
      expect(biliEnv.isAndroid).toBe(true);
      expect(getPwaInstallStrategy({ env: biliEnv, hasDeferredPrompt: false })).toBe(
        'in-app-browser'
      );
    });

    it('prioritizes native, installed, and one-click prompt strategies accurately', () => {
      const desktopChrome = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });
      expect(getPwaInstallStrategy({ env: desktopChrome, hasDeferredPrompt: true })).toBe('prompt');
      expect(getPwaInstallStrategy({ env: desktopChrome, hasDeferredPrompt: false })).toBe('manual');
      expect(
        getPwaInstallStrategy({
          env: desktopChrome,
          hasDeferredPrompt: true,
          justInstalled: true,
        })
      ).toBe('installed');

      const standaloneEnv = detectInstallEnvironment({
        userAgent: desktopChrome.isAndroid ? 'Android' : 'Chrome',
        isStandalone: true,
      });
      expect(getPwaInstallStrategy({ env: standaloneEnv, hasDeferredPrompt: true })).toBe(
        'installed'
      );

      const nativeEnv = detectInstallEnvironment({
        userAgent: 'Android',
        isNative: true,
      });
      expect(getPwaInstallStrategy({ env: nativeEnv, hasDeferredPrompt: true })).toBe('native');

      const electronEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ebbinghaus-vocab/1.0.0 Chrome/134.0.0.0 Electron/35.0.0 Safari/537.36',
      });
      expect(electronEnv.isDesktopApp).toBe(true);
      expect(electronEnv.desktopOs).toBe('linux');
      expect(getPwaInstallStrategy({ env: electronEnv, hasDeferredPrompt: true })).toBe('native');
    });

    it('detects desktop OS accurately while keeping mobile browsers as unknown', () => {
      const winEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        platform: 'Win32',
      });
      expect(winEnv.desktopOs).toBe('windows');

      const linuxEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
        platform: 'Linux x86_64',
      });
      expect(linuxEnv.desktopOs).toBe('linux');

      const macEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      });
      expect(macEnv.desktopOs).toBe('macos');

      const ipadEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      });
      expect(ipadEnv.isIos).toBe(true);
      expect(ipadEnv.desktopOs).toBe('unknown');

      const androidEnv = detectInstallEnvironment({
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
      });
      expect(androidEnv.isAndroid).toBe(true);
      expect(androidEnv.desktopOs).toBe('unknown');
    });
  });
});

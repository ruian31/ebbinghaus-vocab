import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEBUG_APP_ID,
  RELEASE_APP_ID,
  createAndroidEnv,
  parseAdbDevicesOutput,
  parseKeystoreProperties,
  pickBestLanIpv4,
  resolveAndroidAppId,
  resolveBuiltReleaseApkPath,
  resolveDevServerUrl,
  resolveMainActivityComponent,
  resolveReleaseSigningConfig,
  shouldRebuildDevShell,
} from '../android-env.mjs';

describe('android-env helpers', () => {
  it('parses adb devices output across device states', () => {
    const sample = [
      '* daemon not running; starting now at tcp:5037',
      '* daemon started successfully',
      'List of devices attached',
      'R5CW123456\tdevice',
      'emulator-5554\toffline',
      'ABCD9999\tunauthorized',
      '',
    ].join('\n');

    expect(parseAdbDevicesOutput(sample)).toEqual({
      online: ['R5CW123456'],
      offline: ['emulator-5554'],
      unauthorized: ['ABCD9999'],
      other: [],
    });
  });

  it('prefers physical private LAN IPv4 over virtual interfaces', () => {
    const picked = pickBestLanIpv4({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
      tailscale0: [{ address: '100.88.1.2', family: 'IPv4', internal: false }],
      wlp3s0: [
        { address: 'fe80::1', family: 'IPv6', internal: false },
        { address: '192.168.31.88', family: 'IPv4', internal: false },
      ],
    });

    expect(picked).toBe('192.168.31.88');
  });

  it('resolves USB, LAN, and custom dev server URLs', () => {
    expect(resolveDevServerUrl({})).toEqual({
      mode: 'usb',
      serverUrl: 'http://localhost:5173',
      port: 5173,
    });

    expect(resolveDevServerUrl({ lan: true, port: 5174, lanIp: '192.168.1.42' })).toEqual({
      mode: 'lan',
      serverUrl: 'http://192.168.1.42:5174',
      port: 5174,
    });

    expect(resolveDevServerUrl({ url: 'https://dev.example.com/' })).toEqual({
      mode: 'custom',
      serverUrl: 'https://dev.example.com',
      port: 443,
    });

    expect(() => resolveDevServerUrl({ lan: true, lanIp: null })).toThrow(/局域网 IPv4/);
    expect(() => resolveDevServerUrl({ url: 'ftp://example.com' })).toThrow(/http:\/\/ 或 https:\/\//);
  });

  it('resolves distinct debug and release app IDs and main activity components', () => {
    expect(RELEASE_APP_ID).toBe('app.ebbinghaus.vocab');
    expect(DEBUG_APP_ID).toBe('app.ebbinghaus.vocab.debug');
    expect(resolveAndroidAppId('debug')).toBe('app.ebbinghaus.vocab.debug');
    expect(resolveAndroidAppId('release')).toBe('app.ebbinghaus.vocab');
    expect(resolveMainActivityComponent(RELEASE_APP_ID)).toBe(
      'app.ebbinghaus.vocab/app.ebbinghaus.vocab.MainActivity'
    );
    expect(resolveMainActivityComponent(DEBUG_APP_ID)).toBe(
      'app.ebbinghaus.vocab.debug/app.ebbinghaus.vocab.MainActivity'
    );
  });

  it('decides accurately when to rebuild vs reuse dev shell APK', () => {
    const baseState = {
      appId: DEBUG_APP_ID,
      mode: 'live-reload',
      serverUrl: 'http://localhost:5173',
      nativeFingerprint: 'abc123456789',
    };

    expect(
      shouldRebuildDevShell({
        appInstalled: true,
        deviceState: baseState,
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'abc123456789',
      }).rebuild
    ).toBe(false);

    expect(
      shouldRebuildDevShell({
        appInstalled: false,
        deviceState: baseState,
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'abc123456789',
      }).rebuild
    ).toBe(true);

    expect(
      shouldRebuildDevShell({
        appInstalled: true,
        deviceState: { ...baseState, mode: 'static' },
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'abc123456789',
      }).rebuild
    ).toBe(true);

    expect(
      shouldRebuildDevShell({
        appInstalled: true,
        deviceState: baseState,
        serverUrl: 'http://192.168.1.10:5173',
        nativeFingerprint: 'abc123456789',
      }).rebuild
    ).toBe(true);

    expect(
      shouldRebuildDevShell({
        appInstalled: true,
        deviceState: baseState,
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'deadbeef0000',
      }).rebuild
    ).toBe(true);

    expect(
      shouldRebuildDevShell({
        forceRebuild: true,
        appInstalled: true,
        deviceState: baseState,
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'abc123456789',
      }).rebuild
    ).toBe(true);

    expect(
      shouldRebuildDevShell({
        appInstalled: true,
        deviceState: { ...baseState, appId: RELEASE_APP_ID },
        serverUrl: 'http://localhost:5173',
        nativeFingerprint: 'abc123456789',
        appId: DEBUG_APP_ID,
      }).rebuild
    ).toBe(true);
  });

  it('strips CAP_SERVER_URL by default unless explicitly passed in extraEnv', () => {
    const prev = process.env.CAP_SERVER_URL;
    process.env.CAP_SERVER_URL = 'http://192.168.1.99:5173';
    try {
      const cleanEnv = createAndroidEnv('/sdk', { dir: '/jdk', major: 21 });
      expect(cleanEnv.CAP_SERVER_URL).toBeUndefined();

      const liveEnv = createAndroidEnv('/sdk', { dir: '/jdk', major: 21 }, {
        CAP_SERVER_URL: 'http://localhost:5173',
      });
      expect(liveEnv.CAP_SERVER_URL).toBe('http://localhost:5173');
    } finally {
      if (prev === undefined) {
        delete process.env.CAP_SERVER_URL;
      } else {
        process.env.CAP_SERVER_URL = prev;
      }
    }
  });

  it('parses android/keystore.properties ignoring comments and whitespace', () => {
    const parsed = parseKeystoreProperties(`
      # release keystore
      storeFile = release.keystore
      storePassword=secret-store
      keyAlias: ebbinghaus
      keyPassword = secret-key
    `);
    expect(parsed).toEqual({
      storeFile: 'release.keystore',
      storePassword: 'secret-store',
      keyAlias: 'ebbinghaus',
      keyPassword: 'secret-key',
    });
  });

  it('resolves release signing status from env vars or keystore.properties', () => {
    const androidDir = path.resolve('repo', 'android');
    const propsPath = path.join(androidDir, 'keystore.properties');
    const keystorePath = path.resolve(androidDir, 'release.keystore');

    const unconfigured = resolveReleaseSigningConfig({
      androidDir,
      env: {},
      existsSync: () => false,
    });
    expect(unconfigured.configured).toBe(false);
    expect(unconfigured.partiallyConfigured).toBe(false);

    const fromProps = resolveReleaseSigningConfig({
      androidDir,
      env: {},
      existsSync: (p) => p === propsPath || p === keystorePath,
      readFileSync: () =>
        'storeFile=release.keystore\nstorePassword=pw1\nkeyAlias=release\nkeyPassword=pw2\n',
    });
    expect(fromProps.configured).toBe(true);
    expect(fromProps.partiallyConfigured).toBe(false);
    expect(fromProps.source).toBe('android/keystore.properties');
    expect(fromProps.keystorePath).toBe(keystorePath);

    const missingKeystoreFile = resolveReleaseSigningConfig({
      androidDir,
      env: {
        ANDROID_KEYSTORE_FILE: path.resolve('secure', 'app.jks'),
        ANDROID_KEYSTORE_PASSWORD: 'pw1',
        ANDROID_KEY_ALIAS: 'app',
        ANDROID_KEY_PASSWORD: 'pw2',
      },
      existsSync: () => false,
    });
    expect(missingKeystoreFile.configured).toBe(false);
    expect(missingKeystoreFile.partiallyConfigured).toBe(true);
    expect(missingKeystoreFile.keystoreExists).toBe(false);
    expect(missingKeystoreFile.missingFields).toEqual([]);
  });

  it('prefers signed app-release.apk over unsigned fallback when resolving built APK', () => {
    expect(
      resolveBuiltReleaseApkPath({
        signedPath: '/out/app-release.apk',
        unsignedPath: '/out/app-release-unsigned.apk',
        existsSync: (p) => p === '/out/app-release.apk' || p === '/out/app-release-unsigned.apk',
      })
    ).toEqual({ apkPath: '/out/app-release.apk', signed: true });

    expect(
      resolveBuiltReleaseApkPath({
        signedPath: '/out/app-release.apk',
        unsignedPath: '/out/app-release-unsigned.apk',
        existsSync: (p) => p === '/out/app-release-unsigned.apk',
      })
    ).toEqual({ apkPath: '/out/app-release-unsigned.apk', signed: false });
  });
});

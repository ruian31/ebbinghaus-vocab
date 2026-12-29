import { describe, expect, it } from 'vitest';
import { getNativeLiveReloadInfo } from '../platform/native';

describe('getNativeLiveReloadInfo', () => {
  it('returns null in production or non-native environments', () => {
    expect(
      getNativeLiveReloadInfo({
        isDev: false,
        isNative: true,
        origin: 'https://localhost',
      })
    ).toBeNull();

    expect(
      getNativeLiveReloadInfo({
        isDev: true,
        isNative: false,
        origin: 'http://localhost:5173',
      })
    ).toBeNull();
  });

  it('classifies USB, LAN, and custom live-reload origins on native dev builds', () => {
    expect(
      getNativeLiveReloadInfo({
        isDev: true,
        isNative: true,
        origin: 'http://localhost:5173',
      })
    ).toEqual({
      mode: 'usb',
      origin: 'http://localhost:5173',
      host: 'localhost:5173',
    });

    expect(
      getNativeLiveReloadInfo({
        isDev: true,
        isNative: true,
        origin: 'http://192.168.1.25:5173',
      })
    ).toEqual({
      mode: 'lan',
      origin: 'http://192.168.1.25:5173',
      host: '192.168.1.25:5173',
    });

    expect(
      getNativeLiveReloadInfo({
        isDev: true,
        isNative: true,
        origin: 'https://dev.example.com',
      })
    ).toEqual({
      mode: 'custom',
      origin: 'https://dev.example.com',
      host: 'dev.example.com',
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  isNetworkVerificationError,
  RESET_CONFIRM_PHRASE,
  resolveResetGuardPolicy,
  timingSafeEqualString,
  verifyResetConfirmPhrase,
  verifyResetPassphrase,
} from '../storage/resetGuard';

const BASE_SETTINGS = {
  syncProvider: 'none' as const,
  supabaseAuthMode: 'account' as const,
  supabaseUrl: 'https://demo.supabase.co',
  supabaseAnonKey: 'sb_publishable_demo_key',
  supabaseProfileId: '',
  gistToken: '',
};

describe('resolveResetGuardPolicy', () => {
  it('requires account password when signed into Supabase account sync', () => {
    const policy = resolveResetGuardPolicy(
      { ...BASE_SETTINGS, syncProvider: 'supabase', supabaseAuthMode: 'account' },
      { userId: 'uid-1', email: 'ryan@user.ebbinghaus.app', displayName: 'ryan' }
    );

    expect(policy.mode).toBe('account_password');
    expect(policy.willSyncAcrossDevices).toBe(true);
    expect(policy.syncScopeLabel).toBe('账号云同步');
    expect(policy.accountDisplayName).toBe('ryan');
  });

  it('falls back to email when displayName is empty in account mode', () => {
    const policy = resolveResetGuardPolicy(
      { ...BASE_SETTINGS, syncProvider: 'supabase', supabaseAuthMode: 'account' },
      { userId: 'uid-2', email: 'alice@example.com', displayName: '' }
    );

    expect(policy.mode).toBe('account_password');
    expect(policy.accountDisplayName).toBe('alice@example.com');
  });

  it('requires sync passphrase when passphrase sync is enabled with a valid key', () => {
    const policy = resolveResetGuardPolicy({
      ...BASE_SETTINGS,
      syncProvider: 'supabase',
      supabaseAuthMode: 'passphrase',
      supabaseProfileId: 'my-secret-passphrase-1234',
    });

    expect(policy.mode).toBe('passphrase');
    expect(policy.willSyncAcrossDevices).toBe(true);
    expect(policy.syncScopeLabel).toBe('专属口令同步');
  });

  it('falls back to confirm phrase when passphrase mode has an incomplete key', () => {
    const policy = resolveResetGuardPolicy({
      ...BASE_SETTINGS,
      syncProvider: 'supabase',
      supabaseAuthMode: 'passphrase',
      supabaseProfileId: 'short',
    });

    expect(policy.mode).toBe('confirm_phrase');
    expect(policy.willSyncAcrossDevices).toBe(false);
    expect(policy.syncScopeLabel).toBeNull();
    expect(policy.requiredPhrase).toBe(RESET_CONFIRM_PHRASE);
  });

  it('uses confirm phrase with local scope when cloud sync is disabled', () => {
    const policy = resolveResetGuardPolicy(BASE_SETTINGS, {
      userId: 'uid-1',
      email: 'ryan@user.ebbinghaus.app',
      displayName: 'ryan',
    });

    expect(policy.mode).toBe('confirm_phrase');
    expect(policy.willSyncAcrossDevices).toBe(false);
    expect(policy.syncScopeLabel).toBeNull();
  });

  it('uses confirm phrase with cross-device warning when GitHub Gist sync is configured', () => {
    const policy = resolveResetGuardPolicy({
      ...BASE_SETTINGS,
      syncProvider: 'gist',
      gistToken: 'ghp_example_token',
    });

    expect(policy.mode).toBe('confirm_phrase');
    expect(policy.willSyncAcrossDevices).toBe(true);
    expect(policy.syncScopeLabel).toBe('GitHub Gist 同步');
  });

  it('uses confirm phrase without cross-device warning when supabase account is not logged in', () => {
    const policy = resolveResetGuardPolicy(
      { ...BASE_SETTINGS, syncProvider: 'supabase', supabaseAuthMode: 'account' },
      null
    );

    expect(policy.mode).toBe('confirm_phrase');
    expect(policy.willSyncAcrossDevices).toBe(false);
    expect(policy.syncScopeLabel).toBeNull();
  });
});

describe('verification helpers', () => {
  it('compares strings with timingSafeEqualString', () => {
    expect(timingSafeEqualString('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualString('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqualString('abc', 'abcd')).toBe(false);
  });

  it('verifies passphrase with trimmed equality and minimum length guard', () => {
    const expected = 'ebbinghaus-sync-key-2026';
    expect(verifyResetPassphrase(expected, expected)).toBe(true);
    expect(verifyResetPassphrase(`  ${expected}  `, expected)).toBe(true);
    expect(verifyResetPassphrase('wrong-key-2026', expected)).toBe(false);
    expect(verifyResetPassphrase('short', 'short')).toBe(false);
  });

  it('verifies confirm phrase accurately', () => {
    expect(verifyResetConfirmPhrase(RESET_CONFIRM_PHRASE)).toBe(true);
    expect(verifyResetConfirmPhrase(`  ${RESET_CONFIRM_PHRASE} `)).toBe(true);
    expect(verifyResetConfirmPhrase('重置')).toBe(false);
    expect(verifyResetConfirmPhrase('')).toBe(false);
  });

  it('detects network-related errors for offline fallback', () => {
    expect(isNetworkVerificationError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkVerificationError(new Error('NetworkError when attempting to fetch'))).toBe(true);
    expect(isNetworkVerificationError(new Error('Invalid login credentials'))).toBe(false);
    expect(isNetworkVerificationError('unknown')).toBe(false);
  });
});

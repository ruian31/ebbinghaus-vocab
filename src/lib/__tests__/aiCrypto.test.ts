import { describe, expect, it } from 'vitest';
import type { AiMnemonicConfig } from '../../types/vocab';
import {
  decryptAiConfig,
  deriveAccountVaultSecret,
  encryptAiConfig,
  generateNonExtractableLocalKey,
  isLocalSealedApiKey,
  isValidEncryptedAiConfigBlob,
  maskApiKey,
  sealLocalApiKeyWithKey,
  unsealLocalApiKeyWithKey,
} from '../aiCrypto';

const sampleConfig: AiMnemonicConfig = {
  provider: 'deepseek',
  protocol: 'openai',
  apiKey: 'sk-test-secret-key-123456',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  styles: ['root', 'phonetic'],
  corsMode: 'auto',
  updatedAt: 1700000123456,
};

describe('aiCrypto (AES-256-GCM + PBKDF2-SHA256)', () => {
  it('encrypts and decrypts AI config without exposing plaintext apiKey', async () => {
    const blob = await encryptAiConfig(sampleConfig, 'my-strong-secret', 'custom');
    expect(isValidEncryptedAiConfigBlob(blob)).toBe(true);
    expect(blob.keySource).toBe('custom');
    expect(blob.updatedAt).toBe(sampleConfig.updatedAt);
    expect(JSON.stringify(blob)).not.toContain(sampleConfig.apiKey);

    const restored = await decryptAiConfig(blob, 'my-strong-secret');
    expect(restored).toEqual(sampleConfig);
  });

  it('produces different ciphertext for identical input due to random salt and IV', async () => {
    const a = await encryptAiConfig(sampleConfig, 'same-passphrase', 'passphrase');
    const b = await encryptAiConfig(sampleConfig, 'same-passphrase', 'passphrase');
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects wrong passphrase when decrypting', async () => {
    const blob = await encryptAiConfig(sampleConfig, 'correct-pin', 'custom');
    await expect(decryptAiConfig(blob, 'wrong-pin')).rejects.toThrow(/口令不正确/);
  });

  it('rejects passphrases shorter than minimum length', async () => {
    await expect(encryptAiConfig(sampleConfig, '123', 'custom')).rejects.toThrow(/至少需要/);
  });

  it('derives deterministic non-plaintext account vault secret per userId + password', async () => {
    const s1 = await deriveAccountVaultSecret('user-1', 'my-login-password');
    const s2 = await deriveAccountVaultSecret('user-1', 'my-login-password');
    const sOtherUser = await deriveAccountVaultSecret('user-2', 'my-login-password');
    expect(s1).toBe(s2);
    expect(s1).not.toBe(sOtherUser);
    expect(s1).not.toContain('my-login-password');

    const blob = await encryptAiConfig(sampleConfig, s1, 'account');
    expect(blob.keySource).toBe('account');
    expect(await decryptAiConfig(blob, s2)).toEqual(sampleConfig);
  });

  it('seals and unseals local API key with a non-extractable AES-GCM CryptoKey', async () => {
    const deviceKey = await generateNonExtractableLocalKey();
    expect(deviceKey.extractable).toBe(false);

    const sealed = await sealLocalApiKeyWithKey('sk-proj-secret-987654', deviceKey);
    expect(isLocalSealedApiKey(sealed)).toBe(true);
    expect(sealed).not.toContain('sk-proj-secret-987654');

    const restored = await unsealLocalApiKeyWithKey(sealed, deviceKey);
    expect(restored).toBe('sk-proj-secret-987654');

    const otherKey = await generateNonExtractableLocalKey();
    await expect(unsealLocalApiKeyWithKey(sealed, otherKey)).rejects.toThrow();
  });

  it('masks API keys cleanly without leaking the secret middle', () => {
    expect(maskApiKey('AIzaSyABCDEF12349xQ2')).toBe('AIza••••9xQ2');
    expect(maskApiKey('sk-12345')).toBe('sk••••45');
    expect(maskApiKey('abc')).toBe('••••••');
    expect(maskApiKey('')).toBe('');
  });
});

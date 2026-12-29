import type { AiMnemonicConfig, EncryptedAiConfigBlob } from '../../types/vocab';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const ACCOUNT_VAULT_STORAGE_PREFIX = 'ebbinghaus-ai-vault-key:';
const LOCAL_SEAL_PREFIX = 'enc:v1:';

export const MIN_AI_SYNC_PASSPHRASE_LENGTH = 4;

export type AiConfigKeySource = EncryptedAiConfigBlob['keySource'];

export function isLocalSealedApiKey(value: string): boolean {
  return value.startsWith(LOCAL_SEAL_PREFIX);
}

/**
 * 将 API Key 脱敏为前后少量字符（例如 AIza••••9xQ2），用于界面安全展示，不回显明文
 */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
  }
  if (trimmed.length >= 6) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return '••••••';
}

/**
 * 生成一把不可导出（extractable: false）的本机 AES-256-GCM CryptoKey（供 IndexedDB 持久化使用）
 */
export async function generateNonExtractableLocalKey(): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  return subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function sealLocalApiKeyWithKey(
  plaintext: string,
  deviceKey: CryptoKey
): Promise<string> {
  const cleaned = plaintext.trim();
  if (!cleaned) return '';
  if (isLocalSealedApiKey(cleaned)) return cleaned;

  const subtle = getSubtleCrypto();
  const iv = new Uint8Array(IV_BYTES);
  globalThis.crypto.getRandomValues(iv);
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    deviceKey,
    new TextEncoder().encode(cleaned)
  );
  return `${LOCAL_SEAL_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function unsealLocalApiKeyWithKey(
  stored: string,
  deviceKey: CryptoKey
): Promise<string> {
  const trimmed = stored.trim();
  if (!trimmed) return '';
  if (!isLocalSealedApiKey(trimmed)) return trimmed;

  const rest = trimmed.slice(LOCAL_SEAL_PREFIX.length);
  const sepIdx = rest.indexOf(':');
  if (sepIdx <= 0) return '';

  const subtle = getSubtleCrypto();
  const iv = base64ToBytes(rest.slice(0, sepIdx));
  const ciphertext = base64ToBytes(rest.slice(sepIdx + 1));
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    deviceKey,
    ciphertext as BufferSource
  );
  return new TextDecoder().decode(decrypted).trim();
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('当前运行环境不支持 Web Crypto 加密接口（请使用 HTTPS 或现代浏览器）');
  }
  return globalThis.crypto.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isValidEncryptedAiConfigBlob(value: unknown): value is EncryptedAiConfigBlob {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.v === 1 &&
    obj.alg === 'AES-GCM' &&
    obj.kdf === 'PBKDF2-SHA256' &&
    typeof obj.iterations === 'number' &&
    obj.iterations >= 10_000 &&
    typeof obj.salt === 'string' &&
    obj.salt.length > 0 &&
    typeof obj.iv === 'string' &&
    obj.iv.length > 0 &&
    typeof obj.ciphertext === 'string' &&
    obj.ciphertext.length > 0 &&
    typeof obj.updatedAt === 'number' &&
    (obj.keySource === 'passphrase' ||
      obj.keySource === 'account' ||
      obj.keySource === 'gist' ||
      obj.keySource === 'custom')
  );
}

/**
 * 从账号登录密码与 userId 本地不可逆派生保险箱密钥（仅保存派生结果于本机，不存明文密码、不上传服务器）
 */
export async function deriveAccountVaultSecret(
  userId: string,
  password: string
): Promise<string> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`ebbinghaus-ai-vault:${userId}`),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}

export function saveAccountVaultSecret(userId: string, secret: string): void {
  if (!userId || !secret) return;
  try {
    localStorage.setItem(`${ACCOUNT_VAULT_STORAGE_PREFIX}${userId}`, secret);
  } catch {
    // ignore storage errors
  }
}

export function loadAccountVaultSecret(userId?: string | null): string {
  if (!userId) return '';
  try {
    return (localStorage.getItem(`${ACCOUNT_VAULT_STORAGE_PREFIX}${userId}`) || '').trim();
  } catch {
    return '';
  }
}

export function clearAccountVaultSecret(userId?: string | null): void {
  if (!userId) return;
  try {
    localStorage.removeItem(`${ACCOUNT_VAULT_STORAGE_PREFIX}${userId}`);
  } catch {
    // ignore storage errors
  }
}

/**
 * 使用 PBKDF2-SHA256 + AES-256-GCM 在本地端到端加密 AI 配置（服务端与传输链路永不接触明文 Key）
 */
export async function encryptAiConfig(
  config: AiMnemonicConfig,
  passphrase: string,
  keySource: AiConfigKeySource
): Promise<EncryptedAiConfigBlob> {
  const secret = passphrase.trim();
  if (secret.length < MIN_AI_SYNC_PASSPHRASE_LENGTH) {
    throw new Error(`加密口令至少需要 ${MIN_AI_SYNC_PASSPHRASE_LENGTH} 个字符`);
  }

  const subtle = getSubtleCrypto();
  const salt = new Uint8Array(SALT_BYTES);
  const iv = new Uint8Array(IV_BYTES);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(secret, salt, PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(config));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    v: 1,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: Math.max(1, config.updatedAt || Date.now()),
    keySource,
  };
}

/**
 * 使用对应口令在本地解密云端同步下来的 AI 配置密文
 */
export async function decryptAiConfig(
  blob: EncryptedAiConfigBlob,
  passphrase: string
): Promise<AiMnemonicConfig> {
  if (!isValidEncryptedAiConfigBlob(blob)) {
    throw new Error('加密配置格式无效');
  }
  const secret = passphrase.trim();
  if (!secret) {
    throw new Error('请输入加密口令以解锁云端 AI 配置');
  }

  const subtle = getSubtleCrypto();
  try {
    const salt = base64ToBytes(blob.salt);
    const iv = base64ToBytes(blob.iv);
    const ciphertext = base64ToBytes(blob.ciphertext);
    const key = await deriveAesKey(secret, salt, blob.iterations);
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const text = new TextDecoder().decode(decrypted);
    const parsed = JSON.parse(text) as AiMnemonicConfig;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.provider !== 'string') {
      throw new Error('解密结果结构无效');
    }
    return {
      ...parsed,
      updatedAt: Math.max(parsed.updatedAt || 0, blob.updatedAt || 0),
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('结构无效')) {
      throw err;
    }
    throw new Error('口令不正确或密文已损坏，无法解锁 AI 配置');
  }
}

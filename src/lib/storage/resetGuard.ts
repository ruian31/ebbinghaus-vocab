import type { UserSettings } from '../../types/vocab';
import { MIN_SYNC_KEY_LENGTH } from './sync';

export type ResetVerificationMode = 'account_password' | 'passphrase' | 'confirm_phrase';

/** 纯本地 / 未登录 / Gist 模式下需要手动输入的确认短语 */
export const RESET_CONFIRM_PHRASE = '重置进度';

export interface ResetGuardAuthInput {
  userId?: string | null;
  email?: string | null;
  displayName?: string | null;
}

export interface ResetGuardPolicy {
  mode: ResetVerificationMode;
  /** 本次重置是否会通过云同步传播并清空其他设备上的学习进度 */
  willSyncAcrossDevices: boolean;
  /** 开启跨端同步时的渠道说明 */
  syncScopeLabel: string | null;
  /** confirm_phrase 模式下要求输入的确认短语 */
  requiredPhrase: string;
  /** account_password 模式下展示的用户名 */
  accountDisplayName: string;
}

/**
 * 按当前同步与登录状态决定「重置全部学习进度」的验证等级：
 * 1. 已登录 Supabase 账号（account 模式） -> 验证账号登录密码
 * 2. 已启用专属口令同步（passphrase 模式且口令有效） -> 验证当前同步口令
 * 3. 纯本地 / 未登录 / GitHub Gist / 配置未就绪 -> 手动输入固定确认短语
 */
export function resolveResetGuardPolicy(
  settings: Pick<
    UserSettings,
    | 'syncProvider'
    | 'supabaseAuthMode'
    | 'supabaseUrl'
    | 'supabaseAnonKey'
    | 'supabaseProfileId'
    | 'gistToken'
  >,
  auth?: ResetGuardAuthInput | null
): ResetGuardPolicy {
  const provider = settings.syncProvider;
  const authMode = settings.supabaseAuthMode || 'account';
  const hasSupabaseServer = Boolean(
    settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim()
  );

  if (provider === 'supabase' && authMode === 'account' && auth?.userId && auth?.email) {
    return {
      mode: 'account_password',
      willSyncAcrossDevices: hasSupabaseServer,
      syncScopeLabel: hasSupabaseServer ? '账号云同步' : null,
      requiredPhrase: RESET_CONFIRM_PHRASE,
      accountDisplayName: (auth.displayName || auth.email).trim(),
    };
  }

  const passphrase = settings.supabaseProfileId.trim();
  if (provider === 'supabase' && authMode === 'passphrase' && passphrase.length >= MIN_SYNC_KEY_LENGTH) {
    return {
      mode: 'passphrase',
      willSyncAcrossDevices: hasSupabaseServer,
      syncScopeLabel: hasSupabaseServer ? '专属口令同步' : null,
      requiredPhrase: RESET_CONFIRM_PHRASE,
      accountDisplayName: '',
    };
  }

  const gistReady = provider === 'gist' && Boolean(settings.gistToken.trim());
  return {
    mode: 'confirm_phrase',
    willSyncAcrossDevices: gistReady,
    syncScopeLabel: gistReady ? 'GitHub Gist 同步' : null,
    requiredPhrase: RESET_CONFIRM_PHRASE,
    accountDisplayName: '',
  };
}

/**
 * 常量时间字符串比对，用于本机口令或派生密钥校验
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyResetPassphrase(input: string, expectedPassphrase: string): boolean {
  const trimmedInput = input.trim();
  const trimmedExpected = expectedPassphrase.trim();
  if (!trimmedInput || trimmedExpected.length < MIN_SYNC_KEY_LENGTH) return false;
  return timingSafeEqualString(trimmedInput, trimmedExpected);
}

export function verifyResetConfirmPhrase(
  input: string,
  requiredPhrase: string = RESET_CONFIRM_PHRASE
): boolean {
  return input.trim() === requiredPhrase.trim();
}

/**
 * 判断异常是否属于网络不可达（用于决定是否允许回退到本地已缓存的密码派生凭据校验）
 */
export function isNetworkVerificationError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('abort') ||
    msg.includes('timeout')
  );
}

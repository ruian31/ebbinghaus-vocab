import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech';
import type { AccentType, SpeakWordOptions, SpeechSource } from '../../types/vocab';
import { getNativeLiveReloadInfo, isNativeApp } from './native';

const YOUDAO_DICT_VOICE_ENDPOINT = 'https://dict.youdao.com/dictvoice';
const DEFAULT_REMOTE_TTS_ORIGIN = 'https://app.ebbinghaus-vocab.workers.dev';
const DEFAULT_ONLINE_AUDIO_TIMEOUT_MS = 2200;
const DEFAULT_ONLINE_SENTENCE_TIMEOUT_MS = 4000;
const MAX_AUDIO_CACHE_SIZE = 24;
const MEDIA_ERROR_COOLDOWN_MS = 5 * 60_000;
const TIMEOUT_COOLDOWN_MS = 15_000;
const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;
const MAX_ONLINE_WORD_LENGTH = 48;
const MAX_ONLINE_WORD_TOKENS = 4;
const MAX_ONLINE_SENTENCE_LENGTH = 240;

// 极短静音 WAV，用于 iOS / 微信 / 小红书 / B 站 WebView 首次手势解锁可复用 Audio 实例
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface SpeechAudioLike {
  src: string;
  preload: string;
  currentTime: number;
  paused: boolean;
  muted: boolean;
  volume: number;
  readyState: number;
  play(): Promise<void> | void;
  pause(): void;
  load?: () => void;
  removeAttribute?: (name: string) => void;
  setAttribute?: (name: string, value: string) => void;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface WeixinJSBridgeLike {
  invoke: (api: string, params: Record<string, unknown>, callback: () => void) => void;
}

export type SpeechPlaybackKind = 'word' | 'example';

export interface SpeechPlaybackState {
  isPlaying: boolean;
  kind: SpeechPlaybackKind | null;
  text: string;
  playbackId: number;
}

export interface SpeechWebCallbacks {
  onEnd?: () => void;
}

export interface SpeechRuntimeDeps {
  isNative: () => boolean;
  isOnline: () => boolean;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof globalThis.setTimeout>;
  clearTimeout: (id: ReturnType<typeof globalThis.setTimeout>) => void;
  createAudio: (url?: string) => SpeechAudioLike | null;
  speakNative: (text: string, accent: AccentType) => Promise<void>;
  stopNative: () => Promise<void>;
  speakWebSpeech: (text: string, accent: AccentType, callbacks?: SpeechWebCallbacks) => boolean;
  stopWebSpeech: () => void;
  getWeixinJSBridge: () => WeixinJSBridgeLike | null;
  maxCacheSize?: number;
  defaultTimeoutMs?: number;
}

export interface SpeechController {
  speakWord: (text: string, accent?: AccentType, options?: SpeakWordOptions) => boolean;
  speakExample: (text: string, accent?: AccentType, options?: SpeakWordOptions) => boolean;
  stopSpeaking: () => void;
  unlockSharedAudio: () => void;
  resetNetworkCircuit: () => void;
  clearAudioCache: () => void;
  getLastSpeechSource: () => SpeechSource | null;
  getPlaybackState: () => SpeechPlaybackState;
  subscribePlaybackState: (listener: () => void) => () => void;
}

/**
 * 规范化在线真人词典发音查询词：
 * - 折叠空白、剥离括号注释（如 "colour (US color)"）
 * - 遇到斜杠并列词条（如 "gas / gas station"、"a.m./p.m."）取首个主词条，避免词典接口 500
 */
export function normalizeOnlineAudioQuery(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  const withoutParens = collapsed.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const primary = withoutParens.includes('/')
    ? withoutParens.split('/')[0]?.trim() || withoutParens
    : withoutParens;
  return primary.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9.'-]+$/g, '').trim();
}

/**
 * 判断文本是否适合走在线真人词典发音（单词与常见 1~4 词短语）；
 * 完整英文例句或包含中文/句末标点的长文本直接走系统 TTS，避免无谓的接口失败等待。
 */
export function isEligibleForOnlineWordAudio(text: string): boolean {
  const query = normalizeOnlineAudioQuery(text);
  if (!query || query.length > MAX_ONLINE_WORD_LENGTH) return false;
  if (!/[a-zA-Z]/.test(query)) return false;
  if (/[\u4e00-\u9fff?!。！？；;,\n]/.test(query)) return false;
  const tokens = query.split(/\s+/).filter(Boolean);
  return tokens.length >= 1 && tokens.length <= MAX_ONLINE_WORD_TOKENS;
}

/**
 * 清洗待朗读的英文例句：
 * - 剥离词典中常见的释义补充注释（如 `(= ...)`、`（...）`）
 * - 规整空白与标点前多余空格，保留自然停顿标点以维持 TTS 语调
 */
export function normalizeExampleForSpeech(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed
    .replace(/\(\s*=[^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveRemoteTtsOrigin(): string {
  const candidates = [
    import.meta.env?.VITE_SITE_URL,
    import.meta.env?.VITE_DICT_REMOTE_BASE_URL,
  ];
  for (const raw of candidates) {
    const trimmed = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid URL
    }
  }
  return DEFAULT_REMOTE_TTS_ORIGIN;
}

/**
 * 构造同源英文例句语音代理地址（/api/tts，区分 en-GB 英音与 en-US 美音）：
 * - Web 端使用同源相对路径 `/api/tts?...`，自动兼容本地 Vite 开发与 Cloudflare Workers 线上环境
 * - 原生端作为原生 TTS 失败兜底时拼接线上站点域名，避免请求 https://localhost/api/tts
 */
export function buildOnlineSentencePronunciationUrl(
  text: string,
  accent: AccentType,
  options?: { baseOrigin?: string }
): string | null {
  const cleaned = normalizeExampleForSpeech(text);
  if (!cleaned || cleaned.length > MAX_ONLINE_SENTENCE_LENGTH) return null;
  if (!/[a-zA-Z]/.test(cleaned)) return null;
  if (/[\u4e00-\u9fff]/.test(cleaned)) return null;
  const query = `text=${encodeURIComponent(cleaned)}&accent=${encodeURIComponent(accent)}`;
  const origin = options?.baseOrigin ? options.baseOrigin.replace(/\/+$/, '') : '';
  return origin ? `${origin}/api/tts?${query}` : `/api/tts?${query}`;
}

/**
 * 判断当前播报状态是否精确匹配指定的单词或例句（自动复用相同的文本规整规则）
 */
export function isSpeechMatching(
  state: SpeechPlaybackState,
  kind: SpeechPlaybackKind,
  rawText: string
): boolean {
  if (!state.isPlaying || state.kind !== kind) return false;
  const normalized =
    kind === 'example' ? normalizeExampleForSpeech(rawText) : rawText.trim().replace(/\s+/g, ' ');
  return Boolean(normalized) && state.text === normalized;
}

/**
 * 构造在线真人发音音频地址（区分美音 en-US 与英音 en-GB）：
 * 使用国内 CDN 稳定且支持 HTTPS 直链播放的有道词典真人发音接口，兼容微信 / B 站 / 小红书 WebView。
 */
export function buildOnlinePronunciationUrl(text: string, accent: AccentType): string | null {
  if (!isEligibleForOnlineWordAudio(text)) return null;
  const query = normalizeOnlineAudioQuery(text);
  if (!query) return null;
  const voiceType = accent === 'en-GB' ? '1' : '2';
  return `${YOUDAO_DICT_VOICE_ENDPOINT}?audio=${encodeURIComponent(query)}&type=${voiceType}`;
}

export function isWeChatWebView(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '');
  return /MicroMessenger/i.test(ua);
}

export function isInAppWebView(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '');
  return /(MicroMessenger|BiliApp|xhs|discover|QQ\/|Weibo|aweme|BytedanceWebview)/i.test(ua);
}

export interface SpeechVoiceLike {
  name: string;
  lang: string;
  localService: boolean;
}

/**
 * 为 Web Speech API 选择最可靠的英文发音人：
 * - 优先选择同口音的本地语音（兼容 en-GB / en_GB）
 * - 避免在未安装本地英音包时误选 Chrome 远程 "Google UK English"（在无 Google 服务环境下会静默失败）
 * - 次选同口音的非 Google 语音，再回退到本地英文语音，确保离线/弱网下稳定发声
 */
export function selectWebSpeechVoice<T extends SpeechVoiceLike>(
  voices: readonly T[],
  accent: AccentType
): T | null {
  if (voices.length === 0) return null;
  const targetLang = accent.toLowerCase();
  const normLang = (lang: string) => lang.replace(/_/g, '-').toLowerCase();
  const isGoogleRemote = (v: SpeechVoiceLike) => !v.localService && /^google\b/i.test(v.name);

  return (
    voices.find((v) => normLang(v.lang) === targetLang && v.localService) ||
    voices.find((v) => normLang(v.lang) === targetLang && !isGoogleRemote(v)) ||
    voices.find((v) => normLang(v.lang).startsWith('en') && v.localService) ||
    voices.find((v) => normLang(v.lang).startsWith('en') && !isGoogleRemote(v)) ||
    voices.find((v) => normLang(v.lang) === targetLang) ||
    voices.find((v) => normLang(v.lang).startsWith('en')) ||
    null
  );
}

function defaultSpeakWithWebSpeech(
  text: string,
  accent: AccentType,
  callbacks?: SpeechWebCallbacks
): boolean {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (synth.paused && typeof synth.resume === 'function') {
      synth.resume();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = 0.94;
    utterance.pitch = 1;

    let ended = false;
    const notifyEnd = () => {
      if (ended) return;
      ended = true;
      callbacks?.onEnd?.();
    };
    utterance.onend = notifyEnd;
    utterance.onerror = notifyEnd;

    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const chosen = selectWebSpeechVoice(voices, accent);
    if (chosen) {
      utterance.voice = chosen;
      if (chosen.lang) {
        utterance.lang = chosen.lang;
      }
    }

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

function defaultStopWebSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function defaultCreateAudio(url?: string): SpeechAudioLike | null {
  if (typeof Audio === 'undefined') return null;
  try {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    if (url) {
      audio.src = url;
    }
    return audio;
  } catch {
    return null;
  }
}

function getWindowWeixinBridge(): WeixinJSBridgeLike | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { WeixinJSBridge?: WeixinJSBridgeLike }).WeixinJSBridge;
  if (candidate && typeof candidate.invoke === 'function') {
    return candidate;
  }
  return null;
}

function isNotAllowedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'NotAllowedError';
}

function safeResetAudioTime(audio: SpeechAudioLike): void {
  try {
    if (audio.readyState > 0 || audio.currentTime > 0) {
      audio.currentTime = 0;
    }
  } catch {
    // 某些 WebView 在音频尚未就绪时设置 currentTime 会抛 InvalidStateError
  }
}

function releaseAudioElement(audio: SpeechAudioLike): void {
  try {
    audio.pause();
    audio.removeAttribute?.('src');
    audio.src = '';
    audio.load?.();
  } catch {
    // ignore
  }
}

const nativeLangSupportCache = new Map<AccentType, boolean>();

async function defaultSpeakNative(text: string, accent: AccentType): Promise<void> {
  if (!nativeLangSupportCache.has(accent)) {
    try {
      const res = await TextToSpeech.isLanguageSupported({ lang: accent });
      nativeLangSupportCache.set(accent, Boolean(res?.supported));
    } catch {
      // 部分设备不支持 isLanguageSupported 查询，保持乐观直接尝试 speak
    }
  }
  if (nativeLangSupportCache.get(accent) === false) {
    throw new Error(`Native TTS language unsupported: ${accent}`);
  }
  await TextToSpeech.speak({
    text,
    lang: accent,
    rate: 0.94,
    pitch: 1.0,
    volume: 1.0,
    category: 'ambient',
    queueStrategy: QueueStrategy.Flush,
  });
}

export function createSpeechController(overrides: Partial<SpeechRuntimeDeps> = {}): SpeechController {
  const deps: SpeechRuntimeDeps = {
    isNative: isNativeApp,
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    now: () => Date.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    createAudio: defaultCreateAudio,
    speakNative: defaultSpeakNative,
    stopNative: () => TextToSpeech.stop(),
    speakWebSpeech: defaultSpeakWithWebSpeech,
    stopWebSpeech: defaultStopWebSpeech,
    getWeixinJSBridge: getWindowWeixinBridge,
    maxCacheSize: MAX_AUDIO_CACHE_SIZE,
    defaultTimeoutMs: DEFAULT_ONLINE_AUDIO_TIMEOUT_MS,
    ...overrides,
  };

  const maxCacheSize = Math.max(1, deps.maxCacheSize ?? MAX_AUDIO_CACHE_SIZE);
  const defaultTimeoutMs = Math.max(200, deps.defaultTimeoutMs ?? DEFAULT_ONLINE_AUDIO_TIMEOUT_MS);

  const audioCache = new Map<string, SpeechAudioLike>();
  const failedKeyUntil = new Map<string, number>();

  let activePlaybackId = 0;
  let activeAudio: SpeechAudioLike | null = null;
  let detachActiveListeners: (() => void) | null = null;
  let activeTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let webSpeechSafetyTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let sharedAudio: SpeechAudioLike | null = null;
  let sharedAudioUnlocked = false;
  let consecutiveOnlineFailures = 0;
  let circuitOpenUntil = 0;
  let lastSource: SpeechSource | null = null;

  const playbackListeners = new Set<() => void>();
  let playbackState: SpeechPlaybackState = {
    isPlaying: false,
    kind: null,
    text: '',
    playbackId: 0,
  };

  function emitPlaybackState(next: SpeechPlaybackState): void {
    if (
      playbackState.isPlaying === next.isPlaying &&
      playbackState.kind === next.kind &&
      playbackState.text === next.text &&
      playbackState.playbackId === next.playbackId
    ) {
      return;
    }
    playbackState = next;
    for (const listener of playbackListeners) {
      listener();
    }
  }

  function markPlaying(playbackId: number, kind: SpeechPlaybackKind, text: string): void {
    if (playbackId !== activePlaybackId) return;
    emitPlaybackState({ isPlaying: true, kind, text, playbackId });
  }

  function clearPlaying(expectedPlaybackId?: number): void {
    if (
      expectedPlaybackId !== undefined &&
      playbackState.playbackId !== expectedPlaybackId
    ) {
      return;
    }
    if (!playbackState.isPlaying) return;
    emitPlaybackState({
      isPlaying: false,
      kind: null,
      text: '',
      playbackId: playbackState.playbackId,
    });
  }

  function clearWebSpeechSafetyTimer(): void {
    if (webSpeechSafetyTimer !== null) {
      deps.clearTimeout(webSpeechSafetyTimer);
      webSpeechSafetyTimer = null;
    }
  }

  function clearActiveTimer(): void {
    if (activeTimer !== null) {
      deps.clearTimeout(activeTimer);
      activeTimer = null;
    }
  }

  function detachCurrentAudioListeners(): void {
    if (detachActiveListeners) {
      detachActiveListeners();
      detachActiveListeners = null;
    }
  }

  function stopCurrentOnlineAudio(): void {
    clearActiveTimer();
    detachCurrentAudioListeners();
    if (activeAudio) {
      try {
        activeAudio.pause();
      } catch {
        // ignore
      }
      safeResetAudioTime(activeAudio);
      activeAudio = null;
    }
  }

  function touchCacheEntry(key: string, audio: SpeechAudioLike): void {
    if (audioCache.has(key)) {
      audioCache.delete(key);
    }
    audioCache.set(key, audio);
    while (audioCache.size > maxCacheSize) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestAudio = audioCache.get(oldestKey);
      audioCache.delete(oldestKey);
      if (oldestAudio && oldestAudio !== activeAudio && oldestAudio !== sharedAudio) {
        releaseAudioElement(oldestAudio);
      }
    }
  }

  function evictCacheEntry(key: string, audio: SpeechAudioLike): void {
    if (audioCache.get(key) === audio) {
      audioCache.delete(key);
    }
    if (audio !== sharedAudio) {
      releaseAudioElement(audio);
    }
  }

  function recordOnlineFailure(cacheKey: string, cooldownMs: number): void {
    const now = deps.now();
    failedKeyUntil.set(cacheKey, now + cooldownMs);
    consecutiveOnlineFailures += 1;
    if (consecutiveOnlineFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      circuitOpenUntil = now + CIRCUIT_BREAKER_COOLDOWN_MS;
    }
  }

  function recordOnlineSuccess(cacheKey: string): void {
    failedKeyUntil.delete(cacheKey);
    consecutiveOnlineFailures = 0;
    circuitOpenUntil = 0;
    lastSource = 'online-audio';
  }

  function speakFallbackWebSpeech(
    text: string,
    accent: AccentType,
    playbackId: number,
    kind: SpeechPlaybackKind
  ): boolean {
    if (playbackId !== activePlaybackId) return false;
    stopCurrentOnlineAudio();
    clearWebSpeechSafetyTimer();
    const ok = deps.speakWebSpeech(text, accent, {
      onEnd: () => {
        if (playbackId !== activePlaybackId) return;
        clearWebSpeechSafetyTimer();
        clearPlaying(playbackId);
      },
    });
    if (ok) {
      lastSource = 'web-speech';
      markPlaying(playbackId, kind, text);
      // 兜底超时：防止部分浏览器偶发不触发 SpeechSynthesisUtterance.onend 导致指示器卡死
      const safetyMs = Math.min(18_000, Math.max(2_400, text.length * 130 + 1_600));
      webSpeechSafetyTimer = deps.setTimeout(() => {
        webSpeechSafetyTimer = null;
        clearPlaying(playbackId);
      }, safetyMs);
    } else {
      clearPlaying(playbackId);
    }
    return ok;
  }

  function canUseOnlineAudio(cacheKey: string, preferOnline: boolean): boolean {
    if (!preferOnline) return false;
    if (!deps.isOnline()) return false;
    const now = deps.now();
    if (circuitOpenUntil > now) return false;
    const failedUntil = failedKeyUntil.get(cacheKey);
    if (failedUntil !== undefined) {
      if (failedUntil > now) return false;
      failedKeyUntil.delete(cacheKey);
    }
    return true;
  }

  function getOrCreateSharedAudio(): SpeechAudioLike | null {
    if (!sharedAudio) {
      sharedAudio = deps.createAudio();
    }
    return sharedAudio;
  }

  function unlockSharedAudio(): void {
    if (sharedAudioUnlocked || activeAudio) return;
    const audio = getOrCreateSharedAudio();
    if (!audio) return;
    try {
      audio.muted = true;
      audio.volume = 0;
      audio.src = SILENT_WAV_DATA_URI;
      const playRes = audio.play();
      const finish = () => {
        sharedAudioUnlocked = true;
        if (activeAudio !== audio) {
          try {
            audio.pause();
          } catch {
            // ignore
          }
          audio.muted = false;
          audio.volume = 1;
        }
      };
      if (playRes && typeof playRes.then === 'function') {
        void playRes.then(finish).catch(() => {
          if (activeAudio !== audio) {
            audio.muted = false;
            audio.volume = 1;
          }
        });
      } else {
        finish();
      }
    } catch {
      audio.muted = false;
      audio.volume = 1;
    }
  }

  function playWithAudioElement(
    audio: SpeechAudioLike,
    cacheKey: string,
    url: string,
    cleanedText: string,
    accent: AccentType,
    playbackId: number,
    kind: SpeechPlaybackKind,
    timeoutMs: number,
    retryState: { triedWeixinBridge: boolean; triedSharedAudio: boolean }
  ): boolean {
    if (playbackId !== activePlaybackId) return false;

    stopCurrentOnlineAudio();
    activeAudio = audio;
    audio.muted = false;
    audio.volume = 1;
    markPlaying(playbackId, kind, cleanedText);

    if (audio === sharedAudio && audio.src !== url) {
      audio.src = url;
    } else {
      safeResetAudioTime(audio);
    }

    let settled = false;
    let started = false;

    const cleanupListeners = () => {
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      if (detachActiveListeners === cleanupListeners) {
        detachActiveListeners = null;
      }
    };

    const markStarted = () => {
      if (playbackId !== activePlaybackId) return;
      started = true;
      clearActiveTimer();
      recordOnlineSuccess(cacheKey);
      if (audio === sharedAudio) {
        sharedAudioUnlocked = true;
      }
    };

    const failAndFallback = (reason: 'error' | 'timeout') => {
      if (settled || playbackId !== activePlaybackId) return;
      settled = true;
      clearActiveTimer();
      cleanupListeners();
      if (activeAudio === audio) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
        activeAudio = null;
      }
      evictCacheEntry(cacheKey, audio);
      recordOnlineFailure(
        cacheKey,
        reason === 'timeout' ? TIMEOUT_COOLDOWN_MS : MEDIA_ERROR_COOLDOWN_MS
      );
      speakFallbackWebSpeech(cleanedText, accent, playbackId, kind);
    };

    const handleNotAllowed = () => {
      if (settled || playbackId !== activePlaybackId) return;
      clearActiveTimer();
      cleanupListeners();
      if (activeAudio === audio) {
        activeAudio = null;
      }

      // 1. 微信 WebView 下借助 WeixinJSBridge 回调解锁自动播放
      const bridge = deps.getWeixinJSBridge();
      if (bridge && !retryState.triedWeixinBridge) {
        retryState.triedWeixinBridge = true;
        try {
          bridge.invoke('getNetworkType', {}, () => {
            if (playbackId !== activePlaybackId) return;
            playWithAudioElement(
              audio,
              cacheKey,
              url,
              cleanedText,
              accent,
              playbackId,
              kind,
              timeoutMs,
              retryState
            );
          });
          return;
        } catch {
          // 继续走后续兜底
        }
      }

      // 2. 若可复用的 sharedAudio 已通过手势解锁，尝试切到 sharedAudio 播放（兼容 iOS WKWebView 切词自动朗读）
      if (!retryState.triedSharedAudio && sharedAudioUnlocked && sharedAudio && audio !== sharedAudio) {
        retryState.triedSharedAudio = true;
        playWithAudioElement(
          sharedAudio,
          cacheKey,
          url,
          cleanedText,
          accent,
          playbackId,
          kind,
          timeoutMs,
          retryState
        );
        return;
      }

      // 3. 仍被浏览器自动播放策略拦截时温和尝试系统 Web Speech，不污染失败缓存与熔断计数
      settled = true;
      speakFallbackWebSpeech(cleanedText, accent, playbackId, kind);
    };

    const onPlaying = () => {
      markStarted();
    };

    const onEnded = () => {
      if (playbackId !== activePlaybackId) return;
      settled = true;
      clearActiveTimer();
      cleanupListeners();
      if (activeAudio === audio) {
        activeAudio = null;
      }
      clearPlaying(playbackId);
    };

    const onError = () => {
      if (started) return;
      failAndFallback('error');
    };

    detachActiveListeners = cleanupListeners;
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    activeTimer = deps.setTimeout(() => {
      if (!started) {
        failAndFallback('timeout');
      }
    }, timeoutMs);

    try {
      const playRes = audio.play();
      if (playRes && typeof playRes.then === 'function') {
        void playRes
          .then(() => {
            if (playbackId !== activePlaybackId || settled) return;
            markStarted();
          })
          .catch((err: unknown) => {
            if (playbackId !== activePlaybackId || settled) return;
            if (isNotAllowedError(err)) {
              handleNotAllowed();
              return;
            }
            failAndFallback('error');
          });
      }
      return true;
    } catch (err) {
      if (isNotAllowedError(err)) {
        handleNotAllowed();
        return true;
      }
      failAndFallback('error');
      return true;
    }
  }

  function tryOnlineAudioOrFallback(
    cleanedText: string,
    accent: AccentType,
    playbackId: number,
    kind: SpeechPlaybackKind,
    options: SpeakWordOptions
  ): boolean {
    const preferOnline = options.preferOnline !== false;
    const timeoutMs = Math.max(
      200,
      options.timeoutMs ??
        (kind === 'example'
          ? Math.max(defaultTimeoutMs, DEFAULT_ONLINE_SENTENCE_TIMEOUT_MS)
          : defaultTimeoutMs)
    );
    const url =
      kind === 'example'
        ? buildOnlineSentencePronunciationUrl(
            cleanedText,
            accent,
            deps.isNative() && !getNativeLiveReloadInfo()
              ? { baseOrigin: resolveRemoteTtsOrigin() }
              : undefined
          )
        : buildOnlinePronunciationUrl(cleanedText, accent);
    if (!url) {
      return speakFallbackWebSpeech(cleanedText, accent, playbackId, kind);
    }

    const cacheKey =
      kind === 'example'
        ? `${accent}:s:${cleanedText.toLowerCase()}`
        : `${accent}:${normalizeOnlineAudioQuery(cleanedText).toLowerCase()}`;
    if (!canUseOnlineAudio(cacheKey, preferOnline)) {
      return speakFallbackWebSpeech(cleanedText, accent, playbackId, kind);
    }

    let audio = audioCache.get(cacheKey) ?? null;
    if (audio) {
      touchCacheEntry(cacheKey, audio);
    } else {
      audio = deps.createAudio(url);
      if (!audio) {
        return speakFallbackWebSpeech(cleanedText, accent, playbackId, kind);
      }
      touchCacheEntry(cacheKey, audio);
    }

    return playWithAudioElement(
      audio,
      cacheKey,
      url,
      cleanedText,
      accent,
      playbackId,
      kind,
      timeoutMs,
      {
        triedWeixinBridge: false,
        triedSharedAudio: false,
      }
    );
  }

  function startSpeech(
    cleaned: string,
    accent: AccentType,
    kind: SpeechPlaybackKind,
    options: SpeakWordOptions
  ): boolean {
    activePlaybackId += 1;
    const playbackId = activePlaybackId;

    stopCurrentOnlineAudio();
    clearWebSpeechSafetyTimer();
    deps.stopWebSpeech();
    clearPlaying();

    if (deps.isNative()) {
      lastSource = 'native-tts';
      markPlaying(playbackId, kind, cleaned);
      void deps
        .speakNative(cleaned, accent)
        .then(() => {
          clearPlaying(playbackId);
        })
        .catch(() => {
          if (playbackId !== activePlaybackId) return;
          // 原生 TTS 引擎缺失英文语音包或调用失败时，先尝试在线真人音频再回退 Web Speech
          const ok = tryOnlineAudioOrFallback(cleaned, accent, playbackId, kind, options);
          if (!ok) {
            clearPlaying(playbackId);
          }
        });
      return true;
    }

    return tryOnlineAudioOrFallback(cleaned, accent, playbackId, kind, options);
  }

  function speakWord(
    text: string,
    accent: AccentType = 'en-US',
    options: SpeakWordOptions = {}
  ): boolean {
    const cleaned = text.trim().replace(/\s+/g, ' ');
    if (!cleaned) return false;
    return startSpeech(cleaned, accent, 'word', options);
  }

  function speakExample(
    text: string,
    accent: AccentType = 'en-US',
    options: SpeakWordOptions = {}
  ): boolean {
    const cleaned = normalizeExampleForSpeech(text);
    if (!cleaned) return false;
    return startSpeech(cleaned, accent, 'example', options);
  }

  function stopSpeaking(): void {
    activePlaybackId += 1;
    stopCurrentOnlineAudio();
    clearWebSpeechSafetyTimer();
    if (deps.isNative()) {
      void deps.stopNative().catch(() => {});
    }
    deps.stopWebSpeech();
    clearPlaying();
  }

  function resetNetworkCircuit(): void {
    consecutiveOnlineFailures = 0;
    circuitOpenUntil = 0;
  }

  function clearAudioCache(): void {
    stopCurrentOnlineAudio();
    for (const audio of audioCache.values()) {
      if (audio !== sharedAudio) {
        releaseAudioElement(audio);
      }
    }
    audioCache.clear();
    failedKeyUntil.clear();
    resetNetworkCircuit();
  }

  return {
    speakWord,
    speakExample,
    stopSpeaking,
    unlockSharedAudio,
    resetNetworkCircuit,
    clearAudioCache,
    getLastSpeechSource: () => lastSource,
    getPlaybackState: () => playbackState,
    subscribePlaybackState: (listener: () => void) => {
      playbackListeners.add(listener);
      return () => {
        playbackListeners.delete(listener);
      };
    },
  };
}

const defaultController = createSpeechController();

let browserHooksInstalled = false;

function ensureBrowserSpeechHooks(): void {
  if (browserHooksInstalled || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  browserHooksInstalled = true;

  // 恢复网络连接时立即清除熔断状态，让在线真人发音即时恢复
  window.addEventListener('online', () => {
    defaultController.resetNetworkCircuit();
  });

  if (isNativeApp()) return;

  // 首次用户交互时静默解锁可复用 Audio，提升 iOS / 微信 / 小红书 / B 站 WebView 切词自动朗读成功率
  const handleFirstGesture = () => {
    defaultController.unlockSharedAudio();
    window.removeEventListener('pointerdown', handleFirstGesture);
    window.removeEventListener('touchstart', handleFirstGesture);
    window.removeEventListener('keydown', handleFirstGesture);
  };

  window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
  window.addEventListener('touchstart', handleFirstGesture, { passive: true });
  window.addEventListener('keydown', handleFirstGesture, { passive: true });

  if (isWeChatWebView()) {
    document.addEventListener(
      'WeixinJSBridgeReady',
      () => {
        defaultController.unlockSharedAudio();
      },
      { once: true }
    );
  }
}

/**
 * 跨端发音封装：
 * - 原生 App（Android / iOS）优先调用系统原生 TTS 引擎，失败时自动降级在线真人发音 / Web Speech API
 * - Web 端（含微信 / B 站 / 小红书内置 WebView）对单词与短语优先播放在线真人发音（区分美音/英音，
 *   带内存 LRU 缓存、超时保护与网络熔断），离线、长例句或加载异常时平滑回退浏览器 Web Speech API
 */
export function speakWord(
  text: string,
  accent: AccentType = 'en-US',
  options?: SpeakWordOptions
): boolean {
  ensureBrowserSpeechHooks();
  return defaultController.speakWord(text, accent, options);
}

/**
 * 朗读英文例句：自动清洗词典括号释义注释并遵循当前美/英音设置
 */
export function speakExample(
  text: string,
  accent: AccentType = 'en-US',
  options?: SpeakWordOptions
): boolean {
  ensureBrowserSpeechHooks();
  return defaultController.speakExample(text, accent, options);
}

export function stopSpeaking(): void {
  defaultController.stopSpeaking();
}

export function clearSpeechAudioCache(): void {
  defaultController.clearAudioCache();
}

export function getLastSpeechSource(): SpeechSource | null {
  return defaultController.getLastSpeechSource();
}

export function getSpeechPlaybackState(): SpeechPlaybackState {
  return defaultController.getPlaybackState();
}

export function subscribeSpeechPlaybackState(listener: () => void): () => void {
  return defaultController.subscribePlaybackState(listener);
}

// 浏览器环境下提前挂载一次轻量手势解锁与网络恢复监听，避免首次切词自动朗读被 WebView 拦截
ensureBrowserSpeechHooks();

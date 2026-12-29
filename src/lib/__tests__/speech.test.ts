import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildOnlinePronunciationUrl,
  buildOnlineSentencePronunciationUrl,
  createSpeechController,
  isEligibleForOnlineWordAudio,
  isInAppWebView,
  isSpeechMatching,
  isWeChatWebView,
  normalizeExampleForSpeech,
  normalizeOnlineAudioQuery,
  selectWebSpeechVoice,
  type SpeechAudioLike,
} from '../platform/speech';

class MockAudio implements SpeechAudioLike {
  src: string;
  preload = 'auto';
  currentTime = 0;
  paused = true;
  muted = false;
  volume = 1;
  readyState = 0;
  playCalls = 0;
  pauseCalls = 0;
  released = false;
  private listeners = new Map<string, Set<() => void>>();
  private playImpl: (audio: MockAudio) => Promise<void> | void;

  constructor(url = '', playImpl?: (audio: MockAudio) => Promise<void> | void) {
    this.src = url;
    this.playImpl =
      playImpl ??
      ((audio) => {
        audio.paused = false;
        audio.readyState = 4;
        return Promise.resolve();
      });
  }

  setPlayImpl(fn: (audio: MockAudio) => Promise<void> | void): void {
    this.playImpl = fn;
  }

  play(): Promise<void> | void {
    this.playCalls += 1;
    return this.playImpl(this);
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }

  removeAttribute(name: string): void {
    if (name === 'src') {
      this.src = '';
      this.released = true;
    }
  }

  load(): void {
    // noop
  }

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn();
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('speech query normalization & WebView detection', () => {
  it('normalizes slash variants, parenthetical notes, and punctuation cleanly', () => {
    expect(normalizeOnlineAudioQuery('  ephemeral  ')).toBe('ephemeral');
    expect(normalizeOnlineAudioQuery('gas / gas station')).toBe('gas');
    expect(normalizeOnlineAudioQuery('get better/worse')).toBe('get better');
    expect(normalizeOnlineAudioQuery('a.m./p.m.')).toBe('a.m.');
    expect(normalizeOnlineAudioQuery('at!@')).toBe('at');
    expect(normalizeOnlineAudioQuery('colour (US color)')).toBe('colour');
    expect(normalizeOnlineAudioQuery("don't")).toBe("don't");
  });

  it('distinguishes eligible words/phrases from full sentences and builds accent URLs', () => {
    expect(isEligibleForOnlineWordAudio('ephemeral')).toBe(true);
    expect(isEligibleForOnlineWordAudio('take care of')).toBe(true);
    expect(isEligibleForOnlineWordAudio('a piece of cake')).toBe(true);
    expect(isEligibleForOnlineWordAudio('The beauty of cherry blossoms is ephemeral.')).toBe(false);
    expect(isEligibleForOnlineWordAudio('你好世界')).toBe(false);
    expect(isEligibleForOnlineWordAudio('   ')).toBe(false);

    expect(buildOnlinePronunciationUrl('ephemeral', 'en-US')).toBe(
      'https://dict.youdao.com/dictvoice?audio=ephemeral&type=2'
    );
    expect(buildOnlinePronunciationUrl('ephemeral', 'en-GB')).toBe(
      'https://dict.youdao.com/dictvoice?audio=ephemeral&type=1'
    );
    expect(buildOnlinePronunciationUrl('gas / gas station', 'en-US')).toBe(
      'https://dict.youdao.com/dictvoice?audio=gas&type=2'
    );
    expect(
      buildOnlinePronunciationUrl('The beauty of cherry blossoms is ephemeral.', 'en-US')
    ).toBeNull();
  });

  it('detects WeChat, Bilibili, and Xiaohongshu in-app WebViews', () => {
    const wechatUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50';
    const biliUa = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 BiliApp/8100000';
    const xhsUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) discover/8.40.0';
    const chromeUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0';

    expect(isWeChatWebView(wechatUa)).toBe(true);
    expect(isInAppWebView(wechatUa)).toBe(true);
    expect(isWeChatWebView(biliUa)).toBe(false);
    expect(isInAppWebView(biliUa)).toBe(true);
    expect(isInAppWebView(xhsUa)).toBe(true);
    expect(isInAppWebView(chromeUa)).toBe(false);
  });
});

describe('createSpeechController', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('prefers online human audio on Web, distinguishes accents, and caches audio elements with LRU eviction', async () => {
    const created: MockAudio[] = [];
    const webSpeechCalls: Array<[string, string]> = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      maxCacheSize: 2,
      createAudio: (url) => {
        const audio = new MockAudio(url);
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text, accent) => {
        webSpeechCalls.push([text, accent]);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    expect(controller.speakWord('ephemeral', 'en-US')).toBe(true);
    await flushMicrotasks();

    expect(created).toHaveLength(1);
    expect(created[0].src).toBe('https://dict.youdao.com/dictvoice?audio=ephemeral&type=2');
    expect(created[0].playCalls).toBe(1);
    expect(controller.getLastSpeechSource()).toBe('online-audio');
    expect(webSpeechCalls).toHaveLength(0);

    // Repeat same word + accent hits in-memory cache and rewinds currentTime
    created[0].currentTime = 0.8;
    expect(controller.speakWord('Ephemeral', 'en-US')).toBe(true);
    await flushMicrotasks();
    expect(created).toHaveLength(1);
    expect(created[0].currentTime).toBe(0);
    expect(created[0].playCalls).toBe(2);

    // UK accent creates a distinct cached entry
    expect(controller.speakWord('ephemeral', 'en-GB')).toBe(true);
    await flushMicrotasks();
    expect(created).toHaveLength(2);
    expect(created[1].src).toBe('https://dict.youdao.com/dictvoice?audio=ephemeral&type=1');

    // Third entry evicts the oldest entry (en-US:ephemeral)
    expect(controller.speakWord('ubiquitous', 'en-US')).toBe(true);
    await flushMicrotasks();
    expect(created).toHaveLength(3);
    expect(created[0].released).toBe(true);
  });

  it('falls back to Web Speech on audio load error and caches failed key briefly', async () => {
    const created: MockAudio[] = [];
    const webSpeechCalls: Array<[string, string]> = [];
    let currentTimeMs = 10_000;

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      now: () => currentTimeMs,
      createAudio: (url) => {
        const audio = new MockAudio(url, () => new Promise<void>(() => {}));
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text, accent) => {
        webSpeechCalls.push([text, accent]);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    controller.speakWord('obscureword', 'en-US');
    created[0].emit('error');

    expect(webSpeechCalls).toEqual([['obscureword', 'en-US']]);
    expect(controller.getLastSpeechSource()).toBe('web-speech');
    expect(created[0].released).toBe(true);

    // Retrying same word within failure cooldown immediately uses Web Speech without network retry
    controller.speakWord('obscureword', 'en-US');
    expect(created).toHaveLength(1);
    expect(webSpeechCalls).toHaveLength(2);

    // After cooldown expires, online audio is attempted again
    currentTimeMs += 6 * 60_000;
    controller.speakWord('obscureword', 'en-US');
    expect(created).toHaveLength(2);
  });

  it('falls back to Web Speech when online audio stalls past timeoutMs', () => {
    vi.useFakeTimers();
    const created: MockAudio[] = [];
    const webSpeechCalls: Array<[string, string]> = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      defaultTimeoutMs: 1500,
      createAudio: (url) => {
        const audio = new MockAudio(url, () => new Promise<void>(() => {}));
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text, accent) => {
        webSpeechCalls.push([text, accent]);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    controller.speakWord('resilient', 'en-GB');
    expect(webSpeechCalls).toHaveLength(0);

    vi.advanceTimersByTime(1500);
    expect(webSpeechCalls).toEqual([['resilient', 'en-GB']]);
    expect(controller.getLastSpeechSource()).toBe('web-speech');
    expect(created[0].pauseCalls).toBeGreaterThanOrEqual(1);
  });

  it('opens circuit breaker after 3 consecutive failures and recovers on resetNetworkCircuit', () => {
    const created: MockAudio[] = [];
    const webSpeechCalls: string[] = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      createAudio: (url) => {
        const audio = new MockAudio(url, () => new Promise<void>(() => {}));
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    for (const w of ['one', 'two', 'three']) {
      controller.speakWord(w, 'en-US');
      created[created.length - 1].emit('error');
    }
    expect(created).toHaveLength(3);
    expect(webSpeechCalls).toEqual(['one', 'two', 'three']);

    // 4th word skips online audio immediately while circuit is open
    controller.speakWord('four', 'en-US');
    expect(created).toHaveLength(3);
    expect(webSpeechCalls).toEqual(['one', 'two', 'three', 'four']);

    // Online event / reset re-enables online audio immediately
    controller.resetNetworkCircuit();
    controller.speakWord('five', 'en-US');
    expect(created).toHaveLength(4);
  });

  it('skips online audio when offline, preferOnline is false, or reading full sentences', () => {
    const created: MockAudio[] = [];
    const webSpeechCalls: string[] = [];
    let online = false;

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => online,
      createAudio: (url) => {
        const audio = new MockAudio(url);
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    controller.speakWord('offline', 'en-US');
    expect(created).toHaveLength(0);
    expect(webSpeechCalls).toEqual(['offline']);

    online = true;
    controller.speakWord('manual', 'en-US', { preferOnline: false });
    expect(created).toHaveLength(0);
    expect(webSpeechCalls).toEqual(['offline', 'manual']);

    controller.speakWord('This is a full example sentence for reading aloud.', 'en-US');
    expect(created).toHaveLength(0);
    expect(webSpeechCalls).toHaveLength(3);
  });

  it('ignores stale errors or timeouts from superseded playback requests', () => {
    vi.useFakeTimers();
    const created: MockAudio[] = [];
    const webSpeechCalls: string[] = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      defaultTimeoutMs: 1200,
      createAudio: (url) => {
        const audio = new MockAudio(url, () => new Promise<void>(() => {}));
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    controller.speakWord('first', 'en-US');
    const firstAudio = created[0];

    controller.speakWord('second', 'en-US');
    const secondAudio = created[1];

    // Stale error on first audio must not trigger fallback
    firstAudio.emit('error');
    expect(webSpeechCalls).toHaveLength(0);

    // Second audio starts playing -> clears timeout
    secondAudio.emit('playing');
    vi.advanceTimersByTime(3000);
    expect(webSpeechCalls).toHaveLength(0);
    expect(controller.getLastSpeechSource()).toBe('online-audio');
  });

  it('recovers from NotAllowedError via WeixinJSBridge in WeChat WebView without polluting failure cache', async () => {
    const created: MockAudio[] = [];
    const bridgeInvokes: string[] = [];
    const webSpeechCalls: string[] = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      createAudio: (url) => {
        let attempts = 0;
        const audio = new MockAudio(url, () => {
          attempts += 1;
          if (attempts === 1) {
            const err = new Error('Autoplay blocked');
            err.name = 'NotAllowedError';
            return Promise.reject(err);
          }
          return Promise.resolve();
        });
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => ({
        invoke: (api, _params, cb) => {
          bridgeInvokes.push(api);
          cb();
        },
      }),
    });

    controller.speakWord('serendipity', 'en-US');
    await flushMicrotasks();

    expect(bridgeInvokes).toEqual(['getNetworkType']);
    expect(created[0].playCalls).toBe(2);
    expect(webSpeechCalls).toHaveLength(0);
    expect(controller.getLastSpeechSource()).toBe('online-audio');
  });

  it('recovers from NotAllowedError on autoSpeak by retrying on gesture-unlocked sharedAudio', async () => {
    const created: MockAudio[] = [];
    const webSpeechCalls: string[] = [];

    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => true,
      createAudio: (url) => {
        const audio = new MockAudio(url, (self) => {
          // Only the shared audio (created with empty url during unlock) is allowed by iOS WKWebView
          if (self === created[0]) {
            self.paused = false;
            self.readyState = 4;
            return Promise.resolve();
          }
          const err = new Error('Autoplay blocked');
          err.name = 'NotAllowedError';
          return Promise.reject(err);
        });
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    // Simulate first user gesture unlocking sharedAudio
    controller.unlockSharedAudio();
    await flushMicrotasks();

    controller.speakWord('eloquent', 'en-GB');
    await flushMicrotasks();

    expect(created).toHaveLength(2);
    expect(created[0].src).toBe('https://dict.youdao.com/dictvoice?audio=eloquent&type=1');
    expect(controller.getLastSpeechSource()).toBe('online-audio');
    expect(webSpeechCalls).toHaveLength(0);
  });

  it('keeps native TTS first on Capacitor App and falls back to online audio then Web Speech on failure', async () => {
    const nativeCalls: Array<[string, string]> = [];
    const created: MockAudio[] = [];
    const webSpeechCalls: string[] = [];
    let shouldNativeFail = false;

    const controller = createSpeechController({
      isNative: () => true,
      isOnline: () => true,
      speakNative: async (text, accent) => {
        nativeCalls.push([text, accent]);
        if (shouldNativeFail) {
          throw new Error('No English TTS voice installed');
        }
      },
      stopNative: async () => {},
      createAudio: (url) => {
        const audio = new MockAudio(url);
        created.push(audio);
        return audio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    // Normal native TTS success: no online request made
    controller.speakWord('native', 'en-US');
    await flushMicrotasks();
    expect(nativeCalls).toEqual([['native', 'en-US']]);
    expect(created).toHaveLength(0);
    expect(controller.getLastSpeechSource()).toBe('native-tts');

    // When native TTS fails, falls back to online human pronunciation
    shouldNativeFail = true;
    controller.speakWord('fallback', 'en-GB');
    await flushMicrotasks();
    expect(created).toHaveLength(1);
    expect(created[0].src).toBe('https://dict.youdao.com/dictvoice?audio=fallback&type=1');
    expect(controller.getLastSpeechSource()).toBe('online-audio');
    expect(webSpeechCalls).toHaveLength(0);

    // If online audio also errors on native, smoothly falls back to Web Speech
    const failingAudio = new MockAudio('', () => new Promise<void>(() => {}));
    const nativeFallbackController = createSpeechController({
      isNative: () => true,
      isOnline: () => true,
      speakNative: async () => {
        throw new Error('TTS unavailable');
      },
      stopNative: async () => {},
      createAudio: (url) => {
        failingAudio.src = url ?? '';
        return failingAudio;
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    nativeFallbackController.speakWord('lastresort', 'en-US');
    await flushMicrotasks();
    failingAudio.emit('error');
    expect(webSpeechCalls).toEqual(['lastresort']);
    expect(nativeFallbackController.getLastSpeechSource()).toBe('web-speech');
  });

  it('normalizes dictionary example glosses, prefers online accent audio for speakExample, and falls back to safe Web Speech voice', async () => {
    expect(
      normalizeExampleForSpeech(
        'The advice reflects the practical experience we have gained (= experience gained by doing something).'
      )
    ).toBe('The advice reflects the practical experience we have gained.');
    expect(normalizeExampleForSpeech('She is resilient（有韧性的） .')).toBe('She is resilient.');
    expect(normalizeExampleForSpeech('   ')).toBe('');

    expect(buildOnlineSentencePronunciationUrl('He teaches at that university.', 'en-GB')).toBe(
      '/api/tts?text=He%20teaches%20at%20that%20university.&accent=en-GB'
    );
    expect(
      buildOnlineSentencePronunciationUrl('Hi, Kelly. How are you?', 'en-GB', {
        baseOrigin: 'https://app.ebbinghaus-vocab.workers.dev/',
      })
    ).toBe(
      'https://app.ebbinghaus-vocab.workers.dev/api/tts?text=Hi%2C%20Kelly.%20How%20are%20you%3F&accent=en-GB'
    );
    expect(buildOnlineSentencePronunciationUrl('这是中文句子。', 'en-US')).toBeNull();

    // selectWebSpeechVoice 在无本地 en-GB 时应避开 Chrome 远程 Google UK English，优先本地英文语音
    const chromeVoices = [
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Google UK English Female', lang: 'en-GB', localService: false },
    ];
    expect(selectWebSpeechVoice(chromeVoices, 'en-GB')?.name).toBe('Samantha');

    // 本地存在 en_GB / en-GB 时优先选用本地英音
    const voicesWithLocalUk = [
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Daniel', lang: 'en_GB', localService: true },
      { name: 'Google UK English Female', lang: 'en-GB', localService: false },
    ];
    expect(selectWebSpeechVoice(voicesWithLocalUk, 'en-GB')?.name).toBe('Daniel');

    // Web 在线状态下，speakExample 优先使用在线英音/美音句子朗读，避免系统缺失英音包导致静默
    const createdOnline: MockAudio[] = [];
    const fallbackCalls: Array<[string, string]> = [];
    let isOnline = true;
    const controller = createSpeechController({
      isNative: () => false,
      isOnline: () => isOnline,
      createAudio: (url) => {
        const audio = new MockAudio(url);
        createdOnline.push(audio);
        return audio;
      },
      speakWebSpeech: (text, accent) => {
        fallbackCalls.push([text, accent]);
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    expect(
      controller.speakExample(
        'He teaches Esperanto at that university (= a synthetic language).',
        'en-GB'
      )
    ).toBe(true);
    await flushMicrotasks();
    expect(createdOnline).toHaveLength(1);
    expect(createdOnline[0].src).toBe(
      '/api/tts?text=He%20teaches%20Esperanto%20at%20that%20university.&accent=en-GB'
    );
    expect(controller.getLastSpeechSource()).toBe('online-audio');
    expect(fallbackCalls).toHaveLength(0);

    // 离线时平滑回退到 Web Speech
    isOnline = false;
    expect(controller.speakExample('He teaches at that university.', 'en-GB')).toBe(true);
    expect(fallbackCalls).toEqual([['He teaches at that university.', 'en-GB']]);
    expect(controller.getLastSpeechSource()).toBe('web-speech');
  });

  it('tracks real-time playback state across online audio, Web Speech onEnd, native TTS, and stopSpeaking', async () => {
    const created: MockAudio[] = [];
    let endWebSpeech: (() => void) | undefined;
    let resolveNative: (() => void) | undefined;
    let nativeMode = false;
    let onlineMode = true;

    const controller = createSpeechController({
      isNative: () => nativeMode,
      isOnline: () => onlineMode,
      createAudio: (url) => {
        const audio = new MockAudio(url);
        created.push(audio);
        return audio;
      },
      speakNative: () =>
        new Promise<void>((resolve) => {
          resolveNative = resolve;
        }),
      stopNative: async () => {},
      speakWebSpeech: (_text, _accent, callbacks) => {
        endWebSpeech = callbacks?.onEnd;
        return true;
      },
      stopWebSpeech: () => {},
      getWeixinJSBridge: () => null,
    });

    const stateChanges: boolean[] = [];
    const unsubscribe = controller.subscribePlaybackState(() => {
      stateChanges.push(controller.getPlaybackState().isPlaying);
    });

    // 1. Online audio for word: playing until 'ended' fires
    controller.speakWord('ephemeral', 'en-US');
    expect(isSpeechMatching(controller.getPlaybackState(), 'word', 'ephemeral')).toBe(true);
    expect(isSpeechMatching(controller.getPlaybackState(), 'example', 'ephemeral')).toBe(false);
    created[0].emit('ended');
    expect(controller.getPlaybackState().isPlaying).toBe(false);

    // 2. Web Speech for offline example sentence: matches cleaned gloss & clears on onEnd
    onlineMode = false;
    const rawExample = 'The beauty of cherry blossoms is ephemeral (= lasting for a short time).';
    controller.speakExample(rawExample, 'en-GB');
    expect(isSpeechMatching(controller.getPlaybackState(), 'example', rawExample)).toBe(true);
    endWebSpeech?.();
    expect(controller.getPlaybackState().isPlaying).toBe(false);

    // 3. Native TTS: stays playing until promise resolves, or clears immediately on stopSpeaking
    nativeMode = true;
    onlineMode = true;
    controller.speakExample('Keep going every day.', 'en-US');
    expect(isSpeechMatching(controller.getPlaybackState(), 'example', 'Keep going every day.')).toBe(
      true
    );
    resolveNative?.();
    await flushMicrotasks();
    expect(controller.getPlaybackState().isPlaying).toBe(false);

    controller.speakWord('resilient', 'en-US');
    expect(controller.getPlaybackState().isPlaying).toBe(true);
    controller.stopSpeaking();
    expect(controller.getPlaybackState().isPlaying).toBe(false);

    unsubscribe();
    expect(stateChanges.length).toBeGreaterThanOrEqual(6);
  });
});

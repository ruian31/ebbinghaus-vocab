/**
 * 极轻量 Web Audio API 交互微音效合成器（零外部音频素材，支持一键静音开关）
 * 专为拼写按键、错键反馈、字母提示与拼写完成调校清脆柔和的玻璃/机械手感音色。
 */

const SOUND_STORAGE_KEY = 'ebbinghaus-typing-sound-v1';
const AUTO_ADVANCE_STORAGE_KEY = 'ebbinghaus-spell-auto-advance-v1';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function readInitialEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function readInitialAutoAdvance(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUTO_ADVANCE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

let typingSoundEnabled = readInitialEnabled();
let spellAutoAdvanceEnabled = readInitialAutoAdvance();
const listeners = new Set<() => void>();
const autoAdvanceListeners = new Set<() => void>();

export function isTypingSoundEnabled(): boolean {
  return typingSoundEnabled;
}

export function setTypingSoundEnabled(next: boolean): void {
  if (typingSoundEnabled === next) return;
  typingSoundEnabled = next;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeTypingSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isSpellAutoAdvanceEnabled(): boolean {
  return spellAutoAdvanceEnabled;
}

export function setSpellAutoAdvanceEnabled(next: boolean): void {
  if (spellAutoAdvanceEnabled === next) return;
  spellAutoAdvanceEnabled = next;
  try {
    window.localStorage.setItem(AUTO_ADVANCE_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  for (const fn of autoAdvanceListeners) {
    fn();
  }
}

export function subscribeSpellAutoAdvance(listener: () => void): () => void {
  autoAdvanceListeners.add(listener);
  return () => {
    autoAdvanceListeners.delete(listener);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  try {
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getClickNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.018));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const env = Math.pow(1 - i / length, 2.8);
    data[i] = (Math.random() * 2 - 1) * env;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * 清脆玻璃机械按键音（输入正确字母时触发，带轻微音高自然起伏防机械重复感）
 */
export function playTypingKeySound(stepIndex = 0): void {
  if (!typingSoundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // 1. 短促高频键帽触底瞬态（带通滤波白噪）
    const noise = ctx.createBufferSource();
    noise.buffer = getClickNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400 + (stepIndex % 4) * 140, now);
    filter.Q.setValueAtTime(2.4, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.085, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.02);

    // 2. 极轻清脆玉石泛音（微幅上行五声阶感）
    const pentatonicOffsets = [0, 2, 4, 7, 9, 12];
    const semitone = pentatonicOffsets[stepIndex % pentatonicOffsets.length];
    const baseFreq = 660 * Math.pow(2, semitone / 12);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * 1.18, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.026);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.048, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.048);
  } catch {
    // ignore audio synthesis failures
  }
}

/**
 * 拼错字母时的柔和低频微顿音（不刺耳，清晰提示错误）
 */
export function playTypingErrorSound(): void {
  if (!typingSoundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.085);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  } catch {
    // ignore
  }
}

/**
 * 字母提示轻音
 */
export function playTypingHintSound(): void {
  if (!typingSoundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(698, now + 0.065);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  } catch {
    // ignore
  }
}

/**
 * 整词拼写完成时的清脆玻璃和弦
 */
export function playTypingCompleteSound(): void {
  if (!typingSoundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes = [880, 1108.73, 1318.51]; // A5 - C#6 - E6 明亮清透大三和弦
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.062 - idx * 0.008, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } catch {
    // ignore
  }
}

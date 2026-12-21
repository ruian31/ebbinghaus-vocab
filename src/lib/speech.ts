import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech';
import type { AccentType } from '../types/vocab';
import { isNativeApp } from './native';

function speakWithWebSpeech(text: string, accent: AccentType): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = 0.94;
    utterance.pitch = 1;

    const voices = synth.getVoices();
    if (voices.length > 0) {
      const exact = voices.find(
        (v) => v.lang.toLowerCase() === accent.toLowerCase() && v.localService
      );
      const fallback =
        exact ||
        voices.find((v) => v.lang.toLowerCase() === accent.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (fallback) {
        utterance.voice = fallback;
      }
    }

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/**
 * 跨端发音封装：
 * - 原生 App（Android / iOS）优先调用系统原生 TTS 引擎，彻底解决移动端 WebView 无声与音色缺失问题
 * - Web 浏览器与原生引擎不可用时平滑回退浏览器 Web Speech API
 */
export function speakWord(text: string, accent: AccentType = 'en-US'): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;

  if (isNativeApp()) {
    void TextToSpeech.speak({
      text: cleaned,
      lang: accent,
      rate: 0.94,
      pitch: 1.0,
      volume: 1.0,
      category: 'ambient',
      queueStrategy: QueueStrategy.Flush,
    }).catch(() => {
      speakWithWebSpeech(cleaned, accent);
    });
    return true;
  }

  return speakWithWebSpeech(cleaned, accent);
}

export function stopSpeaking(): void {
  if (isNativeApp()) {
    void TextToSpeech.stop().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

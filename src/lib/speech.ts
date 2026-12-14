import type { AccentType } from '../types/vocab';

/**
 * 封装浏览器原生 Web Speech API，实现免 Key 英/美音朗读
 */
export function speakWord(text: string, accent: AccentType = 'en-US'): boolean {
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

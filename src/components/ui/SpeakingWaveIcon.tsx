import { useSyncExternalStore } from 'react';
import {
  getSpeechPlaybackState,
  subscribeSpeechPlaybackState,
  type SpeechPlaybackState,
} from '../../lib/platform/speech';

/**
 * 订阅全局跨端语音播报状态（兼容在线音频 / Web Speech API / Capacitor 原生 TTS）
 */
export function useSpeechPlaybackState(): SpeechPlaybackState {
  return useSyncExternalStore(
    subscribeSpeechPlaybackState,
    getSpeechPlaybackState,
    getSpeechPlaybackState
  );
}

interface SpeakingWaveIconProps {
  className?: string;
}

/**
 * 原位替换 Volume2 的 3 根迷你音波动画图标（14×14px 基准，零布局跳动）
 */
export function SpeakingWaveIcon({ className = 'h-3.5 w-3.5' }: SpeakingWaveIconProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-end justify-center gap-[2px] py-[2px] ${className}`}
    >
      <span className="speech-wave-bar speech-wave-bar-1 h-full w-[2px] rounded-full bg-current" />
      <span className="speech-wave-bar speech-wave-bar-2 h-full w-[2px] rounded-full bg-current" />
      <span className="speech-wave-bar speech-wave-bar-3 h-full w-[2px] rounded-full bg-current" />
    </span>
  );
}

import { BookOpen, Headphones, Keyboard } from 'lucide-react';
import { motion } from 'motion/react';
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import type { StudyMode } from '../../../types/vocab';

interface StudyModeSwitchProps {
  mode: StudyMode;
  onChange: (nextMode: StudyMode) => void;
  className?: string;
}

const MODE_OPTIONS: ReadonlyArray<GlassTabOption<StudyMode> & { title: string }> = [
  {
    value: 'recall',
    label: '认词',
    icon: <BookOpen className="h-3.5 w-3.5" />,
    'aria-label': '认词模式：看单词回忆释义',
    title: '认词模式：看单词回忆释义',
  },
  {
    value: 'listen',
    label: '听音',
    icon: <Headphones className="h-3.5 w-3.5" />,
    'aria-label': '听音模式：听发音回忆拼写与释义',
    title: '听音模式：听发音回忆拼写与释义',
  },
  {
    value: 'spell',
    label: '拼写',
    icon: <Keyboard className="h-3.5 w-3.5" />,
    'aria-label': '拼写模式：看释义逐字母默写',
    title: '拼写模式：看释义逐字母默写',
  },
];

export function StudyModeSwitch({ mode, onChange, className = '' }: StudyModeSwitchProps) {
  const glass = useLiquidGlassEnabled();

  // 液态玻璃模式（桌面端 + 移动端统一）：使用原生 WebGL2 GlassTabs 折射滑动透镜，支持点击滑行与长按拖拽放大
  // 注意：GlassLens 直接读取 highlight 的 RGB 通道（忽略 alpha），因此高亮底色使用不透明亮透冷灰蓝 #3b475e，
  // 轨道使用半透明玻璃底，暗色下清晰通透且不发黑、不白块闪屏。
  if (glass) {
    return (
      <div data-no-stage-reveal="true" className={`flex w-full md:w-auto justify-center ${className}`}>
        <GlassTabs
          aria-label="学习模式切换"
          size="md"
          value={mode}
          onValueChange={onChange}
          options={MODE_OPTIONS}
          highlightClassName="bg-white dark:bg-[#3b475e] shadow-[0_1px_4px_rgba(15,23,42,0.1)]"
          className="w-full md:w-auto [&_[role=radio]]:flex-1 md:[&_[role=radio]]:flex-initial border border-black/[0.07] dark:border-white/[0.14] !bg-white/60 dark:!bg-white/[0.11] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_10px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_14px_rgba(0,0,0,0.22)]"
        />
      </div>
    );
  }

  // 经典轻量模式降级（.no-liquid-glass）
  return (
    <div
      role="radiogroup"
      aria-label="学习模式切换"
      data-no-stage-reveal="true"
      className={`relative inline-flex h-[38px] md:h-9 w-full md:w-auto items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/90 p-[3px] select-none ${className}`}
    >
      {MODE_OPTIONS.map((opt) => {
        const selected = opt.value === mode;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={opt['aria-label']}
            title={opt.title}
            onClick={(e) => {
              e.stopPropagation();
              if (!selected) {
                onChange(opt.value);
              }
            }}
            className={`relative inline-flex h-full flex-1 md:flex-initial items-center justify-center gap-1.5 rounded-full px-3 md:px-3.5 text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              selected
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {selected && (
              <motion.span
                layoutId="study-mode-active-pill"
                transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.65 }}
                className="absolute inset-0 rounded-full bg-[var(--bg-surface)] shadow-xs"
              />
            )}
            <span className="relative z-10 flex items-center">{opt.icon}</span>
            <span className="relative z-10 text-trim">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

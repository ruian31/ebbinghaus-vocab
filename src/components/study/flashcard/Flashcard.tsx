import {
  forwardRef,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, CheckCheck, GitBranch, Sparkles, Volume2 } from 'lucide-react';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  type GlassOptics,
} from '@/components/liquid-glass';
import type {
  AccentType,
  AiMnemonicConfig,
  AiMnemonicStyle,
  ShortcutMap,
  StudyMode,
  WordItem,
} from '../../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../../../lib/ui/shortcuts';
import { getRetryProgress } from '../../../lib/learning/ebbinghaus';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { triggerHapticImpact } from '../../../lib/platform/native';
import type { SpellingResultSummary } from '../../../lib/learning/spelling';
import { isSpeechMatching, speakExample, stopSpeaking } from '../../../lib/platform/speech';
import { tokenizeSentenceForLookup } from '../../../lib/dicts/wordRoots';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';
import { SpeakingWaveIcon, useSpeechPlaybackState } from '../../ui/SpeakingWaveIcon';
import { ListeningPrompt } from '../modes/ListeningPrompt';
import { MnemonicBox } from '../mnemonic/MnemonicBox';
import { SpellingPractice, type SpellInputBridge } from '../modes/SpellingPractice';
import type { WordDetailTab } from '../word-root';

export type CardTone = 'error' | 'warn' | 'info' | 'success';
export type CardBorderEmphasis = 'active' | 'hover';

/** 统一卡片与卡堆槽位高度：主流手机按视口自适应拉高消除短句滚动，弹层打开期间跟随冻结高度避免背景跳动 */
export const FLASHCARD_HEIGHT_CLASS =
  'h-[clamp(326px,calc(var(--app-viewport-h,100dvh)*0.47),408px)] md:h-[420px]';

const FLAT_BORDER_TONE_CLASS: Record<CardTone, Record<CardBorderEmphasis, string>> = {
  error: {
    active: '!border-rose-500/80 dark:!border-rose-400/90',
    hover: '!border-rose-500/55 dark:!border-rose-400/65',
  },
  warn: {
    active: '!border-amber-500/80 dark:!border-amber-400/90',
    hover: '!border-amber-500/55 dark:!border-amber-400/65',
  },
  info: {
    active: '!border-blue-500/80 dark:!border-blue-400/90',
    hover: '!border-blue-500/55 dark:!border-blue-400/65',
  },
  success: {
    active: '!border-emerald-500/80 dark:!border-emerald-400/90',
    hover: '!border-emerald-500/55 dark:!border-emerald-400/65',
  },
};

const GLASS_FALLBACK_BORDER_CLASS: Record<CardTone, Record<CardBorderEmphasis, string>> = {
  error: {
    active:
      '[&:not([data-glass-ready])]:!border-rose-500/80 dark:[&:not([data-glass-ready])]:!border-rose-400/90',
    hover:
      '[&:not([data-glass-ready])]:!border-rose-500/55 dark:[&:not([data-glass-ready])]:!border-rose-400/70',
  },
  warn: {
    active:
      '[&:not([data-glass-ready])]:!border-amber-500/80 dark:[&:not([data-glass-ready])]:!border-amber-400/90',
    hover:
      '[&:not([data-glass-ready])]:!border-amber-500/55 dark:[&:not([data-glass-ready])]:!border-amber-400/70',
  },
  info: {
    active:
      '[&:not([data-glass-ready])]:!border-blue-500/80 dark:[&:not([data-glass-ready])]:!border-blue-400/90',
    hover:
      '[&:not([data-glass-ready])]:!border-blue-500/55 dark:[&:not([data-glass-ready])]:!border-blue-400/70',
  },
  success: {
    active:
      '[&:not([data-glass-ready])]:!border-emerald-500/80 dark:[&:not([data-glass-ready])]:!border-emerald-400/90',
    hover:
      '[&:not([data-glass-ready])]:!border-emerald-500/55 dark:[&:not([data-glass-ready])]:!border-emerald-400/70',
  },
};

// Referentially stable per-(tone, emphasis) WebGL2 rim optics; outlineAlpha=0 eliminates any dark seam next to the outer halo.
const GLASS_BORDER_OPTICS: Record<CardTone, Record<CardBorderEmphasis, GlassOptics>> = {
  error: {
    active: {
      borderColor: '#f43f5e',
      borderAlpha: 0.85,
      borderWidth: 1.15,
      outlineAlpha: 0,
      dark: { borderColor: '#fb7185', borderAlpha: 0.94, outlineAlpha: 0 },
    },
    hover: {
      borderColor: '#f43f5e',
      borderAlpha: 0.62,
      borderWidth: 1.05,
      outlineAlpha: 0,
      dark: { borderColor: '#fb7185', borderAlpha: 0.74, outlineAlpha: 0 },
    },
  },
  warn: {
    active: {
      borderColor: '#f59e0b',
      borderAlpha: 0.85,
      borderWidth: 1.15,
      outlineAlpha: 0,
      dark: { borderColor: '#fbbf24', borderAlpha: 0.94, outlineAlpha: 0 },
    },
    hover: {
      borderColor: '#f59e0b',
      borderAlpha: 0.62,
      borderWidth: 1.05,
      outlineAlpha: 0,
      dark: { borderColor: '#fbbf24', borderAlpha: 0.74, outlineAlpha: 0 },
    },
  },
  info: {
    active: {
      borderColor: '#3b82f6',
      borderAlpha: 0.85,
      borderWidth: 1.15,
      outlineAlpha: 0,
      dark: { borderColor: '#60a5fa', borderAlpha: 0.94, outlineAlpha: 0 },
    },
    hover: {
      borderColor: '#3b82f6',
      borderAlpha: 0.62,
      borderWidth: 1.05,
      outlineAlpha: 0,
      dark: { borderColor: '#60a5fa', borderAlpha: 0.74, outlineAlpha: 0 },
    },
  },
  success: {
    active: {
      borderColor: '#10b981',
      borderAlpha: 0.85,
      borderWidth: 1.15,
      outlineAlpha: 0,
      dark: { borderColor: '#34d399', borderAlpha: 0.94, outlineAlpha: 0 },
    },
    hover: {
      borderColor: '#10b981',
      borderAlpha: 0.62,
      borderWidth: 1.05,
      outlineAlpha: 0,
      dark: { borderColor: '#34d399', borderAlpha: 0.74, outlineAlpha: 0 },
    },
  },
};

const INNER_GLOW_CLASS: Record<CardTone, string> = {
  error:
    'shadow-[inset_0_0_4px_0_rgba(244,63,94,0.45),inset_0_0_16px_-2px_rgba(244,63,94,0.18)] dark:shadow-[inset_0_0_4px_0_rgba(251,113,133,0.72),inset_0_0_16px_-2px_rgba(251,113,133,0.32)]',
  warn:
    'shadow-[inset_0_0_4px_0_rgba(245,158,11,0.45),inset_0_0_16px_-2px_rgba(245,158,11,0.18)] dark:shadow-[inset_0_0_4px_0_rgba(251,191,36,0.72),inset_0_0_16px_-2px_rgba(251,191,36,0.32)]',
  info:
    'shadow-[inset_0_0_4px_0_rgba(59,130,246,0.45),inset_0_0_16px_-2px_rgba(59,130,246,0.18)] dark:shadow-[inset_0_0_4px_0_rgba(96,165,250,0.72),inset_0_0_16px_-2px_rgba(96,165,250,0.32)]',
  success:
    'shadow-[inset_0_0_4px_0_rgba(16,185,129,0.45),inset_0_0_16px_-2px_rgba(16,185,129,0.18)] dark:shadow-[inset_0_0_4px_0_rgba(52,211,153,0.72),inset_0_0_16px_-2px_rgba(52,211,153,0.32)]',
};

const OUTER_GLOW_CLASS: Record<CardTone, string> = {
  error:
    'shadow-[0_0_14px_1px_rgba(244,63,94,0.38)] md:shadow-[0_0_10px_0_rgba(244,63,94,0.44),0_0_26px_2px_rgba(244,63,94,0.24),0_0_48px_4px_rgba(244,63,94,0.12)] dark:shadow-[0_0_16px_1px_rgba(251,113,133,0.58)] md:dark:shadow-[0_0_10px_0_rgba(251,113,133,0.72),0_0_28px_2px_rgba(251,113,133,0.42),0_0_52px_5px_rgba(251,113,133,0.22)]',
  warn:
    'shadow-[0_0_14px_1px_rgba(245,158,11,0.38)] md:shadow-[0_0_10px_0_rgba(245,158,11,0.44),0_0_26px_2px_rgba(245,158,11,0.24),0_0_48px_4px_rgba(245,158,11,0.12)] dark:shadow-[0_0_16px_1px_rgba(251,191,36,0.58)] md:dark:shadow-[0_0_10px_0_rgba(251,191,36,0.72),0_0_28px_2px_rgba(251,191,36,0.42),0_0_52px_5px_rgba(251,191,36,0.22)]',
  info:
    'shadow-[0_0_14px_1px_rgba(59,130,246,0.38)] md:shadow-[0_0_10px_0_rgba(59,130,246,0.44),0_0_26px_2px_rgba(59,130,246,0.24),0_0_48px_4px_rgba(59,130,246,0.12)] dark:shadow-[0_0_16px_1px_rgba(96,165,250,0.58)] md:dark:shadow-[0_0_10px_0_rgba(96,165,250,0.72),0_0_28px_2px_rgba(96,165,250,0.42),0_0_52px_5px_rgba(96,165,250,0.22)]',
  success:
    'shadow-[0_0_14px_1px_rgba(16,185,129,0.38)] md:shadow-[0_0_10px_0_rgba(16,185,129,0.44),0_0_26px_2px_rgba(16,185,129,0.24),0_0_48px_4px_rgba(16,185,129,0.12)] dark:shadow-[0_0_16px_1px_rgba(52,211,153,0.58)] md:dark:shadow-[0_0_10px_0_rgba(52,211,153,0.72),0_0_28px_2px_rgba(52,211,153,0.42),0_0_52px_5px_rgba(52,211,153,0.22)]',
};

export interface FlashcardProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'style' | 'className'> {
  word: WordItem;
  completedCount: number;
  totalCount: number;
  revealed: boolean;
  studyMode?: StudyMode;
  spellingSummary?: SpellingResultSummary | null;
  spellInputBridge?: SpellInputBridge;
  accent: AccentType;
  shortcuts: ShortcutMap;
  interactive?: boolean;
  useGlass?: boolean;
  dragging?: boolean;
  liveGlow?: boolean;
  borderTone?: CardTone | null;
  borderEmphasis?: CardBorderEmphasis;
  borderIntensity?: number;
  skipGlassBackdrop?: boolean;
  dimBody?: boolean;
  hideContent?: boolean;
  className?: string;
  style?: CSSProperties;
  onReveal?: () => void;
  onSpellingComplete?: (summary: SpellingResultSummary) => void;
  onSpellingAutoAdvance?: (summary: SpellingResultSummary) => void;
  onSpellingSkip?: (summary: SpellingResultSummary) => void;
  onMaster?: () => void;
  onHoverMaster?: (hovering: boolean) => void;
  onSpeak?: () => void;
  onSpeakExample?: (example: string) => void;
  onToggleAccent?: () => void;
  onSelectMnemonicIndex?: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic?: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt?: (wordId: string, index: number, text: string) => Promise<void>;
  aiConfig?: AiMnemonicConfig;
  onUpdateAiStyles?: (styles: AiMnemonicStyle[]) => Promise<void>;
  onOpenAiSettings?: () => void;
  onLookupWord?: (word: string, knownWord?: WordItem, initialTab?: WordDetailTab) => void;
}

const NOOP_ASYNC = async () => {};

export const Flashcard = forwardRef<HTMLDivElement, FlashcardProps>(function Flashcard(
  {
    word,
    completedCount,
    totalCount,
    revealed,
    studyMode = 'recall',
    spellingSummary = null,
    spellInputBridge,
    accent,
    shortcuts,
    interactive = true,
    useGlass = true,
    dragging = false,
    liveGlow = false,
    borderTone = null,
    borderEmphasis = 'active',
    borderIntensity,
    skipGlassBackdrop = true,
    dimBody = false,
    hideContent = false,
    className = '',
    style,
    onReveal,
    onSpellingComplete,
    onSpellingAutoAdvance,
    onSpellingSkip,
    onMaster,
    onHoverMaster,
    onSpeak,
    onSpeakExample,
    onToggleAccent,
    onSelectMnemonicIndex,
    onAppendMnemonic,
    onAppendMnemonics,
    onEditMnemonicAt,
    aiConfig,
    onUpdateAiStyles,
    onOpenAiSettings,
    onLookupWord,
    ...rest
  },
  ref
) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const speechState = useSpeechPlaybackState();
  const isSpeakingWord = interactive && isSpeechMatching(speechState, 'word', word.word);
  const isSpeakingExample =
    interactive && Boolean(word.example) && isSpeechMatching(speechState, 'example', word.example);

  const handleSpeakExample = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!word.example) return;
    triggerHapticImpact('light');
    if (isSpeakingExample) {
      stopSpeaking();
      return;
    }
    if (onSpeakExample) {
      onSpeakExample(word.example);
    } else {
      speakExample(word.example, accent);
    }
  };
  // 移动端可拖拽卡片改用纯 GPU 合成的半透明玻璃表面，避免整卡 WebGL2 大画布导致 120Hz 滑动掉帧与显存瓦片超限
  const useWebGLCard = glass && useGlass && !isMobile;

  const lastToneRef = useRef<CardTone | null>(borderTone);
  if (borderTone) {
    lastToneRef.current = borderTone;
  }
  const activeGlowTone = borderTone ?? lastToneRef.current;
  const fallbackGlowOpacity = borderTone
    ? Math.max(0, Math.min(1, borderIntensity ?? (borderEmphasis === 'hover' ? 0.65 : 1)))
    : 0;
  const useLiveGlow = dragging || liveGlow;
  const glowStyle: CSSProperties = {
    opacity: useLiveGlow ? (`var(--card-glow-opacity, ${fallbackGlowOpacity})` as unknown as number) : fallbackGlowOpacity,
  };
  const glowTransitionClass = useLiveGlow ? 'transition-none' : 'transition-opacity duration-200';
  const flatBorderClass =
    borderTone && !liveGlow ? FLAT_BORDER_TONE_CLASS[borderTone][borderEmphasis] : '';
  const glassFallbackBorderClass =
    borderTone && !liveGlow ? GLASS_FALLBACK_BORDER_CLASS[borderTone][borderEmphasis] : '';
  const glassBorderOptics =
    borderTone && !liveGlow ? GLASS_BORDER_OPTICS[borderTone][borderEmphasis] : undefined;
  const safeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;
  const revealKey = formatKeyCode(safeShortcuts.reveal);
  const speakKey = formatKeyCode(safeShortcuts.speak);
  const masterKey = safeShortcuts.master ? formatKeyCode(safeShortcuts.master) : '';
  const rootsKey = safeShortcuts.roots ? formatKeyCode(safeShortcuts.roots) : '';

  const retryProgress = getRetryProgress(word);
  const stageBadge = word.inSessionRetry
    ? '本轮巩固'
    : word.stage === 0
    ? '新词学习'
    : `第 ${word.stage} 阶段`;

  const displayProgress = `${Math.min(completedCount + 1, Math.max(1, totalCount))} / ${Math.max(1, totalCount)}`;
  const isListeningHidden = studyMode === 'listen' && !revealed;
  const isSpellingHidden = studyMode === 'spell' && !revealed;
  const activeSpellingBadge =
    revealed && spellingSummary && spellingSummary.wordId === word.id && !spellingSummary.skipped
      ? spellingSummary
      : null;
  const interactiveCursorClass = !interactive
    ? 'pointer-events-none'
    : revealed
    ? 'cursor-grab'
    : isSpellingHidden
    ? 'cursor-default'
    : 'cursor-pointer';

  const audioPillControl = useWebGLCard ? (
    interactive ? (
      <GlassButtonGroup
        size="sm"
        material="clear"
        aria-label="发音控制"
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <GlassButtonGroupItem
          title="点击切换美音/英音"
          onClick={(e) => {
            e.stopPropagation();
            onToggleAccent?.();
          }}
        >
          {accent === 'en-US' ? '美/英' : '英/美'}
        </GlassButtonGroupItem>
        <GlassButtonGroupSeparator />
        <GlassButtonGroupItem
          aria-label={isSpeakingWord ? '正在朗读单词' : '朗读单词'}
          title={`朗读发音 (${speakKey})`}
          onClick={(e) => {
            e.stopPropagation();
            onSpeak?.();
          }}
        >
          {isSpeakingWord ? (
            <SpeakingWaveIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
          ) : (
            <Volume2 />
          )}
        </GlassButtonGroupItem>
      </GlassButtonGroup>
    ) : (
      <div className="inline-flex h-7 items-center overflow-hidden rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)]/80 px-2.5 gap-2 text-[12px] leading-none">
        <span className="font-medium text-[var(--text-secondary)]">
          {accent === 'en-US' ? '美/英' : '英/美'}
        </span>
        <span className="h-3.5 w-[1px] bg-[var(--border-strong)]" />
        <Volume2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
      </div>
    )
  ) : (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex h-7 items-center overflow-hidden text-[12px] leading-none ${
        glass
          ? 'rounded-full border border-black/10 dark:border-white/18 bg-white/80 dark:bg-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_8px_rgba(15,23,42,0.06)]'
          : 'rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)]'
      }`}
    >
      <motion.button
        type="button"
        tabIndex={interactive ? 0 : -1}
        whileTap={interactive ? { scale: 0.93 } : undefined}
        onClick={(e) => {
          e.stopPropagation();
          onToggleAccent?.();
        }}
        title="点击切换美音/英音"
        className="inline-flex h-full items-center px-2.5 font-medium leading-none text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:bg-black/5 dark:active:bg-white/10 transition-colors cursor-pointer"
      >
        {accent === 'en-US' ? '美/英' : '英/美'}
      </motion.button>
      <span className="h-3.5 w-[1px] bg-[var(--border-strong)]" />
      <motion.button
        type="button"
        tabIndex={interactive ? 0 : -1}
        whileTap={interactive ? { scale: 0.88 } : undefined}
        onClick={(e) => {
          e.stopPropagation();
          onSpeak?.();
        }}
        aria-label={isSpeakingWord ? '正在朗读单词' : '朗读单词'}
        title={`朗读发音 (${speakKey})`}
        className={`inline-flex h-full items-center justify-center px-2.5 active:bg-black/5 dark:active:bg-white/10 transition-colors cursor-pointer ${
          isSpeakingWord
            ? 'text-[var(--accent)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--accent)]'
        }`}
      >
        {isSpeakingWord ? (
          <SpeakingWaveIcon className="h-3.5 w-3.5" />
        ) : (
          <Volume2 className="h-3.5 w-3.5" />
        )}
      </motion.button>
    </div>
  );

  const cardInner = (
    <>
      {/* Card Top Meta */}
      <div className="mb-2 md:mb-3 flex items-center justify-between gap-2 text-[12px] md:text-[12.5px] text-[var(--text-muted)]">
        <span className="truncate">
          {stageBadge}
          <span className="hidden md:inline"> · {displayProgress}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {word.inSessionRetry && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
              {retryProgress.target > 1 ? (
                <>
                  <span className="inline-flex items-center gap-1">
                    {Array.from({ length: retryProgress.target }, (_, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 w-1.5 rounded-full ${
                          idx < retryProgress.done
                            ? 'bg-emerald-500 dark:bg-emerald-400'
                            : 'bg-amber-500/35 dark:bg-amber-400/35'
                        }`}
                      />
                    ))}
                  </span>
                  <span>
                    巩固 {retryProgress.done}/{retryProgress.target}
                  </span>
                </>
              ) : (
                '短期重现'
              )}
            </span>
          )}
          {interactive && onMaster && (
            <motion.button
              type="button"
              data-no-drag="true"
              whileTap={{ scale: 0.94 }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseEnter={() => onHoverMaster?.(true)}
              onMouseLeave={() => onHoverMaster?.(false)}
              onBlur={() => onHoverMaster?.(false)}
              onClick={(e) => {
                e.stopPropagation();
                onHoverMaster?.(false);
                onMaster();
              }}
              title={`一键标熟 / 斩词：直接标记已掌握，后续不再复习${masterKey ? ` (${masterKey})` : ''}`}
              aria-label={`一键标熟「${word.word}」`}
              className={`inline-flex h-6.5 md:h-7 items-center gap-1 px-2 md:px-2.5 text-[11.5px] md:text-[12px] font-medium leading-none transition-colors cursor-pointer select-none ${
                glass
                  ? 'rounded-full border border-black/8 bg-white/65 text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] hover:border-emerald-500/45 hover:bg-emerald-500/12 hover:text-emerald-600 active:bg-emerald-500/18 dark:border-white/14 dark:bg-white/[0.08] dark:hover:border-emerald-400/45 dark:hover:bg-emerald-500/18 dark:hover:text-emerald-300'
                  : 'rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 text-[var(--text-secondary)] hover:border-emerald-500/45 hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:border-emerald-400/45 dark:hover:text-emerald-400'
              }`}
            >
              <CheckCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="text-trim">标熟</span>
              {masterKey && (
                <span className="hidden md:inline-flex h-[16px] min-w-[16px] items-center justify-center rounded bg-black/7 dark:bg-white/12 px-1 font-mono text-[10px] leading-none text-[var(--text-muted)]">
                  <span className="text-trim">{masterKey}</span>
                </span>
              )}
            </motion.button>
          )}
        </div>
      </div>

      {isListeningHidden ? (
        <ListeningPrompt
          key={`listen-${word.id}-${word.reviewCount}`}
          word={word}
          accent={accent}
          isSpeakingWord={isSpeakingWord}
          interactive={interactive}
          revealKey={revealKey}
          speakKey={speakKey}
          isMobile={isMobile}
          onSpeak={onSpeak}
          onToggleAccent={onToggleAccent}
        />
      ) : isSpellingHidden ? (
        <>
          {/* Spelling Prompt Header: Meaning + POS + Audio */}
          <div className="space-y-1.5 md:space-y-2">
            <p className="text-[17px] md:text-[21px] font-bold leading-snug tracking-[-0.015em] text-[var(--text-primary)] line-clamp-2">
              {word.meaning}
            </p>
            <div className="flex flex-wrap items-center gap-2 md:gap-2.5 text-[12.5px] md:text-[13.5px] text-[var(--text-secondary)]">
              {word.pos && <span>[{word.pos}]</span>}
              {word.phonetic && (
                <>
                  {word.pos && <span className="text-[var(--text-muted)]">·</span>}
                  <span className="font-mono text-[12px] md:text-[13px] opacity-85">{word.phonetic}</span>
                </>
              )}
              {audioPillControl}
            </div>
          </div>

          <div className="my-2.5 md:my-4 h-[1px] w-full shrink-0 bg-[var(--border-subtle)]" />

          <SpellingPractice
            key={`spell-${word.id}-${word.reviewCount}`}
            word={word}
            interactive={interactive}
            spellInputBridge={spellInputBridge}
            onComplete={(summary) => onSpellingComplete?.(summary)}
            onAutoAdvance={(summary) => onSpellingAutoAdvance?.(summary)}
            onSkipReveal={(summary) => {
              if (onSpellingSkip) {
                onSpellingSkip(summary);
              } else {
                onReveal?.();
              }
            }}
            onSpeak={onSpeak}
          />
        </>
      ) : (
        <>
          {/* Main Word (+ optional spelling completion badge & tap-for-roots trigger when revealed) */}
          <div className="flex flex-wrap items-baseline gap-2.5">
            {interactive && revealed && onLookupWord ? (
              <div className="inline-flex max-w-full flex-wrap items-baseline gap-1.5">
                <button
                  type="button"
                  data-drag-passthrough="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHapticImpact('light');
                    onLookupWord(word.word, word);
                  }}
                  title="点击查看单词详情（自动记住上次查看的词典或词根页签）"
                  className="group/word inline-flex max-w-full flex-wrap items-baseline text-left cursor-pointer"
                >
                  <h1 className="text-[26px] md:text-[36px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)] group-hover/word:text-[var(--accent)] transition-colors break-words">
                    {word.word}
                  </h1>
                </button>
                <button
                  type="button"
                  data-drag-passthrough="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHapticImpact('light');
                    onLookupWord(word.word, word, 'dict');
                  }}
                  title="查看英汉双解详细词典（英英释义、例句、搭配、同义词）"
                  className="inline-flex translate-y-[-2px] items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <BookOpen className="h-2.5 w-2.5 shrink-0" />
                  <span className="text-trim">词典</span>
                </button>
                <button
                  type="button"
                  data-drag-passthrough="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHapticImpact('light');
                    onLookupWord(word.word, word, 'roots');
                  }}
                  title={
                    rootsKey
                      ? `点击查看词根词缀与同根词（快捷键 ${rootsKey}）`
                      : '点击查看词根词缀与同根词'
                  }
                  className="group/roots inline-flex translate-y-[-2px] items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-black/[0.03] dark:bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <GitBranch className="h-2.5 w-2.5 shrink-0" />
                  <span className="text-trim">词根</span>
                  {rootsKey && (
                    <kbd className="hidden md:inline-flex items-center rounded bg-black/[0.06] dark:bg-white/[0.1] px-1 py-[1px] font-mono text-[10px] font-semibold leading-none text-[var(--text-secondary)] group-hover/roots:bg-[var(--accent)]/15 group-hover/roots:text-[var(--accent)]">
                      {rootsKey}
                    </kbd>
                  )}
                </button>
              </div>
            ) : (
              <h1 className="text-[26px] md:text-[36px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)] break-words">
                {word.word}
              </h1>
            )}
            {activeSpellingBadge && (
              <motion.span
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold leading-none ${
                  activeSpellingBadge.perfect
                    ? 'bg-emerald-500/14 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-amber-500/14 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                <Sparkles className="h-3 w-3 shrink-0" />
                <span>
                  {activeSpellingBadge.perfect
                    ? '一次拼对'
                    : `拼写完成${activeSpellingBadge.mistakes > 0 ? ` · 错${activeSpellingBadge.mistakes}` : ''}${
                        activeSpellingBadge.hints > 0 ? ` · 提示${activeSpellingBadge.hints}` : ''
                      }`}
                </span>
              </motion.span>
            )}
          </div>

          {/* Phonetic + POS + US/UK Audio Pill */}
          <div className="mt-1.5 md:mt-2.5 flex flex-wrap items-center gap-2 md:gap-2.5 text-[13px] md:text-[14px] text-[var(--text-secondary)]">
            {word.phonetic && <span className="font-mono text-[12.5px] md:text-[13.5px]">{word.phonetic}</span>}
            {word.phonetic && word.pos && <span className="text-[var(--text-muted)]">·</span>}
            {word.pos && <span>[{word.pos}]</span>}
            {audioPillControl}
          </div>

          {/* Hairline Divider */}
          <div className="my-3 md:my-4.5 h-[1px] w-full shrink-0 bg-[var(--border-subtle)]" />

          {/* Meaning, Example & Multi-Mnemonic Selector (Fixed-Height Region -> Zero RatingBar Jump) */}
          <div
            className={`flex flex-1 min-h-0 flex-col overflow-y-auto overscroll-contain pr-0.5 transition-opacity duration-200 ${
              interactive ? 'touch-pan-y' : ''
            } ${dimBody ? 'opacity-25' : 'opacity-100'}`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {revealed ? (
                <motion.div
                  key="revealed"
                  initial={interactive ? { opacity: 0, y: 5 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="my-auto space-y-2.5 md:space-y-3"
                >
                  <p className="text-[15.5px] md:text-[17px] font-medium leading-relaxed text-[var(--text-primary)]">
                    {word.meaning}
                  </p>

                  {word.example && (
                    <div className="space-y-0.5">
                      {interactive ? (
                        <div className="flex max-w-full items-start gap-1.5 py-0.5">
                          <button
                            type="button"
                            data-drag-passthrough="true"
                            onClick={handleSpeakExample}
                            title={isSpeakingExample ? '点击停止朗读' : '点击朗读例句'}
                            aria-label={isSpeakingExample ? '停止朗读例句' : `朗读例句：${word.example}`}
                            aria-pressed={isSpeakingExample}
                            className="mt-[2px] md:mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--accent)] active:scale-90 transition cursor-pointer"
                          >
                            {isSpeakingExample ? (
                              <SpeakingWaveIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {onLookupWord ? (
                            <p
                              className={`min-w-0 flex-1 text-[13px] md:text-[14px] italic leading-relaxed transition-colors ${
                                isSpeakingExample
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {tokenizeSentenceForLookup(word.example).map((token, idx) =>
                                token.lookupWord ? (
                                  <button
                                    key={`${token.lookupWord}-${idx}`}
                                    type="button"
                                    data-drag-passthrough="true"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      triggerHapticImpact('light');
                                      onLookupWord(token.lookupWord!);
                                    }}
                                    title={`点击查「${token.lookupWord}」词根词缀与翻译`}
                                    className="inline italic rounded-[4px] border-b border-dashed border-black/15 dark:border-white/18 px-[1px] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:bg-[var(--accent-soft)] active:text-[var(--accent)] transition-colors cursor-pointer"
                                  >
                                    {token.text}
                                  </button>
                                ) : (
                                  <span key={idx}>{token.text}</span>
                                )
                              )}
                            </p>
                          ) : (
                            <button
                              type="button"
                              data-drag-passthrough="true"
                              onClick={handleSpeakExample}
                              className={`min-w-0 flex-1 text-left text-[13px] md:text-[14px] italic leading-relaxed transition-colors cursor-pointer ${
                                isSpeakingExample
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {word.example}
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-[13px] md:text-[14px] italic leading-relaxed text-[var(--text-secondary)]">
                          {word.example}
                        </p>
                      )}
                      {word.exampleCn && (
                        <p
                          className={`text-[12px] md:text-[13px] leading-relaxed text-[var(--text-muted)] ${
                            interactive ? 'pl-6' : ''
                          }`}
                        >
                          （{word.exampleCn}）
                        </p>
                      )}
                    </div>
                  )}

                  {interactive ? (
                    <MnemonicBox
                      word={word}
                      aiConfig={aiConfig}
                      onSelectIndex={onSelectMnemonicIndex ?? NOOP_ASYNC}
                      onAppendMnemonic={onAppendMnemonic ?? NOOP_ASYNC}
                      onAppendMnemonics={onAppendMnemonics}
                      onEditMnemonicAt={onEditMnemonicAt ?? NOOP_ASYNC}
                      onUpdateAiStyles={onUpdateAiStyles}
                      onOpenAiSettings={onOpenAiSettings}
                    />
                  ) : null}
                </motion.div>
              ) : isMobile ? (
                <motion.div
                  key="hidden-mobile"
                  initial={interactive ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  className="flex h-full min-h-[108px] flex-col items-center justify-center py-3.5 text-center"
                >
                  {interactive && (
                    <span className="text-[12.5px] font-normal text-[var(--text-muted)] opacity-55">
                      回想一下它的释义与用法…
                    </span>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="hidden"
                  initial={interactive ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  className="flex h-full min-h-[108px] md:min-h-[140px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-black/[0.025] dark:bg-white/[0.03] py-3.5 text-center"
                >
                  <span className="text-[13.5px] md:text-[14px] font-medium text-[var(--text-secondary)]">
                    {`点击或按 ${revealKey} 查看释义`}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>
      )}
    </>
  );

  if (!glass) {
    return (
      <div
        ref={ref}
        style={style}
        aria-hidden={!interactive || undefined}
        data-flashcard-surface={interactive ? 'true' : undefined}
        className={`relative flex ${FLASHCARD_HEIGHT_CLASS} w-full flex-col rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 md:px-9 md:py-8 shadow-[var(--card-shadow)] will-change-transform select-none ${interactiveCursorClass} ${flatBorderClass} ${className}`}
        {...rest}
      >
        {activeGlowTone && (
          <>
            <span
              aria-hidden="true"
              style={glowStyle}
              className={`pointer-events-none absolute -inset-[1px] z-0 rounded-[20px] ${glowTransitionClass} ${OUTER_GLOW_CLASS[activeGlowTone]}`}
            />
            <span
              aria-hidden="true"
              style={glowStyle}
              className={`pointer-events-none absolute inset-0 z-0 rounded-[19px] ${glowTransitionClass} ${INNER_GLOW_CLASS[activeGlowTone]}`}
            />
          </>
        )}
        <div className="relative z-10 flex h-full w-full flex-col">
          {cardInner}
        </div>
      </div>
    );
  }

  if (useWebGLCard) {
    return (
      <div
        ref={ref}
        style={style}
        aria-hidden={!interactive || undefined}
        data-flashcard-surface={interactive ? 'true' : undefined}
        data-glass-skip={skipGlassBackdrop ? '' : undefined}
        className={`relative ${FLASHCARD_HEIGHT_CLASS} w-full rounded-[24px] will-change-transform select-none ${interactiveCursorClass} ${className}`}
        {...rest}
      >
        {activeGlowTone && (
          <span
            aria-hidden="true"
            data-glass-skip=""
            style={glowStyle}
            className={`pointer-events-none absolute inset-0 rounded-[24px] ${glowTransitionClass} ${OUTER_GLOW_CLASS[activeGlowTone]}`}
          />
        )}
        <GlassCard
          live={false}
          tint={0.68}
          blur={7}
          optics={glassBorderOptics}
          className={`relative flex h-full w-full flex-col rounded-[24px] px-5 py-4 md:px-9 md:py-8 ${glassFallbackBorderClass}`}
        >
          {activeGlowTone && (
            <span
              aria-hidden="true"
              data-glass-skip=""
              style={glowStyle}
              className={`pointer-events-none absolute -inset-[1px] z-0 rounded-[24px] ${glowTransitionClass} ${INNER_GLOW_CLASS[activeGlowTone]}`}
            />
          )}
          <div
            className={`relative z-10 flex h-full w-full flex-col transition-opacity duration-200 ${
              hideContent ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {cardInner}
          </div>
        </GlassCard>
      </div>
    );
  }

  // Mobile translucent Liquid-Glass-styled GPU card (and background deck cards): zero WebGL2 tile overhead for locked 120fps drag
  return (
    <div
      ref={ref}
      style={style}
      aria-hidden={!interactive || undefined}
      data-flashcard-surface={interactive ? 'true' : undefined}
      data-glass-skip={skipGlassBackdrop ? '' : undefined}
      className={`relative flex ${FLASHCARD_HEIGHT_CLASS} w-full flex-col rounded-[22px] md:rounded-[24px] border border-black/8 dark:border-white/18 px-5 py-4 md:px-9 md:py-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_12px_28px_-6px_rgba(15,23,42,0.12)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_14px_32px_-6px_rgba(0,0,0,0.45)] will-change-transform select-none ${
        interactive
          ? 'bg-white dark:bg-[#191e2a]'
          : 'bg-white dark:bg-[#1d2331]'
      } ${interactiveCursorClass} ${flatBorderClass} ${className}`}
      {...rest}
    >
      {activeGlowTone && (
        <>
          <span
            aria-hidden="true"
            data-glass-skip=""
            style={glowStyle}
            className={`pointer-events-none absolute -inset-[1px] z-0 rounded-[22px] md:rounded-[24px] ${glowTransitionClass} ${OUTER_GLOW_CLASS[activeGlowTone]}`}
          />
          <span
            aria-hidden="true"
            data-glass-skip=""
            style={glowStyle}
            className={`pointer-events-none absolute inset-0 z-0 rounded-[21px] md:rounded-[23px] ${glowTransitionClass} ${INNER_GLOW_CLASS[activeGlowTone]}`}
          />
        </>
      )}
      <div
        className={`relative z-10 flex h-full w-full flex-col transition-opacity duration-200 ${
          hideContent ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {cardInner}
      </div>
    </div>
  );
});

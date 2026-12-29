import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Eye, SlidersHorizontal } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { MobileRatingLayout, ReviewRating, ShortcutMap, StudyMode } from '../../../types/vocab';
import { DEFAULT_SHORTCUTS, formatKeyCode } from '../../../lib/ui/shortcuts';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';
import { triggerHapticSelection } from '../../../lib/platform/native';

interface RatingBarProps {
  revealed: boolean;
  studyMode?: StudyMode;
  /** 拼写模式停留揭晓时，根据客观拼写表现推荐的评分 */
  suggestedRating?: ReviewRating | null;
  shortcuts: ShortcutMap;
  mobileLayout?: MobileRatingLayout;
  onReveal: () => void;
  onRate: (rating: ReviewRating) => void;
  onHoverRating?: (rating: ReviewRating | null) => void;
}

interface RatingButtonConfig {
  rating: ReviewRating;
  action: 'rate1' | 'rate2' | 'rate3' | 'rate4';
  label: string;
  tintClass: string;
  dotClass: string;
  sliderTextClass: string;
  classicStyleClass: string;
  classicBadgeClass: string;
}

const BUTTONS: RatingButtonConfig[] = [
  {
    rating: 1,
    action: 'rate1',
    label: '忘记',
    tintClass: 'bg-rose-500 text-white',
    dotClass: 'bg-rose-500',
    sliderTextClass: 'text-rose-600 dark:text-rose-400',
    classicStyleClass:
      'bg-[#FDF2F2] border-[#F8D4D4] text-[#DC2626] hover:bg-[#FCE6E6] dark:bg-rose-500/12 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/20',
    classicBadgeClass:
      'bg-[#FDE2E2] text-[#B91C1C] dark:bg-rose-500/20 dark:text-rose-300',
  },
  {
    rating: 2,
    action: 'rate2',
    label: '模糊',
    tintClass: 'bg-amber-500 text-white',
    dotClass: 'bg-amber-500',
    sliderTextClass: 'text-amber-600 dark:text-amber-400',
    classicStyleClass:
      'bg-[#FEF7E8] border-[#F7DEAE] text-[#D97706] hover:bg-[#FDEFD4] dark:bg-amber-500/12 dark:border-amber-500/30 dark:text-amber-400 dark:hover:bg-amber-500/20',
    classicBadgeClass:
      'bg-[#FDEAC7] text-[#B45309] dark:bg-amber-500/20 dark:text-amber-300',
  },
  {
    rating: 3,
    action: 'rate3',
    label: '记得',
    tintClass: 'bg-blue-600 text-white',
    dotClass: 'bg-blue-600',
    sliderTextClass: 'text-blue-600 dark:text-blue-400',
    classicStyleClass:
      'bg-[#EEF5FF] border-[#C9DFFE] text-[#2563EB] hover:bg-[#E1EDFF] dark:bg-blue-500/12 dark:border-blue-500/30 dark:text-blue-400 dark:hover:bg-blue-500/20',
    classicBadgeClass:
      'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-blue-500/20 dark:text-blue-300',
  },
  {
    rating: 4,
    action: 'rate4',
    label: '简单',
    tintClass: 'bg-emerald-600 text-white',
    dotClass: 'bg-emerald-600',
    sliderTextClass: 'text-emerald-600 dark:text-emerald-400',
    classicStyleClass:
      'bg-[#EEFAF2] border-[#C2EBD1] text-[#16A34A] hover:bg-[#E0F5E8] dark:bg-emerald-500/12 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-500/20',
    classicBadgeClass:
      'bg-[#D1FAE5] text-[#15803D] dark:bg-emerald-500/20 dark:text-emerald-300',
  },
];

const BUTTON_BY_RATING: Record<ReviewRating, RatingButtonConfig> = {
  1: BUTTONS[0],
  2: BUTTONS[1],
  3: BUTTONS[2],
  4: BUTTONS[3],
};

const GRID_2X2_ORDER: ReviewRating[] = [2, 4, 1, 3];

// 移动端各评分栏布局的精确固有高度，确保未揭晓与已揭晓严格等高（卡片零跳动）
const MOBILE_LAYOUT_HEIGHT_CLASS: Record<MobileRatingLayout, string> = {
  grid2x2: 'h-[110px]',
  tiered: 'h-[98px]',
  row4: 'h-[48px]',
  slider: 'h-[52px]',
};

function triggerLightHaptic() {
  triggerHapticSelection();
}

interface MobileRatingSliderProps {
  glass: boolean;
  onRate: (rating: ReviewRating) => void;
  onHoverRating?: (rating: ReviewRating | null) => void;
}

function MobileRatingSlider({
  glass,
  onRate,
  onHoverRating,
}: MobileRatingSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const activeRatingRef = useRef<ReviewRating | null>(null);
  const [activeRating, setActiveRating] = useState<ReviewRating | null>(null);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    return () => {
      onHoverRating?.(null);
    };
  }, [onHoverRating]);

  const computeRatingFromX = (clientX: number): ReviewRating => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 3;
    const ratio = (clientX - rect.left) / rect.width;
    const idx = Math.max(0, Math.min(3, Math.floor(ratio * 4)));
    return (idx + 1) as ReviewRating;
  };

  const isOutsideCancelZone = (clientY: number): boolean => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const centerY = rect.top + rect.height / 2;
    return Math.abs(clientY - centerY) > 76;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!e.isPrimary) return;
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore capture failure
    }
    const next = computeRatingFromX(e.clientX);
    activeRatingRef.current = next;
    setActiveRating(next);
    setCancelled(false);
    onHoverRating?.(next);
    triggerLightHaptic();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const out = isOutsideCancelZone(e.clientY);
    setCancelled(out);
    if (out) {
      onHoverRating?.(null);
      return;
    }
    const next = computeRatingFromX(e.clientX);
    if (next !== activeRatingRef.current) {
      activeRatingRef.current = next;
      setActiveRating(next);
      onHoverRating?.(next);
      triggerLightHaptic();
    } else {
      onHoverRating?.(next);
    }
  };

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>, abort: boolean) => {
    if (pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const chosen = activeRatingRef.current;
    const wasCancelled = abort || isOutsideCancelZone(e.clientY);
    activeRatingRef.current = null;
    setActiveRating(null);
    setCancelled(false);
    onHoverRating?.(null);

    if (!wasCancelled && chosen !== null) {
      onRate(chosen);
    }
  };

  const activeConfig = activeRating ? BUTTON_BY_RATING[activeRating] : null;
  const activeIdx = activeRating ? activeRating - 1 : 0;

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label="单手滑动评分条"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishGesture(e, false)}
      onPointerCancel={(e) => finishGesture(e, true)}
      className={`relative grid h-[52px] w-full grid-cols-4 overflow-hidden rounded-2xl select-none touch-none cursor-pointer ${
        glass
          ? 'border border-black/10 bg-white/72 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_6px_18px_rgba(0,0,0,0.08)] dark:border-white/14 dark:bg-[#1a1f2e]/80 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_8px_22px_rgba(0,0,0,0.28)]'
          : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xs'
      }`}
    >
      {/* Sliding active indicator pill */}
      {activeConfig && (
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{
            x: `${activeIdx * 100}%`,
            opacity: cancelled ? 0.25 : 1,
            scale: cancelled ? 0.94 : 1,
          }}
          transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.6 }}
          className="pointer-events-none absolute inset-y-1 left-0 w-1/4 px-1"
        >
          <div className={`h-full w-full rounded-xl shadow-sm ${activeConfig.tintClass}`} />
        </motion.div>
      )}

      {/* Segment labels */}
      {BUTTONS.map((btn, idx) => {
        const isSelected = activeRating === btn.rating && !cancelled;
        return (
          <div
            key={btn.rating}
            className={`relative z-10 flex items-center justify-center transition-colors ${
              idx > 0 ? 'border-l border-[var(--border-subtle)]/60' : ''
            } ${isSelected ? 'text-white' : btn.sliderTextClass}`}
          >
            <span className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold leading-none">
              {!isSelected && (
                <span className={`h-1.5 w-1.5 rounded-full ${btn.dotClass} opacity-80`} />
              )}
              <span className="text-trim">{btn.label}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function RatingBar({
  revealed,
  studyMode = 'recall',
  suggestedRating = null,
  shortcuts,
  mobileLayout = 'grid2x2',
  onReveal,
  onRate,
  onHoverRating,
}: RatingBarProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const [manualOverride, setManualOverride] = useState(false);
  const safe = shortcuts ?? DEFAULT_SHORTCUTS;

  useEffect(() => {
    if (!revealed || !suggestedRating) {
      setManualOverride(false);
    }
  }, [revealed, suggestedRating]);
  const revealKey = studyMode === 'spell' ? 'Enter' : formatKeyCode(safe.reveal);
  const desktopRevealLabel =
    studyMode === 'listen'
      ? '揭晓单词与释义'
      : studyMode === 'spell'
      ? '跳过拼写 · 查看答案'
      : '查看释义';
  const mobileRevealLabel =
    studyMode === 'listen'
      ? '轻点屏幕揭晓单词与释义'
      : studyMode === 'spell'
      ? '跳过拼写，查看完整答案'
      : '轻点屏幕查看释义';

  const handleRateClick = (rating: ReviewRating) => {
    onHoverRating?.(null);
    onRate(rating);
  };

  const renderClassicButton = (
    btn: RatingButtonConfig,
    opts?: {
      heightClass?: string;
      radiusClass?: string;
      textClass?: string;
      spanClass?: string;
      showShortcut?: boolean;
    }
  ) => (
    <motion.button
      key={btn.rating}
      type="button"
      whileTap={{ scale: 0.96 }}
      onMouseEnter={() => onHoverRating?.(btn.rating)}
      onMouseLeave={() => onHoverRating?.(null)}
      onBlur={() => onHoverRating?.(null)}
      onClick={() => handleRateClick(btn.rating)}
      className={`flex items-center justify-center gap-2 border font-medium leading-none transition-colors cursor-pointer select-none ${
        opts?.heightClass ?? 'min-h-[46px] md:min-h-[48px]'
      } ${opts?.radiusClass ?? 'rounded-xl'} ${
        opts?.textClass ?? 'px-2 md:px-4 text-[14px] md:text-[14.5px]'
      } ${opts?.spanClass ?? ''} ${btn.classicStyleClass}`}
    >
      <span className="text-trim font-semibold">{btn.label}</span>
      {opts?.showShortcut && (
        <span
          className={`hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded px-1.5 text-[11px] font-mono ${btn.classicBadgeClass}`}
        >
          <span className="text-trim">{formatKeyCode(safe[btn.action])}</span>
        </span>
      )}
    </motion.button>
  );

  const renderGlassButton = (
    btn: RatingButtonConfig,
    opts?: {
      size?: 'sm' | 'md' | 'lg';
      extraClass?: string;
      showShortcut?: boolean;
    }
  ) => (
    <GlassButton
      key={btn.rating}
      size={opts?.size ?? 'lg'}
      material="tinted"
      onMouseEnter={() => onHoverRating?.(btn.rating)}
      onMouseLeave={() => onHoverRating?.(null)}
      onBlur={() => onHoverRating?.(null)}
      onClick={() => handleRateClick(btn.rating)}
      className={`w-full ${btn.tintClass} ${opts?.extraClass ?? '!px-2 md:!px-4'}`}
    >
      <span className="inline-flex items-center gap-2 leading-none">
        <span className="text-trim">{btn.label}</span>
        {opts?.showShortcut && (
          <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md bg-white/22 px-1.5 text-[11px] font-mono leading-none text-white">
            <span className="text-trim">{formatKeyCode(safe[btn.action])}</span>
          </span>
        )}
      </span>
    </GlassButton>
  );

  const renderRatingControls = () => {
    if (suggestedRating && !manualOverride) {
      const btn = BUTTON_BY_RATING[suggestedRating];
      const actionText =
        suggestedRating === 1
          ? `记为「${btn.label}」· 加入巩固`
          : `记为「${btn.label}」· 下一词`;

      return (
        <div
          className={`flex w-full items-center gap-2.5 ${
            isMobile ? 'h-full' : ''
          }`}
        >
          {glass ? (
            <>
              <GlassButton
                size="lg"
                material="tinted"
                onMouseEnter={() => onHoverRating?.(suggestedRating)}
                onMouseLeave={() => onHoverRating?.(null)}
                onBlur={() => onHoverRating?.(null)}
                onClick={() => handleRateClick(suggestedRating)}
                className={`flex-1 ${btn.tintClass} ${isMobile ? '!h-[50px] !rounded-2xl' : ''}`}
              >
                <span className="inline-flex items-center gap-2 leading-none">
                  <span className="text-trim">{actionText}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 opacity-90" />
                  <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md bg-white/22 px-1.5 text-[11px] font-mono leading-none text-white">
                    <span className="text-trim">Enter</span>
                  </span>
                </span>
              </GlassButton>
              <GlassButton
                size="lg"
                material="clear"
                icon={<SlidersHorizontal />}
                iconPosition="start"
                onClick={() => {
                  onHoverRating?.(null);
                  setManualOverride(true);
                }}
                title="展开全部 4 档评分手动改评"
                className={`shrink-0 ${isMobile ? '!h-[50px] !rounded-2xl !px-3.5' : '!px-3.5'}`}
              >
                <span className="text-trim">改评</span>
              </GlassButton>
            </>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onMouseEnter={() => onHoverRating?.(suggestedRating)}
                onMouseLeave={() => onHoverRating?.(null)}
                onBlur={() => onHoverRating?.(null)}
                onClick={() => handleRateClick(suggestedRating)}
                className={`flex flex-1 items-center justify-center gap-2 border font-semibold leading-none transition-colors cursor-pointer select-none ${
                  isMobile
                    ? 'h-[50px] rounded-2xl px-4 text-[15px]'
                    : 'h-[48px] rounded-xl px-4 text-[14.5px]'
                } ${btn.classicStyleClass}`}
              >
                <span className="text-trim">{actionText}</span>
                <ArrowRight className="h-4 w-4 shrink-0 opacity-85" />
                <span
                  className={`hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded px-1.5 text-[11px] font-mono ${btn.classicBadgeClass}`}
                >
                  <span className="text-trim">Enter</span>
                </span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  onHoverRating?.(null);
                  setManualOverride(true);
                }}
                title="展开全部 4 档评分手动改评"
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer select-none ${
                  isMobile
                    ? 'h-[50px] rounded-2xl px-3.5 text-[14px]'
                    : 'h-[48px] rounded-xl px-3.5 text-[13.5px]'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" />
                <span className="text-trim">改评</span>
              </motion.button>
            </>
          )}
        </div>
      );
    }

    // Desktop always keeps the classic 4-column bar with keyboard shortcut badges
    if (!isMobile || mobileLayout === 'row4') {
      return (
        <div className="grid grid-cols-4 gap-2.5 md:gap-3.5">
          {BUTTONS.map((btn) =>
            glass
              ? renderGlassButton(btn, { showShortcut: !isMobile })
              : renderClassicButton(btn, {
                  heightClass: 'h-[48px]',
                  showShortcut: !isMobile,
                })
          )}
        </div>
      );
    }

    if (mobileLayout === 'grid2x2') {
      return (
        <div className="grid grid-cols-2 gap-2.5">
          {GRID_2X2_ORDER.map((rating) => {
            const btn = BUTTON_BY_RATING[rating];
            return glass
              ? renderGlassButton(btn, {
                  size: 'lg',
                  extraClass: '!h-[50px] !rounded-2xl !px-3',
                })
              : renderClassicButton(btn, {
                  heightClass: 'h-[50px]',
                  radiusClass: 'rounded-2xl',
                  textClass: 'px-3 text-[15px]',
                });
          })}
        </div>
      );
    }

    if (mobileLayout === 'tiered') {
      const secondary: ReviewRating[] = [2, 4];
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {secondary.map((rating) => {
              const btn = BUTTON_BY_RATING[rating];
              return glass
                ? renderGlassButton(btn, {
                    size: 'md',
                    extraClass: '!h-[38px] !rounded-xl !px-3 text-[13.5px]',
                  })
                : renderClassicButton(btn, {
                    heightClass: 'h-[38px]',
                    radiusClass: 'rounded-xl',
                    textClass: 'px-3 text-[13.5px]',
                  });
            })}
          </div>
          <div className="grid grid-cols-5 gap-2.5">
            {glass ? (
              <>
                <div className="col-span-2">
                  {renderGlassButton(BUTTON_BY_RATING[1], {
                    size: 'lg',
                    extraClass: '!h-[52px] !rounded-2xl !px-3',
                  })}
                </div>
                <div className="col-span-3">
                  {renderGlassButton(BUTTON_BY_RATING[3], {
                    size: 'lg',
                    extraClass: '!h-[52px] !rounded-2xl !px-3',
                  })}
                </div>
              </>
            ) : (
              <>
                {renderClassicButton(BUTTON_BY_RATING[1], {
                  heightClass: 'h-[52px]',
                  radiusClass: 'rounded-2xl',
                  textClass: 'px-3 text-[15.5px]',
                  spanClass: 'col-span-2',
                })}
                {renderClassicButton(BUTTON_BY_RATING[3], {
                  heightClass: 'h-[52px]',
                  radiusClass: 'rounded-2xl',
                  textClass: 'px-3 text-[15.5px]',
                  spanClass: 'col-span-3',
                })}
              </>
            )}
          </div>
        </div>
      );
    }

    // mobileLayout === 'slider'
    return (
      <MobileRatingSlider
        glass={glass}
        onRate={onRate}
        onHoverRating={onHoverRating}
      />
    );
  };

  const containerHeightClass = isMobile
    ? MOBILE_LAYOUT_HEIGHT_CLASS[mobileLayout]
    : 'min-h-[48px]';

  return (
    <div className={`w-full ${containerHeightClass}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!revealed ? (
          isMobile ? (
            <motion.button
              key="mobile-reveal-tap-zone"
              type="button"
              initial={{ opacity: 0 }}
              animate={{
                opacity: 1,
                transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                transition: { duration: 0.07, ease: 'easeOut' },
              }}
              onClick={onReveal}
              aria-label={mobileRevealLabel}
              className="flex h-full w-full items-center justify-center bg-transparent text-center cursor-pointer select-none active:opacity-60 transition-opacity"
            >
              <span className="text-[13px] font-medium tracking-[0.01em] text-[var(--text-muted)]">
                {mobileRevealLabel}
              </span>
            </motion.button>
          ) : glass ? (
            <motion.div
              key="reveal-action"
              initial={{ opacity: 0, y: 4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                y: -3,
                transition: { duration: 0.08, ease: 'easeOut' },
              }}
            >
              <GlassButton
                size="lg"
                material="tinted"
                icon={<Eye />}
                iconPosition="start"
                onClick={onReveal}
                className="w-full bg-blue-600 text-white"
              >
                <span className="inline-flex items-center gap-2.5 leading-none">
                  <span className="text-trim">{desktopRevealLabel}</span>
                  <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md bg-white/20 px-1.5 text-[11px] font-mono leading-none text-white/95">
                    <span className="text-trim">{revealKey}</span>
                  </span>
                </span>
              </GlassButton>
            </motion.div>
          ) : (
            <motion.button
              key="reveal-action"
              type="button"
              initial={{ opacity: 0, y: 4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                y: -3,
                transition: { duration: 0.08, ease: 'easeOut' },
              }}
              whileTap={{ scale: 0.985 }}
              onClick={onReveal}
              className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-transparent bg-[var(--accent)] px-4 text-[15px] font-medium leading-none text-white shadow-xs hover:opacity-92 transition-opacity cursor-pointer select-none"
            >
              <Eye className="h-4 w-4 shrink-0 opacity-90" />
              <span className="text-trim">{desktopRevealLabel}</span>
              <span className="hidden md:inline-flex h-[22px] min-w-[22px] items-center justify-center rounded bg-white/18 px-1.5 text-[11px] font-mono text-white/95">
                <span className="text-trim">{revealKey}</span>
              </span>
            </motion.button>
          )
        ) : (
          <motion.div
            key={`rating-actions-${
              suggestedRating && !manualOverride
                ? `suggested-${suggestedRating}`
                : isMobile
                ? mobileLayout
                : 'desktop'
            }`}
            className={isMobile && suggestedRating && !manualOverride ? 'flex h-full items-center' : undefined}
            initial={isMobile ? { opacity: 0, scale: 0.975 } : { opacity: 0, y: 4 }}
            animate={
              isMobile
                ? {
                    opacity: 1,
                    scale: 1,
                    transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
                  }
                : {
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            exit={
              isMobile
                ? {
                    opacity: 0,
                    transition: { duration: 0.07, ease: 'easeOut' },
                  }
                : {
                    opacity: 0,
                    y: -3,
                    transition: { duration: 0.08, ease: 'easeOut' },
                  }
            }
            onMouseLeave={() => onHoverRating?.(null)}
          >
            {renderRatingControls()}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import type { ActiveBookUnitsMap, ReviewLog, WordItem } from '../../types/vocab';
import { db } from '../../lib/storage/db';
import {
  POSTER_THEME_LIST,
  buildCheckinPosterData,
  generateCheckinPoster,
  type CheckinPosterOptions,
  type PosterThemeId,
  type RenderedPosterResult,
} from '../../lib/poster/checkinPoster';
import {
  copyPosterImage,
  detectPosterShareCapabilities,
  downloadPosterImage,
  sharePosterImage,
} from '../../lib/poster/posterShare';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { triggerHapticImpact, triggerHapticNotification } from '../../lib/platform/native';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { ModalBackdrop } from '../ui/ModalBackdrop';

const POSTER_PREFS_STORAGE_KEY = 'ebbinghaus-checkin-poster-prefs-v1';

interface CheckinPosterModalProps {
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  activeBookName: string;
  dailyLimit: number;
  onClose: () => void;
}

function getDefaultTheme(): PosterThemeId {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'aurora';
  }
  return 'sky';
}

function loadPosterPrefs(): CheckinPosterOptions {
  const fallback: CheckinPosterOptions = {
    theme: getDefaultTheme(),
    showHeatmap: true,
    showWords: true,
    showQr: true,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(POSTER_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CheckinPosterOptions>;
    const validTheme = POSTER_THEME_LIST.some((t) => t.id === parsed.theme)
      ? (parsed.theme as PosterThemeId)
      : fallback.theme;
    return {
      theme: validTheme,
      showHeatmap: typeof parsed.showHeatmap === 'boolean' ? parsed.showHeatmap : true,
      showWords: typeof parsed.showWords === 'boolean' ? parsed.showWords : true,
      showQr: typeof parsed.showQr === 'boolean' ? parsed.showQr : true,
    };
  } catch {
    return fallback;
  }
}

function savePosterPrefs(prefs: CheckinPosterOptions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POSTER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function CheckinPosterModal({
  activeBookId,
  activeBookUnits,
  activeBookName,
  dailyLimit,
  onClose,
}: CheckinPosterModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useBackInterceptor(true, onClose);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  const words = useLiveQuery(() => db.words.toArray(), [], [] as WordItem[]);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), [], [] as ReviewLog[]);

  const [options, setOptions] = useState<CheckinPosterOptions>(loadPosterPrefs);
  const [rendered, setRendered] = useState<RenderedPosterResult | null>(null);
  const [rendering, setRendering] = useState(true);
  const [copiedRecently, setCopiedRecently] = useState(false);

  const capabilities = useMemo(() => detectPosterShareCapabilities(), []);

  const posterData = useMemo(
    () =>
      buildCheckinPosterData({
        words,
        logs,
        activeBookId,
        activeBookUnits,
        activeBookName,
        dailyLimit,
      }),
    [words, logs, activeBookId, activeBookUnits, activeBookName, dailyLimit]
  );

  useEffect(() => {
    savePosterPrefs(options);
  }, [options]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);

    const rafId = window.requestAnimationFrame(() => {
      void generateCheckinPoster(posterData, options)
        .then((result) => {
          if (cancelled) return;
          setRendered(result);
          setRendering(false);
        })
        .catch(() => {
          if (cancelled) return;
          setRendering(false);
          toast.error('海报生成失败，请重试');
        });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [posterData, options]);

  const handleSelectTheme = useCallback((theme: PosterThemeId) => {
    triggerHapticImpact('light');
    setOptions((prev) => ({ ...prev, theme }));
  }, []);

  const handleToggleOption = useCallback(
    (key: 'showHeatmap' | 'showWords' | 'showQr') => {
      triggerHapticImpact('light');
      setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
    },
    []
  );

  const handleDownload = useCallback(() => {
    if (!rendered) return;
    triggerHapticNotification('success');
    const ok = downloadPosterImage(rendered.blob, rendered.dataUrl, rendered.filename);
    if (ok) {
      if (capabilities.isInAppBrowser) {
        toast.info('若未自动保存，请长按上方图片');
      } else {
        toast.success('已保存海报');
      }
    } else {
      toast.info('请长按或右键保存上方图片');
    }
  }, [rendered, capabilities.isInAppBrowser]);

  const handleCopy = useCallback(async () => {
    if (!rendered) return;
    const outcome = await copyPosterImage(rendered.blob);
    if (outcome.status === 'copied') {
      triggerHapticNotification('success');
      setCopiedRecently(true);
      toast.success('已复制图片');
      window.setTimeout(() => setCopiedRecently(false), 1800);
    } else if (outcome.status === 'unsupported') {
      toast.info('当前浏览器不支持复制图片，请点击保存');
    } else {
      toast.error(`复制失败：${outcome.message}`);
    }
  }, [rendered]);

  const handleShare = useCallback(async () => {
    if (!rendered) return;
    triggerHapticImpact('light');
    const shareText =
      posterData.mode === 'daily'
        ? `连续打卡 ${Math.max(1, posterData.streakDays)} 天，今日巩固 ${posterData.todayWords} 词，记忆保持率 ${posterData.avgRetention}%`
        : `累计掌握 ${posterData.masteredWords} 词，记忆保持率 ${posterData.avgRetention}%`;

    const outcome = await sharePosterImage({
      blob: rendered.blob,
      filename: rendered.filename,
      title: '艾宾浩斯背单词',
      text: shareText,
    });

    if (outcome.status === 'shared') {
      triggerHapticNotification('success');
    } else if (outcome.status === 'cancelled') {
      // ignore user cancel
    } else if (outcome.status === 'unsupported') {
      handleDownload();
    } else {
      toast.error('系统分享不可用，请直接保存图片');
    }
  }, [rendered, posterData, handleDownload]);

  const hasWords = posterData.highlightWords.length > 0;
  const useWebGLCard = glass && !isMobile;

  const toggleItems: { key: 'showHeatmap' | 'showWords' | 'showQr'; label: string; disabled?: boolean }[] = [
    { key: 'showHeatmap', label: '热力足迹' },
    { key: 'showWords', label: '精选词卡', disabled: !hasWords },
    { key: 'showQr', label: '二维码' },
  ];

  const modalBody = (
    <div className="flex max-h-[88dvh] flex-col overflow-hidden">
      {/* Compact Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
        <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
          {posterData.mode === 'daily' ? '打卡海报' : '成就海报'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭弹窗"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Preview + Minimal Controls */}
      <div className="grid flex-1 min-h-0 grid-cols-1 md:grid-cols-12 gap-5 overflow-y-auto p-5 items-center">
        {/* Poster Preview */}
        <div className="md:col-span-6 flex flex-col items-center">
          <div className="relative w-full max-w-[288px] sm:max-w-[300px] aspect-[3/4] overflow-hidden rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-xl">
            {rendered ? (
              <img
                src={rendered.dataUrl}
                alt="打卡海报预览"
                className={`h-full w-full object-contain select-auto transition-opacity duration-150 ${
                  rendering ? 'opacity-75' : 'opacity-100'
                }`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[12.5px] text-[var(--text-muted)]">
                生成中…
              </div>
            )}
          </div>
          {capabilities.isInAppBrowser && (
            <p className="mt-2 text-center text-[11.5px] text-[var(--text-muted)]">
              长按图片保存或转发
            </p>
          )}
        </div>

        {/* Minimal Controls */}
        <div className="md:col-span-6 flex flex-col gap-5">
          {/* Theme Swatches */}
          <div>
            <div className="mb-2 text-[12px] font-medium text-[var(--text-muted)]">风格</div>
            <div className="grid grid-cols-2 gap-2">
              {POSTER_THEME_LIST.map((themeItem) => {
                const active = options.theme === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => handleSelectTheme(themeItem.id)}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all active:scale-[0.98] cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 dark:bg-white/[0.04] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span
                      className="h-4.5 w-4.5 shrink-0 rounded-md shadow-xs"
                      style={{ background: themeItem.swatchGradient }}
                    />
                    <span className="truncate text-[12.5px] font-medium">{themeItem.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inline Module Chips */}
          <div>
            <div className="mb-2 text-[12px] font-medium text-[var(--text-muted)]">内容</div>
            <div className="flex flex-wrap gap-2">
              {toggleItems.map((item) => {
                const checked = !item.disabled && options[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={item.disabled}
                    onClick={() => handleToggleOption(item.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-all ${
                      item.disabled
                        ? 'cursor-not-allowed border-[var(--border-subtle)] text-[var(--text-muted)] opacity-45'
                        : checked
                          ? 'cursor-pointer border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)] active:scale-[0.97]'
                          : 'cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 dark:bg-white/[0.04] text-[var(--text-secondary)] hover:border-[var(--border-strong)] active:scale-[0.97]'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="pt-1">
            {capabilities.canShareFile ? (
              <div className="grid grid-cols-2 gap-2.5">
                {glass ? (
                  <>
                    <GlassButton
                      size="md"
                      material="tinted"
                      icon={<Share2 />}
                      iconPosition="start"
                      onClick={() => void handleShare()}
                      disabled={!rendered}
                      className="w-full justify-center bg-blue-600 text-white"
                    >
                      分享
                    </GlassButton>
                    <GlassButton
                      size="md"
                      material="clear"
                      icon={<Download />}
                      iconPosition="start"
                      onClick={handleDownload}
                      disabled={!rendered}
                      className="w-full justify-center"
                    >
                      保存图片
                    </GlassButton>
                  </>
                ) : (
                  <>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={!rendered}
                      onClick={() => void handleShare()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white hover:opacity-92 disabled:opacity-50 cursor-pointer"
                    >
                      <Share2 className="h-4 w-4 shrink-0" />
                      <span>分享</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={!rendered}
                      onClick={handleDownload}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-4 w-4 shrink-0" />
                      <span>保存图片</span>
                    </motion.button>
                  </>
                )}
              </div>
            ) : (
              <div className={`grid gap-2.5 ${capabilities.canCopyImage ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {glass ? (
                  <>
                    <GlassButton
                      size="md"
                      material="tinted"
                      icon={<Download />}
                      iconPosition="start"
                      onClick={handleDownload}
                      disabled={!rendered}
                      className="w-full justify-center bg-blue-600 text-white"
                    >
                      保存图片
                    </GlassButton>
                    {capabilities.canCopyImage && (
                      <GlassButton
                        size="md"
                        material="clear"
                        icon={copiedRecently ? <Check /> : <Copy />}
                        iconPosition="start"
                        onClick={() => void handleCopy()}
                        disabled={!rendered}
                        className="w-full justify-center"
                      >
                        {copiedRecently ? '已复制' : '复制图片'}
                      </GlassButton>
                    )}
                  </>
                ) : (
                  <>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={!rendered}
                      onClick={handleDownload}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white hover:opacity-92 disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-4 w-4 shrink-0" />
                      <span>保存图片</span>
                    </motion.button>
                    {capabilities.canCopyImage && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        disabled={!rendered}
                        onClick={() => void handleCopy()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50 cursor-pointer"
                      >
                        {copiedRecently ? (
                          <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                        ) : (
                          <Copy className="h-4 w-4 shrink-0" />
                        )}
                        <span>{copiedRecently ? '已复制' : '复制图片'}</span>
                      </motion.button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const overlay = (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="打卡海报"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-[660px] will-change-transform"
      >
        {useWebGLCard ? (
          <GlassCard tint={0.86} blur={10} className="w-full overflow-hidden rounded-[26px]">
            {modalBody}
          </GlassCard>
        ) : (
          <div className="w-full overflow-hidden rounded-[22px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/96 shadow-2xl backdrop-blur-xl">
            {modalBody}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return overlay;
  }
  return createPortal(overlay, document.body);
}

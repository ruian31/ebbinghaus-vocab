import { motion } from 'motion/react';
import { Palette, Smartphone, Sparkles, Vibrate } from 'lucide-react';
import { GlassTabs } from '@/components/liquid-glass';
import type { MobileRatingLayout, ThemeMode, UserSettings } from '../../types/vocab';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { triggerHapticImpact } from '../../lib/platform/native';
import {
  isThemeTransitionActive,
  recordThemeTransitionOriginFromEvent,
} from '../../lib/ui/themeTransition';
import { Switch } from '../ui/Controls';

interface AppearanceSettingsCardProps {
  settings: UserSettings;
  pendingLiquidGlass?: boolean | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

const THEMES: Array<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
];

const MOBILE_LAYOUT_OPTIONS: Array<{
  id: MobileRatingLayout;
  label: string;
  badge?: string;
}> = [
  { id: 'grid2x2', label: '2×2 网格', badge: '推荐' },
  { id: 'tiered', label: '主次分层' },
  { id: 'slider', label: '单手滑动' },
  { id: 'row4', label: '经典四列' },
];

function renderLayoutPreview(id: MobileRatingLayout) {
  if (id === 'grid2x2') {
    return (
      <div className="grid w-11 shrink-0 grid-cols-2 gap-1" aria-hidden="true">
        <span className="h-2 rounded-[3px] bg-amber-400/75" />
        <span className="h-2 rounded-[3px] bg-emerald-500/75" />
        <span className="h-2.5 rounded-[3px] bg-rose-500/85" />
        <span className="h-2.5 rounded-[3px] bg-blue-500/85" />
      </div>
    );
  }
  if (id === 'tiered') {
    return (
      <div className="w-11 shrink-0 space-y-1" aria-hidden="true">
        <div className="grid grid-cols-2 gap-1">
          <span className="h-1.5 rounded-[2px] bg-amber-400/70" />
          <span className="h-1.5 rounded-[2px] bg-emerald-500/70" />
        </div>
        <div className="grid grid-cols-5 gap-1">
          <span className="col-span-2 h-3 rounded-[3px] bg-rose-500/85" />
          <span className="col-span-3 h-3 rounded-[3px] bg-blue-500/85" />
        </div>
      </div>
    );
  }
  if (id === 'slider') {
    return (
      <div
        className="flex h-5 w-11 shrink-0 items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-0.5"
        aria-hidden="true"
      >
        <div className="grid h-3.5 w-full grid-cols-4 items-center gap-0.5">
          <span className="mx-auto h-1.5 w-1.5 rounded-full bg-rose-500/80" />
          <span className="mx-auto h-1.5 w-1.5 rounded-full bg-amber-500/80" />
          <span className="h-3 w-full rounded-[3px] bg-blue-500/90" />
          <span className="mx-auto h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
        </div>
      </div>
    );
  }
  return (
    <div className="grid w-11 shrink-0 grid-cols-4 gap-0.5" aria-hidden="true">
      <span className="h-3.5 rounded-[2px] bg-rose-500/80" />
      <span className="h-3.5 rounded-[2px] bg-amber-400/80" />
      <span className="h-3.5 rounded-[2px] bg-blue-500/85" />
      <span className="h-3.5 rounded-[2px] bg-emerald-500/80" />
    </div>
  );
}

export function AppearanceSettingsCard({
  settings,
  pendingLiquidGlass,
  onUpdate,
}: AppearanceSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLTabs = glass && !isMobile;
  const currentMobileLayout: MobileRatingLayout = settings.mobileRatingLayout ?? 'grid2x2';
  const currentMobileSticky = settings.mobileRatingSticky ?? true;
  const hapticsEnabled = settings.hapticsEnabled ?? true;

  const cardClass = glass
    ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-4 sm:p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-4'
    : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4';

  const handleToggleHaptics = async (checked: boolean) => {
    await onUpdate({ hapticsEnabled: checked });
    if (checked) {
      triggerHapticImpact('medium', true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Card 1: Theme, Liquid Glass & Haptics */}
      <section className={cardClass}>
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <Palette className="h-4 w-4 text-[var(--accent)]" />
          <span>界面与手感</span>
        </h3>

        {/* Theme */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">主题模式</span>
          {useWebGLTabs ? (
            <div
              className="inline-flex"
              onPointerDownCapture={(e) => recordThemeTransitionOriginFromEvent(e)}
              onClickCapture={(e) => recordThemeTransitionOriginFromEvent(e)}
              onKeyDownCapture={(e) => recordThemeTransitionOriginFromEvent(e)}
            >
              <GlassTabs
                aria-label="界面主题"
                size="sm"
                value={settings.theme}
                onValueChange={(theme) => void onUpdate({ theme })}
                options={THEMES.map((t) => ({ value: t.id, label: t.label }))}
              />
            </div>
          ) : (
            <div
              className={`inline-flex h-[34px] items-center p-0.5 select-none ${
                glass
                  ? 'rounded-full bg-black/[0.05] dark:bg-white/[0.08]'
                  : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
              }`}
            >
              {THEMES.map((t) => {
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={(e) => {
                      recordThemeTransitionOriginFromEvent(e);
                      void onUpdate({ theme: t.id });
                    }}
                    className={`relative inline-flex h-full items-center justify-center px-3 text-[12.5px] font-medium transition-colors cursor-pointer ${
                      glass ? 'rounded-full' : 'rounded-lg px-2.5'
                    } ${
                      active
                        ? glass
                          ? 'text-[var(--text-primary)] dark:text-white'
                          : 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="theme-segmented-pill"
                        transition={isThemeTransitionActive() ? { duration: 0 } : SPRING_SNAPPY}
                        className={`absolute inset-0 ${
                          glass
                            ? 'rounded-full bg-white shadow-2xs dark:bg-white/15'
                            : 'rounded-lg bg-[var(--bg-surface)] shadow-xs'
                        }`}
                      />
                    )}
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Liquid Glass */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>液态玻璃动效</span>
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              关闭可切换回经典轻量界面
            </p>
          </div>
          <Switch
            checked={pendingLiquidGlass ?? settings.liquidGlass}
            onChange={(checked) => void onUpdate({ liquidGlass: checked })}
          />
        </div>

        {/* Haptics */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)]">
              <Vibrate className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
              <span>触觉震动反馈</span>
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              翻卡、评分与打卡时提供轻重震动手感
            </p>
          </div>
          <Switch checked={hapticsEnabled} onChange={(c) => void handleToggleHaptics(c)} />
        </div>
      </section>

      {/* Card 2: Mobile Rating Bar Layout */}
      <section className={cardClass}>
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <Smartphone className="h-4 w-4 text-[var(--accent)]" />
          <span>评分操作区</span>
        </h3>

        <div className="grid grid-cols-2 gap-2">
          {MOBILE_LAYOUT_OPTIONS.map((opt) => {
            const active = currentMobileLayout === opt.id;
            return (
              <motion.button
                key={opt.id}
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => void onUpdate({ mobileRatingLayout: opt.id })}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
                }`}
              >
                {renderLayoutPreview(opt.id)}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-[12.5px] font-medium text-[var(--text-primary)]">
                    <span className="truncate">{opt.label}</span>
                    {opt.badge && (
                      <span className="shrink-0 rounded bg-[var(--accent)]/15 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-[var(--accent)]">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              评分栏吸底固定
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              固定贴合在底部导航栏上方，单手更好点
            </p>
          </div>
          <Switch
            checked={currentMobileSticky}
            onChange={(checked) => void onUpdate({ mobileRatingSticky: checked })}
          />
        </div>
      </section>
    </div>
  );
}

import { useState } from 'react';
import { motion } from 'motion/react';
import { Sliders, Smartphone, Sparkles } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { toast } from '@/components/liquid-glass/glass-toast';
import type {
  IntervalPresetId,
  MobileRatingLayout,
  ThemeMode,
  UserSettings,
} from '../../types/vocab';
import { INTERVAL_PRESETS, formatIntervalHours } from '../../lib/ebbinghaus';
import { SPRING_SNAPPY } from '../../lib/motion';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { NumberStepper, Switch } from '../ui/Controls';

interface PlanSettingsCardProps {
  settings: UserSettings;
  pendingLiquidGlass?: boolean | null;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

export function PlanSettingsCard({
  settings,
  pendingLiquidGlass,
  onUpdate,
}: PlanSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const [customInput, setCustomInput] = useState(
    settings.intervalsHours
      .map((h) => (h < 24 ? `${h}h` : `${Math.round((h / 24) * 10) / 10}d`))
      .join(', ')
  );
  const [intervalSaved, setIntervalSaved] = useState(false);

  const handlePreset = async (preset: Exclude<IntervalPresetId, 'custom'>) => {
    const hours = [...INTERVAL_PRESETS[preset].hours];
    await onUpdate({ intervalPreset: preset, intervalsHours: hours });
    setCustomInput(hours.map((h) => (h < 24 ? `${h}h` : `${h / 24}d`)).join(', '));
  };

  const handleSaveCustomIntervals = async () => {
    const parsed = customInput
      .split(/[,，\s]+/)
      .map((token) => token.trim().toLowerCase())
      .filter(Boolean)
      .map((token) => {
        if (token.endsWith('h')) return parseFloat(token.slice(0, -1));
        if (token.endsWith('d')) return parseFloat(token.slice(0, -1)) * 24;
        return parseFloat(token) * 24;
      })
      .filter((n) => Number.isFinite(n) && n >= 1)
      .sort((a, b) => a - b);

    if (parsed.length === 0) return;
    await onUpdate({ intervalPreset: 'custom', intervalsHours: parsed });
    setIntervalSaved(true);
    if (glass) toast.success('已应用自定义复习间隔');
    window.setTimeout(() => setIntervalSaved(false), 1600);
  };

  const themes: Array<{ id: ThemeMode; label: string }> = [
    { id: 'light', label: '浅色' },
    { id: 'dark', label: '深色' },
    { id: 'system', label: '跟随系统' },
  ];

  const mobileLayoutOptions: Array<{
    id: MobileRatingLayout;
    label: string;
    badge?: string;
    desc: string;
  }> = [
    {
      id: 'grid2x2',
      label: '2×2 大网格',
      badge: '推荐',
      desc: '按钮宽度翻倍，高频项靠下更顺手',
    },
    {
      id: 'tiered',
      label: '主次分层',
      desc: '放大「忘记 / 记得」，辅助项轻量置顶',
    },
    {
      id: 'slider',
      label: '单手滑动条',
      desc: '按住左右滑动选档松手提交，也支持轻点',
    },
    {
      id: 'row4',
      label: '经典四列',
      desc: '四项横向平铺，占用纵向空间最少',
    },
  ];

  const currentMobileLayout: MobileRatingLayout = settings.mobileRatingLayout ?? 'grid2x2';
  const currentMobileSticky = settings.mobileRatingSticky ?? true;

  const renderLayoutPreview = (id: MobileRatingLayout) => {
    if (id === 'grid2x2') {
      return (
        <div className="grid w-14 shrink-0 grid-cols-2 gap-1" aria-hidden="true">
          <span className="h-2.5 rounded-[4px] bg-amber-400/75" />
          <span className="h-2.5 rounded-[4px] bg-emerald-500/75" />
          <span className="h-3 rounded-[4px] bg-rose-500/85" />
          <span className="h-3 rounded-[4px] bg-blue-500/85" />
        </div>
      );
    }
    if (id === 'tiered') {
      return (
        <div className="w-14 shrink-0 space-y-1" aria-hidden="true">
          <div className="grid grid-cols-2 gap-1">
            <span className="h-2 rounded-[3px] bg-amber-400/70" />
            <span className="h-2 rounded-[3px] bg-emerald-500/70" />
          </div>
          <div className="grid grid-cols-5 gap-1">
            <span className="col-span-2 h-3.5 rounded-[4px] bg-rose-500/85" />
            <span className="col-span-3 h-3.5 rounded-[4px] bg-blue-500/85" />
          </div>
        </div>
      );
    }
    if (id === 'slider') {
      return (
        <div
          className="flex h-6 w-14 shrink-0 items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-0.5"
          aria-hidden="true"
        >
          <div className="grid h-4 w-full grid-cols-4 items-center gap-0.5">
            <span className="mx-auto h-1.5 w-1.5 rounded-full bg-rose-500/80" />
            <span className="mx-auto h-1.5 w-1.5 rounded-full bg-amber-500/80" />
            <span className="h-3.5 w-full rounded-[4px] bg-blue-500/90" />
            <span className="mx-auto h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
          </div>
        </div>
      );
    }
    return (
      <div className="grid w-14 shrink-0 grid-cols-4 gap-0.5" aria-hidden="true">
        <span className="h-4 rounded-[3px] bg-rose-500/80" />
        <span className="h-4 rounded-[3px] bg-amber-400/80" />
        <span className="h-4 rounded-[3px] bg-blue-500/85" />
        <span className="h-4 rounded-[3px] bg-emerald-500/80" />
      </div>
    );
  };

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/62 dark:bg-[#141822]/70 backdrop-blur-xl p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5'
      }
    >
      <h3 className="flex items-center gap-2 text-[15.5px] font-semibold">
        <Sliders className="h-4 w-4 text-[var(--accent)]" />
        学习计划与自适应间隔
      </h3>

      {/* Daily Limits with Custom NumberSteppers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px]">
        <div>
          <span className="mb-1.5 block text-[12px] text-[var(--text-secondary)]">每日新词上限</span>
          <NumberStepper
            value={settings.dailyNewLimit}
            min={5}
            max={200}
            step={5}
            unit="词/天"
            onChange={(val) => void onUpdate({ dailyNewLimit: val })}
          />
        </div>
        <div>
          <span className="mb-1.5 block text-[12px] text-[var(--text-secondary)]">
            每日复习上限
          </span>
          <NumberStepper
            value={settings.dailyReviewLimit}
            min={10}
            max={500}
            step={10}
            unit="词/天"
            onChange={(val) => void onUpdate({ dailyReviewLimit: val })}
          />
        </div>
      </div>

      {/* Theme Segmented Control + Liquid Glass Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] text-[var(--text-secondary)]">界面主题：</span>
          {glass ? (
            <GlassTabs
              aria-label="界面主题"
              size="sm"
              value={settings.theme}
              onValueChange={(theme) => void onUpdate({ theme })}
              options={themes.map((t) => ({ value: t.id, label: t.label }))}
            />
          ) : (
            <div className="inline-flex h-[36px] items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 select-none">
              {themes.map((t) => {
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void onUpdate({ theme: t.id })}
                    className={`relative inline-flex h-full items-center justify-center rounded-lg px-3 text-[12.5px] font-medium transition-colors cursor-pointer ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="theme-segmented-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[var(--bg-surface)] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Switch
          checked={settings.autoSpeak}
          onChange={(checked) => void onUpdate({ autoSpeak: checked })}
          label="切词时自动朗读发音"
        />
      </div>

      {/* Liquid Glass Performance Toggle */}
      <div className="flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>液态玻璃动效（Liquid Glass）</span>
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            开启后呈现 WebGL2 液态玻璃折射与弹性动效；如感觉页面卡顿或发热，可关闭切换回经典轻量界面
          </p>
        </div>
        <Switch
          checked={pendingLiquidGlass ?? settings.liquidGlass}
          onChange={(checked) => {
            void onUpdate({ liquidGlass: checked });
          }}
        />
      </div>

      {/* Mobile Rating Controls Layout & Sticky Dock */}
      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
        <div>
          <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)]">
            <Smartphone className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>手机端评分按钮样式</span>
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            按单手握持习惯选择评分按钮排布（桌面端始终保持四列横排与快捷键提示）
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {mobileLayoutOptions.map((opt) => {
            const active = currentMobileLayout === opt.id;
            return (
              <motion.button
                key={opt.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => void onUpdate({ mobileRatingLayout: opt.id })}
                className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
                }`}
              >
                {renderLayoutPreview(opt.id)}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                    <span>{opt.label}</span>
                    {opt.badge && (
                      <span className="rounded-md bg-[var(--accent)]/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--accent)]">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)] line-clamp-1">
                    {opt.desc}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              底部吸底固定（拇指热区）
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              固定贴合在底部导航栏上方，卡片释义或助记展开时按钮位置不跳动
            </p>
          </div>
          <Switch
            checked={currentMobileSticky}
            onChange={(checked) => void onUpdate({ mobileRatingSticky: checked })}
          />
        </div>
      </div>

      {/* Adaptive Ebbinghaus Interval Presets & Custom */}
      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
        <div>
          <div className="text-[13.5px] font-medium">复习间隔</div>
          <p className="text-[12px] text-[var(--text-muted)]">
            当前：{settings.intervalsHours.map(formatIntervalHours).join(' → ')}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(Object.keys(INTERVAL_PRESETS) as Array<Exclude<IntervalPresetId, 'custom'>>).map(
            (key) => {
              const preset = INTERVAL_PRESETS[key];
              const active = settings.intervalPreset === key;
              return (
                <motion.button
                  key={key}
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => void handlePreset(key)}
                  className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-[13px] font-medium">{preset.label}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)] line-clamp-1">
                    {preset.desc}
                  </div>
                </motion.button>
              );
            }
          )}
        </div>

        {glass ? (
          <div className="flex items-center gap-2.5">
            <GlassInput
              size="md"
              value={customInput}
              onValueChange={setCustomInput}
              clearLabel="清空复习间隔"
              placeholder="例如：12h, 1d, 2d, 4d, 7d, 15d, 30d"
              className="min-w-0 flex-1"
              inputClassName="font-mono text-[13px]"
            />
            <GlassButton
              size="md"
              material="clear"
              onClick={() => void handleSaveCustomIntervals()}
              className="shrink-0"
            >
              {intervalSaved ? '已应用' : '自定义应用'}
            </GlassButton>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="例如：12h, 1d, 2d, 4d, 7d, 15d, 30d"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-mono outline-none focus:border-[var(--accent)] transition-colors"
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => void handleSaveCustomIntervals()}
              className="shrink-0 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:opacity-90 cursor-pointer"
            >
              {intervalSaved ? '已应用' : '自定义应用'}
            </motion.button>
          </div>
        )}
      </div>
    </section>
  );
}

import { useState } from 'react';
import { motion } from 'motion/react';
import { CalendarClock, RotateCcw, Sliders } from 'lucide-react';
import type { IntervalPresetId, ThemeMode, UserSettings } from '../../types/vocab';
import { INTERVAL_PRESETS, formatIntervalHours } from '../../lib/ebbinghaus';
import { SPRING_SNAPPY } from '../../lib/motion';
import { NumberStepper, Switch } from '../ui/Controls';

interface PlanSettingsCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onPostponeOverdue: () => Promise<void>;
  onResetProgress: () => void;
}

export function PlanSettingsCard({
  settings,
  onUpdate,
  onPostponeOverdue,
  onResetProgress,
}: PlanSettingsCardProps) {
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
    window.setTimeout(() => setIntervalSaved(false), 1600);
  };

  const themes: Array<{ id: ThemeMode; label: string }> = [
    { id: 'light', label: '浅色' },
    { id: 'dark', label: '深色' },
    { id: 'system', label: '跟随系统' },
  ];

  return (
    <section className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5">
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
            每日最大复习上限（防雪崩）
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

      {/* Theme Segmented Control + Custom Apple-Style Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] text-[var(--text-secondary)]">界面主题：</span>
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 select-none">
            {themes.map((t) => {
              const active = settings.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void onUpdate({ theme: t.id })}
                  className={`relative rounded-lg px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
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
        </div>

        <Switch
          checked={settings.autoSpeak}
          onChange={(checked) => void onUpdate({ autoSpeak: checked })}
          label="切词时自动朗读发音"
        />
      </div>

      {/* Adaptive Ebbinghaus Interval Presets & Custom */}
      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
        <div>
          <div className="text-[13.5px] font-medium">
            跨天艾宾浩斯间隔（短期巩固由本轮微循环自动处理）
          </div>
          <p className="text-[12px] text-[var(--text-muted)]">
            当前节点：{settings.intervalsHours.map(formatIntervalHours).join(' → ')}（实际会按单词熟练度微调）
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

        <div className="flex gap-2">
          <input
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder="例如：12h, 1d, 2d, 4d, 7d, 15d, 30d"
            className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-mono outline-none focus:border-[var(--accent)] transition-colors"
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void handleSaveCustomIntervals()}
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:opacity-90 cursor-pointer"
          >
            {intervalSaved ? '已应用' : '自定义应用'}
          </motion.button>
        </div>
      </div>

      {/* Maintenance Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => void onPostponeOverdue()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <CalendarClock className="h-4 w-4" />
          一键顺延超限积压词
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onResetProgress}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/8 px-3.5 py-2 text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重置全部学习进度
        </motion.button>
      </div>
    </section>
  );
}

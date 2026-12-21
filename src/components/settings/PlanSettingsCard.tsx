import { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, Sliders, Volume2 } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { IntervalPresetId, UserSettings } from '../../types/vocab';
import {
  INTERVAL_PRESETS,
  formatIntervalHours,
  getDailyNewWordCap,
} from '../../lib/ebbinghaus';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { CollapsibleSection, NumberStepper, Switch } from '../ui/Controls';

interface PlanSettingsCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

const PRESET_SHORT_LABELS: Record<Exclude<IntervalPresetId, 'custom'>, string> = {
  standard: '标准',
  relaxed: '轻松',
  intensive: '冲刺',
};

// 卡片内部输入框使用克制的柔和投影，避免默认搜索栏级超大阴影被容器裁切或溢出卡片边框
const CARD_INPUT_OPTICS = {
  shadow: 0.45,
  shadowSoftness: 1,
  shadowOffset: 0.7,
} as const;

export function PlanSettingsCard({ settings, onUpdate }: PlanSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const [customInput, setCustomInput] = useState(
    settings.intervalsHours
      .map((h) => (h < 24 ? `${h}h` : `${Math.round((h / 24) * 10) / 10}d`))
      .join(', ')
  );
  const [showCustom, setShowCustom] = useState(settings.intervalPreset === 'custom');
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

  const dailyNewCap = getDailyNewWordCap(settings.dailyLimit);

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-4 sm:p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-4'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4'
      }
    >
      <h3 className="flex items-center gap-2 text-[15px] font-semibold">
        <Sliders className="h-4 w-4 text-[var(--accent)]" />
        <span>学习计划</span>
      </h3>

      {/* Unified Daily Study Target */}
      <div className="space-y-2 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">每日学习量</div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              含旧词与新词，到期旧词优先巩固，剩余名额自动补新词
            </p>
          </div>
          <div className="w-full sm:w-[168px] shrink-0">
            <NumberStepper
              value={settings.dailyLimit}
              min={10}
              max={300}
              step={5}
              unit="词"
              onChange={(val) => void onUpdate({ dailyLimit: val })}
            />
          </div>
        </div>
        <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          防爆仓保护：每日新词上限约 {dailyNewCap} 词（总量的 1/3），完成后可随时在学习页继续加练。
        </p>
      </div>

      {/* Auto Speak */}
      <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)]">
          <Volume2 className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <span>切词时自动朗读</span>
        </div>
        <Switch
          checked={settings.autoSpeak}
          onChange={(checked) => void onUpdate({ autoSpeak: checked })}
        />
      </div>

      {/* Compact Interval Presets + Collapsible Custom Input */}
      <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">复习间隔</span>
          <button
            type="button"
            onClick={() => setShowCustom((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
          >
            <span>自定义</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                showCustom ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(INTERVAL_PRESETS) as Array<Exclude<IntervalPresetId, 'custom'>>).map(
            (key) => {
              const active = settings.intervalPreset === key;
              return (
                <motion.button
                  key={key}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => void handlePreset(key)}
                  className={`rounded-xl border px-2.5 py-2 text-center transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-[13px] font-medium">{PRESET_SHORT_LABELS[key]}</div>
                </motion.button>
              );
            }
          )}
        </div>

        <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          当前节奏：{settings.intervalsHours.map(formatIntervalHours).join(' → ')}
        </p>

        <CollapsibleSection open={showCustom} className="!mt-0 -mx-4 sm:-mx-5 md:-mx-6">
          <div className="px-4 sm:px-5 md:px-6 pt-3 pb-2">
            {glass ? (
              <div className="flex items-center gap-2">
                <GlassInput
                  size="md"
                  value={customInput}
                  onValueChange={setCustomInput}
                  clearLabel="清空复习间隔"
                  placeholder="如：12h, 1d, 2d, 4d, 7d, 15d"
                  optics={CARD_INPUT_OPTICS}
                  className="min-w-0 flex-1"
                  inputClassName="font-mono text-[13px]"
                />
                <GlassButton
                  size="md"
                  material="clear"
                  onClick={() => void handleSaveCustomIntervals()}
                  className="shrink-0"
                >
                  {intervalSaved ? '已应用' : '应用'}
                </GlassButton>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="如：12h, 1d, 2d, 4d, 7d, 15d"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] font-mono outline-none focus:border-[var(--accent)] transition-colors"
                />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => void handleSaveCustomIntervals()}
                  className="shrink-0 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:opacity-90 cursor-pointer"
                >
                  {intervalSaved ? '已应用' : '应用'}
                </motion.button>
              </div>
            )}
          </div>
        </CollapsibleSection>
      </div>
    </section>
  );
}

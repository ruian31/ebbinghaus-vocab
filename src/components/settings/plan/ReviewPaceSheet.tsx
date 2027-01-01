import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { AdaptiveModalSheet, MobileSheetGrabHandle } from '@/components/ui/AdaptiveModalSheet';
import { toast } from '@/components/ui/Toast';
import { INTERVAL_PRESETS, parseReviewIntervals } from '@/lib/learning/ebbinghaus';
import type { IntervalPresetId, UserSettings } from '@/types/vocab';

export const PACE_LABELS: Record<IntervalPresetId, string> = {
  standard: '标准',
  relaxed: '轻松',
  intensive: '冲刺',
  custom: '自定义',
};

interface ReviewPaceSheetProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
  onClose: () => void;
}

export function ReviewPaceSheet({ settings, onUpdate, onClose }: ReviewPaceSheetProps) {
  // 小屏上让三种预设和自定义入口首次打开时都可见，之后遵循用户拖动的高度。
  const [initialRatio] = useState(() =>
    typeof window === 'undefined' ? 0.5 : Math.min(0.9, Math.max(0.5, 392 / window.innerHeight))
  );
  const [editing, setEditing] = useState(false);
  const [customInput, setCustomInput] = useState(() =>
    settings.intervalsHours.map((h) => (h % 24 === 0 ? `${h / 24}d` : `${h}h`)).join(', ')
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (intervalPreset: IntervalPresetId, intervalsHours: number[]) => {
    if (saving) return;
    setSaving(true);
    try {
      await onUpdate({ intervalPreset, intervalsHours });
      if (intervalPreset === 'custom') toast.success('已应用自定义复习间隔');
      onClose();
    } catch {
      setSaving(false);
      toast.error('复习节奏保存失败，请重试');
    }
  };

  const updateDraft = (value: string) => {
    setCustomInput(value);
    setError('');
  };

  const saveCustom = () => {
    const hours = parseReviewIntervals(customInput);
    if (!hours) {
      setError('请检查格式，每个间隔至少 1 小时，例如 12h, 1d, 3d');
      return;
    }
    void save('custom', hours);
  };

  return (
    <AdaptiveModalSheet
      ariaLabel="复习节奏"
      storageKey="ebbinghaus-review-pace-sheet-ratio-v1"
      defaultRatio={initialRatio}
      minRatio={0.42}
      desktopSizeClass="w-full max-w-[432px]"
      glassCardClassName="w-full overflow-hidden rounded-[24px]"
      glassInnerClassName="w-full"
      onClose={onClose}
      portal
      closeOnEscape
    >
      {({ useWebGL, isMobile, mobileDragProps, mobileSheet }) => (
        <div className="flex h-full min-h-0 flex-col text-[var(--text-primary)] md:max-h-[calc(100dvh-3rem)]">
          <div
            {...mobileDragProps}
            className={isMobile ? 'shrink-0 touch-none cursor-grab select-none' : 'shrink-0'}
          >
            {isMobile && <MobileSheetGrabHandle isNearExpanded={mobileSheet.isNearExpanded} />}
            <div className="flex items-center gap-2 px-5 pt-2 pb-3 md:pt-5">
              {editing && (
                <button
                  type="button"
                  aria-label="返回复习节奏"
                  onClick={() => setEditing(false)}
                  className="-ml-2 grid size-8 cursor-pointer place-items-center rounded-full hover:bg-[var(--bg-subtle)]"
                >
                  <ChevronLeft className="size-5" />
                </button>
              )}
              <h3 className="flex-1 text-[17px] font-semibold">{editing ? '自定义复习间隔' : '复习节奏'}</h3>
              <button
                type="button"
                aria-label="关闭"
                onClick={onClose}
                className="grid size-8 cursor-pointer place-items-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5"
            style={isMobile ? { paddingBottom: `calc(${mobileSheet.bottomScrollPad}px + max(1.25rem, env(safe-area-inset-bottom)))` } : undefined}
          >
            {editing ? (
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveCustom(); }}>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  用逗号分隔每次复习的间隔，h 表示小时，d 表示天。省略单位时按天计算。
                </p>
                {useWebGL ? (
                  <GlassInput
                    aria-label="自定义复习间隔"
                    value={customInput}
                    onValueChange={updateDraft}
                    clearLabel="清空复习间隔"
                    placeholder="如 12h, 1d, 2d, 4d, 7d, 15d"
                    optics={{ shadow: 0.45, shadowSoftness: 1, shadowOffset: 0.7 }}
                    className="w-full"
                  />
                ) : (
                  <input
                    aria-label="自定义复习间隔"
                    value={customInput}
                    onChange={(e) => updateDraft(e.target.value)}
                    placeholder="如 12h, 1d, 2d, 4d, 7d, 15d"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-base outline-none focus:border-[var(--accent)] md:text-sm"
                  />
                )}
                {error && <p role="alert" className="text-[13px] text-rose-600 dark:text-rose-400">{error}</p>}
                {useWebGL ? (
                  <GlassButton type="submit" disabled={saving} className="w-full">应用</GlassButton>
                ) : (
                  <button type="submit" disabled={saving} className="w-full cursor-pointer rounded-xl bg-[var(--accent)] py-2.5 text-sm font-medium text-white">应用</button>
                )}
              </form>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {(Object.keys(INTERVAL_PRESETS) as Array<keyof typeof INTERVAL_PRESETS>).map((id) => {
                  const preset = INTERVAL_PRESETS[id];
                  const active = settings.intervalPreset === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      disabled={saving}
                      onClick={() => void save(id, [...preset.hours])}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 py-3.5 text-left hover:text-[var(--accent)]"
                    >
                      <span className="min-w-0">
                        <span className={`text-[15px] font-medium ${active ? 'text-[var(--accent)]' : ''}`}>
                          {PACE_LABELS[id]}
                        </span>
                        <span className="mt-1 block text-[12px] leading-relaxed text-[var(--text-secondary)] tabular-nums">
                          {preset.desc}
                        </span>
                      </span>
                      {active && <Check className="size-5 shrink-0 text-[var(--accent)]" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditing(true)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 pt-4 pb-1 text-left text-[15px] font-medium hover:text-[var(--accent)]"
                >
                  自定义间隔
                  <span className="flex items-center gap-1 text-[13px] text-[var(--text-secondary)]">
                    {settings.intervalPreset === 'custom' && '使用中'}
                    <ChevronRight className="size-4" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </AdaptiveModalSheet>
  );
}

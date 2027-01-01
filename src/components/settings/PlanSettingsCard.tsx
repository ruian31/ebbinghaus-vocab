import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { getDailyNewWordCap } from '@/lib/learning/ebbinghaus';
import type { UserSettings } from '@/types/vocab';
import { NumberStepper, Switch } from '../ui/Controls';
import { AppExperienceCard } from './AppExperienceCard';
import { SettingsIcon } from './overview/SettingsIcon';
import { PACE_LABELS, ReviewPaceSheet } from './plan/ReviewPaceSheet';

interface PlanSettingsCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

export function PlanSettingsCard({ settings, onUpdate }: PlanSettingsCardProps) {
  const [paceOpen, setPaceOpen] = useState(false);

  return (
    <section>
      <h2 className="settings-group-title">学习计划</h2>
      <div className="list-surface settings-list">
        <div className="settings-row">
          <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-3 md:py-[18px]">
            <span className="settings-label">
              <SettingsIcon name="daily" />
              每日学习量
            </span>
            <div className="w-[124px] sm:w-[150px] md:row-span-2">
              <NumberStepper
                label="每日学习量"
                value={settings.dailyLimit}
                min={10}
                max={300}
                step={5}
                unit="词"
                onChange={(val) => void onUpdate({ dailyLimit: val })}
              />
            </div>
            <span className="settings-note col-span-2 pl-[calc(21px+var(--label-gap))] md:col-span-1" aria-live="polite">
              到期词优先，每日最多学 {getDailyNewWordCap(settings.dailyLimit)} 个新词
            </span>
          </div>
        </div>

        <button
          type="button"
          className="settings-row"
          aria-haspopup="dialog"
          aria-expanded={paceOpen}
          onClick={() => setPaceOpen(true)}
        >
          <span className="settings-label">
            <SettingsIcon name="pace" />
            复习节奏
          </span>
          <span className="settings-summary">
            {PACE_LABELS[settings.intervalPreset]}
            <ChevronRight className="size-4 shrink-0" aria-hidden />
          </span>
        </button>

        <label className="settings-row">
          <span className="settings-label">
            <SettingsIcon name="speak" />
            切词时自动朗读
          </span>
          <Switch
            checked={settings.autoSpeak}
            onChange={(checked) => void onUpdate({ autoSpeak: checked })}
          />
        </label>

        <AppExperienceCard settings={settings} onUpdate={onUpdate} />
      </div>

      <AnimatePresence>
        {paceOpen && (
          <ReviewPaceSheet settings={settings} onUpdate={onUpdate} onClose={() => setPaceOpen(false)} />
        )}
      </AnimatePresence>
    </section>
  );
}

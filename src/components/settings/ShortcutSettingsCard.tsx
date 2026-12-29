import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Keyboard, RotateCcw } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { ShortcutAction, ShortcutMap } from '../../types/vocab';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_META,
  SHORTCUT_PRESETS,
  assignShortcut,
  formatKeyCode,
  isReservedKeyCode,
} from '../../lib/ui/shortcuts';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface ShortcutSettingsCardProps {
  shortcuts: ShortcutMap;
  isActive?: boolean;
  onChange: (next: ShortcutMap) => Promise<void>;
}

function isSameMap(a: ShortcutMap, b: ShortcutMap): boolean {
  return (
    a.reveal === b.reveal &&
    a.speak === b.speak &&
    a.undo === b.undo &&
    a.master === b.master &&
    a.roots === b.roots &&
    a.rate1 === b.rate1 &&
    a.rate2 === b.rate2 &&
    a.rate3 === b.rate3 &&
    a.rate4 === b.rate4
  );
}

export function ShortcutSettingsCard({
  shortcuts,
  isActive = true,
  onChange,
}: ShortcutSettingsCardProps) {
  const glass = useLiquidGlassEnabled();
  const safeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (!isActive) {
      setRecording(null);
    }
  }, [isActive]);

  useEffect(() => {
    if (!recording || !isActive) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === 'Escape') {
        setRecording(null);
        setHint(null);
        return;
      }

      if (isReservedKeyCode(e.code)) {
        setHint('不支持单独绑定 Shift / Ctrl / Alt / Tab 等系统修饰键');
        return;
      }

      const { next, swappedWith } = assignShortcut(safeShortcuts, recording, e.code);
      setRecording(null);

      if (swappedWith) {
        const swappedLabel =
          SHORTCUT_META.find((m) => m.action === swappedWith)?.label || swappedWith;
        setHint(`按键 ${formatKeyCode(e.code)} 已自动与「${swappedLabel}」互换`);
      } else {
        setHint(null);
      }

      void onChange(next);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [recording, isActive, safeShortcuts, onChange]);

  const handleReset = () => {
    setRecording(null);
    setHint(null);
    void onChange({ ...DEFAULT_SHORTCUTS });
  };

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-5'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-[15.5px] font-semibold">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" />
            键盘快捷键自定义
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            点击按键框重新绑定，按 Esc 取消
          </p>
        </div>

        {glass ? (
          <GlassButton
            size="sm"
            material="clear"
            icon={<RotateCcw />}
            iconPosition="start"
            onClick={handleReset}
          >
            恢复默认
          </GlassButton>
        ) : (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认
          </motion.button>
        )}
      </div>

      {/* Quick Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {SHORTCUT_PRESETS.map((preset) => {
          const active = isSameMap(safeShortcuts, preset.map);
          return (
            <motion.button
              key={preset.id}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                setRecording(null);
                setHint(null);
                void onChange({ ...preset.map });
              }}
              className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                {preset.label}
              </div>
              <div className="mt-0.5 font-mono text-[11.5px] text-[var(--text-muted)]">
                {preset.desc}
              </div>
            </motion.button>
          );
        })}
      </div>

      {hint && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3.5 py-2 text-[12.5px] text-[var(--accent)]">
          {hint}
        </div>
      )}

      {/* Action Bindings Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {SHORTCUT_META.map((item) => {
          const isRecording = recording === item.action;
          const currentLabel = formatKeyCode(safeShortcuts[item.action]);

          return (
            <div
              key={item.action}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                isRecording
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  {item.label}
                </div>
              </div>

              {glass ? (
                <GlassButton
                  size="sm"
                  material={isRecording ? 'tinted' : 'clear'}
                  onClick={() => {
                    setHint(null);
                    setRecording(isRecording ? null : item.action);
                  }}
                  className={`min-w-[82px] font-mono ${
                    isRecording ? 'bg-blue-600 text-white animate-pulse' : ''
                  }`}
                >
                  {isRecording ? '请按键...' : currentLabel}
                </GlassButton>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    setHint(null);
                    setRecording(isRecording ? null : item.action);
                  }}
                  className={`min-w-[74px] shrink-0 rounded-lg border px-2.5 py-1.5 text-center font-mono text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    isRecording
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white animate-pulse'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] shadow-2xs'
                  }`}
                >
                  {isRecording ? '请按键...' : currentLabel}
                </motion.button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Eye, EyeOff, Minus, Plus } from 'lucide-react';
import { Switch as LiquidSwitch } from '@/components/liquid-glass/controls/Switch';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { SPRING_SNAPPY } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}

// 玻璃开关的画布只接受实际色值。手动和跟随系统最终都由 useTheme 更新根节点的 dark 类。
const switchThemeListeners = new Set<() => void>();
let switchThemeObserver: MutationObserver | undefined;
let switchAccent: { dark: boolean; color: string } | undefined;

function getSwitchAccent() {
  const root = document.documentElement;
  const dark = root.classList.contains('dark');
  if (switchAccent?.dark !== dark) {
    switchAccent = { dark, color: getComputedStyle(root).getPropertyValue('--accent').trim() };
  }
  return switchAccent.color || undefined;
}

function subscribeSwitchTheme(listener: () => void) {
  switchThemeListeners.add(listener);
  if (!switchThemeObserver) {
    switchThemeObserver = new MutationObserver(() => switchThemeListeners.forEach((notify) => notify()));
    switchThemeObserver.observe(document.documentElement, { attributeFilter: ['class'] });
  }
  return () => {
    switchThemeListeners.delete(listener);
    if (!switchThemeListeners.size) {
      switchThemeObserver?.disconnect();
      switchThemeObserver = undefined;
    }
  };
}

function ThemedGlassSwitch({ label = '', ...props }: SwitchProps) {
  const accent = useSyncExternalStore(subscribeSwitchTheme, getSwitchAccent, () => undefined);
  return <LiquidSwitch {...props} label={label} size="sm" color={accent} />;
}

/** Liquid Glass WebGL2 toggle switch (automatically falls back to lightweight CSS toggle when Liquid Glass is disabled) */
export function Switch({ checked, onChange, label }: SwitchProps) {
  const liquidGlass = useLiquidGlassEnabled();

  if (!liquidGlass) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="inline-flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer select-none"
      >
        <span
          className={`relative inline-flex h-[22px] w-[46px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ${
            checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
          }`}
        >
          <motion.span
            layout
            transition={SPRING_SNAPPY}
            className={`h-[18px] w-[18px] rounded-full bg-white shadow-xs ${
              checked ? 'ml-auto' : 'ml-0'
            }`}
          />
        </span>
        {label && <span>{label}</span>}
      </button>
    );
  }

  return <ThemedGlassSwitch checked={checked} onChange={onChange} label={label} />;
}

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label?: string;
  onChange: (value: number) => void;
}

/** Clean custom numeric stepper replacing ugly native number spinners */
export function NumberStepper({
  value,
  min,
  max,
  step = 5,
  unit = '词',
  label = '',
  onChange,
}: NumberStepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const clampVal = (v: number) => Math.max(min, Math.min(max, v));
  const buttonClass = 'flex h-9 w-8 sm:w-9 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35 transition-colors cursor-pointer';

  return (
    <div className="list-actions flex items-center overflow-hidden rounded-xl focus-within:border-[var(--accent)]! transition-colors">
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={value <= min}
        onClick={() => onChange(clampVal(value - step))}
        aria-label={`减少${label}`}
        className={buttonClass}
      >
        <Minus className="h-3.5 w-3.5" />
      </motion.button>

      <div className="flex flex-1 items-center justify-center gap-0.5 px-1">
        <input
          type="number"
          aria-label={label || undefined}
          inputMode="numeric"
          min={min}
          max={max}
          value={draft ?? value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const input = e.currentTarget;
            // 允许先清空或输入第一位数字，避免键入 100 时把 1 强制改成 10。
            setDraft(input.value);
            const parsed = input.valueAsNumber;
            if (Number.isInteger(parsed) && input.validity.valid) onChange(parsed);
          }}
          onBlur={(e) => {
            if (draft === null) return;
            const parsed = e.currentTarget.valueAsNumber;
            if (Number.isFinite(parsed) && !e.currentTarget.validity.valid) {
              onChange(clampVal(Math.trunc(parsed)));
            }
            setDraft(null);
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          className="w-8 bg-transparent text-center text-base font-semibold text-[var(--text-primary)] outline-none"
        />
        {unit && <span className="text-[12px] text-[var(--text-muted)]">{unit}</span>}
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={value >= max}
        onClick={() => onChange(clampVal(value + step))}
        aria-label={`增加${label}`}
        className={buttonClass}
      >
        <Plus className="h-3.5 w-3.5" />
      </motion.button>
    </div>
  );
}

const CARD_INPUT_OPTICS = {
  shadow: 0.45,
  shadowSoftness: 1,
  shadowOffset: 0.7,
} as const;

interface SecretInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}

/** Password/Token input: Liquid Glass when enabled, main's classic sleek input when disabled */
export function SecretInput({
  value,
  onChange,
  placeholder,
  className,
  autoComplete,
  autoFocus,
  disabled,
}: SecretInputProps) {
  const [visible, setVisible] = useState(false);
  const liquidGlass = useLiquidGlassEnabled();

  if (!liquidGlass) {
    return (
      <div className="relative flex items-center">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          className={`w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pl-3 pr-9 text-[13.5px] outline-none focus:border-[var(--accent)] disabled:opacity-60 transition-colors ${className ?? ''}`}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? '隐藏密钥' : '显示密钥'}
          className="absolute right-2 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors cursor-pointer"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
    );
  }

  return (
    <GlassInput
      size="md"
      type={visible ? 'text' : 'password'}
      value={value}
      onValueChange={onChange}
      placeholder={placeholder}
      autoComplete={autoComplete}
      autoFocus={autoFocus}
      disabled={disabled}
      clearable={false}
      optics={CARD_INPUT_OPTICS}
      className={`w-full ${className ?? ''}`}
      end={
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            setVisible((v) => !v);
          }}
          aria-label={visible ? '隐藏密钥' : '显示密钥'}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-current/60 hover:bg-current/10 hover:text-current disabled:opacity-40 transition-colors cursor-pointer"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      }
    />
  );
}

interface CollapsibleSectionProps {
  open: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Pure CSS grid-row collapsible container with lazy first mount & keep-alive:
 * avoids per-frame JS height reflow and repeated WebGL2 glass teardown/rebuild on mobile.
 */
export function CollapsibleSection({
  open,
  children,
  className = '',
}: CollapsibleSectionProps) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const [settledOpen, setSettledOpen] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
    } else {
      setSettledOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setExpanded(false);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setExpanded(true);
      setSettledOpen(true);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setExpanded(true);
      });
    });
    const settleTimer = window.setTimeout(() => {
      setSettledOpen(true);
    }, 260);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(settleTimer);
    };
  }, [open, mounted]);

  if (!mounted) return null;

  return (
    <div
      inert={!open}
      aria-hidden={!open || undefined}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows' && open) {
          setSettledOpen(true);
        }
      }}
      className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        expanded
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      } ${className}`}
    >
      <div className={`min-h-0 min-w-0 ${settledOpen && open ? 'overflow-visible' : 'overflow-hidden'}`}>
        {children}
      </div>
    </div>
  );
}

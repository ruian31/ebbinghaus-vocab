import { useEffect, useState, type ReactNode } from 'react';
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

  return (
    <LiquidSwitch
      checked={checked}
      onChange={onChange}
      label={label ?? ''}
      size="sm"
      color="#2563eb"
    />
  );
}

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}

/** Clean custom numeric stepper replacing ugly native number spinners */
export function NumberStepper({
  value,
  min,
  max,
  step = 5,
  unit = '词',
  onChange,
}: NumberStepperProps) {
  const clampVal = (v: number) => Math.max(min, Math.min(max, v));

  return (
    <div className="flex items-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] focus-within:border-[var(--accent)] transition-colors">
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={value <= min}
        onClick={() => onChange(clampVal(value - step))}
        aria-label="减少"
        className="flex h-9 w-9 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35 transition-colors cursor-pointer"
      >
        <Minus className="h-3.5 w-3.5" />
      </motion.button>

      <div className="flex flex-1 items-center justify-center gap-1 px-2">
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 10);
            if (Number.isFinite(parsed)) onChange(clampVal(parsed));
          }}
          className="w-14 bg-transparent text-center text-[14px] font-semibold text-[var(--text-primary)] outline-none"
        />
        {unit && <span className="text-[12px] text-[var(--text-muted)]">{unit}</span>}
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={value >= max}
        onClick={() => onChange(clampVal(value + step))}
        aria-label="增加"
        className="flex h-9 w-9 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35 transition-colors cursor-pointer"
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

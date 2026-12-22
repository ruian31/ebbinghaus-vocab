import { motion } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { SPRING_MODAL } from '../../lib/motion';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Confirmation modal: GlassDialog in Liquid Glass mode, main's minimalist modal when disabled */
export function ConfirmDialog({
  title,
  description,
  confirmLabel = '确定',
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const glass = useLiquidGlassEnabled();

  useBackInterceptor(true, onCancel);

  if (!glass) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={onCancel}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 6 }}
          transition={SPRING_MODAL}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            {danger && (
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-500">
                <AlertTriangle className="h-4.5 w-4.5" />
              </span>
            )}
            <div>
              <h4 className="text-[15.5px] font-semibold text-[var(--text-primary)]">{title}</h4>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {description}
              </p>
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onCancel}
              className="rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              取消
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onConfirm}
              className={`rounded-xl px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer ${
                danger ? 'bg-rose-600' : 'bg-[var(--accent)]'
              }`}
            >
              {confirmLabel}
            </motion.button>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  return (
    <GlassDialog
      alert
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <GlassDialogContent>
        {danger && (
          <GlassDialogIcon className="text-rose-500">
            <AlertTriangle />
          </GlassDialogIcon>
        )}
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose variant="quiet" onClick={onCancel}>
            取消
          </GlassDialogClose>
          <GlassDialogClose
            variant={danger ? 'destructive' : 'solid'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

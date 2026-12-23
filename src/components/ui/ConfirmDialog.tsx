import { useRef, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
import { refreshNestedGlass } from '../../lib/motion';
import { computeCenteredGlassDialogStyle, getRecentModalOrigin } from '../../lib/modalOrigin';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import { ModalBackdrop } from './ModalBackdrop';

interface ConfirmDialogProps {
  /** Keep mounted with controlled `open` so GlassDialog plays both enter & exit animations */
  open?: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function ClassicConfirmOverlay({
  title,
  description,
  confirmLabel,
  danger,
  onCancel,
  onConfirm,
}: Required<Omit<ConfirmDialogProps, 'open'>>) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={onCancel} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl will-change-transform"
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
      </div>
    </div>
  );
}

/** Confirmation modal: GlassDialog in Liquid Glass mode, main's minimalist modal when disabled */
export function ConfirmDialog({
  open = true,
  title,
  description,
  confirmLabel = '确定',
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const glass = useLiquidGlassEnabled();
  const prevOpenRef = useRef(false);
  const glassOriginStyleRef = useRef<CSSProperties | undefined>(undefined);

  if (open && !prevOpenRef.current) {
    glassOriginStyleRef.current = computeCenteredGlassDialogStyle(
      { width: 320, height: danger ? 236 : 196 },
      getRecentModalOrigin()
    );
  }
  prevOpenRef.current = open;

  useBackInterceptor(open, onCancel);

  if (!glass) {
    return (
      <AnimatePresence>
        {open && (
          <ClassicConfirmOverlay
            title={title}
            description={description}
            confirmLabel={confirmLabel}
            danger={danger}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )}
      </AnimatePresence>
    );
  }

  return (
    <GlassDialog
      alert
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
    >
      <GlassDialogContent
        className="glass-dialog-anchored"
        style={glassOriginStyleRef.current}
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && e.propertyName === 'translate' && open) {
            refreshNestedGlass(e.currentTarget);
          }
        }}
      >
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

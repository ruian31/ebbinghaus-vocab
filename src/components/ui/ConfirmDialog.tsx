import { useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
import { refreshNestedGlass } from '../../lib/ui/motion';
import { computeCenteredGlassDialogStyle, getRecentModalOrigin } from '../../lib/ui/modalOrigin';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { ModalBackdrop } from './ModalBackdrop';

interface ConfirmDialogProps {
  /** Keep mounted with controlled `open` so GlassDialog plays both enter & exit animations */
  open?: boolean;
  title: string;
  description: string;
  cancelLabel?: string;
  confirmLabel?: string;
  danger?: boolean;
  icon?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

function ClassicConfirmOverlay({
  title,
  description,
  cancelLabel,
  confirmLabel,
  danger,
  icon,
  onCancel,
  onConfirm,
}: Omit<Required<Omit<ConfirmDialogProps, 'open' | 'icon'>>, never> & { icon?: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  const resolvedIcon = danger ? (
    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-500">
      <AlertTriangle className="h-4.5 w-4.5" />
    </span>
  ) : icon ? (
    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] [&_svg]:h-4.5 [&_svg]:w-4.5">
      {icon}
    </span>
  ) : null;

  const overlay = (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      <ModalBackdrop onClick={onCancel} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl will-change-transform"
      >
        <div className="flex items-start gap-3">
          {resolvedIcon}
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
            {cancelLabel}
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

  if (typeof document !== 'undefined') {
    return createPortal(overlay, document.body);
  }
  return overlay;
}

/** Confirmation modal: GlassDialog in Liquid Glass mode, main's minimalist modal when disabled */
export function ConfirmDialog({
  open = true,
  title,
  description,
  cancelLabel = '取消',
  confirmLabel = '确定',
  danger = false,
  icon,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const glass = useLiquidGlassEnabled();
  const prevOpenRef = useRef(false);
  const glassOriginStyleRef = useRef<CSSProperties | undefined>(undefined);

  if (open && !prevOpenRef.current) {
    glassOriginStyleRef.current = computeCenteredGlassDialogStyle(
      { width: 320, height: danger || icon ? 236 : 196 },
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
            cancelLabel={cancelLabel}
            confirmLabel={confirmLabel}
            danger={danger}
            icon={icon}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )}
      </AnimatePresence>
    );
  }

  return (
    <div
      className="contents"
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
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
          {danger ? (
            <GlassDialogIcon className="text-rose-500">
              <AlertTriangle />
            </GlassDialogIcon>
          ) : icon ? (
            <GlassDialogIcon className="text-[var(--accent)]">
              {icon}
            </GlassDialogIcon>
          ) : null}
          <GlassDialogTitle>{title}</GlassDialogTitle>
          <GlassDialogDescription>{description}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose variant="quiet" onClick={onCancel}>
              {cancelLabel}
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
    </div>
  );
}

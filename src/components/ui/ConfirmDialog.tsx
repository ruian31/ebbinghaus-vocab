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

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Frosted Liquid Glass alert dialog replacing native window.confirm */
export function ConfirmDialog({
  title,
  description,
  confirmLabel = '确定',
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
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

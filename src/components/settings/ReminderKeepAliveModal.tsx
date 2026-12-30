import { useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BatteryCharging,
  Check,
  CheckCircle2,
  ChevronRight,
  Power,
  ShieldCheck,
} from 'lucide-react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/ui/Toast';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { computeCenteredGlassDialogStyle, getRecentModalOrigin } from '../../lib/ui/modalOrigin';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import {
  type AndroidReminderKeepAliveStatus,
  getVendorKeepAliveGuide,
  openAndroidAutoStartSettings,
  openAndroidBatteryOptimizationSettings,
} from '../../lib/platform/reminderSettings';

export interface ReminderKeepAliveModalProps {
  open: boolean;
  status: AndroidReminderKeepAliveStatus | null;
  autoStartConfirmed: boolean;
  onToggleAutoStartConfirmed: (confirmed: boolean) => void;
  onClose: () => void;
  onAfterSettingsReturn?: () => void;
}

interface ActionStepProps {
  icon: ReactNode;
  title: string;
  detail: string;
  badgeText: string;
  badgeTone: 'success' | 'warning' | 'neutral';
  actionLabel: string;
  secondaryAction?: ReactNode;
  onAction: () => void;
}

function ActionStepCard({
  icon,
  title,
  detail,
  badgeText,
  badgeTone,
  actionLabel,
  secondaryAction,
  onAction,
}: ActionStepProps) {
  const badgeClasses =
    badgeTone === 'success'
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
      : badgeTone === 'warning'
      ? 'bg-amber-500/14 text-amber-700 dark:text-amber-300'
      : 'bg-[var(--accent-soft)] text-[var(--accent)]';

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
          {icon}
        </span>
        <div className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">{title}</span>
            <span
              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${badgeClasses}`}
            >
              {badgeTone === 'success' && <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />}
              <span>{badgeText}</span>
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--text-secondary)]">
            {detail}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
        {secondaryAction}
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={onAction}
          className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors cursor-pointer"
        >
          <span>{actionLabel}</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-75" />
        </motion.button>
      </div>
    </div>
  );
}

function ClassicKeepAliveOverlay({
  title,
  vendorLabel,
  body,
  onClose,
}: {
  title: string;
  vendorLabel: string;
  body: ReactNode;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  const overlay = (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 flex max-h-[86dvh] w-full max-w-[384px] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4.5 shadow-2xl will-change-transform"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
            <h4 className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</h4>
          </div>
          <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
            {vendorLabel}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">{body}</div>

        <div className="mt-3.5 flex items-center justify-end">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onClose}
            className="rounded-xl bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
          >
            完成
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

/**
 * Android 提醒防杀后台引导弹窗：
 * 精简展示后台无限制、自启动、横幅与锁屏、精确闹钟 4 项直达入口。
 */
export function ReminderKeepAliveModal({
  open,
  status,
  autoStartConfirmed,
  onToggleAutoStartConfirmed,
  onClose,
  onAfterSettingsReturn,
}: ReminderKeepAliveModalProps) {
  const glass = useLiquidGlassEnabled();
  const launchingRef = useRef(false);
  const prevOpenRef = useRef(false);
  const originStyleRef = useRef<CSSProperties | undefined>(undefined);

  if (open && !prevOpenRef.current) {
    originStyleRef.current = computeCenteredGlassDialogStyle(
      { width: 384, height: 460 },
      getRecentModalOrigin()
    );
  }
  prevOpenRef.current = open;

  useBackInterceptor(open, onClose);

  const vendor = status?.manufacturer ?? 'generic';
  const guide = getVendorKeepAliveGuide(vendor);
  const batteryIgnored = status?.batteryOptimizationIgnored ?? false;
  const hasVendorBatteryPage = status?.hasVendorBatteryPage ?? false;
  const autoStartState = status?.autoStartState ?? 'unknown';

  const runJump = async (task: () => Promise<void>) => {
    if (launchingRef.current) return;
    launchingRef.current = true;
    try {
      await task();
      onAfterSettingsReturn?.();
    } finally {
      launchingRef.current = false;
    }
  };

  const handleOpenBattery = () =>
    void runJump(async () => {
      const res = await openAndroidBatteryOptimizationSettings(
        batteryIgnored && hasVendorBatteryPage
      );
      if (!res.opened) {
        toast.error('未能打开省电设置，请前往系统应用管理调整');
      } else if (res.target === 'app-details' || res.target === 'system-battery') {
        toast.info(guide.batteryHint);
      }
    });

  const handleOpenAutoStart = () =>
    void runJump(async () => {
      const res = await openAndroidAutoStartSettings();
      if (!res.opened) {
        toast.error('未能打开自启动管理，请前往系统设置开启');
      } else if (res.target === 'app-details') {
        toast.info(guide.autoStartFallbackHint);
      }
    });

  const autoStartBadge =
    autoStartState === 'granted'
      ? { text: '已开启', tone: 'success' as const }
      : autoStartState === 'denied'
      ? { text: '未开启', tone: 'warning' as const }
      : autoStartConfirmed
      ? { text: '已确认', tone: 'success' as const }
      : { text: '待设置', tone: 'warning' as const };

  const title = '防杀后台设置';

  const body = (
    <div className="space-y-2 text-left">
      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-[11.5px] leading-snug text-emerald-800 dark:text-emerald-200">
        无后台常驻与长连接，仅到点唤醒发通知，不额外耗电。
      </div>

      <ActionStepCard
        icon={<BatteryCharging className="h-3.5 w-3.5" />}
        title={`1. ${guide.batteryTitle}`}
        detail={guide.batteryHint}
        badgeText={batteryIgnored ? '已放行' : '未开启'}
        badgeTone={batteryIgnored ? 'success' : 'warning'}
        actionLabel={batteryIgnored ? '去检查' : '去开启'}
        onAction={handleOpenBattery}
      />

      <ActionStepCard
        icon={<Power className="h-3.5 w-3.5" />}
        title={`2. ${guide.autoStartTitle}`}
        detail={guide.autoStartHint}
        badgeText={autoStartBadge.text}
        badgeTone={autoStartBadge.tone}
        actionLabel="去设置"
        secondaryAction={
          autoStartState === 'unknown' ? (
            <button
              type="button"
              onClick={() => onToggleAutoStartConfirmed(!autoStartConfirmed)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                autoStartConfirmed
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Check className="h-3 w-3 shrink-0" />
              <span>{autoStartConfirmed ? '已确认' : '我已开启'}</span>
            </button>
          ) : undefined
        }
        onAction={handleOpenAutoStart}
      />
    </div>
  );

  if (!glass) {
    return (
      <AnimatePresence>
        {open && (
          <ClassicKeepAliveOverlay
            title={title}
            vendorLabel={guide.vendorLabel}
            body={body}
            onClose={onClose}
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
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <GlassDialogContent
          className="glass-dialog-anchored !w-[min(24rem,calc(100%-2rem))] max-h-[86dvh]"
          style={originStyleRef.current}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'translate' && open) {
              refreshNestedGlass(e.currentTarget);
            }
          }}
        >
          <GlassDialogTitle className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-[#0088ff] dark:text-[#0a84ff]" />
              <span>{title}</span>
            </span>
            <span className="rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2 py-0.5 text-[10.5px] font-medium opacity-75">
              {guide.vendorLabel}
            </span>
          </GlassDialogTitle>

          <div className="max-h-[58dvh] overflow-y-auto pr-0.5">{body}</div>

          <GlassDialogFooter>
            <GlassDialogClose variant="solid" onClick={onClose}>
              完成
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}

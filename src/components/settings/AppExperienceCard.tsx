import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, ChevronRight, Clock, Send, ShieldCheck } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassDateReel } from '@/components/liquid-glass/glass-date-reel';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/ui/Toast';
import type { UserSettings } from '../../types/vocab';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { computeCenteredGlassDialogStyle, getRecentModalOrigin } from '../../lib/ui/modalOrigin';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import {
  isNativeApp,
  subscribeNativeAppStateChange,
  triggerHapticImpact,
  triggerHapticNotification,
} from '../../lib/platform/native';
import {
  type ReminderPermissionState,
  computeNextDailyTimestamp,
  getReminderPermissionStatus,
  requestReminderPermission,
  sendTestReminder,
} from '../../lib/platform/reminders';
import {
  type AndroidReminderKeepAliveStatus,
  getAndroidReminderKeepAliveStatus,
  isAutoStartManuallyConfirmed,
  isKeepAliveRecommendedReady,
  openAndroidNotificationSettings,
  setAutoStartManuallyConfirmed,
} from '../../lib/platform/reminderSettings';
import { CollapsibleSection, Switch } from '../ui/Controls';
import { ReminderKeepAliveModal } from './ReminderKeepAliveModal';

interface AppExperienceCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

function ClassicTimePickerOverlay({
  draftTime,
  body,
  onClose,
  onConfirm,
}: {
  draftTime: string;
  body: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="选择提醒时间"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-[320px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl will-change-transform"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h4 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
            选择提醒时间
          </h4>
          <span className="font-mono text-[14.5px] font-semibold tabular-nums text-[var(--accent)]">
            {draftTime}
          </span>
        </div>

        {body}

        <div className="mt-5 flex justify-end gap-2.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onClose}
            className="rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            取消
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onConfirm}
            className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:opacity-92 cursor-pointer"
          >
            确定
          </motion.button>
        </div>
      </div>
    </div>
  );
}

const QUICK_REMINDER_TIMES = ['08:00', '12:30', '20:30', '22:00'] as const;

/**
 * 复习提醒卡片（开启后仅占紧凑一行，点击时间胶囊弹出滚轮时间选择器弹窗）
 */
export function AppExperienceCard({ settings, onUpdate }: AppExperienceCardProps) {
  const glass = useLiquidGlassEnabled();
  const nativeApp = isNativeApp();
  const [permission, setPermission] = useState<ReminderPermissionState>(
    nativeApp ? 'prompt' : 'unsupported'
  );
  const [testing, setTesting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [keepAliveStatus, setKeepAliveStatus] = useState<AndroidReminderKeepAliveStatus | null>(
    null
  );
  const [autoStartConfirmed, setAutoStartConfirmed] = useState(() =>
    isAutoStartManuallyConfirmed()
  );
  const [keepAliveModalOpen, setKeepAliveModalOpen] = useState(false);
  const prevPickerOpenRef = useRef(false);
  const pickerOriginStyleRef = useRef<CSSProperties | undefined>(undefined);

  if (pickerOpen && !prevPickerOpenRef.current) {
    pickerOriginStyleRef.current = computeCenteredGlassDialogStyle(
      { width: 336, height: 340 },
      getRecentModalOrigin()
    );
  }
  prevPickerOpenRef.current = pickerOpen;

  useBackInterceptor(pickerOpen, () => setPickerOpen(false));

  const reminderEnabled = settings.reminderEnabled ?? false;
  const savedDailyTime = settings.reminderDailyTime || '20:30';
  const [dailyTime, setDailyTime] = useState(savedDailyTime);
  const [draftTime, setDraftTime] = useState(savedDailyTime);

  useEffect(() => {
    setDailyTime(savedDailyTime);
  }, [savedDailyTime]);

  useEffect(() => {
    if (!reminderEnabled) {
      setPickerOpen(false);
    }
  }, [reminderEnabled]);

  const refreshNativeReminderStatuses = useCallback(async () => {
    if (!nativeApp) return null;
    const [perm, status] = await Promise.all([
      getReminderPermissionStatus(),
      getAndroidReminderKeepAliveStatus(),
    ]);
    setPermission(perm);
    setKeepAliveStatus(status);
    return status;
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp) return;
    void refreshNativeReminderStatuses();
  }, [nativeApp, refreshNativeReminderStatuses]);

  // 用户从系统电池/自启动/通知设置页切回 App 时实时刷新状态徽章
  useEffect(() => {
    if (!nativeApp) return;
    return subscribeNativeAppStateChange((isActive) => {
      if (isActive) {
        void refreshNativeReminderStatuses();
      }
    });
  }, [nativeApp, refreshNativeReminderStatuses]);

  const showFeedback = (message: string, isError = false) => {
    if (isError) {
      toast.error(message);
    } else {
      toast.success(message);
    }
  };

  const openPicker = () => {
    setDraftTime(dailyTime);
    setPickerOpen(true);
  };

  const updateDraftTime = (nextTime: string | null) => {
    if (!nextTime || !/^\d{2}:\d{2}$/.test(nextTime) || nextTime === draftTime) {
      return;
    }
    setDraftTime(nextTime);
    triggerHapticImpact('light', settings.hapticsEnabled);
  };

  const formatNextTriggerLabel = (timeStr: string): string => {
    const now = Date.now();
    const nextAt = computeNextDailyTimestamp(timeStr, now);
    const isToday = new Date(nextAt).getDate() === new Date(now).getDate();
    return `${isToday ? '今天' : '明天'} ${timeStr} 生效`;
  };

  const confirmDraftTime = () => {
    setPickerOpen(false);
    if (draftTime === dailyTime) return;
    setDailyTime(draftTime);
    triggerHapticNotification('success', settings.hapticsEnabled);
    void onUpdate({ reminderDailyTime: draftTime });
    if (nativeApp) {
      showFeedback(`已设为每日 ${draftTime}（${formatNextTriggerLabel(draftTime)}）`);
    }
  };

  const handleToggleReminder = async (checked: boolean) => {
    if (!checked) {
      setPickerOpen(false);
      setKeepAliveModalOpen(false);
      await onUpdate({ reminderEnabled: false });
      showFeedback('已关闭每日复习提醒');
      return;
    }

    if (nativeApp) {
      let status = await getReminderPermissionStatus();
      if (status !== 'granted') {
        status = await requestReminderPermission();
      }
      setPermission(status);
      if (status !== 'granted') {
        showFeedback('请先在系统设置中授予通知权限后再开启复习提醒', true);
        return;
      }
    }

    await onUpdate({ reminderEnabled: true });
    triggerHapticNotification('success', settings.hapticsEnabled);
    showFeedback(
      nativeApp
        ? `已开启每日 ${dailyTime} 复习提醒`
        : '已保存提醒设置（安装 App 后生效）'
    );

    if (nativeApp) {
      void refreshNativeReminderStatuses();
    }
  };

  const handleOpenKeepAliveModal = async () => {
    if (nativeApp) {
      const latest = await getAndroidReminderKeepAliveStatus();
      setKeepAliveStatus(latest);
    }
    setKeepAliveModalOpen(true);
  };

  const handleCloseKeepAliveModal = () => {
    setKeepAliveModalOpen(false);
    void refreshNativeReminderStatuses();
  };

  const handleToggleAutoStartConfirmed = (confirmed: boolean) => {
    setAutoStartConfirmed(confirmed);
    setAutoStartManuallyConfirmed(confirmed);
  };

  const keepAliveReady = isKeepAliveRecommendedReady(keepAliveStatus, autoStartConfirmed);

  const handleOpenNotificationSettings = async () => {
    const res = await openAndroidNotificationSettings();
    if (!res.opened) {
      showFeedback('请前往系统设置 → 应用管理中手动开启通知权限', true);
    }
  };

  const handleSendTest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      const res = await sendTestReminder();
      if (res.ok) {
        setPermission('granted');
        triggerHapticNotification('success', settings.hapticsEnabled);
      }
      showFeedback(res.message, !res.ok);
    } catch {
      showFeedback('发送测试通知失败，请检查系统通知权限', true);
    } finally {
      setTesting(false);
    }
  };

  const timeWheelBody = (
    <div className="space-y-3">
      {/* 常用时间快捷预设（点击后滚轮弹簧平滑转至目标时间） */}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {QUICK_REMINDER_TIMES.map((preset) => {
          const active = draftTime === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => updateDraftTime(preset)}
              className={`inline-flex h-7 items-center justify-center rounded-full px-3 font-mono text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-current/[0.07] opacity-75 hover:bg-current/[0.12] hover:opacity-100'
              }`}
            >
              <span className="text-trim">{preset}</span>
            </button>
          );
        })}
      </div>

      {/* Apple 风格 3D 滚轮时间选择器 */}
      <div className="flex flex-col items-center">
        <div className="mb-1 grid w-40 grid-cols-2 text-center text-[11px] font-medium opacity-55 select-none">
          <span>时</span>
          <span>分</span>
        </div>

        <div className="relative inline-flex items-center justify-center">
          <GlassDateReel
            mode="time"
            hourCycle={24}
            minuteStep={1}
            intro={false}
            aria-label="每日提醒时间"
            value={draftTime}
            onValueChange={updateDraftTime}
            className="[&_[data-reel]]:w-20"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-[2] -translate-x-1/2 -translate-y-1/2 pb-[2px] font-mono text-lg font-semibold text-neutral-900/75 dark:text-white/80"
          >
            :
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-4 sm:p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)]'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 md:p-6 shadow-[var(--card-shadow)]'
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-primary)]">
            <Bell className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>复习提醒</span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            每日按设定时间发送本地复习通知
          </p>
        </div>
        <Switch checked={reminderEnabled} onChange={(c) => void handleToggleReminder(c)} />
      </div>

      {nativeApp && permission === 'denied' && (
        <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
          <span>系统通知权限已关闭，请前往系统设置开启通知权限。</span>
          {keepAliveStatus?.available && (
            <button
              type="button"
              onClick={() => void handleOpenNotificationSettings()}
              className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11.5px] font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              去开启
            </button>
          )}
        </div>
      )}

      <CollapsibleSection open={reminderEnabled} className="-mx-4 sm:-mx-5 md:-mx-6">
        <div className="px-4 sm:px-5 md:px-6 pt-3.5 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
            <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
              提醒时间
            </span>

            <div className="flex items-center gap-2">
              {glass ? (
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Clock />}
                  iconPosition="start"
                  aria-haspopup="dialog"
                  aria-label={`选择提醒时间，当前 ${dailyTime}`}
                  onClick={openPicker}
                  className="font-mono tabular-nums"
                >
                  {dailyTime}
                </GlassButton>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  aria-haspopup="dialog"
                  aria-label={`选择提醒时间，当前 ${dailyTime}`}
                  onClick={openPicker}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 font-mono text-[13px] font-semibold tabular-nums text-[var(--text-primary)] hover:border-[var(--accent)]/60 transition-colors cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="text-trim">{dailyTime}</span>
                </motion.button>
              )}

              {nativeApp &&
                (glass ? (
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<Send />}
                    iconPosition="start"
                    disabled={testing}
                    onClick={() => void handleSendTest()}
                    className="shrink-0"
                  >
                    {testing ? '预约中...' : '测试通知'}
                  </GlassButton>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    disabled={testing}
                    onClick={() => void handleSendTest()}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    <span>{testing ? '预约中...' : '测试通知'}</span>
                  </motion.button>
                ))}
            </div>
          </div>

          {keepAliveStatus?.available && (
            <button
              type="button"
              onClick={() => void handleOpenKeepAliveModal()}
              className="mt-3 flex w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 dark:bg-white/[0.03] px-3 py-2.5 text-left hover:border-[var(--accent)]/45 transition-colors cursor-pointer"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <ShieldCheck
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    keepAliveReady
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                    <span>防杀后台设置</span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                        keepAliveReady
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/14 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {keepAliveReady ? '已就绪' : '建议配置'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                    {keepAliveReady
                      ? '划掉后台也能准时提醒'
                      : '开启自启动与后台无限制，划掉后台也能提醒'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            </button>
          )}
        </div>
      </CollapsibleSection>

      {/* 时间选择弹窗 */}
      {glass ? (
        <GlassDialog
          open={pickerOpen}
          onOpenChange={(open) => {
            setPickerOpen(open);
          }}
        >
          <GlassDialogContent
            className="glass-dialog-anchored !w-[min(21rem,calc(100%-2rem))]"
            style={pickerOriginStyleRef.current}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && e.propertyName === 'translate' && pickerOpen) {
                refreshNestedGlass(e.currentTarget);
              }
            }}
          >
            <GlassDialogTitle className="flex items-center justify-between gap-2">
              <span>选择提醒时间</span>
              <span className="font-mono text-[15px] font-semibold tabular-nums text-[#0088ff] dark:text-[#0a84ff]">
                {draftTime}
              </span>
            </GlassDialogTitle>

            {timeWheelBody}

            <GlassDialogFooter>
              <GlassDialogClose variant="quiet">取消</GlassDialogClose>
              <GlassDialogClose variant="solid" onClick={confirmDraftTime}>
                确定
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      ) : (
        <AnimatePresence>
          {pickerOpen && (
            <ClassicTimePickerOverlay
              draftTime={draftTime}
              body={timeWheelBody}
              onClose={() => setPickerOpen(false)}
              onConfirm={confirmDraftTime}
            />
          )}
        </AnimatePresence>
      )}
      {/* Android 防杀后台提醒引导弹窗 */}
      <ReminderKeepAliveModal
        open={keepAliveModalOpen}
        status={keepAliveStatus}
        autoStartConfirmed={autoStartConfirmed}
        onToggleAutoStartConfirmed={handleToggleAutoStartConfirmed}
        onClose={handleCloseKeepAliveModal}
        onAfterSettingsReturn={() => void refreshNativeReminderStatuses()}
      />
    </section>
  );
}

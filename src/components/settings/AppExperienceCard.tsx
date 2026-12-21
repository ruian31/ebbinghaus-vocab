import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Bell, Send, Vibrate } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { UserSettings } from '../../types/vocab';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import {
  isNativeApp,
  triggerHapticImpact,
  triggerHapticNotification,
} from '../../lib/native';
import {
  type ReminderPermissionState,
  getReminderPermissionStatus,
  requestReminderPermission,
  sendTestReminder,
} from '../../lib/reminders';
import { Switch } from '../ui/Controls';

interface AppExperienceCardProps {
  settings: UserSettings;
  onUpdate: (partial: Partial<UserSettings>) => Promise<UserSettings>;
}

export function AppExperienceCard({ settings, onUpdate }: AppExperienceCardProps) {
  const glass = useLiquidGlassEnabled();
  const nativeApp = isNativeApp();
  const [permission, setPermission] = useState<ReminderPermissionState>(
    nativeApp ? 'prompt' : 'unsupported'
  );
  const [testing, setTesting] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeApp) return;
    void getReminderPermissionStatus().then(setPermission);
  }, [nativeApp]);

  const showFeedback = (message: string, isError = false) => {
    if (glass) {
      if (isError) {
        toast.error(message);
      } else {
        toast.success(message);
      }
    } else {
      setInlineNotice(message);
      window.setTimeout(() => setInlineNotice(null), 3200);
    }
  };

  const handleToggleHaptics = async (checked: boolean) => {
    await onUpdate({ hapticsEnabled: checked });
    if (checked) {
      triggerHapticImpact('medium', true);
    }
  };

  const handleToggleReminder = async (checked: boolean) => {
    if (!checked) {
      await onUpdate({ reminderEnabled: false });
      showFeedback('已关闭艾宾浩斯本地复习提醒');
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
        ? '已开启艾宾浩斯遗忘节点本地提醒'
        : '已保存提醒偏好（安装 Android / iOS App 后自动生效）'
    );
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

  const reminderEnabled = settings.reminderEnabled ?? false;
  const hapticsEnabled = settings.hapticsEnabled ?? true;
  const dailyTime = settings.reminderDailyTime || '20:30';
  const quietStart = settings.reminderQuietStart || '22:30';
  const quietEnd = settings.reminderQuietEnd || '08:00';

  return (
    <section
      className={
        glass
          ? 'rounded-[22px] border border-black/8 dark:border-white/12 bg-white/62 dark:bg-[#141822]/70 backdrop-blur-xl p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5'
          : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:p-6 shadow-[var(--card-shadow)] space-y-5'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-[15px] font-semibold">提醒与触感反馈</h3>
        </div>
        <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
          {nativeApp ? 'App 原生能力已就绪' : 'App 专属增强'}
        </span>
      </div>

      {/* Haptics Toggle */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13.5px] font-medium">
            <Vibrate className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>触觉震动反馈</span>
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            翻看释义、忘记/模糊/记得分级评分与完成本轮打卡时提供细腻震动手感
          </p>
        </div>
        <Switch checked={hapticsEnabled} onChange={(c) => void handleToggleHaptics(c)} />
      </div>

      {/* Ebbinghaus Local Reminders */}
      <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium">艾宾浩斯遗忘节点提醒</div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              纯本地智能聚合即将到期单词，在黄金复习窗口发送通知，免后端、离线也准时
            </p>
          </div>
          <Switch checked={reminderEnabled} onChange={(c) => void handleToggleReminder(c)} />
        </div>

        {nativeApp && permission === 'denied' && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
            当前系统通知权限已关闭，请前往手机「设置 → 应用管理 → 艾宾浩斯背单词 → 通知」开启。
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2.5 block">
            <span className="block text-[11.5px] text-[var(--text-muted)]">每日兜底提醒</span>
            <input
              type="time"
              value={dailyTime}
              onChange={(e) => {
                if (e.target.value) {
                  void onUpdate({ reminderDailyTime: e.target.value });
                }
              }}
              className="mt-1 w-full bg-transparent font-mono text-[14px] font-medium text-[var(--text-primary)] outline-none"
            />
          </label>

          <label className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2.5 block">
            <span className="block text-[11.5px] text-[var(--text-muted)]">免打扰开始</span>
            <input
              type="time"
              value={quietStart}
              onChange={(e) => {
                if (e.target.value) {
                  void onUpdate({ reminderQuietStart: e.target.value });
                }
              }}
              className="mt-1 w-full bg-transparent font-mono text-[14px] font-medium text-[var(--text-primary)] outline-none"
            />
          </label>

          <label className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2.5 block">
            <span className="block text-[11.5px] text-[var(--text-muted)]">免打扰结束</span>
            <input
              type="time"
              value={quietEnd}
              onChange={(e) => {
                if (e.target.value) {
                  void onUpdate({ reminderQuietEnd: e.target.value });
                }
              }}
              className="mt-1 w-full bg-transparent font-mono text-[14px] font-medium text-[var(--text-primary)] outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <p className="text-[11.5px] text-[var(--text-muted)]">
            夜间到期词（含凌晨 04:00 跨天词）会自动顺延至免打扰结束时刻统一提醒
          </p>
          {nativeApp &&
            (glass ? (
              <GlassButton
                size="sm"
                material="clear"
                icon={<Send />}
                iconPosition="start"
                disabled={testing}
                onClick={() => void handleSendTest()}
              >
                {testing ? '预约中...' : '发送测试通知'}
              </GlassButton>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                disabled={testing}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>{testing ? '预约中...' : '发送测试通知'}</span>
              </motion.button>
            ))}
        </div>

        {!glass && inlineNotice && (
          <p className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-[12px] font-medium text-[var(--accent)]">
            {inlineNotice}
          </p>
        )}
      </div>
    </section>
  );
}

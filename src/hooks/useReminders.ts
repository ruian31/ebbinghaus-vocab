import { useCallback, useEffect, useRef } from 'react';
import type { UserSettings } from '../types/vocab';
import { db, subscribeLocalDataChanged } from '../lib/db';
import { isNativeApp, subscribeNativeAppStateChange } from '../lib/native';
import { subscribeReminderTap, syncScheduledReminders } from '../lib/reminders';

interface UseRemindersOptions {
  enabled: boolean;
  onOpenStudy: () => void;
}

/**
 * 自动维护原生本地复习提醒队列：
 * - 设置变动（开关、每日时间、免打扰、切换词书）时立即刷新
 * - 本地背词/云同步变更时防抖刷新
 * - App 切入后台时立即刷新，确保离屏前排期最新
 * - 点击系统通知栏提醒时自动切到学习页
 */
export function useReminders(settings: UserSettings, options: UseRemindersOptions) {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onOpenStudyRef = useRef(options.onOpenStudy);
  onOpenStudyRef.current = options.onOpenStudy;
  const timerRef = useRef<number | null>(null);

  const rescheduleNow = useCallback(async () => {
    if (!isNativeApp()) return;
    try {
      const words = await db.words.toArray();
      await syncScheduledReminders(words, settingsRef.current);
    } catch {
      // ignore scheduling failures cleanly
    }
  }, []);

  // 1. 初始化完成或提醒相关设置变化时立即重算排期
  useEffect(() => {
    if (!options.enabled || !isNativeApp()) return;
    void rescheduleNow();
  }, [
    options.enabled,
    settings.reminderEnabled,
    settings.reminderDailyTime,
    settings.reminderQuietStart,
    settings.reminderQuietEnd,
    settings.activeBookId,
    rescheduleNow,
  ]);

  // 2. 背词或同步引起本地词库变更后防抖更新排期（本轮背完立即更新）
  useEffect(() => {
    if (!options.enabled || !isNativeApp() || !settings.reminderEnabled) return;

    const unsubscribe = subscribeLocalDataChanged(({ immediate }) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (immediate) {
        void rescheduleNow();
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          void rescheduleNow();
        }, 5000);
      }
    });

    return () => {
      unsubscribe();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [options.enabled, settings.reminderEnabled, rescheduleNow]);

  // 3. App 切到后台时立即落盘最新排期；点击通知时直达学习页
  useEffect(() => {
    if (!options.enabled || !isNativeApp()) return;

    const unsubAppState = subscribeNativeAppStateChange((isActive) => {
      if (!isActive && settingsRef.current.reminderEnabled) {
        void rescheduleNow();
      }
    });

    const unsubTap = subscribeReminderTap(() => {
      onOpenStudyRef.current();
    });

    return () => {
      unsubAppState();
      unsubTap();
    };
  }, [options.enabled, rescheduleNow]);

  return { rescheduleNow };
}

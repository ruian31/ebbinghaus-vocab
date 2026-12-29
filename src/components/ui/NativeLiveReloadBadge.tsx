import { getNativeLiveReloadInfo } from '@/lib/platform/native';
import { toast } from './Toast';

const MODE_LABELS = {
  usb: 'USB 端口转发',
  lan: '局域网 Wi-Fi',
  custom: '自定义服务',
} as const;

/**
 * 仅在原生 App 热重载开发模式下显示的轻量角标；
 * 调用方通过 `import.meta.env.DEV` 条件渲染，生产构建会自动剔除，正式包零痕迹。
 */
export function NativeLiveReloadBadge() {
  const info = getNativeLiveReloadInfo();
  if (!info) return null;

  const modeLabel = MODE_LABELS[info.mode];
  const detail = info.origin
    ? `热重载调试中（${modeLabel}）· ${info.origin}`
    : `热重载调试中（${modeLabel}）`;

  return (
    <button
      type="button"
      onClick={() => toast.info(detail)}
      aria-label={detail}
      title={detail}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-medium leading-none text-emerald-700 dark:text-emerald-300 active:scale-95 transition-transform cursor-pointer select-none"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      <span>热重载</span>
    </button>
  );
}

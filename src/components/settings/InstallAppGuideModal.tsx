import { useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  MonitorSmartphone,
  PlusSquare,
  Share,
  Smartphone,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/ui/Toast';
import type { AndroidApkDownloadInfo, PwaInstallStrategy } from '../../lib/platform/appInstall';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { computeCenteredGlassDialogStyle, getRecentModalOrigin } from '../../lib/ui/modalOrigin';
import { ModalBackdrop } from '../ui/ModalBackdrop';

export interface InstallAppGuideModalProps {
  open: boolean;
  onClose: () => void;
  strategy: PwaInstallStrategy;
  isIos: boolean;
  isMobileBrowser: boolean;
  prompting: boolean;
  apkDownload: AndroidApkDownloadInfo;
  onOneClickInstall: () => Promise<void>;
}

function StepRow({
  index,
  icon,
  title,
  detail,
}: {
  index: number;
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] px-3 py-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
        {icon}
      </span>
      <div className="min-w-0 text-left">
        <div className="text-[13px] font-medium text-[var(--text-primary)]">
          {index}. {title}
        </div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          {detail}
        </p>
      </div>
    </div>
  );
}

function ClassicInstallOverlay({
  title,
  body,
  onClose,
}: {
  title: string;
  body: React.ReactNode;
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
        className="relative z-10 w-full max-w-[380px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl will-change-transform"
      >
        <div className="mb-3.5 flex items-center gap-2">
          <MonitorSmartphone className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
          <h4 className="text-[15.5px] font-semibold text-[var(--text-primary)]">{title}</h4>
        </div>

        {body}

        <div className="mt-4 flex justify-end">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onClose}
            className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            知道了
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

export function InstallAppGuideModal({
  open,
  onClose,
  strategy,
  isIos,
  isMobileBrowser,
  prompting,
  apkDownload,
  onOneClickInstall,
}: InstallAppGuideModalProps) {
  const glass = useLiquidGlassEnabled();
  const prevOpenRef = useRef(false);
  const originStyleRef = useRef<CSSProperties | undefined>(undefined);

  if (open && !prevOpenRef.current) {
    originStyleRef.current = computeCenteredGlassDialogStyle(
      { width: 384, height: 390 },
      getRecentModalOrigin()
    );
  }
  prevOpenRef.current = open;

  useBackInterceptor(open, onClose);

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success('已复制网址，请粘贴到系统浏览器打开');
    } catch {
      toast.error('复制失败，请手动复制浏览器地址栏链接');
    }
  };

  const title =
    strategy === 'ios-safari'
      ? '添加到主屏幕'
      : strategy === 'in-app-browser'
      ? '在系统浏览器中安装'
      : strategy === 'prompt'
      ? '安装到桌面 / 主屏幕'
      : '获取桌面与手机客户端';

  const body = (
    <div className="space-y-3 text-left">
      {strategy === 'prompt' && (
        <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] p-3.5">
          <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            直接将网页安装为独立应用（PWA）：无需下载安装包、独立全屏窗口运行，并支持断网离线背词。
          </p>
          {glass ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<Download />}
              iconPosition="start"
              disabled={prompting}
              onClick={() => void onOneClickInstall()}
              className="w-full justify-center text-[var(--accent)]"
            >
              {prompting ? '正在拉起安装...' : '一键安装到本设备'}
            </GlassButton>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={prompting}
              onClick={() => void onOneClickInstall()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13px] font-medium text-white hover:opacity-92 disabled:opacity-60 cursor-pointer"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>{prompting ? '正在拉起安装...' : '一键安装到本设备'}</span>
            </motion.button>
          )}
        </div>
      )}

      {strategy === 'ios-safari' && (
        <div className="space-y-2">
          <StepRow
            index={1}
            icon={<Share className="h-3.5 w-3.5" />}
            title="轻点底部「分享」按钮"
            detail="在 Safari 底部工具栏找到带向上箭头的方框图标。"
          />
          <StepRow
            index={2}
            icon={<PlusSquare className="h-3.5 w-3.5" />}
            title="选择「添加到主屏幕」"
            detail="向上滑动分享菜单，点击「添加到主屏幕」。"
          />
          <StepRow
            index={3}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            title="点击右上角「添加」"
            detail="桌面出现图标后，点开即可像原生 App 一样全屏离线背词。"
          />
        </div>
      )}

      {strategy === 'in-app-browser' && (
        <div className="space-y-2.5">
          <StepRow
            index={1}
            icon={<Compass className="h-3.5 w-3.5" />}
            title="在系统浏览器中打开"
            detail="当前处于 App 内置浏览器，请点右上角「···」菜单，选择「在默认浏览器 / Safari 中打开」。"
          />
          <StepRow
            index={2}
            icon={<PlusSquare className="h-3.5 w-3.5" />}
            title="一键安装或下载 APK"
            detail={
              isIos
                ? '在 Safari 中打开后，点击底部「分享 → 添加到主屏幕」即可离线使用。'
                : '在 Chrome / Edge 中打开后可一键添加到桌面，或直接下载 Android 原生 APK。'
            }
          />
          <button
            type="button"
            onClick={() => void handleCopyCurrentUrl()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]/80 px-3 py-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>复制当前网址</span>
          </button>
        </div>
      )}

      {strategy === 'manual' && (
        <div className="space-y-2">
          {isMobileBrowser ? (
            <StepRow
              index={1}
              icon={<PlusSquare className="h-3.5 w-3.5" />}
              title="通过浏览器菜单添加到主屏幕"
              detail={
                isIos
                  ? '建议使用系统 Safari 打开本页，点底部「分享 → 添加到主屏幕」获得完整全屏离线体验。'
                  : '点浏览器右上角菜单，选择「安装应用」或「添加到主屏幕」，即可全屏离线使用。'
              }
            />
          ) : (
            <StepRow
              index={1}
              icon={<MonitorSmartphone className="h-3.5 w-3.5" />}
              title="通过浏览器一键安装为桌面应用"
              detail="在 Chrome / Edge 地址栏右侧点击「安装」图标，或在浏览器菜单选择「将网页安装为应用」，即可创建独立桌面窗口并离线使用。"
            />
          )}
        </div>
      )}

      {/* Android APK Download Section */}
      {!isIos && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] px-3.5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>Android 原生客户端</span>
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              原生离线发音与每日本地通知（{apkDownload.sourceLabel}）
            </p>
          </div>
          <a
            href={apkDownload.url}
            target={apkDownload.isDirectApk ? undefined : '_blank'}
            rel={apkDownload.isDirectApk ? undefined : 'noopener noreferrer'}
            download={apkDownload.isDirectApk ? '' : undefined}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors"
          >
            {apkDownload.isDirectApk ? (
              <Download className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>下载 APK</span>
          </a>
        </div>
      )}
    </div>
  );

  if (!glass) {
    return (
      <AnimatePresence>
        {open && <ClassicInstallOverlay title={title} body={body} onClose={onClose} />}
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
          className="glass-dialog-anchored !w-[min(24rem,calc(100%-2rem))]"
          style={originStyleRef.current}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'translate' && open) {
              refreshNestedGlass(e.currentTarget);
            }
          }}
        >
          <GlassDialogTitle className="flex items-center gap-2">
            <MonitorSmartphone className="h-4.5 w-4.5 shrink-0 text-[#0088ff] dark:text-[#0a84ff]" />
            <span>{title}</span>
          </GlassDialogTitle>

          {body}

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet" onClick={onClose}>
              知道了
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}

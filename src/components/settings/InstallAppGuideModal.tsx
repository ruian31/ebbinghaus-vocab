import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Monitor,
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
import {
  GITHUB_RELEASES_URL,
  type AndroidApkDownloadInfo,
  type DesktopOs,
  type PwaInstallStrategy,
} from '../../lib/platform/appInstall';
import {
  buildDesktopReleaseDownloads,
  fetchLatestPublicRelease,
  formatByteSize,
  type AppReleaseInfo,
} from '../../lib/platform/appUpdate';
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
  desktopOs?: DesktopOs;
  isInstalled?: boolean;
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
  isDesktopDownload,
  body,
  onClose,
}: {
  title: string;
  isDesktopDownload: boolean;
  body: React.ReactNode;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAnchoredModal({ dialogRef, fallbackY: 16 });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
        className={`relative z-10 w-full ${
          isDesktopDownload ? 'max-w-[424px]' : 'max-w-[380px]'
        } rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl will-change-transform`}
      >
        <div className="mb-3.5 flex items-center gap-2">
          {isDesktopDownload ? (
            <Monitor className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
          ) : (
            <MonitorSmartphone className="h-4.5 w-4.5 shrink-0 text-[var(--accent)]" />
          )}
          <h4 className="text-[15.5px] font-semibold text-[var(--text-primary)]">{title}</h4>
        </div>

        {body}

        <div className="mt-4 flex justify-end">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--border-strong)] px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <span className="text-trim">知道了</span>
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
  desktopOs = 'unknown',
  isInstalled = false,
  prompting,
  apkDownload,
  onOneClickInstall,
}: InstallAppGuideModalProps) {
  const glass = useLiquidGlassEnabled();
  const prevOpenRef = useRef(false);
  const originStyleRef = useRef<CSSProperties | undefined>(undefined);
  const [latestRelease, setLatestRelease] = useState<AppReleaseInfo | null>(null);

  const isDesktopBrowser = !isMobileBrowser;
  const isMacDesktop = isDesktopBrowser && desktopOs === 'macos';
  const showDesktopReleasePrimary = isDesktopBrowser && !isMacDesktop;

  if (open && !prevOpenRef.current) {
    originStyleRef.current = computeCenteredGlassDialogStyle(
      { width: showDesktopReleasePrimary ? 424 : 384, height: showDesktopReleasePrimary ? 430 : 390 },
      getRecentModalOrigin()
    );
  }
  prevOpenRef.current = open;

  useBackInterceptor(open, onClose);

  useEffect(() => {
    if (!open || !isDesktopBrowser) return;
    let cancelled = false;
    void fetchLatestPublicRelease().then((release) => {
      if (!cancelled && release) {
        setLatestRelease(release);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, isDesktopBrowser]);

  const desktopDownloads = useMemo(
    () => buildDesktopReleaseDownloads(latestRelease, desktopOs),
    [latestRelease, desktopOs]
  );

  const releasePageUrl = latestRelease?.htmlUrl || GITHUB_RELEASES_URL;
  const releaseVersionTag = latestRelease ? `v${latestRelease.version}` : null;

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success('已复制网址，请粘贴到系统浏览器打开');
    } catch {
      toast.error('复制失败，请手动复制浏览器地址栏链接');
    }
  };

  const title = isDesktopBrowser
    ? isMacDesktop
      ? '安装桌面应用'
      : '下载桌面客户端'
    : strategy === 'ios-safari'
    ? '添加到主屏幕'
    : strategy === 'in-app-browser'
    ? '在系统浏览器中安装'
    : strategy === 'prompt'
    ? '添加到主屏幕'
    : '获取手机客户端';

  const body = isDesktopBrowser ? (
    <div className="space-y-3 text-left">
      {showDesktopReleasePrimary ? (
        <>
          <div className="space-y-2">
            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
              原生桌面客户端支持系统托盘常驻、全局快捷键（<span className="font-mono text-[11.5px] text-[var(--text-primary)]">Alt+Shift+E</span>）与应用内自动更新。
            </p>

            {desktopDownloads.map((item) => {
              const metaParts = [item.subtitle];
              if (item.isDirectDownload && releaseVersionTag) {
                metaParts.push(releaseVersionTag);
              }
              if (item.isDirectDownload && item.sizeBytes > 0) {
                metaParts.push(formatByteSize(item.sizeBytes));
              } else if (!item.isDirectDownload) {
                metaParts.push('GitHub Releases');
              }

              return (
                <div
                  key={item.os}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                    item.recommended
                      ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)]/35 dark:bg-[var(--accent-soft)]/25'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <span className="inline-flex items-center rounded-md bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-secondary)]">
                        <span className="text-trim">{item.formatLabel}</span>
                      </span>
                      {item.recommended && (
                        <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          <span className="text-trim">当前系统</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                      {metaParts.join(' · ')}
                    </p>
                  </div>

                  <a
                    href={item.url}
                    target={item.isDirectDownload ? undefined : '_blank'}
                    rel={item.isDirectDownload ? undefined : 'noopener noreferrer'}
                    download={item.isDirectDownload ? '' : undefined}
                    className={
                      item.recommended
                        ? 'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-transparent bg-[var(--accent)] px-3 text-[12px] font-medium text-white hover:opacity-92 transition-opacity'
                        : 'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors'
                    }
                  >
                    {item.isDirectDownload ? (
                      <Download className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="text-trim">下载 {item.formatLabel}</span>
                  </a>
                </div>
              );
            })}

            <div className="flex items-center justify-end pt-0.5">
              <a
                href={releasePageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors"
              >
                <span>查看全部 Release 版本</span>
                <ArrowUpRight className="h-3 w-3 shrink-0" />
              </a>
            </div>
          </div>

          {/* 轻量网页版（PWA）作为补充方案 */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] px-3.5 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>轻量网页版（PWA）</span>
                  {isInstalled && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                      <span className="text-trim">已安装</span>
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  {isInstalled
                    ? '当前已以独立窗口运行网页版，支持离线缓存与自动更新。'
                    : strategy === 'prompt'
                    ? '免下载安装包，在浏览器中独立窗口运行并支持离线缓存。'
                    : '免下载安装包，可在 Chrome / Edge 地址栏点击「安装」图标创建独立桌面窗口。'}
                </p>
              </div>

              {!isInstalled && strategy === 'prompt' && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={prompting}
                  onClick={() => void onOneClickInstall()}
                  className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">{prompting ? '安装中...' : '一键安装'}</span>
                </motion.button>
              )}
            </div>
          </div>
        </>
      ) : (
        /* macOS 桌面浏览器：暂未发布 macOS 原生包，优先引导桌面 PWA 安装 */
        <>
          {isInstalled ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-[12.5px] text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>当前已作为独立桌面应用运行，支持断网离线背词并自动保持最新。</span>
            </div>
          ) : strategy === 'prompt' ? (
            <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] p-3.5">
              <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                直接将网页安装为独立桌面应用（PWA）：无需下载安装包、独立窗口运行，并支持断网离线背词。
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
                  {prompting ? '正在拉起安装...' : '一键安装到桌面'}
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
                  <span>{prompting ? '正在拉起安装...' : '一键安装到桌面'}</span>
                </motion.button>
              )}
            </div>
          ) : (
            <StepRow
              index={1}
              icon={<Monitor className="h-3.5 w-3.5" />}
              title="将网页安装为独立桌面应用"
              detail="在 Safari 菜单栏选择「文件 → 添加到程序坞」，或在 Chrome / Edge 地址栏点击「安装」图标，即可创建独立桌面窗口并离线使用。"
            />
          )}

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Windows / Linux 桌面安装包
              </div>
              <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                暂未提供 macOS 安装包，其他桌面端可前往 Releases 下载
              </p>
            </div>
            <a
              href={releasePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">Releases</span>
            </a>
          </div>
        </>
      )}
    </div>
  ) : (
    <div className="space-y-3 text-left">
      {strategy === 'prompt' && (
        <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 dark:bg-white/[0.04] p-3.5">
          <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            直接将网页添加到主屏幕（PWA）：无需下载安装包、独立全屏运行，并支持断网离线背词。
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
        </div>
      )}

      {/* Android APK Download Section (mobile non-iOS only) */}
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
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors"
          >
            {apkDownload.isDirectApk ? (
              <Download className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="text-trim">下载 APK</span>
          </a>
        </div>
      )}
    </div>
  );

  if (!glass) {
    return (
      <AnimatePresence>
        {open && (
          <ClassicInstallOverlay
            key="install-modal-overlay"
            title={title}
            isDesktopDownload={showDesktopReleasePrimary}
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
          className={`glass-dialog-anchored ${
            showDesktopReleasePrimary
              ? '!w-[min(26.5rem,calc(100%-2rem))]'
              : '!w-[min(24rem,calc(100%-2rem))]'
          }`}
          style={originStyleRef.current}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'translate' && open) {
              refreshNestedGlass(e.currentTarget);
            }
          }}
        >
          <GlassDialogTitle className="flex items-center gap-2">
            {showDesktopReleasePrimary ? (
              <Monitor className="h-4.5 w-4.5 shrink-0 text-[#0088ff] dark:text-[#0a84ff]" />
            ) : (
              <MonitorSmartphone className="h-4.5 w-4.5 shrink-0 text-[#0088ff] dark:text-[#0a84ff]" />
            )}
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

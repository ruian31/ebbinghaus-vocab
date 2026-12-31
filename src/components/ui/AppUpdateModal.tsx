import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import {
  formatByteSize,
  formatTransferSpeed,
  parseReleaseNotes,
  resolveAppUpdateViewFlags,
  splitReleaseBullet,
  type AppReleaseInfo,
  type AppUpdateMode,
  type AppUpdatePlatform,
  type AppUpdateProgress,
  type AppUpdateStatus,
} from '../../lib/platform/appUpdate';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { ModalBackdrop } from './ModalBackdrop';

export interface AppUpdateModalProps {
  platform: AppUpdatePlatform;
  electronPlatform: string | null;
  currentVersion: string;
  status: AppUpdateStatus;
  mode: AppUpdateMode;
  release: AppReleaseInfo | null;
  progress: AppUpdateProgress | null;
  downloadedFilePath?: string | null;
  errorMessage: string | null;
  needsInstallPermission: boolean;
  onStartDownload: () => void;
  onCancelDownload: () => void;
  onInstallUpdate: () => void;
  onOpenDownloadedFile?: () => void;
  onRevealDownloadedFile: () => void;
  onOpenReleasePage: () => void;
  onRemindLater: () => void;
  onSkipVersion: () => void;
  onClose: () => void;
}

function formatPublishedDate(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPlatformSummary(
  platform: AppUpdatePlatform,
  electronPlatform: string | null,
  mode: AppUpdateMode
): string {
  if (platform === 'electron') {
    if (mode === 'electron-auto') {
      return electronPlatform === 'win32'
        ? '支持应用内静默更新并自动重启，学习进度完整保留'
        : '支持应用内自动更新升级，学习进度完整保留';
    }
    return electronPlatform === 'linux'
      ? '应用内直接下载 .deb 安装包，完成后一键打开系统安装器'
      : '应用内直接下载安装包，完成后一键打开安装';
  }
  if (platform === 'android') {
    return mode === 'android-native'
      ? '应用内直接下载 APK 并调起系统覆盖安装，学习数据完整保留'
      : '将打开最新 APK 下载链接，直接覆盖安装即可';
  }
  return '';
}

function SectionHeading({ title }: { title: string }) {
  return (
    <h4 className="text-[12.5px] font-semibold tracking-[0.01em] text-[var(--text-primary)]/90">
      {title}
    </h4>
  );
}

export function AppUpdateModal({
  platform,
  electronPlatform,
  currentVersion,
  status,
  mode,
  release,
  progress,
  downloadedFilePath,
  errorMessage,
  needsInstallPermission,
  onStartDownload,
  onCancelDownload,
  onInstallUpdate,
  onOpenDownloadedFile,
  onRevealDownloadedFile,
  onOpenReleasePage,
  onRemindLater,
  onSkipVersion,
  onClose,
}: AppUpdateModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGL = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGL);
  useAnchoredModal({
    dialogRef,
    ready: useWebGL ? glassReady : true,
    fallbackY: useWebGL ? 0 : 16,
    onEntered: () => {
      if (useWebGL) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);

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

  const [showDetailedNotes, setShowDetailedNotes] = useState(false);
  const noteBlocks = useMemo(() => parseReleaseNotes(release?.body), [release?.body]);
  const hasCollapsibleDetails = useMemo(
    () =>
      noteBlocks.some((block) => {
        if (block.type !== 'bullet') return false;
        const { lead, body } = splitReleaseBullet(block.text);
        return Boolean(lead && body.length > 24);
      }),
    [noteBlocks]
  );
  const publishedDate = useMemo(
    () => formatPublishedDate(release?.publishedAt || ''),
    [release?.publishedAt]
  );
  const platformSummary = useMemo(
    () => getPlatformSummary(platform, electronPlatform, mode),
    [platform, electronPlatform, mode]
  );

  const {
    isDownloading,
    isDownloaded,
    isInstalling,
    isError,
    hasInstallError,
    hasPausedProgress,
  } = resolveAppUpdateViewFlags({ status, progress, downloadedFilePath });

  const percent = Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0)));
  const speedText = progress?.bytesPerSecond ? formatTransferSpeed(progress.bytesPerSecond) : '';
  const assetSize = release?.matchedAsset?.size || progress?.total || 0;
  const targetVersion = release?.version || '';

  const primaryInstallLabel =
    platform === 'electron'
      ? mode === 'electron-auto'
        ? isInstalling
          ? '正在重启...'
          : '重启并安装'
        : '打开安装包'
      : needsInstallPermission
      ? '授权并安装'
      : isInstalling
      ? '正在打开...'
      : '立即安装';

  const primaryDownloadLabel = hasPausedProgress
    ? '继续下载'
    : platform === 'electron'
    ? mode === 'electron-auto'
      ? '立即更新'
      : '下载更新'
    : mode === 'android-native'
    ? '立即更新'
    : '前往下载';

  const secondaryBtnClass = `inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-3.5 text-[13px] font-medium text-[var(--text-primary)] active:scale-[0.97] transition-[background-color,transform] cursor-pointer ${
    glass
      ? 'rounded-full bg-black/[0.055] hover:bg-black/[0.09] dark:bg-white/[0.09] dark:hover:bg-white/[0.15]'
      : 'rounded-xl bg-[var(--bg-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12]'
  }`;

  const renderPrimaryButton = ({
    label,
    icon,
    disabled,
    onClick,
  }: {
    label: string;
    icon: React.ReactNode;
    disabled?: boolean;
    onClick: () => void;
  }) =>
    useWebGL ? (
      <GlassButton
        size="md"
        material="tinted"
        disabled={disabled}
        icon={icon}
        iconPosition="start"
        onClick={onClick}
        className="shrink-0 bg-blue-600 text-white"
      >
        {label}
      </GlassButton>
    ) : (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-4 text-[13px] font-semibold text-white active:scale-[0.97] disabled:opacity-55 transition-[opacity,transform] cursor-pointer ${
          glass
            ? 'rounded-full bg-blue-600 shadow-[0_4px_14px_rgba(37,99,235,0.3)]'
            : 'rounded-xl bg-[var(--accent)] hover:opacity-92'
        }`}
      >
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5">
          {icon}
        </span>
        <span>{label}</span>
      </button>
    );

  const cardBody = (
    <div className="flex max-h-[min(78dvh,540px)] min-h-0 w-full flex-col overflow-hidden">
      {/* Hero Header */}
      <div className="shrink-0">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative h-12 w-12 shrink-0">
              <img
                src="/pwa-192x192.png"
                alt="艾宾浩斯背单词"
                className="h-12 w-12 rounded-[14px] object-cover shadow-[0_6px_18px_rgba(15,23,42,0.14)] ring-1 ring-black/8 dark:ring-white/14"
              />
              {(isDownloaded || isInstalling) && (
                <span className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-white dark:ring-[#151a24]">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                  {isInstalling
                    ? platform === 'electron' && mode === 'electron-auto'
                      ? '正在安装并重启'
                      : '正在打开安装程序'
                    : isDownloaded
                    ? '新版本已准备就绪'
                    : isDownloading
                    ? '正在下载更新'
                    : hasInstallError
                    ? '自动安装未能完成'
                    : `版本 ${targetVersion ? `v${targetVersion}` : '更新'}`}
                </h3>
                {!isDownloaded && !isDownloading && !isInstalling && !hasInstallError && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                    新版本
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
                  <span>v{currentVersion}</span>
                  {targetVersion && (
                    <>
                      <ArrowRight className="h-3 w-3 opacity-60" />
                      <span className="font-medium text-[var(--text-secondary)]">
                        v{targetVersion}
                      </span>
                    </>
                  )}
                </span>
                {publishedDate && (
                  <>
                    <span className="opacity-45">·</span>
                    <span>{publishedDate}</span>
                  </>
                )}
                {assetSize > 0 && (
                  <>
                    <span className="opacity-45">·</span>
                    <span>{formatByteSize(assetSize)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {useWebGL ? (
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭更新弹窗"
              className="w-8 shrink-0 !px-0"
            />
          ) : (
            <button
              type="button"
              aria-label="关闭更新弹窗"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mx-5 sm:mx-6 h-px bg-black/[0.06] dark:bg-white/[0.08]" />
      </div>

      {/* Scrollable Changelog Canvas */}
      <div
        className="scroll-stable min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 space-y-4"
        style={{ overscrollBehavior: 'contain' }}
      >
        {noteBlocks.length > 0 ? (
          <div className="space-y-2.5">
            {noteBlocks.map((block, idx) => {
              if (block.type === 'heading') {
                return (
                  <div key={idx} className={idx > 0 ? 'pt-3' : ''}>
                    <SectionHeading title={block.text} />
                  </div>
                );
              }
              if (block.type === 'bullet') {
                const { lead, body } = splitReleaseBullet(block.text);
                const shouldCollapseDetail = Boolean(
                  lead && body.length > 24 && !showDetailedNotes
                );
                return (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]"
                  >
                    <span className="mt-[9px] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--accent)]/70" />
                    <p className="min-w-0 break-words">
                      {lead ? (
                        shouldCollapseDetail ? (
                          <span className="text-[var(--text-primary)]/90">{lead}</span>
                        ) : (
                          <>
                            <span className="font-medium text-[var(--text-primary)]">
                              {lead}
                            </span>
                            <span className="text-[var(--text-muted)]">：</span>
                            <span>{body}</span>
                          </>
                        )
                      ) : (
                        body
                      )}
                    </p>
                  </div>
                );
              }
              return (
                <p
                  key={idx}
                  className="text-[13.5px] leading-[1.6] text-[var(--text-secondary)] break-words"
                >
                  {block.text}
                </p>
              );
            })}
          </div>
        ) : (
          <p className="text-[13.5px] leading-[1.65] text-[var(--text-secondary)]">
            本次更新包含多项体验打磨与稳定性修复，建议升级到最新版本以获得更流畅的背词与同步体验。
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            {hasCollapsibleDetails ? (
              <button
                type="button"
                onClick={() => setShowDetailedNotes((prev) => !prev)}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>{showDetailedNotes ? '收起详细说明' : '展开详细说明'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    showDetailedNotes ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <span className="leading-relaxed">{platformSummary}</span>
            )}
          </div>
          {release?.htmlUrl && (
            <button
              type="button"
              onClick={onOpenReleasePage}
              className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent)] hover:underline underline-offset-2 cursor-pointer"
            >
              <span>完整日志</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Status Strip + Action Footer */}
      <div className="shrink-0">
        {(isDownloading || (hasPausedProgress && !isError)) && (
          <div className="px-5 pt-2 pb-1 sm:px-6">
            <div className="rounded-2xl bg-black/[0.035] dark:bg-white/[0.055] px-3.5 py-3 space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="font-medium text-[var(--text-primary)] tabular-nums">
                  {progress && progress.total > 0
                    ? `${isDownloading ? '' : '已暂停 · '}${formatByteSize(progress.transferred)} / ${formatByteSize(progress.total)}`
                    : progress && progress.transferred > 0
                    ? `${isDownloading ? '已下载' : '已暂停 · 已缓存'} ${formatByteSize(progress.transferred)}`
                    : '正在连接下载节点...'}
                </span>
                <span className="font-mono text-[12px] font-semibold tabular-nums text-[var(--accent)]">
                  {percent}%{isDownloading && speedText ? ` · ${speedText}` : ''}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                <motion.div
                  className={`h-full rounded-full ${
                    isDownloading ? 'bg-[var(--accent)]' : 'bg-[var(--accent)]/60'
                  }`}
                  initial={false}
                  animate={{ width: `${Math.max(percent, 3)}%` }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                />
              </div>
            </div>
          </div>
        )}

        {isDownloaded && platform === 'android' && needsInstallPermission && (
          <div className="px-5 pt-2 pb-1 sm:px-6">
            <div className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-amber-800 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>需先开启「允许安装此来源的应用」，开启后返回将自动继续安装</span>
            </div>
          </div>
        )}

        {isInstalling && (
          <div className="px-5 pt-2 pb-1 sm:px-6">
            <div className="flex items-center gap-2 rounded-2xl bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--accent)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span>
                {platform === 'electron' && mode === 'electron-auto'
                  ? electronPlatform === 'linux'
                    ? '正在请求系统授权并安装 .deb 更新，若弹出密码框请输入密码以完成升级...'
                    : '正在启动安装程序并重启应用，请稍候...'
                  : '正在调起系统安装器...'}
              </span>
            </div>
          </div>
        )}

        {isDownloaded && !needsInstallPermission && (
          <div className="px-5 pt-2 pb-1 sm:px-6">
            <div className="flex items-center gap-2 rounded-2xl bg-emerald-500/10 px-3.5 py-2.5 text-[12.5px] text-emerald-700 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} />
              <span>
                {platform === 'electron' && mode === 'electron-auto'
                  ? '安装包已校验就绪，点击「重启并安装」即可自动完成升级'
                  : platform === 'electron'
                  ? '安装包已保存到「下载」文件夹，点击即可打开安装'
                  : '新版 APK 已就绪，点击即可调起系统安装器'}
              </span>
            </div>
          </div>
        )}

        {isError && errorMessage && (
          <div className="px-5 pt-2 pb-1 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-700 dark:text-rose-300">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <span className="break-words">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={onOpenReleasePage}
                className="shrink-0 font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                手动下载
              </button>
            </div>
          </div>
        )}

        <div className="mx-5 sm:mx-6 mt-1 h-px bg-black/[0.05] dark:bg-white/[0.07]" />

        <div className="px-5 py-3.5 sm:px-6 sm:py-4">
          {isDownloaded || isInstalling ? (
            <div className="flex items-center justify-between gap-2.5">
              {platform === 'electron' && mode === 'electron-direct' ? (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={onRevealDownloadedFile}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-50 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span>在文件夹中显示</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={onClose}
                  className="rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] disabled:opacity-50 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  {platform === 'electron' &&
                  mode === 'electron-auto' &&
                  electronPlatform !== 'linux'
                    ? '退出时自动安装'
                    : '稍后安装'}
                </button>
              )}

              {renderPrimaryButton({
                label: primaryInstallLabel,
                icon: isInstalling ? (
                  <Loader2 className="animate-spin" />
                ) : platform === 'android' && needsInstallPermission ? (
                  <ArrowUpRight />
                ) : (
                  <RotateCcw />
                ),
                disabled: isInstalling,
                onClick: onInstallUpdate,
              })}
            </div>
          ) : hasInstallError ? (
            <div className="flex items-center justify-between gap-2.5">
              {platform === 'electron' ? (
                <button
                  type="button"
                  onClick={onRevealDownloadedFile}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span>在文件夹中显示</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  稍后安装
                </button>
              )}

              <div className="flex items-center gap-2">
                {platform === 'electron' &&
                  mode === 'electron-auto' &&
                  onOpenDownloadedFile &&
                  (useWebGL ? (
                    <GlassButton size="md" material="clear" onClick={onOpenDownloadedFile}>
                      打开安装包
                    </GlassButton>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenDownloadedFile}
                      className={secondaryBtnClass}
                    >
                      打开安装包
                    </button>
                  ))}

                {renderPrimaryButton({
                  label:
                    platform === 'electron' && mode === 'electron-direct'
                      ? '打开安装包'
                      : '重试安装',
                  icon: <RotateCcw />,
                  onClick: onInstallUpdate,
                })}
              </div>
            </div>
          ) : isDownloading ? (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={onCancelDownload}
                className="rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                暂停下载
              </button>

              {useWebGL ? (
                <GlassButton size="md" material="clear" onClick={onClose}>
                  后台下载
                </GlassButton>
              ) : (
                <button type="button" onClick={onClose} className={secondaryBtnClass}>
                  后台下载
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={onSkipVersion}
                className="rounded-full px-2 py-1.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                跳过此版本
              </button>

              <div className="flex items-center gap-2">
                {useWebGL ? (
                  <GlassButton size="md" material="clear" onClick={onRemindLater}>
                    稍后
                  </GlassButton>
                ) : (
                  <button type="button" onClick={onRemindLater} className={secondaryBtnClass}>
                    稍后
                  </button>
                )}

                {renderPrimaryButton({
                  label: isError ? (hasPausedProgress ? '继续下载' : '重试') : primaryDownloadLabel,
                  icon: isError && !hasPausedProgress ? <RefreshCw /> : <Download />,
                  onClick: onStartDownload,
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const overlay = (
    <div
      data-glass-skip={useWebGL ? undefined : ''}
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center px-4 sm:px-5"
    >
      <ModalBackdrop onClick={onClose} />
      {useWebGL ? (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="软件更新"
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-[452px] will-change-transform"
        >
          <GlassCard tint={0.82} blur={12} className="w-full overflow-hidden rounded-[26px]">
            <div data-glass-skip="" className="w-full">
              {cardBody}
            </div>
          </GlassCard>
        </div>
      ) : (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="软件更新"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 w-full max-w-[432px] overflow-hidden will-change-transform ${
            mobileGlass
              ? 'rounded-[26px] border border-black/10 bg-[#fbfcfe] shadow-[0_20px_56px_rgba(15,23,42,0.24)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_22px_60px_rgba(0,0,0,0.62)]'
              : 'rounded-[22px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
          }`}
        >
          {cardBody}
        </div>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(overlay, document.body);
  }
  return overlay;
}

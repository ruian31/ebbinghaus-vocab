import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  MessageSquareText,
  MonitorSmartphone,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import {
  APP_VERSION,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
} from '../../lib/platform/appInstall';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useAppUpdate } from '../../hooks/platform/useAppUpdate';
import { useOtaUpdate } from '../../hooks/platform/useOtaUpdate';
import { usePwaInstall } from '../../hooks/platform/usePwaInstall';
import { InstallAppGuideModal } from './InstallAppGuideModal';
import { MobileDownloadQrModal } from './MobileDownloadQrModal';

export function AppInstallAboutCard() {
  const glass = useLiquidGlassEnabled();
  const {
    env,
    strategy,
    apkDownload,
    prompting,
    isNative,
    isDesktopApp,
    isInstalled,
    canOneClickInstall,
    triggerPrompt,
  } = usePwaInstall();
  const appUpdate = useAppUpdate();
  const otaUpdate = useOtaUpdate();
  const [guideOpen, setGuideOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const displayVersion = appUpdate.supported ? appUpdate.currentVersion : APP_VERSION;
  const shortOtaHash = otaUpdate.isUsingOta && otaUpdate.currentBundleHash
    ? otaUpdate.currentBundleHash.slice(0, 6)
    : null;
  const hasPendingOta = Boolean(otaUpdate.supported && otaUpdate.pendingBundleHash);
  const isCheckingAnyUpdate =
    appUpdate.status === 'checking' || otaUpdate.status === 'checking';
  const useQrForMobileApk = isDesktopApp || !env.isMobileBrowser;
  const hasPausedDownload =
    appUpdate.status === 'available' && Boolean(appUpdate.progress && appUpdate.progress.transferred > 0);
  const pausedPercent = Math.round(appUpdate.progress?.percent ?? 0);

  const handleApplyOtaNow = async () => {
    const res = await otaUpdate.applyNow();
    if (!res.ok && res.error) {
      toast.error(res.error);
    }
  };

  const handleRollbackOta = async () => {
    const res = await otaUpdate.rollbackToBuiltIn();
    if (!res.ok && res.error) {
      toast.error(res.error);
    }
  };

  const handleManualUpdateAction = async () => {
    if (
      appUpdate.status === 'available' ||
      appUpdate.status === 'downloading' ||
      appUpdate.status === 'downloaded' ||
      appUpdate.status === 'installing' ||
      (appUpdate.status === 'error' && Boolean(appUpdate.downloadedFilePath))
    ) {
      appUpdate.openModal();
      return;
    }
    if (hasPendingOta) {
      await handleApplyOtaNow();
      return;
    }

    const result = await appUpdate.checkForUpdate({ manual: true, silent: false });
    if (result.status === 'up-to-date') {
      if (otaUpdate.supported) {
        const otaResult = await otaUpdate.checkForOtaUpdate({ silent: false });
        if (otaResult.status === 'ready') {
          const toastId = toast.success('发现新功能热更新，已下载就绪', {
            description: '下次启动会自动生效，也可以立即刷新体验',
            duration: 8000,
            action: {
              label: '立即生效',
              onAction: () => {
                toast.dismiss(toastId);
                void handleApplyOtaNow();
              },
            },
          });
          return;
        }
        if (otaResult.status === 'error' && otaResult.errorMessage) {
          toast.error(otaResult.errorMessage);
          return;
        }
      }
      toast.success(`当前已是最新版本（v${result.currentVersion}）`);
    } else if (result.status === 'error' && result.errorMessage) {
      toast.error(result.errorMessage);
    }
  };

  const handleOneClickInstall = async () => {
    const outcome = await triggerPrompt();
    if (outcome === 'accepted') {
      setGuideOpen(false);
      toast.success('已发起安装，稍后即可从桌面打开使用');
    } else if (outcome === 'unavailable') {
      setGuideOpen(true);
    }
  };

  const isDesktopBrowser = !isNative && !isDesktopApp && !env.isMobileBrowser;
  const showDesktopReleaseRow = isDesktopBrowser && env.desktopOs !== 'macos';

  const webClientTitle = showDesktopReleaseRow
    ? '下载桌面客户端'
    : isDesktopBrowser
    ? '安装桌面应用'
    : '添加到主屏幕';

  const webClientDescription = showDesktopReleaseRow
    ? env.desktopOs === 'windows'
      ? '提供 Windows (.exe) 安装包，支持系统托盘、全局快捷键与自动更新'
      : env.desktopOs === 'linux'
      ? '提供 Linux (.deb) 安装包，支持系统托盘、全局快捷键与自动更新'
      : '支持 Windows / Linux 原生安装，具备系统托盘、全局快捷键与自动更新'
    : isDesktopBrowser
    ? isInstalled
      ? '当前已作为独立桌面应用运行，支持断网离线背词'
      : canOneClickInstall
      ? '免下载安装包，独立窗口运行并支持离线缓存'
      : '将网页安装为独立桌面窗口，自动保持最新并支持离线背词'
    : isInstalled
    ? '当前已作为独立应用运行，支持断网离线背词'
    : canOneClickInstall
    ? '免下载安装包，独立全屏运行并支持离线缓存'
    : strategy === 'ios-safari'
    ? '通过 Safari 添加到主屏幕，获得全屏离线背词体验'
    : strategy === 'in-app-browser'
    ? '在系统浏览器中打开后即可一键添加到主屏幕'
    : '将网页添加到主屏幕，独立全屏运行并自动保持最新';

  const webClientActionLabel = showDesktopReleaseRow
    ? '下载客户端'
    : canOneClickInstall
    ? prompting
      ? '安装中...'
      : '一键安装'
    : strategy === 'ios-safari'
    ? '安装步骤'
    : '安装指引';

  const updateStatusText =
    isCheckingAnyUpdate
      ? '正在检查最新版本...'
      : otaUpdate.status === 'applying'
      ? '正在应用更新...'
      : appUpdate.status === 'downloading'
      ? '正在后台下载更新'
      : appUpdate.status === 'installing'
      ? '正在安装更新...'
      : appUpdate.status === 'downloaded'
      ? '新版本已就绪，点击安装'
      : appUpdate.status === 'error' && appUpdate.downloadedFilePath
      ? '安装包已就绪，点击查看安装指引'
      : appUpdate.status === 'available' && appUpdate.release
      ? hasPausedDownload
        ? `v${appUpdate.release.version} 已下载 ${pausedPercent}%`
        : `有可用更新 v${appUpdate.release.version}`
      : hasPendingOta
      ? '前端热更新已就绪，下次启动自动生效，也可立即刷新'
      : appUpdate.status === 'up-to-date'
      ? '当前已是最新版本'
      : '自动检查并安装新版本';

  const updateActionLabel =
    isCheckingAnyUpdate
      ? '检查中'
      : otaUpdate.status === 'applying'
      ? '应用中'
      : appUpdate.status === 'downloading'
      ? '查看进度'
      : appUpdate.status === 'installing'
      ? '安装中'
      : appUpdate.status === 'downloaded'
      ? '立即安装'
      : appUpdate.status === 'error' && appUpdate.downloadedFilePath
      ? '查看安装'
      : appUpdate.status === 'available'
      ? hasPausedDownload
        ? '继续下载'
        : '查看更新'
      : hasPendingOta
      ? '立即生效'
      : '检查更新';

  const showPwaInstallRow = !isNative && !isDesktopApp;
  const showMobileDownloadRow = !isNative;
  const hasTopRows = appUpdate.supported || showPwaInstallRow || showMobileDownloadRow;

  return (
    <>
      <section
        className={
          glass
            ? 'rounded-[22px] border border-black/8 dark:border-white/14 bg-white/[0.92] md:bg-white/62 dark:bg-[#161b26]/[0.94] md:dark:bg-[#141822]/70 md:backdrop-blur-xl p-4 sm:p-5 md:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),var(--card-shadow)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),var(--card-shadow)] space-y-4'
            : 'rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 md:p-6 shadow-[var(--card-shadow)] space-y-4'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-primary)]">
            <MonitorSmartphone className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="text-trim">客户端与关于</span>
          </h3>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)]">
            {isNative
              ? `Android v${displayVersion}${shortOtaHash ? ` · #${shortOtaHash}` : ''}`
              : isDesktopApp
              ? `Desktop v${displayVersion}${shortOtaHash ? ` · #${shortOtaHash}` : ''}`
              : `v${displayVersion}`}
          </span>
        </div>

        <div className="space-y-3.5">
          {/* 仅 Electron 桌面端与 Android 原生端显示应用更新检查入口 */}
          {appUpdate.supported && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    应用版本更新
                  </h4>
                  {appUpdate.status === 'available' && appUpdate.release && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent)]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                      <span>
                        {hasPausedDownload
                          ? `已暂停 ${pausedPercent}%`
                          : `新版本 v${appUpdate.release.version}`}
                      </span>
                    </span>
                  )}
                  {appUpdate.status === 'downloading' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                      <span>下载中 {Math.round(appUpdate.progress?.percent ?? 0)}%</span>
                    </span>
                  )}
                  {appUpdate.status === 'downloaded' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <span>已就绪</span>
                    </span>
                  )}
                  {appUpdate.status !== 'available' &&
                    appUpdate.status !== 'downloading' &&
                    appUpdate.status !== 'downloaded' &&
                    hasPendingOta && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <span className="text-trim">热更新已就绪</span>
                      </span>
                    )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                  <span>{updateStatusText}</span>
                  {otaUpdate.isUsingOta && otaUpdate.status !== 'applying' && (
                    <button
                      type="button"
                      onClick={() => void handleRollbackOta()}
                      className="text-[11.5px] text-[var(--text-secondary)] underline decoration-dotted underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      恢复内置版本
                    </button>
                  )}
                </div>
              </div>

              {glass ? (
                <GlassButton
                  size="sm"
                  material="clear"
                  disabled={isCheckingAnyUpdate || otaUpdate.status === 'applying'}
                  icon={
                    isCheckingAnyUpdate || otaUpdate.status === 'applying' ? (
                      <Loader2 className="animate-spin" />
                    ) : appUpdate.status === 'available' ||
                      appUpdate.status === 'downloading' ||
                      appUpdate.status === 'downloaded' ? (
                      <Download />
                    ) : (
                      <RefreshCw />
                    )
                  }
                  iconPosition="start"
                  onClick={() => void handleManualUpdateAction()}
                >
                  {updateActionLabel}
                </GlassButton>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={isCheckingAnyUpdate || otaUpdate.status === 'applying'}
                  onClick={() => void handleManualUpdateAction()}
                  className={
                    appUpdate.status === 'available' ||
                    appUpdate.status === 'downloaded' ||
                    hasPendingOta
                      ? 'inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-60 cursor-pointer'
                      : 'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-60 cursor-pointer'
                  }
                >
                  {isCheckingAnyUpdate || otaUpdate.status === 'applying' ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : appUpdate.status === 'available' ||
                    appUpdate.status === 'downloading' ||
                    appUpdate.status === 'downloaded' ? (
                    <Download className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="text-trim">{updateActionLabel}</span>
                </motion.button>
              )}
            </div>
          )}

          {/* Web 端显示桌面客户端下载或 PWA 安装入口（Desktop 端已为独立客户端，不展示多余托盘说明行） */}
          {showPwaInstallRow && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    {webClientTitle}
                  </h4>
                  {showDesktopReleaseRow && isInstalled && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span className="text-trim">网页版已安装</span>
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  {webClientDescription}
                </p>
              </div>

              {!showDesktopReleaseRow && isInstalled ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-3 py-1 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>已安装</span>
                </span>
              ) : glass ? (
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Download />}
                  iconPosition="start"
                  disabled={!showDesktopReleaseRow && prompting}
                  onClick={() => {
                    if (!showDesktopReleaseRow && canOneClickInstall) {
                      void handleOneClickInstall();
                    } else {
                      setGuideOpen(true);
                    }
                  }}
                >
                  {webClientActionLabel}
                </GlassButton>
              ) : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={!showDesktopReleaseRow && prompting}
                  onClick={() => {
                    if (!showDesktopReleaseRow && canOneClickInstall) {
                      void handleOneClickInstall();
                    } else {
                      setGuideOpen(true);
                    }
                  }}
                  className={
                    !showDesktopReleaseRow && canOneClickInstall
                      ? 'inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-60 cursor-pointer'
                      : 'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                  }
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-trim">{webClientActionLabel}</span>
                </motion.button>
              )}
            </div>
          )}

          {/* 手机端下载：桌面端（Electron / 桌面浏览器）改为扫码下载，手机浏览器保留直接下载 APK */}
          {showMobileDownloadRow && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 ${
                appUpdate.supported || showPwaInstallRow
                  ? 'border-t border-[var(--border-subtle)] pt-3.5'
                  : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    {useQrForMobileApk ? '扫码下载手机端' : '下载 Android 客户端'}
                  </h4>
                  {!useQrForMobileApk && (
                    <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {apkDownload.sourceLabel}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  支持系统原生离线发音、每日本地复习提醒与触觉反馈
                </p>
              </div>

              {useQrForMobileApk ? (
                glass ? (
                  <GlassButton
                    size="sm"
                    material="clear"
                    icon={<QrCode />}
                    iconPosition="start"
                    onClick={() => setQrOpen(true)}
                  >
                    扫码下载
                  </GlassButton>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => setQrOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <QrCode className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">扫码下载</span>
                  </motion.button>
                )
              ) : glass ? (
                <GlassButton
                  asChild
                  size="sm"
                  material="clear"
                  icon={apkDownload.isDirectApk ? <Smartphone /> : <ExternalLink />}
                  iconPosition="start"
                >
                  <a
                    href={apkDownload.url}
                    target={apkDownload.isDirectApk ? undefined : '_blank'}
                    rel={apkDownload.isDirectApk ? undefined : 'noopener noreferrer'}
                    download={apkDownload.isDirectApk ? '' : undefined}
                  >
                    下载 APK
                  </a>
                </GlassButton>
              ) : (
                <motion.a
                  href={apkDownload.url}
                  target={apkDownload.isDirectApk ? undefined : '_blank'}
                  rel={apkDownload.isDirectApk ? undefined : 'noopener noreferrer'}
                  download={apkDownload.isDirectApk ? '' : undefined}
                  whileTap={{ scale: 0.96 }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {apkDownload.isDirectApk ? (
                    <Smartphone className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="text-trim">下载 APK</span>
                </motion.a>
              )}
            </div>
          )}
        </div>

        {/* About & Feedback */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 ${
            hasTopRows ? 'border-t border-[var(--border-subtle)] pt-3.5' : ''
          }`}
        >
          <p className="text-[12px] text-[var(--text-muted)]">
            离线优先 · 艾宾浩斯跨端背单词 · 开源免费
          </p>
          <div className="flex items-center gap-3 text-[12px] font-medium">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>GitHub 仓库</span>
            </a>
            <a
              href={GITHUB_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors"
            >
              <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
              <span>问题反馈</span>
            </a>
          </div>
        </div>
      </section>

      {!isNative && !isDesktopApp && (
        <InstallAppGuideModal
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          strategy={strategy}
          isIos={env.isIos}
          isMobileBrowser={env.isMobileBrowser}
          desktopOs={env.desktopOs}
          isInstalled={isInstalled}
          prompting={prompting}
          apkDownload={apkDownload}
          onOneClickInstall={handleOneClickInstall}
        />
      )}

      <AnimatePresence>
        {qrOpen && <MobileDownloadQrModal apkDownload={apkDownload} onClose={() => setQrOpen(false)} />}
      </AnimatePresence>
    </>
  );
}

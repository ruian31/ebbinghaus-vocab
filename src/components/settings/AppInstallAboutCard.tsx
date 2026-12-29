import { useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  MessageSquareText,
  MonitorSmartphone,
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
import { usePwaInstall } from '../../hooks/platform/usePwaInstall';
import { InstallAppGuideModal } from './InstallAppGuideModal';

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
  const [guideOpen, setGuideOpen] = useState(false);

  const handleOneClickInstall = async () => {
    const outcome = await triggerPrompt();
    if (outcome === 'accepted') {
      setGuideOpen(false);
      toast.success('已发起安装，稍后即可从桌面打开使用');
    } else if (outcome === 'unavailable') {
      setGuideOpen(true);
    }
  };

  const pwaDescription = isInstalled
    ? '当前已作为独立应用运行，支持断网离线背词'
    : canOneClickInstall
    ? '免下载安装包，独立全屏窗口运行并支持离线缓存'
    : strategy === 'ios-safari'
    ? '通过 Safari 添加到主屏幕，获得全屏离线背词体验'
    : strategy === 'in-app-browser'
    ? '在系统浏览器中打开后即可一键添加到主屏幕'
    : '将网页安装为独立桌面或手机应用，自动保持最新';

  const pwaActionLabel = canOneClickInstall
    ? prompting
      ? '安装中...'
      : '一键安装'
    : strategy === 'ios-safari'
    ? '安装步骤'
    : '安装指引';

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
              ? `Android v${APP_VERSION}`
              : isDesktopApp
              ? `Desktop v${APP_VERSION}`
              : `v${APP_VERSION}`}
          </span>
        </div>

        {/* Web / Desktop 端：Web 端显示 PWA 安装，Desktop 端显示托盘说明；两者均保留 Android APK 下载 */}
        {!isNative && (
          <div className="space-y-3.5">
            {/* Row 1: Install PWA or Desktop Tray Info */}
            {isDesktopApp ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    桌面客户端（系统托盘）
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    关闭窗口自动驻留托盘，可按 Alt+Shift+E 随时唤起或在托盘菜单切换开机自启
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-3 py-1 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>运行中</span>
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    安装到桌面 / 主屏幕
                  </h4>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    {pwaDescription}
                  </p>
                </div>

                {isInstalled ? (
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
                    disabled={prompting}
                    onClick={() => {
                      if (canOneClickInstall) {
                        void handleOneClickInstall();
                      } else {
                        setGuideOpen(true);
                      }
                    }}
                  >
                    {pwaActionLabel}
                  </GlassButton>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    disabled={prompting}
                    onClick={() => {
                      if (canOneClickInstall) {
                        void handleOneClickInstall();
                      } else {
                        setGuideOpen(true);
                      }
                    }}
                    className={
                      canOneClickInstall
                        ? 'inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-medium text-white hover:opacity-92 disabled:opacity-60 cursor-pointer'
                        : 'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                    }
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-trim">{pwaActionLabel}</span>
                  </motion.button>
                )}
              </div>
            )}

            {/* Row 2: Android APK Download */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                    下载 Android 客户端
                  </h4>
                  <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                    {apkDownload.sourceLabel}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  支持系统原生离线发音、每日本地复习提醒与触觉反馈
                </p>
              </div>

              {glass ? (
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
          </div>
        )}

        {/* Row 3: About & Feedback */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 ${
            !isNative ? 'border-t border-[var(--border-subtle)] pt-3.5' : ''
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
          prompting={prompting}
          apkDownload={apkDownload}
          onOneClickInstall={handleOneClickInstall}
        />
      )}
    </>
  );
}

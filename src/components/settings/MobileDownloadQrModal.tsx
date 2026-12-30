import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, Smartphone, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { toast } from '@/components/ui/Toast';
import type { AndroidApkDownloadInfo } from '../../lib/platform/appInstall';
import { encodeQrMatrix } from '../../lib/poster/qrMatrix';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { ModalBackdrop } from '../ui/ModalBackdrop';

export interface MobileDownloadQrModalProps {
  apkDownload: AndroidApkDownloadInfo;
  onClose: () => void;
}

const QUIET_ZONE = 3;

function QrCodeSvg({ url, size = 188 }: { url: string; size?: number }) {
  const { viewBoxSize, pathData } = useMemo(() => {
    const matrix = encodeQrMatrix(url);
    const total = matrix.size + QUIET_ZONE * 2;
    const cmds: string[] = [];
    for (let y = 0; y < matrix.size; y++) {
      const row = matrix.grid[y];
      for (let x = 0; x < matrix.size; x++) {
        if (row[x]) {
          cmds.push(`M${x + QUIET_ZONE},${y + QUIET_ZONE}h1v1h-1z`);
        }
      }
    }
    return { viewBoxSize: total, pathData: cmds.join('') };
  }, [url]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="手机端下载二维码"
      className="block rounded-xl bg-white"
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill="#ffffff" />
      <path d={pathData} fill="#111827" />
    </svg>
  );
}

export function MobileDownloadQrModal({ apkDownload, onClose }: MobileDownloadQrModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGL = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const [copied, setCopied] = useState(false);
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

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(apkDownload.url);
      setCopied(true);
      toast.success('已复制下载链接');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('复制失败，请点击打开页面获取链接');
    }
  };

  const cardBody = (
    <div className="flex w-full flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Smartphone className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold leading-tight tracking-[-0.015em] text-[var(--text-primary)]">
              扫码下载手机端
            </h3>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Android 客户端 · {apkDownload.sourceLabel}
            </p>
          </div>
        </div>

        {useWebGL ? (
          <GlassButton
            size="sm"
            material="clear"
            icon={<X />}
            onClick={onClose}
            aria-label="关闭"
            className="w-8 shrink-0 !px-0"
          />
        ) : (
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] hover:bg-black/[0.09] hover:text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* QR Code */}
      <div className="flex flex-col items-center px-5 pt-2 pb-4">
        <div className="rounded-2xl bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.1)] ring-1 ring-black/6">
          <QrCodeSvg url={apkDownload.url} size={184} />
        </div>
        <p className="mt-3.5 text-center text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          使用手机相机或浏览器扫码
          <br />
          打开后下载最新 <span className="font-mono text-[12px] text-[var(--text-primary)]">.apk</span> 安装包
        </p>
      </div>

      {/* Footer */}
      <div className="mx-5 h-px bg-black/[0.06] dark:bg-white/[0.08]" />
      <div className="flex items-center justify-between gap-2 px-5 py-3.5 text-[12.5px]">
        <button
          type="button"
          onClick={() => void handleCopyUrl()}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 font-medium text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{copied ? '已复制链接' : '复制链接'}</span>
        </button>

        <a
          href={apkDownload.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]/70 transition-colors"
        >
          <span>浏览器直接打开</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
        </a>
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
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
    >
      <ModalBackdrop onClick={onClose} />
      {useWebGL ? (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="扫码下载手机端"
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-[340px] will-change-transform"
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
          aria-label="扫码下载手机端"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 w-full max-w-[340px] overflow-hidden will-change-transform ${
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

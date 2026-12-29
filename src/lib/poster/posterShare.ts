import { getRuntimeInstallEnvironment } from '../platform/appInstall';

export interface PosterShareCapabilities {
  canShareFile: boolean;
  canCopyImage: boolean;
  isInAppBrowser: boolean;
  isNative: boolean;
  isMobileBrowser: boolean;
}

export type PosterShareOutcome =
  | { status: 'shared' }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
  | { status: 'failed'; message: string };

export type PosterCopyOutcome =
  | { status: 'copied' }
  | { status: 'unsupported' }
  | { status: 'failed'; message: string };

/**
 * 探测当前运行环境支持的海报分享与复制能力
 */
export function detectPosterShareCapabilities(): PosterShareCapabilities {
  const env = getRuntimeInstallEnvironment();

  let canShareFile = false;
  let canCopyImage = false;

  if (typeof navigator !== 'undefined') {
    try {
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function') {
        const probe = new File([new Uint8Array([137, 80, 78, 71])], 'probe.png', {
          type: 'image/png',
        });
        canShareFile = Boolean(navigator.canShare({ files: [probe] }));
      }
    } catch {
      canShareFile = false;
    }

    try {
      canCopyImage =
        typeof navigator.clipboard?.write === 'function' &&
        typeof ClipboardItem !== 'undefined';
    } catch {
      canCopyImage = false;
    }
  }

  return {
    canShareFile,
    canCopyImage,
    isInAppBrowser: env.isInAppBrowser,
    isNative: env.isNative,
    isMobileBrowser: env.isMobileBrowser,
  };
}

/**
 * 触发浏览器 PNG 图片下载（带 ObjectURL 自动回收）
 */
export function downloadPosterImage(blob: Blob, dataUrl: string, filename: string): boolean {
  if (typeof document === 'undefined') return false;

  let objectUrl: string | null = null;
  try {
    const link = document.createElement('a');
    link.download = filename;
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(blob);
      link.href = objectUrl;
    } else {
      link.href = dataUrl;
    }
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (objectUrl) {
      const toRevoke = objectUrl;
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(toRevoke);
        } catch {
          // ignore
        }
      }, 2000);
    }
    return true;
  } catch {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
    return false;
  }
}

/**
 * 将海报 PNG 写入系统剪贴板（桌面端可直接 Ctrl+V 粘贴到微信 / QQ）
 */
export async function copyPosterImage(blob: Blob): Promise<PosterCopyOutcome> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return { status: 'unsupported' };
  }

  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return { status: 'copied' };
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : '浏览器未授予剪贴板写入权限',
    };
  }
}

/**
 * 调用 Web Share API Level 2 分享 PNG 海报文件
 */
export async function sharePosterImage(params: {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
}): Promise<PosterShareOutcome> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof File !== 'function'
  ) {
    return { status: 'unsupported' };
  }

  try {
    const file = new File([params.blob], params.filename, { type: 'image/png' });
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return { status: 'unsupported' };
    }
    await navigator.share({
      title: params.title,
      text: params.text,
      files: [file],
    });
    return { status: 'shared' };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : '系统分享调起失败',
    };
  }
}

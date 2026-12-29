import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { parseBatchWords } from '../../lib/dicts/importParser';
import type { WordItem } from '../../types/vocab';
import { refreshNestedGlass } from '../../lib/ui/motion';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { ModalBackdrop } from '../ui/ModalBackdrop';

interface ImportModalProps {
  onClose: () => void;
  onImport: (items: WordItem[]) => Promise<void>;
}

const SAMPLE_TEXT = `serendipity,/ˌserənˈdɪpəti/,n.,意外发现珍奇事物的运气,Finding this café was pure serendipity.,发现这家咖啡馆纯属意外之喜。
lucid,/ˈluːsɪd/,adj.,清晰易懂的,Her explanation was remarkably lucid.,她的解释格外清晰易懂。`;

export function ImportModal({ onClose, onImport }: ImportModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const [text, setText] = useState('');
  const deferredText = useDeferredValue(text);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);
  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    onEntered: () => {
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(true, onClose);

  const previewItems = useMemo(() => parseBatchWords(deferredText), [deferredText]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setText(content);
  };

  const handleConfirm = async () => {
    if (previewItems.length === 0) return;
    setImporting(true);
    try {
      await onImport(previewItems);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  if (!useWebGLModal) {
    const mobileGlass = glass && isMobile;
    return (
      <div
        data-glass-skip=""
        className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      >
        <ModalBackdrop onClick={onClose} />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain p-5 sm:p-6 will-change-transform ${
            mobileGlass
              ? 'rounded-[24px] border border-black/10 bg-[#fbfcfe] shadow-[0_18px_48px_rgba(15,23,42,0.22)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_18px_52px_rgba(0,0,0,0.58)]'
              : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl'
          }`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[16px] font-semibold">批量导入词单（CSV / TXT）</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className={
                mobileGlass
                  ? 'flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-secondary)] active:scale-90 transition-transform dark:bg-white/[0.08] cursor-pointer'
                  : 'rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer'
              }
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            每行一个单词，支持逗号或 Tab 分隔：
            <code
              className={`mx-1 rounded px-1.5 py-0.5 text-[11.5px] ${
                mobileGlass
                  ? 'bg-black/[0.06] dark:bg-white/[0.08]'
                  : 'bg-[var(--bg-subtle)]'
              }`}
            >
              单词, 音标, 词性, 中文释义, 英文例句, 例句翻译
            </code>
            （最少只需「单词, 中文释义」两列）
          </p>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                mobileGlass
                  ? 'rounded-full border border-black/10 bg-black/[0.04] text-[var(--text-primary)] dark:border-white/14 dark:bg-white/[0.08]'
                  : 'rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              选择 CSV/TXT 文件
              <input
                type="file"
                accept=".csv,.txt"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => setText(SAMPLE_TEXT)}
              className={
                mobileGlass
                  ? 'inline-flex items-center rounded-full border border-black/10 bg-black/[0.04] px-3 py-1.5 text-[12.5px] font-medium text-[var(--accent)] active:scale-95 transition-transform dark:border-white/14 dark:bg-white/[0.08] cursor-pointer'
                  : 'text-[12.5px] text-[var(--accent)] hover:underline cursor-pointer'
              }
            >
              填入示例格式
            </button>
          </div>

          <textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="粘贴词单内容，每行一词..."
            className={`w-full p-3 text-[16px] sm:text-[13px] font-mono outline-none focus:border-[var(--accent)] ${
              mobileGlass
                ? 'rounded-2xl border border-black/10 bg-black/[0.03] dark:border-white/14 dark:bg-white/[0.05]'
                : 'rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]'
            }`}
          />

          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-secondary)]">
              已识别有效单词：
              <strong className="ml-1 tabular-nums text-[var(--text-primary)]">
                {previewItems.length}
              </strong>{' '}
              个
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`px-4 py-2 text-[13.5px] font-medium active:scale-95 transition-[background-color,transform] cursor-pointer ${
                  mobileGlass
                    ? 'rounded-full border border-black/10 bg-black/[0.04] text-[var(--text-secondary)] dark:border-white/14 dark:bg-white/[0.08]'
                    : 'rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                取消
              </button>
              <button
                type="button"
                disabled={previewItems.length === 0 || importing}
                onClick={handleConfirm}
                className={`px-4 py-2 text-[13.5px] font-medium text-white hover:opacity-92 active:scale-95 disabled:opacity-45 transition-[opacity,transform] cursor-pointer ${
                  mobileGlass
                    ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                    : 'rounded-xl bg-[var(--accent)]'
                }`}
              >
                {importing ? '导入中...' : `导入 ${previewItems.length} 词`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-lg will-change-transform"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-6">
          <div data-glass-skip="">
            <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[16px] font-semibold">批量导入词单（CSV / TXT）</h3>
            <GlassButton
              size="sm"
              material="clear"
              icon={<X />}
              onClick={onClose}
              aria-label="关闭"
              className="w-8 !px-0"
            />
          </div>

          <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            每行一个单词，支持逗号或 Tab 分隔：
            <code className="mx-1 rounded bg-black/[0.06] dark:bg-white/[0.08] px-1.5 py-0.5 text-[11.5px]">
              单词, 音标, 词性, 中文释义, 英文例句, 例句翻译
            </code>
            （最少只需「单词, 中文释义」两列）
          </p>

          <div className="mb-3 flex items-center gap-2.5">
            <GlassButton
              size="sm"
              material="clear"
              icon={<Upload />}
              iconPosition="start"
              onClick={() => fileRef.current?.click()}
            >
              选择 CSV/TXT 文件
            </GlassButton>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <GlassButton
              size="sm"
              material="clear"
              onClick={() => setText(SAMPLE_TEXT)}
            >
              填入示例格式
            </GlassButton>
          </div>

          <textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="粘贴词单内容，每行一词..."
            className="w-full rounded-2xl border border-black/10 dark:border-white/15 bg-white/55 dark:bg-black/25 p-3 text-[13px] font-mono outline-none focus:border-[var(--accent)]"
          />

          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-secondary)]">
              已识别有效单词：
              <strong className="ml-1 text-[var(--text-primary)]">{previewItems.length}</strong> 个
            </span>
            <div className="flex gap-2.5">
              <GlassButton size="md" material="clear" onClick={onClose}>
                取消
              </GlassButton>
              <GlassButton
                size="md"
                material="tinted"
                disabled={previewItems.length === 0 || importing}
                onClick={handleConfirm}
                className="bg-blue-600 text-white"
              >
                {importing ? '导入中...' : `导入 ${previewItems.length} 词`}
              </GlassButton>
            </div>
          </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

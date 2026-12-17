import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Upload, X } from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { parseBatchWords } from '../../lib/importParser';
import type { WordItem } from '../../types/vocab';
import { useGlassReady } from '../../hooks/useGlassReady';

interface ImportModalProps {
  onClose: () => void;
  onImport: (items: WordItem[]) => Promise<void>;
}

const SAMPLE_TEXT = `serendipity,/ˌserənˈdɪpəti/,n.,意外发现珍奇事物的运气,Finding this café was pure serendipity.,发现这家咖啡馆纯属意外之喜。
lucid,/ˈluːsɪd/,adj.,清晰易懂的,Her explanation was remarkably lucid.,她的解释格外清晰易懂。`;

export function ImportModal({ onClose, onImport }: ImportModalProps) {
  const [text, setText] = useState('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glassReady = useGlassReady(dialogRef);

  const previewItems = useMemo(() => parseBatchWords(text), [text]);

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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        aria-hidden
        data-glass-skip=""
        className="pointer-events-none fixed inset-0 bg-black/38 backdrop-blur-[2px]"
      />
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0 }}
        animate={glassReady ? { opacity: 1 } : { opacity: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-lg"
      >
        <GlassCard tint={0.78} blur={12} className="w-full rounded-[28px] p-6">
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
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}

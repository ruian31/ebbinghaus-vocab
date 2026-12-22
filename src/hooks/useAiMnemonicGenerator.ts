import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { AiMnemonicConfig, AiMnemonicStyle, WordItem } from '../types/vocab';
import { generateAiMnemonics, isAiConfigReady } from '../lib/aiMnemonic';
import { useLiquidGlassEnabled } from '../lib/liquidGlassMode';

interface UseAiMnemonicGeneratorOptions {
  aiConfig: AiMnemonicConfig;
  wordId: string;
  onAppendMnemonics: (wordId: string, texts: string[]) => Promise<void>;
}

export function useAiMnemonicGenerator({
  aiConfig,
  wordId,
  onAppendMnemonics,
}: UseAiMnemonicGeneratorOptions) {
  const glass = useLiquidGlassEnabled();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeWordIdRef = useRef(wordId);
  activeWordIdRef.current = wordId;

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setError(null);
  }, [wordId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const generate = useCallback(
    async (
      word: WordItem,
      stylesOverride?: AiMnemonicStyle[]
    ): Promise<string[] | null> => {
      if (!isAiConfigReady(aiConfig)) {
        const msg = '请先在「设置 → AI 助记」中配置 API Key 与模型';
        setError(msg);
        if (glass) toast.error(msg);
        return null;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const targetWordId = word.id;

      setGenerating(true);
      setError(null);

      try {
        const result = await generateAiMnemonics(word, aiConfig, {
          stylesOverride,
          signal: controller.signal,
        });
        if (controller.signal.aborted || activeWordIdRef.current !== targetWordId) {
          return null;
        }
        await onAppendMnemonics(targetWordId, result.mnemonics);
        if (glass) {
          const count = result.mnemonics.length;
          toast.success(
            count > 1 ? `已生成 ${count} 条 AI 助记并应用首条` : 'AI 助记已生成并生效'
          );
        }
        return result.mnemonics;
      } catch (err) {
        if (controller.signal.aborted) {
          return null;
        }
        const msg = err instanceof Error ? err.message : 'AI 生成失败，请稍后重试';
        setError(msg);
        if (glass) {
          toast.error(msg);
        }
        return null;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setGenerating(false);
        }
      }
    },
    [aiConfig, glass, onAppendMnemonics]
  );

  return {
    ready: isAiConfigReady(aiConfig),
    generating,
    error,
    clearError,
    generate,
  };
}

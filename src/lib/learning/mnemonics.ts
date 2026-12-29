import type { WordItem } from '../../types/vocab';

function normalizeKey(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/[\s，,。；;：:！!？?（）()【】\[\]→\-·]/g, '');
}

/** 合并并去重多条助记候选，保留原有顺序（用户自建或既有项优先保留） */
export function mergeMnemonicCandidates(
  existing: string[] = [],
  incoming: string[] = []
): string[] {
  const result: string[] = [];
  const seen: string[] = [];

  for (const raw of [...existing, ...incoming]) {
    const cleaned = String(raw || '').trim();
    if (!cleaned) continue;
    const norm = normalizeKey(cleaned);
    if (!norm) continue;
    if (seen.some((s) => s === norm)) continue;
    seen.push(norm);
    result.push(cleaned);
  }
  return result;
}

/** 读取某个单词的完整助记候选列表（兼容旧单条 mnemonic 字段） */
export function getWordMnemonics(word: Pick<WordItem, 'mnemonic' | 'mnemonics'>): string[] {
  const list = Array.isArray(word.mnemonics) ? word.mnemonics : [];
  if (list.length > 0) {
    return mergeMnemonicCandidates(list);
  }
  return word.mnemonic?.trim() ? [word.mnemonic.trim()] : [];
}

/** 获取当前选中的有效下标 */
export function getActiveMnemonicIndex(
  word: Pick<WordItem, 'mnemonic' | 'mnemonics' | 'activeMnemonicIndex'>
): number {
  const list = getWordMnemonics(word);
  if (list.length === 0) return 0;
  const idx = typeof word.activeMnemonicIndex === 'number' ? word.activeMnemonicIndex : 0;
  if (idx < 0 || idx >= list.length) return 0;
  return idx;
}

/** 切换选中某条候选助记 */
export function selectMnemonicOnWord(word: WordItem, index: number, now: number = Date.now()): WordItem {
  const list = getWordMnemonics(word);
  if (list.length === 0) return word;
  const safeIndex = ((index % list.length) + list.length) % list.length;
  return {
    ...word,
    mnemonics: list,
    activeMnemonicIndex: safeIndex,
    mnemonic: list[safeIndex],
    updatedAt: now,
  };
}

/** 追加一条个人自定义助记并自动切换为当前选中项 */
export function appendMnemonicOnWord(word: WordItem, text: string, now: number = Date.now()): WordItem {
  return appendMnemonicsOnWord(word, [text], now);
}

/** 批量追加一条或多条助记（自动去重），并自动切换为第一条新助记生效 */
export function appendMnemonicsOnWord(
  word: WordItem,
  texts: string[],
  now: number = Date.now()
): WordItem {
  const cleanedList = texts.map((item) => String(item || '').trim()).filter(Boolean);
  if (cleanedList.length === 0) return word;
  const existing = getWordMnemonics(word);
  const merged = mergeMnemonicCandidates(existing, cleanedList);
  const firstAddedNorm = normalizeKey(cleanedList[0]);
  const targetIdx = Math.max(
    0,
    merged.findIndex((item) => normalizeKey(item) === firstAddedNorm)
  );
  return {
    ...word,
    mnemonics: merged,
    activeMnemonicIndex: targetIdx,
    mnemonic: merged[targetIdx],
    updatedAt: now,
  };
}

/** 编辑指定下标的助记（如果清空内容，则删除该条并自动调整 activeMnemonicIndex） */
export function editMnemonicAtIndexOnWord(
  word: WordItem,
  index: number,
  text: string,
  now: number = Date.now()
): WordItem {
  const list = [...getWordMnemonics(word)];
  const currentActive = getActiveMnemonicIndex(word);
  const cleaned = text.trim();

  if (!cleaned) {
    if (index >= 0 && index < list.length) {
      list.splice(index, 1);
    }
    let nextIdx = currentActive;
    if (index < currentActive) nextIdx = currentActive - 1;
    nextIdx = Math.min(Math.max(0, nextIdx), Math.max(0, list.length - 1));
    return {
      ...word,
      mnemonics: list,
      activeMnemonicIndex: nextIdx,
      mnemonic: list[nextIdx] || '',
      updatedAt: now,
    };
  }

  if (index < 0 || index >= list.length) {
    return appendMnemonicOnWord(word, cleaned, now);
  }

  list[index] = cleaned;
  const deduped = mergeMnemonicCandidates(list);
  const nextIdx = Math.min(currentActive, Math.max(0, deduped.length - 1));
  return {
    ...word,
    mnemonics: deduped,
    activeMnemonicIndex: nextIdx,
    mnemonic: deduped[nextIdx] || '',
    updatedAt: now,
  };
}

/** 编辑当前选中的助记（如果清空内容，则移除当前这一条） */
export function editActiveMnemonicOnWord(word: WordItem, text: string, now: number = Date.now()): WordItem {
  return editMnemonicAtIndexOnWord(word, getActiveMnemonicIndex(word), text, now);
}

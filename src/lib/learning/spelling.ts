import type { ReviewRating } from '../../types/vocab';

/**
 * 拼写与听音模式纯函数引擎：
 * - 自动保留空格、连字符、撇号等非字母分隔符，学习者仅需专注键入英文字母
 * - 逐字母匹配状态（correct / hinted / cursor / wrong / pending），驱动 120fps 高亮与抖动反馈
 * - 根据客观拼写表现自动映射艾宾浩斯评分，减少拼写后的手动打分打断
 */

export type SpellingSlotState = 'correct' | 'hinted' | 'cursor' | 'wrong' | 'pending';

export interface SpellingLetterSlot {
  kind: 'letter';
  /** 在原始单词字符串中的字符下标 */
  charIndex: number;
  /** 在可输入字母序列中的下标 (0..editableCount-1) */
  editableIndex: number;
  /** 目标字母（保留原始大小写） */
  expected: string;
  /** 已正确输入的字母或当前瞬时错误字母 */
  displayChar: string | null;
  state: SpellingSlotState;
}

export interface SpellingSeparatorSlot {
  kind: 'separator';
  charIndex: number;
  char: string;
}

export type SpellingSlot = SpellingLetterSlot | SpellingSeparatorSlot;

export interface SpellingEvaluation {
  slots: SpellingSlot[];
  editableCount: number;
  completedCount: number;
  cursorEditableIndex: number;
  isComplete: boolean;
  progress: number;
}

export interface SpellingResultSummary {
  wordId: string;
  editableCount: number;
  mistakes: number;
  hints: number;
  perfect: boolean;
  skipped: boolean;
  recommendedRating: ReviewRating;
}

/**
 * 按客观拼写表现自动推荐艾宾浩斯评分：
 * - 跳过看答案 -> 1（忘记，进入本轮巩固）
 * - 0 错 0 提示一次拼对 -> 3（记得，按标准艾宾浩斯推进）
 * - 错 ≥ 3 次或提示达到/超过词长一半（且 ≥ 2 个字母）-> 1（忘记）
 * - 轻微失误（1~2 次错误或少量提示）-> 2（模糊，短期巩固 2 次）
 */
export function recommendSpellingRating(params: {
  editableCount: number;
  mistakes: number;
  hints: number;
  skipped: boolean;
}): ReviewRating {
  const { editableCount, mistakes, hints, skipped } = params;
  if (skipped) return 1;
  if (mistakes <= 0 && hints <= 0) return 3;
  const heavyHintThreshold = editableCount <= 2 ? editableCount : Math.max(2, Math.ceil(editableCount * 0.5));
  if (mistakes >= 3 || (editableCount > 0 && hints >= heavyHintThreshold)) {
    return 1;
  }
  return 2;
}

export function shouldAutoAdvanceSpelling(
  summary: SpellingResultSummary,
  autoAdvanceEnabled: boolean
): boolean {
  return autoAdvanceEnabled && summary.perfect && !summary.skipped;
}

const ASCII_LETTER_RE = /^[a-zA-Z]$/;

export function isEditableSpellChar(ch: string): boolean {
  return ch.length === 1 && ASCII_LETTER_RE.test(ch);
}

/**
 * 提取目标词条中的所有可输入英文字母（按原顺序）
 */
export function extractEditableLetters(targetWord: string): string[] {
  const letters: string[] = [];
  for (const ch of targetWord) {
    if (isEditableSpellChar(ch)) {
      letters.push(ch);
    }
  }
  return letters;
}

/**
 * 判断一次按键输入是否命中当前光标位置的目标字母
 */
export function matchNextSpellingChar(
  targetWord: string,
  completedCount: number,
  inputChar: string
): 'correct' | 'wrong' | 'ignore' {
  if (!inputChar || inputChar.length !== 1) return 'ignore';
  const letters = extractEditableLetters(targetWord);
  if (completedCount < 0 || completedCount >= letters.length) {
    return 'ignore';
  }
  // 输入空格、连字符或撇号等常见分隔符时宽容忽略，不计为拼写错误
  if (!isEditableSpellChar(inputChar)) {
    return 'ignore';
  }
  return letters[completedCount].toLowerCase() === inputChar.toLowerCase()
    ? 'correct'
    : 'wrong';
}

/**
 * 构建逐字母渲染槽位，供拼写面板直接渲染高亮状态
 */
export function buildSpellingEvaluation(
  targetWord: string,
  completedCount: number,
  hintedIndices: ReadonlySet<number>,
  wrongFlash?: { editableIndex: number; char: string } | null
): SpellingEvaluation {
  const slots: SpellingSlot[] = [];
  let editableIdx = 0;

  for (let i = 0; i < targetWord.length; i++) {
    const ch = targetWord[i];
    if (!isEditableSpellChar(ch)) {
      slots.push({
        kind: 'separator',
        charIndex: i,
        char: ch,
      });
      continue;
    }

    let state: SpellingSlotState;
    let displayChar: string | null = null;

    if (editableIdx < completedCount) {
      state = hintedIndices.has(editableIdx) ? 'hinted' : 'correct';
      displayChar = ch;
    } else if (editableIdx === completedCount) {
      if (wrongFlash && wrongFlash.editableIndex === editableIdx) {
        state = 'wrong';
        displayChar = wrongFlash.char;
      } else {
        state = 'cursor';
        displayChar = null;
      }
    } else {
      state = 'pending';
      displayChar = null;
    }

    slots.push({
      kind: 'letter',
      charIndex: i,
      editableIndex: editableIdx,
      expected: ch,
      displayChar,
      state,
    });
    editableIdx += 1;
  }

  const editableCount = editableIdx;
  const clampedCompleted = Math.max(0, Math.min(completedCount, editableCount));
  const isComplete = editableCount > 0 && clampedCompleted >= editableCount;

  return {
    slots,
    editableCount,
    completedCount: clampedCompleted,
    cursorEditableIndex: isComplete ? -1 : clampedCompleted,
    isComplete,
    progress: editableCount > 0 ? clampedCompleted / editableCount : 1,
  };
}

/**
 * 将单词按空白拆分为分段信息，便于听音模式展示遮蔽圆点与字母长度提示（如 "7 个字母"）
 */
export function getListeningMaskSegments(targetWord: string): {
  segments: number[];
  totalLetters: number;
} {
  const parts = targetWord.trim().split(/\s+/).filter(Boolean);
  const segments: number[] = [];
  let totalLetters = 0;

  for (const part of parts) {
    let count = 0;
    for (const ch of part) {
      if (isEditableSpellChar(ch)) {
        count += 1;
      }
    }
    if (count > 0) {
      segments.push(count);
      totalLetters += count;
    }
  }

  return { segments, totalLetters };
}

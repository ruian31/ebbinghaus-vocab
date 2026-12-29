import type { WordItem } from '../../types/vocab';

/**
 * 解析批量导入的 CSV / TXT 文本
 * 支持逗号或 Tab 分隔：word, phonetic, pos, meaning, example, exampleCn
 * 最少只需提供：word, meaning（2 列即可导入）
 */
export function parseBatchWords(rawText: string, now: number = Date.now()): WordItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  const result: WordItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 跳过表头行
    if (i === 0 && /^word\b/i.test(line)) continue;

    const delimiter = line.includes('\t') ? '\t' : ',';
    const cols = line.split(delimiter).map((s) => s.trim().replace(/^["']|["']$/g, ''));

    if (cols.length < 2 || !cols[0]) continue;

    let word = cols[0];
    let phonetic = '';
    let pos = '';
    let meaning = '';
    let example = '';
    let exampleCn = '';

    if (cols.length === 2) {
      meaning = cols[1];
    } else if (cols.length === 3) {
      phonetic = cols[1];
      meaning = cols[2];
    } else {
      phonetic = cols[1] || '';
      pos = cols[2] || '';
      meaning = cols[3] || '';
      example = cols[4] || '';
      exampleCn = cols[5] || '';
    }

    if (!meaning) continue;

    const id = `custom-${word.toLowerCase().replace(/[^a-z0-9-]/g, '')}-${now}-${i}`;
    result.push({
      id,
      word,
      phonetic,
      pos,
      meaning,
      example,
      exampleCn,
      stage: 0,
      ease: 1.0,
      stabilityHours: 12,
      nextReviewAt: 0,
      lastReviewedAt: null,
      reviewCount: 0,
      lapseCount: 0,
      inSessionRetry: false,
      status: 'new',
      createdAt: now + i,
      updatedAt: now + i,
    });
  }

  return result;
}

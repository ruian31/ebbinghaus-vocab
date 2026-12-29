import { describe, expect, it } from 'vitest';
import { parseAiWordRootResponse } from '../ai';
import { decodeBankRootEntry } from '../dicts/wordRootsBank';
import {
  analyzeWordMorphemes,
  buildWordRootAnalysis,
  formatRootAnalysisAsMnemonic,
  formatWordMeaningPreview,
  getWordStemCandidates,
  mergeWordRootAnalyses,
  normalizeLookupWord,
  parseCognatesFromMnemonics,
  parseMnemonicFormula,
  tokenizeSentenceForLookup,
} from '../dicts/wordRoots';

describe('wordRoots pure helpers', () => {
  it('normalizes punctuated and possessive English tokens cleanly', () => {
    expect(normalizeLookupWord('“Experienced,”')).toBe('experienced');
    expect(normalizeLookupWord("nation's")).toBe('nation');
    expect(normalizeLookupWord("don't")).toBe('do');
    expect(normalizeLookupWord('  recreation! ')).toBe('recreation');
  });

  it('tokenizes example sentences preserving punctuation while marking clickable words', () => {
    const tokens = tokenizeSentenceForLookup(
      'An experienced manager will supervise the entire process!'
    );
    expect(tokens.map((t) => t.text).join('')).toBe(
      'An experienced manager will supervise the entire process!'
    );

    const clickable = tokens.filter((t) => t.lookupWord).map((t) => t.lookupWord);
    expect(clickable).toEqual([
      'experienced',
      'manager',
      'will',
      'supervise',
      'entire',
      'process',
    ]);
    // 短虚词不标记为可点查
    expect(clickable).not.toContain('an');
    expect(clickable).not.toContain('the');
  });

  it('generates inflection stem candidates for plurals, past tense, gerunds, and adverbs', () => {
    expect(getWordStemCandidates('studies')).toContain('study');
    expect(getWordStemCandidates('experienced')).toContain('experience');
    expect(getWordStemCandidates('running')).toContain('run');
    expect(getWordStemCandidates('making')).toContain('make');
    expect(getWordStemCandidates('gradually')).toContain('gradual');
    expect(getWordStemCandidates('happily')).toContain('happy');
  });

  it('parses dictionary mnemonic formulas into structured prefix/root/suffix parts', () => {
    const parsed = parseMnemonicFormula([
      'pro(向前) ＋ cess(行走) → 向前走 → 过程',
      '同根词：procession(n. 队伍)',
    ]);
    expect(parsed).not.toBeNull();
    expect(parsed?.parts).toHaveLength(2);
    expect(parsed?.parts[0]).toMatchObject({
      text: 'pro-',
      kind: 'prefix',
      meaning: '向前',
      morphemeId: 'prefix:pro',
    });
    expect(parsed?.parts[1]).toMatchObject({
      text: 'cess',
      kind: 'root',
      meaning: '行走',
      morphemeId: 'root:cess',
    });
    expect(parsed?.logic).toBe('向前走 → 过程');
  });

  it('enriches missing morpheme meanings in formulas using built-in affix dictionary', () => {
    const parsed = parseMnemonicFormula([
      'in ＋ cent(分， 分币) ＋ ive → 用钱(分币)刺激 → 刺激， 鼓励',
    ]);
    expect(parsed).not.toBeNull();
    expect(parsed?.parts).toHaveLength(3);
    expect(parsed?.parts[0]).toMatchObject({
      text: 'in-',
      kind: 'prefix',
      morphemeId: 'prefix:in',
    });
    expect(parsed?.parts[0].meaning.length).toBeGreaterThan(0);
    expect(parsed?.parts[2]).toMatchObject({
      text: '-ive',
      kind: 'suffix',
      morphemeId: 'suffix:ive',
    });
    expect(parsed?.parts[2].meaning).toContain('形容词');
  });

  it('parses cognate entries from 同根词 lines', () => {
    const cognates = parseCognatesFromMnemonics([
      '同根词：experienced(adj. 老练的) · experiential(adj. 经验的) · experiment(n. 实验)',
    ]);
    expect(cognates).toEqual([
      { word: 'experienced', pos: 'adj.', meaning: '老练的' },
      { word: 'experiential', pos: 'adj.', meaning: '经验的' },
      { word: 'experiment', pos: 'n.', meaning: '实验' },
    ]);
  });

  it('decomposes words offline with the morpheme rule engine when no formula exists', () => {
    const invisible = analyzeWordMorphemes('invisible');
    expect(invisible).not.toBeNull();
    expect(invisible?.parts.map((p) => p.text)).toEqual(['in-', 'vis', '-ible']);
    expect(invisible?.parts[1].morphemeId).toBe('root:vis');

    const unexpected = analyzeWordMorphemes('unexpected');
    expect(unexpected).not.toBeNull();
    expect(unexpected?.parts.map((p) => p.text)).toEqual(['un-', 'ex-', '(s)pect', '-ed']);
    expect(unexpected?.parts[2].morphemeId).toBe('root:spect');

    const transport = analyzeWordMorphemes('transport');
    expect(transport).not.toBeNull();
    expect(transport?.parts.map((p) => p.text)).toEqual(['trans-', 'port']);
    expect(transport?.parts[1].morphemeId).toBe('root:port');
  });

  it('builds combined word root analysis prioritizing dict formulas and ordering roots first', () => {
    const analysis = buildWordRootAnalysis('recreation', [
      're(一再) ＋ cre(制造) ＋ ation → 一遍遍地制造娱乐新闻 → 娱乐活动',
      '同根词：recreational(adj. 娱乐的) · recreate(vt. 再创造)',
    ]);
    expect(analysis.source).toBe('dict-formula');
    expect(analysis.cognates).toHaveLength(2);
    expect(analysis.explorableMorphemeIds[0]).toBe('root:cre');
    expect(analysis.explorableMorphemeIds).toContain('prefix:re');
    expect(analysis.explorableMorphemeIds).toContain('suffix:ation');
  });

  it('strips leading Chinese tags like 词根： when parsing formulas', () => {
    const parsed = parseMnemonicFormula([
      '词根：sub(下面) + mit(送) → 往下递交 → 提交',
    ]);
    expect(parsed).not.toBeNull();
    expect(parsed?.parts.map((p) => p.text)).toEqual(['sub-', 'mit']);
    expect(parsed?.parts[1].morphemeId).toBe('root:mit');
  });

  it('parses structured AI word-root JSON, strips think blocks, and falls back gracefully', () => {
    const rawJson = `<think>分析中</think>\`\`\`json
    {
      "parts": [
        { "text": "super-", "kind": "prefix", "meaning": "在上方" },
        { "text": "vis", "kind": "root", "meaning": "看" },
        { "text": "-e", "kind": "suffix", "meaning": "动词后缀" }
      ],
      "logic": "从上方看管 → 监督、管理",
      "etymology": "源自拉丁语 supervidere（俯视查看）",
      "cognates": [
        { "word": "visible", "pos": "adj.", "meaning": "可见的" }
      ]
    }
    \`\`\``;
    const parsed = parseAiWordRootResponse('supervise', rawJson, 123456);
    expect(parsed).not.toBeNull();
    expect(parsed?.parts).toHaveLength(3);
    expect(parsed?.parts[1].morphemeId).toBe('root:vis');
    expect(parsed?.etymology).toContain('supervidere');
    expect(parsed?.cognates).toEqual([{ word: 'visible', pos: 'adj.', meaning: '可见的' }]);

    const proseFallback = parseAiWordRootResponse(
      'house',
      '词源：源自古英语 hus，原指遮风挡雨的居所与屋顶空间。',
      123456
    );
    expect(proseFallback).not.toBeNull();
    expect(proseFallback?.parts).toEqual([]);
    expect(proseFallback?.etymology).toContain('古英语');
  });

  it('merges synced wordRootAnalyses with per-word LWW and prioritizes saved AI analysis', () => {
    const merged = mergeWordRootAnalyses(
      {
        supervise: {
          word: 'supervise',
          parts: [{ text: 'super-', kind: 'prefix', meaning: '上' }],
          logic: '旧版',
          updatedAt: 100,
        },
        localonly: {
          word: 'localonly',
          parts: [],
          logic: '仅本地词源',
          updatedAt: 200,
        },
      },
      {
        supervise: {
          word: 'supervise',
          parts: [
            { text: 'super-', kind: 'prefix', meaning: '在上方' },
            { text: 'vis', kind: 'root', meaning: '看' },
          ],
          logic: '从上方看管 → 监督',
          updatedAt: 300,
        },
        remoteonly: {
          word: 'remoteonly',
          parts: [],
          logic: '仅远端词源',
          updatedAt: 250,
        },
      }
    );

    expect(Object.keys(merged).sort()).toEqual(['localonly', 'remoteonly', 'supervise']);
    expect(merged.supervise.logic).toBe('从上方看管 → 监督');

    const analysis = buildWordRootAnalysis(
      'supervise',
      ['同根词：supervisor(n. 监督者)'],
      merged.supervise
    );
    expect(analysis.source).toBe('ai-saved');
    expect(analysis.cognates.map((c) => c.word)).toContain('supervisor');
    expect(formatRootAnalysisAsMnemonic(analysis)).toBe(
      'super-(在上方) + vis(看) → 从上方看管 → 监督'
    );
  });

  it('decodes compact static word-roots-bank entries and respects priority: personal AI > prebuilt bank', () => {
    const decoded = decodeBankRootEntry('supervise', {
      s: 'a',
      p: [
        ['super-', 'p', '在上方'],
        ['vis', 'r', '看'],
        ['-e', 's', '动词后缀'],
      ],
      l: '从上方看管 → 监督、管理',
      e: '源自拉丁语 supervidere',
      c: [['visible', 'adj.', '可见的']],
      m: 'super(上方) + vis(看) → 居高临下监督管理',
    });
    expect(decoded).not.toBeNull();
    expect(decoded?.source).toBe('bank-ai');
    expect(decoded?.curatedMnemonic).toContain('监督管理');

    const fromBank = buildWordRootAnalysis('supervise', [], null, decoded);
    expect(fromBank.source).toBe('bank-ai');
    expect(fromBank.parts[1].morphemeId).toBe('root:vis');
    expect(fromBank.curatedMnemonic).toContain('监督管理');

    const overriddenByUser = buildWordRootAnalysis(
      'supervise',
      [],
      {
        word: 'supervise',
        parts: [{ text: 'super-', kind: 'prefix', meaning: '超级' }],
        logic: '用户个人定制拆解',
        updatedAt: 999,
      },
      decoded
    );
    expect(overriddenByUser.source).toBe('ai-saved');
    expect(overriddenByUser.logic).toBe('用户个人定制拆解');
  });

  it('avoids duplicate POS prefixes when formatting cognate and family word previews', () => {
    expect(formatWordMeaningPreview('n.', 'n. 消费者；用户')).toBe('n. 消费者；用户');
    expect(formatWordMeaningPreview('n.', 'v. 统治')).toBe('v. 统治');
    expect(formatWordMeaningPreview('adj.', '保持的')).toBe('adj. 保持的');
    expect(formatWordMeaningPreview(undefined, '教师')).toBe('教师');
  });
});

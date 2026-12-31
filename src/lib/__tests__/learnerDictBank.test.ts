import { afterEach, describe, expect, it } from 'vitest';
import {
  __setLearnerDictBankForTest,
  decodeLearnerDictEntry,
  formatExamTags,
  formatPosLabel,
  lookupInLearnerDictBankSync,
  parseExchangeInflections,
} from '../dicts/learnerDictBank';
import { parseAiWordNuanceResponse } from '../ai/learnerDict';

describe('learnerDictBank', () => {
  afterEach(() => {
    __setLearnerDictBankForTest(null);
  });

  it('parses ECDICT exchange inflections and lemma in stable display order', () => {
    const parsed = parseExchangeInflections(
      'd:abandoned/p:abandoned/i:abandoning/3:abandons/0:abandon/1:d',
      'abandoned'
    );
    expect(parsed.lemma).toBe('abandon');
    expect(parsed.inflections.map((i) => `${i.label}:${i.form}`)).toEqual([
      '第三人称单数:abandons',
      '过去式:abandoned',
      '过去分词:abandoned',
      '现在分词:abandoning',
    ]);
  });

  it('omits lemma when identical to headword', () => {
    const parsed = parseExchangeInflections('0:abandon/s:abandons', 'Abandon');
    expect(parsed.lemma).toBeUndefined();
    expect(parsed.inflections).toEqual([{ code: 's', label: '复数', form: 'abandons' }]);
  });

  it('formats POS labels and exam tags cleanly', () => {
    expect(formatPosLabel('vt')).toBe('vt. 及物动词');
    expect(formatPosLabel('adj.')).toBe('adj. 形容词');
    expect(formatPosLabel('')).toBe('释义');
    expect(formatExamTags('zk gk cet4 cet6 ky ielts gre unknown')).toEqual([
      '中考',
      '高考',
      '四级',
      '六级',
      '考研',
      '雅思',
      'GRE',
    ]);
  });

  it('decodes compact learner dictionary entry and groups senses by POS', () => {
    const decoded = decodeLearnerDictEntry('abandon', {
      uk: "ə'bænd(ə)n",
      us: "ə'bændən",
      ox: 1,
      co: 3,
      frq: 2182,
      tag: 'gk cet4 gre',
      ex: 'd:abandoned/p:abandoned/i:abandoning/3:abandons',
      s: [
        ['v', 'to leave someone, especially someone you are responsible for', '丢弃；抛弃'],
        ['v', 'to stop doing something before it is finished', '中止；放弃'],
        ['n', 'a careless or uncontrolled way of behaving', '放任；纵情'],
      ],
      e: [['How could she abandon her own child?', '她怎么能抛弃自己的孩子？']],
      p: [['abandon ship', '弃船']],
      syn: [['vt', '遗弃；放弃', ['desert', 'quit']]],
    });

    expect(decoded).not.toBeNull();
    expect(decoded!.oxford3000).toBe(true);
    expect(decoded!.collinsStars).toBe(3);
    expect(decoded!.ukPhonetic).toBe("ə'bænd(ə)n");
    expect(decoded!.usPhonetic).toBe("ə'bændən");
    expect(decoded!.examTags).toEqual(['高考', '四级', 'GRE']);
    expect(decoded!.senseGroups).toHaveLength(2);
    expect(decoded!.senseGroups[0]).toMatchObject({
      pos: 'v',
      posLabel: 'v. 动词',
    });
    expect(decoded!.senseGroups[0].senses).toHaveLength(2);
    expect(decoded!.examples[0]).toEqual({
      en: 'How could she abandon her own child?',
      cn: '她怎么能抛弃自己的孩子？',
    });
    expect(decoded!.phrases[0]).toEqual({ en: 'abandon ship', cn: '弃船' });
    expect(decoded!.synonyms[0]).toMatchObject({
      pos: 'vt',
      words: ['desert', 'quit'],
    });
  });

  it('supports sync lookup for both single words and multi-word phrases', () => {
    expect(lookupInLearnerDictBankSync(['abandon'])).toBeUndefined();

    __setLearnerDictBankForTest({
      abandon: {
        ox: 1,
        s: [['v', 'to leave someone', '抛弃']],
      },
      'make up': {
        s: [['', 'to invent a story or excuse', '编造']],
      },
    });

    const hitSingle = lookupInLearnerDictBankSync(['abandoned', 'abandon']);
    expect(hitSingle?.word).toBe('abandon');
    expect(hitSingle?.oxford3000).toBe(true);

    const hitPhrase = lookupInLearnerDictBankSync(['Make Up']);
    expect(hitPhrase?.senseGroups[0]?.senses[0]?.cn).toBe('编造');

    expect(lookupInLearnerDictBankSync(['nonexistentword'])).toBeNull();
  });

  it('parses structured AI word nuance JSON and strips code fences', () => {
    const raw = `\`\`\`json
    {
      "coreImage": "核心画面是彻底放手不管，带有主动丢下责任或因绝望抽身的决绝感。",
      "englishSimple": "If you abandon someone or something, you leave them behind completely.",
      "registerTone": "中性偏书面 · 语境常带惋惜或贬义",
      "comparisons": [
        { "word": "desert", "diff": "更强调背弃誓言或逃离岗位，如逃兵" },
        { "word": "abandon", "diff": "self should be filtered" },
        { "word": "give up", "diff": "更口语化，偏指放弃努力或习惯" }
      ],
      "usageTip": "常用 abandon hope / abandon ship / abandon oneself to"
    }
    \`\`\``;

    const parsed = parseAiWordNuanceResponse('abandon', raw, 12345);
    expect(parsed).not.toBeNull();
    expect(parsed!.coreImage).toContain('彻底放手不管');
    expect(parsed!.englishSimple).toContain('leave them behind');
    expect(parsed!.comparisons).toEqual([
      { word: 'desert', diff: '更强调背弃誓言或逃离岗位，如逃兵' },
      { word: 'give up', diff: '更口语化，偏指放弃努力或习惯' },
    ]);
    expect(parsed!.updatedAt).toBe(12345);
  });
});

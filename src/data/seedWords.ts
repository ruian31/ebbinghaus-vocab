import type { ReviewLog, WordItem } from '../types/vocab';
import { DAY_MS, HOUR_MS, getDateKey } from '../lib/learning/ebbinghaus';

interface RawSeedWord {
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  example: string;
  exampleCn: string;
  mnemonic: string;
  mnemonics?: string[];
}

const RAW_SEED_WORDS: RawSeedWord[] = [
  {
    word: 'persistent',
    phonetic: '/pəˈsɪstənt/',
    pos: 'adj.',
    meaning: '坚持不懈的，执着的，持续存在的',
    example: 'He was persistent in his questioning.',
    exampleCn: '他坚持不懈地追问。',
    mnemonic: 'per（始终、贯穿）+ sist（站立）+ ent（…的）→ 始终站立不动 → 坚持不懈的',
    mnemonics: [
      'per（始终、贯穿）+ sist（站立）+ ent（…的）→ 始终站立不动 → 坚持不懈的',
      '同根词：persist (v. 坚持) · persistence (n. 毅力，持续) · persistently (adv. 坚持地)',
      '形近串记：insist (坚决主张) · resist (抵制) · assist (协助) —— 词根都是 sist (站)',
    ],
  },
  {
    word: 'ubiquitous',
    phonetic: '/juːˈbɪkwɪtəs/',
    pos: 'adj.',
    meaning: '无处不在的，普遍存在的',
    example: 'Smartphones have become ubiquitous in modern daily life.',
    exampleCn: '智能手机在现代日常生活中已无处不在。',
    mnemonic: 'ubique（拉丁语：到处）+ itous（…的）→ 到处都有的 → 无处不在的',
    mnemonics: [
      'ubique（拉丁语：到处）+ itous（…的）→ 到处都有的 → 无处不在的',
      '谐音联想：读起来像“有必快特思”→ 哪里都有、随时可见 → 无处不在的',
      '同根词：ubiquity (n. 无处不在，普遍存在)',
    ],
  },
  {
    word: 'ephemeral',
    phonetic: '/ɪˈfemərəl/',
    pos: 'adj.',
    meaning: '短暂的，转瞬即逝的',
    example: 'Fame in the digital age is often ephemeral.',
    exampleCn: '数字时代的名声往往转瞬即逝。',
    mnemonic: 'epi（在…之上）+ hemera（希腊语：一天）→ 仅持续一天的 → 短暂的，朝生暮死的',
    mnemonics: [
      'epi（在…之上）+ hemera（希腊语：一天）→ 仅持续一天的 → 短暂的，朝生暮死的',
      '联想记忆：蜉蝣 (ephemera) 朝生暮死，生命只有一天 → 短暂的，转瞬即逝的',
    ],
  },
  {
    word: 'resilient',
    phonetic: '/rɪˈzɪliənt/',
    pos: 'adj.',
    meaning: '有韧性的，能迅速恢复的',
    example: 'Teams that embrace feedback are far more resilient.',
    exampleCn: '拥抱反馈的团队要更具韧性。',
    mnemonic: 're（向回）+ sil（跳，弹）+ ient → 压下去能弹回来的 → 有弹性、有韧性的',
  },
  {
    word: 'pragmatic',
    phonetic: '/præɡˈmætɪk/',
    pos: 'adj.',
    meaning: '务实的，注重实效的',
    example: 'We need a pragmatic approach to solve this bottleneck.',
    exampleCn: '我们需要一种务实的方法来解决这个瓶颈。',
    mnemonic: 'pragma（事实，行动）+ tic → 从事实与行动出发的 → 务实的',
  },
  {
    word: 'coherent',
    phonetic: '/kəʊˈhɪərənt/',
    pos: 'adj.',
    meaning: '连贯的，条理清晰的',
    example: 'She presented a clear and coherent strategy.',
    exampleCn: '她提出了一套清晰且连贯的策略。',
    mnemonic: 'co（共同）+ her（粘附，如 adhere）+ ent → 紧密粘连在一起的 → 连贯的',
  },
  {
    word: 'nuance',
    phonetic: '/ˈnjuːɑːns/',
    pos: 'n.',
    meaning: '细微差别，微妙之处',
    example: 'Good translation preserves the nuance of the original text.',
    exampleCn: '好的翻译能够保留原文的微妙之处。',
    mnemonic: '联想：nu（类似 new）+ ance → 一点点新的微弱变化 → 细微差别',
  },
  {
    word: 'articulate',
    phonetic: '/ɑːˈtɪkjuleɪt/',
    pos: 'v.',
    meaning: '清晰表达；adj. 表达流利的',
    example: 'He struggled to articulate his exact concerns.',
    exampleCn: '他努力想把自己的具体担忧清晰表达出来。',
    mnemonic: 'art（关节、连接）+ iculate → 像关节一样衔接清晰 → 清晰地表达',
  },
  {
    word: 'catalyst',
    phonetic: '/ˈkætəlɪst/',
    pos: 'n.',
    meaning: '催化剂，促成变化的人或事',
    example: 'The new policy acted as a catalyst for rapid growth.',
    exampleCn: '这项新政策成为了快速增长的催化剂。',
    mnemonic: 'cata（向下、完全）+ lys（分解，如 analysis）+ t → 加速分解反应的物质 → 催化剂',
  },
  {
    word: 'ambiguous',
    phonetic: '/æmˈbɪɡjuəs/',
    pos: 'adj.',
    meaning: '模棱两可的，含糊不清的',
    example: 'Avoid ambiguous requirements before starting development.',
    exampleCn: '开发前应避免模棱两可的需求。',
    mnemonic: 'ambi（两边、两种）+ ig（驱动、走）+ uous → 往两边都能走得通的 → 模棱两可的',
  },
  {
    word: 'meticulous',
    phonetic: '/məˈtɪkjələs/',
    pos: 'adj.',
    meaning: '一丝不苟的，极其细致的',
    example: 'Their meticulous testing caught the edge case early.',
    exampleCn: '他们一丝不苟的测试及早发现了边界问题。',
    mnemonic: 'metus（拉丁语：害怕出错）→ 极怕出错所以反复检查 → 一丝不苟的',
  },
  {
    word: 'eloquent',
    phonetic: '/ˈeləkwənt/',
    pos: 'adj.',
    meaning: '雄辩的，富有表现力的',
    example: 'She gave an eloquent defense of open-source software.',
    exampleCn: '她为开源软件做了富有说服力的辩护。',
    mnemonic: 'e（向外）+ loqu（说话，如 dialogue）+ ent → 滔滔不绝说出来的 → 雄辩的',
  },
  {
    word: 'alleviate',
    phonetic: '/əˈliːvieɪt/',
    pos: 'v.',
    meaning: '缓解，减轻（痛苦或压力）',
    example: 'Spaced repetition helps alleviate exam anxiety.',
    exampleCn: '间隔重复有助于缓解考试焦虑。',
    mnemonic: 'al（加强）+ levi（轻，如 elevate）+ ate → 使变轻 → 缓解，减轻',
  },
  {
    word: 'concise',
    phonetic: '/kənˈsaɪs/',
    pos: 'adj.',
    meaning: '简明扼要的，简洁的',
    example: 'Keep your commit messages concise and descriptive.',
    exampleCn: '保持提交信息简明且具描述性。',
    mnemonic: 'con（全部）+ cise（切，如 scissors）→ 把多余的都切掉 → 简明扼要的',
  },
  {
    word: 'inherent',
    phonetic: '/ɪnˈherənt/',
    pos: 'adj.',
    meaning: '固有的，内在的',
    example: 'Every distributed system has inherent trade-offs.',
    exampleCn: '每个分布式系统都有其固有的权衡。',
    mnemonic: 'in（在里面）+ her（粘附）+ ent → 与生俱来粘在里面的 → 固有的，内在的',
  },
  {
    word: 'versatile',
    phonetic: '/ˈvɜːsətaɪl/',
    pos: 'adj.',
    meaning: '多才多艺的，多用途的',
    example: 'TypeScript is versatile enough for both frontend and backend.',
    exampleCn: 'TypeScript 用途广泛，前后端都能胜任。',
    mnemonic: 'vers（转，如 reverse）+ atile → 各个方向都能灵活转动的 → 多才多艺、多用途的',
  },
  {
    word: 'subtle',
    phonetic: '/ˈsʌtl/',
    pos: 'adj.',
    meaning: '微妙的，不易察觉的，精巧的',
    example: 'A subtle animation makes the interface feel alive.',
    exampleCn: '恰到好处的微动效能让界面充满生机。',
    mnemonic: 'sub（在下面）+ tle（织线，b 不发音）→ 藏在织布底下的细丝 → 微妙的',
  },
  {
    word: 'tangible',
    phonetic: '/ˈtændʒəbl/',
    pos: 'adj.',
    meaning: '切实的，有形的，可感知的',
    example: 'Daily practice brings tangible improvements in fluency.',
    exampleCn: '每日练习能带来流利度上切实的提升。',
    mnemonic: 'tang（接触，如 contact）+ ible（可…的）→ 伸手可触碰到的 → 有形的，切实的',
  },
  {
    word: 'foster',
    phonetic: '/ˈfɒstə/',
    pos: 'v.',
    meaning: '培养，促进，助长',
    example: 'Clear documentation helps foster team autonomy.',
    exampleCn: '清晰的文档有助于培养团队自主性。',
    mnemonic: '与 food（食物）同源 → 给营养喂养长大 → 培养，促进',
  },
  {
    word: 'inevitable',
    phonetic: '/ɪnˈevɪtəbl/',
    pos: 'adj.',
    meaning: '不可避免的，必然发生的',
    example: 'Forgetting is an inevitable part of how memory works.',
    exampleCn: '遗忘是记忆运作中不可避免的一部分。',
    mnemonic: 'in（不）+ e（出）+ vit（避开）+ able → 无法避开的 → 不可避免的',
  },
  {
    word: 'mitigate',
    phonetic: '/ˈmɪtɪɡeɪt/',
    pos: 'v.',
    meaning: '缓和，减轻（风险或损失）',
    example: 'Offline caching mitigates the impact of unstable networks.',
    exampleCn: '离线缓存能减轻网络不稳定带来的影响。',
    mnemonic: 'miti（温和，柔和）+ gate（使…）→ 使冲突或损失变得温和 → 缓和，减轻',
  },
  {
    word: 'lucid',
    phonetic: '/ˈluːsɪd/',
    pos: 'adj.',
    meaning: '清晰易懂的，头脑清醒的',
    example: 'The paper offers a lucid explanation of the algorithm.',
    exampleCn: '这篇论文对算法给出了清晰易懂的解释。',
    mnemonic: 'luc（光，同 translucent）+ id → 透亮发光的 → 清晰易懂的',
  },
  {
    word: 'redundant',
    phonetic: '/rɪˈdʌndənt/',
    pos: 'adj.',
    meaning: '多余的，冗余的',
    example: 'Remove redundant abstractions to keep the codebase lean.',
    exampleCn: '移除冗余抽象以保持代码库精简。',
    mnemonic: 'red（回）+ und（波浪，溢出）+ ant → 水满溢出来的 → 多余的，冗余的',
  },
  {
    word: 'plausible',
    phonetic: '/ˈplɔːzəbl/',
    pos: 'adj.',
    meaning: '合情合理的，貌似可信的',
    example: 'That sounds like a plausible explanation for the bug.',
    exampleCn: '这听起来像是这个故障合情合理的解释。',
    mnemonic: 'plaus（鼓掌，同 applause）+ ible → 听起来值得鼓掌叫好的 → 貌似有理的',
  },
  {
    word: 'scrutinize',
    phonetic: '/ˈskruːtənaɪz/',
    pos: 'v.',
    meaning: '仔细审查，细看',
    example: 'We should scrutinize the layout on mobile screens.',
    exampleCn: '我们应该仔细检查移动端屏幕上的布局。',
    mnemonic: 'scrut（碎布，翻找垃圾堆找东西）+ inize → 像翻找细小物件一样细查 → 仔细审查',
  },
  {
    word: 'momentum',
    phonetic: '/məʊˈmentəm/',
    pos: 'n.',
    meaning: '势头，动力，动量',
    example: 'Small daily wins build unstoppable learning momentum.',
    exampleCn: '每天的小胜利能积累势不可挡的学习动力。',
    mnemonic: 'mov（移动，同 moment）+ mentum → 持续移动积累的力量 → 势头，动量',
  },
  {
    word: 'spontaneous',
    phonetic: '/spɒnˈteɪniəs/',
    pos: 'adj.',
    meaning: '自发的，自然的，即兴的',
    example: 'The best ideas often come from spontaneous conversations.',
    exampleCn: '最好的点子常常来自即兴交谈。',
    mnemonic: 'spont（出于自愿）+ aneous → 出于内心自愿发生的 → 自发的，即兴的',
  },
  {
    word: 'intrinsic',
    phonetic: '/ɪnˈtrɪnzɪk/',
    pos: 'adj.',
    meaning: '内在的，固有的，本质的',
    example: 'Intrinsic motivation outlasts external rewards.',
    exampleCn: '内在动力比外部奖励更持久。',
    mnemonic: 'in（内部）+ trins（方向）+ ic → 来自内部的（反义 extrinsic 外在的）→ 内在的',
  },
  {
    word: 'paradigm',
    phonetic: '/ˈpærədaɪm/',
    pos: 'n.',
    meaning: '范式，典范，思维模式',
    example: 'Local-first apps represent a new paradigm in web software.',
    exampleCn: '本地优先应用代表了网页软件的新范式。',
    mnemonic: 'para（在旁边）+ digm（展示，如 indicate）→ 摆在旁边作示范的标准 → 范式，典范',
  },
  {
    word: 'streamline',
    phonetic: '/ˈstriːmlaɪn/',
    pos: 'v.',
    meaning: '精简，使高效，使流线化',
    example: 'Keyboard shortcuts streamline repetitive review flows.',
    exampleCn: '键盘快捷键让重复的复习流程更高效。',
    mnemonic: 'stream（水流）+ line（线条）→ 像水流线条一样减少阻力 → 精简流程，使高效',
  },
  {
    word: 'retention',
    phonetic: '/rɪˈtenʃn/',
    pos: 'n.',
    meaning: '记忆力，保持，保留',
    example: 'Active recall dramatically improves long-term retention.',
    exampleCn: '主动回忆能大幅提升长期记忆保持率。',
    mnemonic: 're（向回）+ tent（握住，同 retain）+ ion → 牢牢握住不放 → 保持，记忆留存',
  },
  {
    word: 'threshold',
    phonetic: '/ˈθreʃhəʊld/',
    pos: 'n.',
    meaning: '门槛，阈值，临界点',
    example: 'Review right before crossing the forgetting threshold.',
    exampleCn: '在越过遗忘临界点之前及时复习。',
    mnemonic: 'thresh（踩踏）+ hold（木板）→ 进门踩踏的那块木头 → 门槛，阈值',
  },
  {
    word: 'diligent',
    phonetic: '/ˈdɪlɪdʒənt/',
    pos: 'adj.',
    meaning: '勤勉的，用功的，细心的',
    example: 'Diligent review turns short-term memory into habit.',
    exampleCn: '勤勉的复习能把短期记忆转化为习惯。',
    mnemonic: 'di（分开）+ lig（挑选，热爱）+ ent → 精挑细选、用心投入的 → 勤勉的',
  },
  {
    word: 'discrepancy',
    phonetic: '/dɪˈskrepənsi/',
    pos: 'n.',
    meaning: '差异，不一致，出入',
    example: 'Timestamp merging resolves any sync discrepancy.',
    exampleCn: '基于时间戳的合并可以解决任何同步差异。',
    mnemonic: 'dis（分离）+ crep（发出响声）+ ancy → 声音不合拍、刺耳 → 差异，不一致',
  },
  {
    word: 'versatility',
    phonetic: '/ˌvɜːsəˈtɪləti/',
    pos: 'n.',
    meaning: '多功能性，多才多艺',
    example: 'The tool gained popularity for its simplicity and versatility.',
    exampleCn: '这款工具因简洁与多功能而广受欢迎。',
    mnemonic: 'versatile（多才多艺的）的名词形式：vers（转）+ atility → 多功能性',
  },
  {
    word: 'equilibrium',
    phonetic: '/ˌiːkwɪˈlɪbriəm/',
    pos: 'n.',
    meaning: '平衡，均衡状态',
    example: 'Daily caps maintain equilibrium between new and old words.',
    exampleCn: '每日上限维持着新词与旧词之间的平衡。',
    mnemonic: 'equi（相等，同 equal）+ libr（天平，天秤座 Libra）+ ium → 天平两端相等 → 平衡',
  },
];

const STARTER_BOOK_ID = 'starter-core';

function normalizeSeedMnemonics(raw: RawSeedWord): {
  mnemonic: string;
  mnemonics: string[];
  activeMnemonicIndex: number;
} {
  const candidates =
    Array.isArray(raw.mnemonics) && raw.mnemonics.length > 0
      ? raw.mnemonics
      : raw.mnemonic
      ? [raw.mnemonic]
      : [];
  return {
    mnemonic: raw.mnemonic || candidates[0] || '',
    mnemonics: [...candidates],
    activeMnemonicIndex: 0,
  };
}

/**
 * 新用户干净初始词库：内置 36 个高频核心词，全部保持未学习状态、零复习日志，
 * 避免真实新用户首次打开看到虚假打卡天数或已掌握进度。
 */
export function createSeedData(now: number = Date.now()): {
  words: WordItem[];
  logs: ReviewLog[];
} {
  const words: WordItem[] = RAW_SEED_WORDS.map((raw, idx) => {
    const id = `seed-${raw.word.toLowerCase()}`;
    const createdAt = now - (RAW_SEED_WORDS.length - idx) * HOUR_MS;
    const mnemonicFields = normalizeSeedMnemonics(raw);

    return {
      id,
      ...raw,
      ...mnemonicFields,
      bookIds: [STARTER_BOOK_ID],
      stage: 0,
      ease: 1.0,
      stabilityHours: 12,
      lastReviewedAt: null,
      nextReviewAt: 0,
      reviewCount: 0,
      lapseCount: 0,
      inSessionRetry: false,
      status: 'new',
      createdAt,
      updatedAt: createdAt,
    };
  });

  return { words, logs: [] };
}

/**
 * 视频录制 / 功能展示专用演示数据：
 * 包含今日待复习到期词、未来 7 天预测队列、已掌握词、四档易忘词（顽固/反复易忘/久学未熟/偶发卡壳）
 * 与近 18 天连续打卡热力图日志，便于直观展示遗忘曲线、统计图表与专项巩固流程。
 */
export function createDemoData(now: number = Date.now()): {
  words: WordItem[];
  logs: ReviewLog[];
} {
  const words: WordItem[] = RAW_SEED_WORDS.map((raw, idx) => {
    const id = `seed-${raw.word.toLowerCase()}`;
    const createdAt = now - (18 - Math.min(idx, 12)) * DAY_MS;
    const mnemonicFields = normalizeSeedMnemonics(raw);
    const base = {
      id,
      ...raw,
      ...mnemonicFields,
      bookIds: [STARTER_BOOK_ID],
      createdAt,
    };

    // 0: 首词 persistent 设为第 5 阶段到期，展示高阶段复习与保持率
    if (idx === 0) {
      return {
        ...base,
        stage: 5,
        ease: 1.05,
        stabilityHours: 96,
        lastReviewedAt: now - 23 * HOUR_MS,
        nextReviewAt: now - 10 * 60 * 1000,
        reviewCount: 5,
        lapseCount: 0,
        inSessionRetry: false,
        status: 'learning',
        updatedAt: now - 23 * HOUR_MS,
      };
    }

    // 1..4: 到期复习词（含 1 个偶发卡壳、1 个反复易忘），打开学习页立刻可滑卡演示
    if (idx >= 1 && idx <= 4) {
      const stage = [2, 3, 2, 4][idx - 1];
      const stability = [24, 48, 36, 96][idx - 1];
      const lapseCount = [1, 0, 2, 0][idx - 1];
      const ease = lapseCount >= 2 ? 0.7 : lapseCount === 1 ? 0.85 : 1.05;
      const lastReviewedAt = now - Math.round(stability * 0.4) * HOUR_MS;
      return {
        ...base,
        stage,
        ease,
        stabilityHours: stability,
        lastReviewedAt,
        nextReviewAt: now - (5 - idx) * 60 * 1000,
        reviewCount: stage + lapseCount + 1,
        lapseCount,
        inSessionRetry: false,
        status: 'learning',
        updatedAt: lastReviewedAt,
      };
    }

    // 5..11: 未来 1~6 天到期复习词（驱动「未来 7 天预测」柱状图），含 2 个顽固词与 2 个久学未熟/反复易忘词
    if (idx >= 5 && idx <= 11) {
      const daysAhead = [1, 1, 2, 3, 4, 5, 6][idx - 5];
      const isStubborn = idx === 5 || idx === 6;
      const isStalled = idx === 7 || idx === 8;
      const isFrequent = idx === 9;
      const stage = isStubborn ? 1 : isStalled ? 2 : isFrequent ? 2 : 3;
      const lapseCount = isStubborn ? (idx === 5 ? 6 : 5) : isFrequent ? 3 : isStalled ? 2 : 0;
      const ease = lapseCount >= 2 ? 0.7 : 1.05;
      const lastReviewedAt = now - (idx <= 7 ? 3 * HOUR_MS : 10 * HOUR_MS);
      return {
        ...base,
        stage,
        ease,
        stabilityHours: Math.max(18, daysAhead * 24),
        lastReviewedAt,
        nextReviewAt: now + daysAhead * DAY_MS,
        reviewCount: stage + lapseCount + 2,
        lapseCount,
        inSessionRetry: false,
        status: 'learning',
        updatedAt: lastReviewedAt,
      };
    }

    // 12..17: 已掌握词（6 词，其中 idx=12 为「曾忘过但已克服」，让易忘词面板「含已克服」有数据）
    if (idx >= 12 && idx <= 17) {
      const lastReviewedAt = now - ((idx - 11) % 3 + 1) * DAY_MS;
      return {
        ...base,
        stage: 7,
        ease: idx === 12 ? 0.95 : 1.2,
        stabilityHours: 720,
        lastReviewedAt,
        nextReviewAt: now + (22 + idx) * DAY_MS,
        reviewCount: idx === 12 ? 9 : 7,
        lapseCount: idx === 12 ? 2 : 0,
        inSessionRetry: false,
        status: 'mastered',
        updatedAt: lastReviewedAt,
      };
    }

    // 18..20: 今日刚学过的新词/巩固词（已排到明天），让今日复盘清单有「新学/复习/忘过」多维数据
    if (idx >= 18 && idx <= 20) {
      const lastReviewedAt = now - (idx - 17) * 25 * 60 * 1000;
      return {
        ...base,
        stage: idx === 20 ? 1 : 2,
        ease: idx === 20 ? 0.85 : 1.0,
        stabilityHours: 24,
        lastReviewedAt,
        nextReviewAt: now + DAY_MS,
        reviewCount: idx === 20 ? 2 : 1,
        lapseCount: idx === 20 ? 1 : 0,
        inSessionRetry: false,
        status: 'learning',
        updatedAt: lastReviewedAt,
      };
    }

    // 其余全部为未学新词
    return {
      ...base,
      stage: 0,
      ease: 1.0,
      stabilityHours: 12,
      lastReviewedAt: null,
      nextReviewAt: 0,
      reviewCount: 0,
      lapseCount: 0,
      inSessionRetry: false,
      status: 'new',
      updatedAt: createdAt,
    };
  });

  const logs: ReviewLog[] = [];
  let logSeq = 0;
  const pushLog = (
    wordIdx: number,
    rating: ReviewLog['rating'],
    prevStage: number,
    nextStage: number,
    reviewedAt: number
  ) => {
    logSeq += 1;
    logs.push({
      id: `demo-log-${logSeq}`,
      wordId: words[wordIdx].id,
      rating,
      prevStage,
      nextStage,
      reviewedAt,
      dateKey: getDateKey(reviewedAt),
    });
  };

  // 近 18 天学习日志：前 6 天断续、最近 12 天连续打卡，呈现自然的热力图深浅层次
  const dailyVolumes: Array<{ daysAgo: number; count: number }> = [
    { daysAgo: 17, count: 6 },
    { daysAgo: 16, count: 9 },
    { daysAgo: 14, count: 5 },
    { daysAgo: 11, count: 8 },
    { daysAgo: 10, count: 14 },
    { daysAgo: 9, count: 11 },
    { daysAgo: 8, count: 18 },
    { daysAgo: 7, count: 9 },
    { daysAgo: 6, count: 16 },
    { daysAgo: 5, count: 12 },
    { daysAgo: 4, count: 22 },
    { daysAgo: 3, count: 15 },
    { daysAgo: 2, count: 19 },
    { daysAgo: 1, count: 14 },
  ];

  for (const { daysAgo, count } of dailyVolumes) {
    const baseTs = now - daysAgo * DAY_MS;
    for (let k = 0; k < count; k++) {
      const wordIdx = (daysAgo * 3 + k) % 18;
      const rating: ReviewLog['rating'] =
        k % 9 === 0 ? 1 : k % 6 === 0 ? 2 : k % 5 === 0 ? 4 : 3;
      const prevStage = Math.max(0, (k + daysAgo) % 5);
      const nextStage = rating === 1 ? 1 : Math.min(7, prevStage + 1);
      pushLog(wordIdx, rating, prevStage, nextStage, baseTs - (count - k) * 90 * 1000);
    }
  }

  // 为久学未熟词（idx 7, 8）和顽固词（idx 5, 6）补齐早期学习与遗忘轨迹，确保四档科学分级精准命中
  for (const stubbornIdx of [5, 6]) {
    for (let step = 0; step < 5; step++) {
      pushLog(
        stubbornIdx,
        1,
        1,
        1,
        now - (10 - step * 2) * DAY_MS - step * 5 * 60 * 1000
      );
    }
  }
  for (const stalledIdx of [7, 8]) {
    pushLog(stalledIdx, 3, 0, 1, now - 11 * DAY_MS);
    pushLog(stalledIdx, 1, 1, 1, now - 6 * DAY_MS);
    pushLog(stalledIdx, 2, 1, 2, now - 2 * DAY_MS);
  }
  // 曾忘过但已克服词（idx 12）的早期遗忘与最终掌握轨迹
  pushLog(12, 1, 1, 1, now - 13 * DAY_MS);
  pushLog(12, 1, 1, 1, now - 9 * DAY_MS);
  pushLog(12, 4, 6, 7, now - 2 * DAY_MS);

  // 今日已完成数条复习/新学/偶发忘过记录（对齐今日时间，确保在今日复盘清单中可见）
  const todayBase = now - 30 * 60 * 1000;
  pushLog(18, 3, 0, 1, todayBase - 12 * 60 * 1000);
  pushLog(19, 4, 0, 2, todayBase - 10 * 60 * 1000);
  pushLog(20, 1, 0, 1, todayBase - 8 * 60 * 1000);
  pushLog(20, 3, 1, 1, todayBase - 6 * 60 * 1000);
  pushLog(5, 1, 1, 1, todayBase - 4 * 60 * 1000);
  pushLog(6, 2, 1, 1, todayBase - 2 * 60 * 1000);
  pushLog(13, 3, 5, 6, todayBase - 60 * 1000);

  return { words, logs };
}

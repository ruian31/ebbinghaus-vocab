import fs from 'node:fs/promises';
import path from 'node:path';
import { computeContentVersion } from './stamp-dict-versions.mjs';

const BASE_RAW = 'https://raw.githubusercontent.com/RealKai42/qwerty-learner/master/public/dicts';
const OUT_DIR = path.resolve(process.cwd(), 'public/dicts');

/**
 * 全阶段词书清单（数据源：开源仓库 RealKai42/qwerty-learner）
 * 运行 `npm run dicts:sync` 即可自动拉取、合并上下册、去重并生成静态按需词库。
 */
const BOOK_SPECS = [
  // 小学英语（人教版一年级起点 1~6 年级）
  {
    id: 'pep-grade-1',
    name: '小学一年级',
    category: '小学英语',
    description: '人教版新起点一年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue1_1_t.json', 'PEP_SL_XiaoXue1_2_t.json'],
  },
  {
    id: 'pep-grade-2',
    name: '小学二年级',
    category: '小学英语',
    description: '人教版新起点二年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue2_1_t.json', 'PEP_SL_XiaoXue2_2_t.json'],
  },
  {
    id: 'pep-grade-3',
    name: '小学三年级',
    category: '小学英语',
    description: '人教版新起点三年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue3_1_t.json', 'PEP_SL_XiaoXue3_2_t.json'],
  },
  {
    id: 'pep-grade-4',
    name: '小学四年级',
    category: '小学英语',
    description: '人教版新起点四年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue4_1_t.json', 'PEP_SL_XiaoXue4_2_t.json'],
  },
  {
    id: 'pep-grade-5',
    name: '小学五年级',
    category: '小学英语',
    description: '人教版新起点五年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue5_1_t.json', 'PEP_SL_XiaoXue5_2_t.json'],
  },
  {
    id: 'pep-grade-6',
    name: '小学六年级',
    category: '小学英语',
    description: '人教版新起点六年级上/下册词汇',
    sources: ['PEP_SL_XiaoXue6_1_t.json', 'PEP_SL_XiaoXue6_2_t.json'],
  },

  // 初中英语
  {
    id: 'pep-junior-7',
    name: '初一（七年级）',
    category: '初中英语',
    description: '人教版七年级上/下册同步词汇',
    sources: ['PEPChuZhong7_1_T.json', 'PEPChuZhong7_2_T.json'],
  },
  {
    id: 'pep-junior-8',
    name: '初二（八年级）',
    category: '初中英语',
    description: '人教版八年级上/下册同步词汇',
    sources: ['PEPChuZhong8_1_T.json', 'PEPChuZhong8_2_T.json'],
  },
  {
    id: 'pep-junior-9',
    name: '初三（九年级）',
    category: '初中英语',
    description: '人教版九年级全册同步词汇',
    sources: ['PEPChuZhong9_1_T.json'],
  },
  {
    id: 'zhongkao-core',
    name: '中考核心大纲词',
    category: '初中英语',
    description: '初中中考高频必考核心词汇',
    sources: ['ChuZhongluan_2_T.json'],
  },

  // 高中英语
  {
    id: 'pep-senior-1',
    name: '高一（必修 1-2）',
    category: '高中英语',
    description: '人教版高中英语必修 1 & 2 词汇',
    sources: ['PEPGaoZhong_1_T.json', 'PEPGaoZhong_2_T.json'],
  },
  {
    id: 'pep-senior-2',
    name: '高二（必修 3-4）',
    category: '高中英语',
    description: '人教版高中英语必修 3 & 4 词汇',
    sources: ['PEPGaoZhong_3_T.json', 'PEPGaoZhong_4_T.json'],
  },
  {
    id: 'pep-senior-3',
    name: '高三（必修/选修 5-6）',
    category: '高中英语',
    description: '人教版高中英语必修 5 & 选修 6 词汇',
    sources: ['PEPGaoZhong_5_T.json', 'PEPGaoZhong_6_T.json'],
  },
  {
    id: 'gaokao-core',
    name: '高考真题高频核心',
    category: '高中英语',
    description: '历年高考真题高频精选词',
    sources: ['GaoKaoZhenTiHeXinGaoPin.json'],
  },
  {
    id: 'gaokao-3500',
    name: '高考大纲 3500 词',
    category: '高中英语',
    description: '高考英语完整 3500 考纲词汇',
    sources: ['GaoKao_3500.json'],
  },

  // 大学四六级
  {
    id: 'cet4-core',
    name: '四级精选核心',
    category: '大学四六级',
    description: '四级高频核心精简词单（减法版）',
    sources: ['DanCiDeJianFa_4.json'],
  },
  {
    id: 'cet4-full',
    name: '大学英语四级（CET-4）',
    category: '大学四六级',
    description: '大学英语四级完整考纲词库',
    sources: ['CET4_T.json'],
  },
  {
    id: 'cet6-core',
    name: '六级精选核心',
    category: '大学四六级',
    description: '六级高频核心精简词单（减法版）',
    sources: ['DanCiDeJianFa_6.json'],
  },
  {
    id: 'cet6-full',
    name: '大学英语六级（CET-6）',
    category: '大学四六级',
    description: '大学英语六级完整考纲词库',
    sources: ['CET6_T.json'],
  },

  // 考研与专四专八
  {
    id: 'kaoyan-core',
    name: '考研英语核心词汇',
    category: '考研 · 专四专八',
    description: '全国硕士研究生入学英语核心大纲词',
    sources: ['KaoYan_3_T.json'],
  },
  {
    id: 'tem-4',
    name: '英语专业四级（TEM-4）',
    category: '考研 · 专四专八',
    description: '高校英语专业四级核心词汇',
    sources: ['Level4luan_2_T.json'],
  },
  {
    id: 'tem-8',
    name: '英语专业八级（TEM-8）',
    category: '考研 · 专四专八',
    description: '高校英语专业八级高阶词汇',
    sources: ['Level8luan_2_T.json'],
  },

  // 出国留学
  {
    id: 'ielts-core',
    name: '雅思核心词汇（IELTS）',
    category: '出国留学',
    description: '雅思听说读写高频核心词库',
    sources: ['IELTS_3_T.json'],
  },
  {
    id: 'toefl-core',
    name: '托福核心词汇（TOEFL）',
    category: '出国留学',
    description: '托福学术与考试高频词汇',
    sources: ['TOEFL_3_T.json'],
  },
  {
    id: 'gre-3000',
    name: 'GRE 核心 3000 词',
    category: '出国留学',
    description: 'GRE 高阶学术核心词汇',
    sources: ['GRE3000_3_T.json'],
  },
  {
    id: 'sat-core',
    name: 'SAT 核心词汇',
    category: '出国留学',
    description: '美国本科 SAT 考试核心词库',
    sources: ['SAT_3_T.json'],
  },

  // 新概念 & 剑桥
  {
    id: 'nce-1',
    name: '新概念英语第一册',
    category: '新概念 · 剑桥',
    description: '零基础入门与日常对话核心词',
    sources: ['NCE_1.json'],
  },
  {
    id: 'nce-2',
    name: '新概念英语第二册',
    category: '新概念 · 剑桥',
    description: '构建完整语法与阅读表达核心词',
    sources: ['NCE_2.json'],
  },
  {
    id: 'nce-3',
    name: '新概念英语第三册',
    category: '新概念 · 剑桥',
    description: '地道长难句与进阶写作词汇',
    sources: ['NCE_3.json'],
  },
  {
    id: 'nce-4',
    name: '新概念英语第四册',
    category: '新概念 · 剑桥',
    description: '流利阅读原版文章与高阶表达',
    sources: ['NCE_4.json'],
  },
  {
    id: 'cambridge-ket',
    name: '剑桥 KET 词库',
    category: '新概念 · 剑桥',
    description: '剑桥通用英语第一级（A2）词汇',
    sources: ['ket2021.json'],
  },
  {
    id: 'cambridge-pet',
    name: '剑桥 PET 词库',
    category: '新概念 · 剑桥',
    description: '剑桥通用英语第二级（B1）词汇',
    sources: ['pet-vacabulary-list-2024.json'],
  },

  // 实用与职场
  {
    id: 'oxford-3000',
    name: '牛津核心 3000 词',
    category: '实用 · 职场编程',
    description: 'Oxford 3000 全球最常用核心英语词表',
    sources: ['Oxford3000.json'],
  },
  {
    id: 'it-coder',
    name: '编程与计算机英语',
    category: '实用 · 职场编程',
    description: '程序员阅读文档、报错与技术交流高频词',
    sources: ['itVocabulary.json'],
  },
  {
    id: 'bec-business',
    name: 'BEC 商务英语中级',
    category: '实用 · 职场编程',
    description: '外企办公、邮件、会议与商务谈判词汇',
    sources: ['BEC_2_T.json'],
  },
];

function formatPhonetic(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, '');
  return cleaned ? `/${cleaned}/` : '';
}

function parseMeaning(trans) {
  if (!Array.isArray(trans)) return '';
  return trans
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .join('；');
}

function extractPos(meaning) {
  const match = meaning.match(/^(n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux)\./i);
  return match ? `${match[1].toLowerCase()}.` : '';
}

async function fetchJson(filename) {
  const url = `${BASE_RAW}/${filename}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed ${filename}: HTTP ${res.status}`);
  }
  return res.json();
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const catalog = [];

  for (const spec of BOOK_SPECS) {
    const mergedMap = new Map();
    for (const src of spec.sources) {
      try {
        const list = await fetchJson(src);
        for (const item of list) {
          const word = String(item.name || '').trim();
          const meaning = parseMeaning(item.trans);
          if (!word || !meaning) continue;
          const key = word.toLowerCase();
          if (mergedMap.has(key)) continue;

          const phonetic = formatPhonetic(item.usphone || item.ukphone);
          const pos = extractPos(meaning);
          // 精简键名以缩小静态 JSON 体积：w=word, p=phonetic, s=pos, m=meaning
          const entry = { w: word, m: meaning };
          if (phonetic) entry.p = phonetic;
          if (pos) entry.s = pos;
          mergedMap.set(key, entry);
        }
      } catch (err) {
        console.warn(`⚠️ 跳过源 ${src}: ${err.message}`);
      }
    }

    const entries = Array.from(mergedMap.values());
    if (entries.length === 0) {
      console.warn(`⚠️ 词书 ${spec.id} 无有效词条，跳过`);
      continue;
    }

    const outFile = `${spec.id}.json`;
    const serialized = JSON.stringify(entries);
    await fs.writeFile(path.join(OUT_DIR, outFile), serialized, 'utf8');
    catalog.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      description: spec.description,
      count: entries.length,
      file: `/dicts/${outFile}`,
      version: computeContentVersion(serialized),
    });
    console.log(`✓ ${spec.category} / ${spec.name}: ${entries.length} 词 -> public/dicts/${outFile}`);
  }

  await fs.writeFile(
    path.join(OUT_DIR, 'index.json'),
    JSON.stringify(catalog, null, 2),
    'utf8'
  );
  console.log(`\n全部完成：共生成 ${catalog.length} 本词书，索引已写入 public/dicts/index.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

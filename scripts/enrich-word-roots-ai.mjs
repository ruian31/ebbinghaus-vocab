import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AI_ROOTS_DATA_PATH,
  buildWordRootsBank,
  collectAllDictWords,
  loadAiRootsData,
  normalizeWordKey,
  parseDictFormulaCompact,
} from './build-word-roots-bank.mjs';

async function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  try {
    const raw = await fs.readFile(envPath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env.local 不存在时忽略
  }
}

const PROVIDER_DEFAULTS = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    envKey: 'DEEPSEEK_API_KEY',
  },
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    envKey: 'DASHSCOPE_API_KEY',
  },
  zhipu: {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    envKey: 'ZHIPU_API_KEY',
  },
  siliconflow: {
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
    envKey: 'SILICONFLOW_API_KEY',
  },
  moonshot: {
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    envKey: 'MOONSHOT_API_KEY',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    envKey: 'OPENAI_API_KEY',
  },
};

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    includeExisting: false,
    singleOnly: false,
    provider: 'deepseek',
    baseUrl: '',
    model: '',
    book: '',
    limit: 0,
    batchSize: 15,
    concurrency: 8,
    retries: 3,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--include-existing') opts.includeExisting = true;
    else if (arg === '--single-only') opts.singleOnly = true;
    else if (arg === '--provider' && argv[i + 1]) opts.provider = argv[++i].toLowerCase();
    else if (arg.startsWith('--provider=')) opts.provider = arg.slice(11).toLowerCase();
    else if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (arg.startsWith('--base-url=')) opts.baseUrl = arg.slice(11);
    else if (arg === '--model' && argv[i + 1]) opts.model = argv[++i];
    else if (arg.startsWith('--model=')) opts.model = arg.slice(8);
    else if (arg === '--book' && argv[i + 1]) opts.book = argv[++i];
    else if (arg.startsWith('--book=')) opts.book = arg.slice(7);
    else if (arg === '--limit' && argv[i + 1]) opts.limit = Number(argv[++i]) || 0;
    else if (arg.startsWith('--limit=')) opts.limit = Number(arg.slice(8)) || 0;
    else if (arg === '--batch-size' && argv[i + 1]) opts.batchSize = Math.max(1, Math.min(30, Number(argv[++i]) || 15));
    else if (arg.startsWith('--batch-size=')) opts.batchSize = Math.max(1, Math.min(30, Number(arg.slice(13)) || 15));
    else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Math.min(16, Number(argv[++i]) || 5));
    else if (arg.startsWith('--concurrency=')) opts.concurrency = Math.max(1, Math.min(16, Number(arg.slice(14)) || 5));
  }

  return opts;
}

function buildBatchPrompts(batch) {
  const wordLines = batch
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.word}${item.pos ? ` [${item.pos}]` : ''} — ${item.meaning || '(待补释义)'}`
    )
    .join('\n');

  const systemPrompt =
    '你是专业英语词源与构词法专家。严格只输出合法 JSON 对象，不要寒暄、不要 Markdown 代码块、不要多余说明。';

  const userPrompt = `请为以下 ${batch.length} 个英文单词批量生成「词根词缀结构化拆解 + 精炼助记」，返回 JSON 对象，键为小写英文单词：
{
  "<lowercase_word>": {
    "parts": [{ "text": "前缀/词根/后缀", "kind": "prefix|root|suffix|stem", "meaning": "2~10字中文义" }],
    "logic": "12~45字一句话语义推导",
    "etymology": "可选：15~50字简要词源或核心画面",
    "cognates": [{ "word": "常见同根词", "pos": "n./v./adj.", "meaning": "简明释义" }],
    "mnemonic": "20~60字精炼记忆法（结合词根/画面/对比，自然不牵强）"
  }
}

要求：
1. 真实可拆词根词缀的词按拼写顺序拆到 parts（前缀以 "-" 结尾如 "re-"，后缀以 "-" 开头如 "-tion"）。
2. 基础不可拆根词切勿硬编假词根：parts 填 1 项核心词根或 []，并在 logic 与 etymology 说明词源与本义演变。
3. cognates 选 2~3 个高频真实同根词（不含原词本身）。
4. 严格覆盖全部 ${batch.length} 个词，键名与列表单词小写一致。

单词列表：
${wordLines}`;

  return { systemPrompt, userPrompt };
}

function stripThinkingAndFences(rawText) {
  return String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .replace(/^```(?:json|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function sanitizeBatchResponse(rawText, batch) {
  const cleaned = stripThinkingAndFences(rawText);
  if (!cleaned) return {};

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return {};
      }
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }

  const normalizedMap = new Map();
  for (const [k, v] of Object.entries(parsed)) {
    const nk = normalizeWordKey(k);
    if (nk && v && typeof v === 'object') {
      normalizedMap.set(nk, v);
    }
  }

  const validKinds = new Set(['prefix', 'root', 'suffix', 'stem']);
  const results = {};
  const now = Date.now();

  for (const item of batch) {
    const rawEntry = normalizedMap.get(item.key);
    if (!rawEntry) continue;

    const parts = Array.isArray(rawEntry.parts)
      ? rawEntry.parts
          .map((p) => {
            if (!p || typeof p !== 'object') return null;
            const text = String(p.text || '').trim();
            const kind = validKinds.has(p.kind) ? p.kind : 'root';
            const meaning = String(p.meaning || '').trim();
            if (!text) return null;
            return { text, kind, meaning: meaning || (kind === 'suffix' ? '构词后缀' : '词素') };
          })
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const logic = String(rawEntry.logic || '').trim();
    const etymology = String(rawEntry.etymology || '').trim();
    const mnemonic = String(rawEntry.mnemonic || '').trim();
    if (parts.length === 0 && !logic && !etymology) continue;

    const cognates = Array.isArray(rawEntry.cognates)
      ? rawEntry.cognates
          .map((c) => {
            if (!c || typeof c !== 'object') return null;
            const word = String(c.word || '').trim();
            const pos = String(c.pos || '').trim();
            const meaning = String(c.meaning || '').trim();
            if (!word || !meaning || normalizeWordKey(word) === item.key) return null;
            return { word, ...(pos ? { pos } : {}), meaning };
          })
          .filter(Boolean)
          .slice(0, 4)
      : [];

    results[item.key] = {
      word: item.word,
      parts,
      logic,
      ...(etymology ? { etymology } : {}),
      ...(cognates.length > 0 ? { cognates } : {}),
      ...(mnemonic ? { mnemonic } : {}),
      updatedAt: now,
    };
  }

  return results;
}

async function callBatchApi({ baseUrl, apiKey, model, batch }) {
  const { systemPrompt, userPrompt } = buildBatchPrompts(batch);
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: Math.min(4096, batch.length * 240 + 400),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
    }
    const json = JSON.parse(text);
    const content = json?.choices?.[0]?.message?.content || '';
    return sanitizeBatchResponse(content, batch);
  } finally {
    clearTimeout(timer);
  }
}

async function saveAiDataAtomic(dataPath, data) {
  await fs.mkdir(path.dirname(dataPath), { recursive: true });
  const sorted = Object.fromEntries(
    Object.keys(data)
      .sort()
      .map((k) => [k, data[k]])
  );
  const tmpPath = `${dataPath}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, dataPath);
}

async function main() {
  await loadDotEnvLocal();
  const opts = parseArgs(process.argv.slice(2));
  const preset = PROVIDER_DEFAULTS[opts.provider] || PROVIDER_DEFAULTS.deepseek;
  const baseUrl = (opts.baseUrl || process.env.AI_ROOTS_BASE_URL || preset.baseUrl).trim();
  const model = (opts.model || process.env.AI_ROOTS_MODEL || preset.model).trim();
  const apiKey = (
    process.env.AI_ROOTS_API_KEY ||
    process.env[preset.envKey] ||
    process.env.DEEPSEEK_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();

  const [wordMap, aiData] = await Promise.all([collectAllDictWords(), loadAiRootsData()]);

  const pending = [];
  let alreadyAi = 0;
  let alreadyFormula = 0;

  for (const item of wordMap.values()) {
    if (opts.book && !item.books.includes(opts.book)) continue;
    if (opts.singleOnly && !/^[a-z]{3,}$/.test(item.key)) continue;
    if (aiData[item.key]) {
      alreadyAi += 1;
      continue;
    }
    if (!opts.includeExisting && parseDictFormulaCompact(item.rs)) {
      alreadyFormula += 1;
      continue;
    }
    pending.push(item);
  }

  const targetWords = opts.limit > 0 ? pending.slice(0, opts.limit) : pending;
  const batchCount = Math.ceil(targetWords.length / opts.batchSize);

  console.log('=== 离线批量 AI 词根词缀预生成 ===');
  console.log(`范围词书      : ${opts.book || '全部 35 本词书（按高频优先级）'}`);
  console.log(`已有 AI 词根  : ${alreadyAi}`);
  console.log(`已有词库公式  : ${alreadyFormula}`);
  console.log(`本次待生成词数: ${targetWords.length}（总缺口 ${pending.length}）`);
  console.log(`批处理配置    : 每批 ${opts.batchSize} 词，共 ${batchCount} 批，并发 ${opts.concurrency}`);
  console.log(`目标模型      : ${model} @ ${baseUrl}`);

  if (opts.dryRun) {
    const estInputTokens = targetWords.length * 45 + batchCount * 280;
    const estOutputTokens = targetWords.length * 140;
    console.log(
      `预估 Token    : 输入约 ${(estInputTokens / 1000).toFixed(1)}K / 输出约 ${(estOutputTokens / 1000).toFixed(1)}K`
    );
    console.log('✓ --dry-run 预检完成，未发起任何 API 请求。');
    return;
  }

  if (targetWords.length === 0) {
    console.log('✓ 没有需要补齐的单词，直接重新打包词根库...');
    const built = await buildWordRootsBank();
    console.log(`✓ 已更新 ${built.outPath} (${built.sizeKb} KB, v:${built.version})`);
    return;
  }

  if (!apiKey) {
    console.error(
      `❌ 未检测到 API Key。请通过环境变量提供 AI_ROOTS_API_KEY（或 ${preset.envKey}），例如：\n` +
        `   AI_ROOTS_API_KEY="sk-..." npm run dicts:roots:ai -- --limit 100`
    );
    process.exit(1);
  }

  const batches = [];
  for (let i = 0; i < targetWords.length; i += opts.batchSize) {
    batches.push(targetWords.slice(i, i + opts.batchSize));
  }

  let nextBatchIdx = 0;
  let completedBatches = 0;
  let savedCount = 0;
  let failedBatches = 0;
  let writeChain = Promise.resolve();
  const startedAt = Date.now();

  const enqueuePersist = (partialMap) => {
    writeChain = writeChain.then(async () => {
      Object.assign(aiData, partialMap);
      await saveAiDataAtomic(AI_ROOTS_DATA_PATH, aiData);
    });
    return writeChain;
  };

  const formatEta = () => {
    if (completedBatches === 0) return '';
    const elapsedSec = (Date.now() - startedAt) / 1000;
    const remainBatches = batches.length - completedBatches;
    const etaSec = Math.round((elapsedSec / completedBatches) * remainBatches);
    const mins = Math.floor(etaSec / 60);
    const secs = etaSec % 60;
    return mins > 0 ? ` · 预计剩余 ${mins}m${secs}s` : ` · 预计剩余 ${secs}s`;
  };

  async function worker() {
    while (true) {
      const idx = nextBatchIdx;
      nextBatchIdx += 1;
      if (idx >= batches.length) break;

      const batch = batches[idx];
      let success = false;
      let lastErr = null;

      for (let attempt = 0; attempt <= opts.retries; attempt += 1) {
        try {
          const parsed = await callBatchApi({ baseUrl, apiKey, model, batch });
          const count = Object.keys(parsed).length;
          if (count === 0) {
            throw new Error('模型返回空 JSON 结果');
          }
          await enqueuePersist(parsed);
          savedCount += count;
          completedBatches += 1;
          const pct = ((completedBatches / batches.length) * 100).toFixed(1);
          console.log(
            `[${completedBatches}/${batches.length} · ${pct}%] ✓ 写入 ${count}/${batch.length} 词（累计新增 ${savedCount} 词${formatEta()}）`
          );
          success = true;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt < opts.retries) {
            const isRateLimit = err instanceof Error && /429|rate/i.test(err.message);
            const waitMs = (isRateLimit ? 3500 : 1500) * (attempt + 1);
            await new Promise((r) => setTimeout(r, waitMs));
          }
        }
      }

      if (!success) {
        failedBatches += 1;
        completedBatches += 1;
        console.warn(
          `[${completedBatches}/${batches.length}] ⚠️ 批次失败（${batch[0].word}..${batch[batch.length - 1].word}）: ${
            lastErr instanceof Error ? lastErr.message : String(lastErr)
          }`
        );
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, batches.length) }, () => worker()));
  await writeChain;

  const built = await buildWordRootsBank();
  console.log('\n=== 批量预生成完成 ===');
  console.log(`本次新增词条 : ${savedCount}（失败批次 ${failedBatches}，重跑脚本可自动断点续传）`);
  console.log(
    `最新词根库   : public/dicts/word-roots-bank.json (${built.sizeKb} KB, v:${built.version}, 共覆盖 ${built.stats.coveredCount}/${built.stats.totalUniqueWords} 词)`
  );
}

main().catch((err) => {
  console.error('批量预生成失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});

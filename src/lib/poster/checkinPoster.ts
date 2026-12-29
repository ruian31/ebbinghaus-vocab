import type { ActiveBookUnitsMap, ReviewLog, WordItem } from '../../types/vocab';
import { isWordInBook } from '../dicts/dictLoader';
import { buildDailyReviewSummary } from '../learning/dailyReview';
import { getDateKey, getStudyDayStart } from '../learning/ebbinghaus';
import { encodeQrMatrix } from './qrMatrix';
import { computeStats } from '../learning/stats';

export type PosterThemeId = 'sky' | 'aurora' | 'mint' | 'sunset';

export interface PosterThemeSpec {
  id: PosterThemeId;
  name: string;
  isDark: boolean;
  swatchGradient: string;
  bgStops: readonly [string, string, string];
  orbs: readonly { x: number; y: number; r: number; color: string }[];
  glassFill: string;
  glassInnerFill: string;
  glassBorder: string;
  glassBorderOuter: string;
  shadowColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentGrad: readonly [string, string, string];
  badgeBg: string;
  badgeText: string;
  pillBg: string;
  pillText: string;
  heatColors: readonly [string, string, string, string, string];
  wordPillBg: string;
  wordPillBorder: string;
  qrFg: string;
}

export interface CheckinPosterWordChip {
  word: string;
  meaning: string;
}

export interface CheckinPosterData {
  /** 'daily' 为今日打卡模式；当今日尚未背词时自动切为 'achievement' 阶段成就模式 */
  mode: 'daily' | 'achievement';
  dateKey: string;
  dateLabel: string;
  bookName: string;
  streakDays: number;
  todayWords: number;
  todayNewWords: number;
  todayReviewWords: number;
  todayActions: number;
  avgRetention: number;
  masteredWords: number;
  totalWords: number;
  bookProgressPct: number;
  achievementTitle: string;
  quote: string;
  /** 近 28 个学习日的热力等级（0..4），末尾索引 27 为今天 */
  heatmap28: readonly (0 | 1 | 2 | 3 | 4)[];
  activeDays28: number;
  highlightWords: CheckinPosterWordChip[];
  siteUrl: string;
}

export interface CheckinPosterOptions {
  theme: PosterThemeId;
  showHeatmap: boolean;
  showWords: boolean;
  showQr: boolean;
}

export interface RenderedPosterResult {
  blob: Blob;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
  renderMs: number;
}

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1440;
export const DEFAULT_POSTER_SITE_URL = 'https://app.ebbinghaus-vocab.workers.dev';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const POSTER_THEMES: Record<PosterThemeId, PosterThemeSpec> = {
  sky: {
    id: 'sky',
    name: '流光晴空',
    isDark: false,
    swatchGradient: 'linear-gradient(135deg, #dbeafe, #60a5fa, #a5f3fc)',
    bgStops: ['#ebf3ff', '#f7f9fc', '#e7f5ff'],
    orbs: [
      { x: 0.16, y: 0.12, r: 0.56, color: 'rgba(59, 130, 246, 0.24)' },
      { x: 0.88, y: 0.22, r: 0.5, color: 'rgba(56, 189, 248, 0.24)' },
      { x: 0.78, y: 0.82, r: 0.54, color: 'rgba(129, 140, 248, 0.20)' },
      { x: 0.18, y: 0.76, r: 0.44, color: 'rgba(45, 212, 191, 0.16)' },
    ],
    glassFill: 'rgba(255, 255, 255, 0.70)',
    glassInnerFill: 'rgba(255, 255, 255, 0.58)',
    glassBorder: 'rgba(255, 255, 255, 0.90)',
    glassBorderOuter: 'rgba(37, 99, 235, 0.10)',
    shadowColor: 'rgba(15, 23, 42, 0.08)',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    textMuted: '#64748b',
    accent: '#2563eb',
    accentGrad: ['#1d4ed8', '#2563eb', '#0284c7'],
    badgeBg: 'rgba(16, 185, 129, 0.14)',
    badgeText: '#047857',
    pillBg: 'rgba(37, 99, 235, 0.10)',
    pillText: '#1d4ed8',
    heatColors: [
      'rgba(148, 163, 184, 0.20)',
      'rgba(96, 165, 250, 0.42)',
      'rgba(59, 130, 246, 0.64)',
      'rgba(37, 99, 235, 0.84)',
      '#1d4ed8',
    ],
    wordPillBg: 'rgba(255, 255, 255, 0.78)',
    wordPillBorder: 'rgba(148, 163, 184, 0.24)',
    qrFg: '#0f172a',
  },
  aurora: {
    id: 'aurora',
    name: '午夜极光',
    isDark: true,
    swatchGradient: 'linear-gradient(135deg, #0f172a, #2563eb, #7c3aed)',
    bgStops: ['#070b14', '#0d1529', '#09101f'],
    orbs: [
      { x: 0.18, y: 0.14, r: 0.58, color: 'rgba(59, 130, 246, 0.34)' },
      { x: 0.85, y: 0.24, r: 0.52, color: 'rgba(139, 92, 246, 0.30)' },
      { x: 0.72, y: 0.82, r: 0.54, color: 'rgba(16, 185, 129, 0.22)' },
      { x: 0.16, y: 0.78, r: 0.42, color: 'rgba(14, 165, 233, 0.22)' },
    ],
    glassFill: 'rgba(22, 31, 52, 0.64)',
    glassInnerFill: 'rgba(255, 255, 255, 0.06)',
    glassBorder: 'rgba(255, 255, 255, 0.20)',
    glassBorderOuter: 'rgba(148, 163, 184, 0.10)',
    shadowColor: 'rgba(0, 0, 0, 0.42)',
    textPrimary: '#f8fafc',
    textSecondary: '#cbd5e1',
    textMuted: '#94a3b8',
    accent: '#60a5fa',
    accentGrad: ['#93c5fd', '#60a5fa', '#6ee7b7'],
    badgeBg: 'rgba(52, 211, 153, 0.16)',
    badgeText: '#6ee7b7',
    pillBg: 'rgba(96, 165, 250, 0.16)',
    pillText: '#93c5fd',
    heatColors: [
      'rgba(148, 163, 184, 0.16)',
      'rgba(59, 130, 246, 0.38)',
      'rgba(59, 130, 246, 0.62)',
      'rgba(96, 165, 250, 0.86)',
      '#6ee7b7',
    ],
    wordPillBg: 'rgba(255, 255, 255, 0.07)',
    wordPillBorder: 'rgba(255, 255, 255, 0.14)',
    qrFg: '#0f172a',
  },
  mint: {
    id: 'mint',
    name: '薄荷晨雾',
    isDark: false,
    swatchGradient: 'linear-gradient(135deg, #d1fae5, #34d399, #bae6fd)',
    bgStops: ['#ecfdf5', '#f5fbf9', '#e6f6fe'],
    orbs: [
      { x: 0.15, y: 0.14, r: 0.56, color: 'rgba(16, 185, 129, 0.24)' },
      { x: 0.86, y: 0.2, r: 0.48, color: 'rgba(56, 189, 248, 0.22)' },
      { x: 0.78, y: 0.82, r: 0.54, color: 'rgba(52, 211, 153, 0.20)' },
      { x: 0.2, y: 0.8, r: 0.44, color: 'rgba(251, 191, 36, 0.14)' },
    ],
    glassFill: 'rgba(255, 255, 255, 0.70)',
    glassInnerFill: 'rgba(255, 255, 255, 0.58)',
    glassBorder: 'rgba(255, 255, 255, 0.90)',
    glassBorderOuter: 'rgba(16, 185, 129, 0.12)',
    shadowColor: 'rgba(6, 78, 59, 0.08)',
    textPrimary: '#064e3b',
    textSecondary: '#335c50',
    textMuted: '#5b7f74',
    accent: '#059669',
    accentGrad: ['#047857', '#059669', '#0d9488'],
    badgeBg: 'rgba(16, 185, 129, 0.15)',
    badgeText: '#047857',
    pillBg: 'rgba(13, 148, 136, 0.11)',
    pillText: '#0f766e',
    heatColors: [
      'rgba(100, 116, 139, 0.18)',
      'rgba(52, 211, 153, 0.42)',
      'rgba(16, 185, 129, 0.66)',
      'rgba(5, 150, 105, 0.86)',
      '#047857',
    ],
    wordPillBg: 'rgba(255, 255, 255, 0.78)',
    wordPillBorder: 'rgba(16, 185, 129, 0.22)',
    qrFg: '#064e3b',
  },
  sunset: {
    id: 'sunset',
    name: '落日微醺',
    isDark: false,
    swatchGradient: 'linear-gradient(135deg, #ffedd5, #fb7185, #c4b5fd)',
    bgStops: ['#fff5ee', '#fdf2f8', '#f3f0ff'],
    orbs: [
      { x: 0.16, y: 0.12, r: 0.54, color: 'rgba(251, 146, 60, 0.26)' },
      { x: 0.86, y: 0.22, r: 0.5, color: 'rgba(244, 114, 182, 0.24)' },
      { x: 0.76, y: 0.84, r: 0.54, color: 'rgba(167, 139, 250, 0.22)' },
      { x: 0.18, y: 0.76, r: 0.44, color: 'rgba(251, 191, 36, 0.18)' },
    ],
    glassFill: 'rgba(255, 255, 255, 0.70)',
    glassInnerFill: 'rgba(255, 255, 255, 0.58)',
    glassBorder: 'rgba(255, 255, 255, 0.90)',
    glassBorderOuter: 'rgba(236, 72, 153, 0.10)',
    shadowColor: 'rgba(131, 24, 67, 0.08)',
    textPrimary: '#1f1630',
    textSecondary: '#584c6b',
    textMuted: '#7a6f8c',
    accent: '#e11d48',
    accentGrad: ['#ea580c', '#e11d48', '#7c3aed'],
    badgeBg: 'rgba(244, 63, 94, 0.12)',
    badgeText: '#be123c',
    pillBg: 'rgba(124, 58, 237, 0.10)',
    pillText: '#6d28d9',
    heatColors: [
      'rgba(148, 163, 184, 0.20)',
      'rgba(251, 146, 60, 0.45)',
      'rgba(244, 114, 182, 0.68)',
      'rgba(225, 29, 72, 0.84)',
      '#9333ea',
    ],
    wordPillBg: 'rgba(255, 255, 255, 0.78)',
    wordPillBorder: 'rgba(244, 114, 182, 0.24)',
    qrFg: '#1f1630',
  },
};

export const POSTER_THEME_LIST: readonly PosterThemeSpec[] = [
  POSTER_THEMES.sky,
  POSTER_THEMES.aurora,
  POSTER_THEMES.mint,
  POSTER_THEMES.sunset,
];

function isPublicHttpOrigin(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析海报二维码指向的线上站点 URL（避免在本地调试或 Capacitor localhost 下打出内网地址）
 */
export function resolvePosterSiteUrl(options?: {
  envSiteUrl?: string;
  envRemoteBaseUrl?: string;
  runtimeOrigin?: string;
}): string {
  const candidates = [
    options?.envSiteUrl ?? import.meta.env.VITE_SITE_URL,
    options?.envRemoteBaseUrl ?? import.meta.env.VITE_DICT_REMOTE_BASE_URL,
    options?.runtimeOrigin ??
      (typeof window !== 'undefined' ? window.location.origin : undefined),
  ];

  for (const candidate of candidates) {
    const trimmed = typeof candidate === 'string' ? candidate.trim().replace(/\/+$/, '') : '';
    if (trimmed && isPublicHttpOrigin(trimmed)) {
      return trimmed;
    }
  }

  return DEFAULT_POSTER_SITE_URL;
}

export function getPosterAchievementTitle(streakDays: number, masteredWords: number): string {
  if (streakDays >= 100 || masteredWords >= 3000) return '✦ 百日抗遗忘大师';
  if (streakDays >= 30 || masteredWords >= 1000) return '✦ 长期记忆领航员';
  if (streakDays >= 14 || masteredWords >= 400) return '✦ 记忆曲线掌控者';
  if (streakDays >= 7 || masteredWords >= 150) return '✦ 习惯养成进阶中';
  if (streakDays >= 1 || masteredWords >= 20) return '✦ 抗遗忘启航打卡';
  return '✦ 开启记忆之旅';
}

export function getPosterQuote(streakDays: number, todayWords: number): string {
  if (todayWords === 0) {
    return '循着遗忘曲线，长期记忆正在成形';
  }
  if (streakDays >= 60) {
    return '把重复变成节奏，时间自会作答';
  }
  if (streakDays >= 14) {
    return '每一次及时复习，都在把短期刻进长期';
  }
  return '在遗忘临界点，温柔拉回每个单词';
}

/**
 * 提取适合海报词卡胶囊展示的精简中文释义（去掉词性前缀、括号补充与多余分项）
 */
export function condensePosterMeaning(meaning: string, maxChars = 7): string {
  const cleaned = meaning
    .replace(/\b(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux)\.\s*/gi, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .split(/[；;，,、/]/)[0]
    ?.trim();

  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1)}…`;
}

export interface BuildCheckinPosterInput {
  words: WordItem[];
  logs: ReviewLog[];
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  activeBookName: string;
  dailyLimit?: number;
  now?: number;
  siteUrl?: string;
}

/**
 * 汇总今日打卡 / 成就海报所需的全部数据（纯函数，严格按凌晨 04:00 学习日分界）
 */
export function buildCheckinPosterData(input: BuildCheckinPosterInput): CheckinPosterData {
  const now = input.now ?? Date.now();
  const studyDayStart = getStudyDayStart(now);
  const dateKey = getDateKey(studyDayStart);
  const dt = new Date(studyDayStart);
  const dateLabel = `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, '0')}.${String(dt.getDate()).padStart(2, '0')} 周${WEEKDAYS[dt.getDay()]}`;

  const stats = computeStats(input.words, input.logs, now, input.dailyLimit);
  const daily = buildDailyReviewSummary(input.words, input.logs, { dateKey, now });

  // 计算当前选定词书的掌握进度（若为 'all' 则使用全词库）
  const activeWords = input.words.filter((w) => !w.deleted);
  const scopedWords =
    input.activeBookId && input.activeBookId !== 'all'
      ? activeWords.filter((w) => isWordInBook(w, input.activeBookId, input.activeBookUnits))
      : activeWords;
  const progressBase = scopedWords.length > 0 ? scopedWords : activeWords;
  const scopedMastered = progressBase.filter((w) => w.status === 'mastered').length;
  const bookProgressPct =
    progressBase.length > 0 ? Math.round((scopedMastered / progressBase.length) * 100) : 0;

  // 提取近 28 天热力点阵（computeStats 已返回 56 天，末尾 28 天即近 4 周）
  const last28 = stats.heatmapCells.slice(-28);
  const heatmap28 = last28.map((cell) => cell.level);
  const activeDays28 = last28.filter((cell) => cell.count > 0).length;

  // 精选 4 个词条展示：优先今日已学词，不足时从近期复习词补充
  const highlightWords: CheckinPosterWordChip[] = [];
  const seenWord = new Set<string>();
  const pushChip = (w: WordItem) => {
    const key = w.word.trim().toLowerCase();
    if (!key || seenWord.has(key) || highlightWords.length >= 4) return;
    const shortMeaning = condensePosterMeaning(w.meaning);
    if (!shortMeaning) return;
    seenWord.add(key);
    highlightWords.push({ word: w.word.trim(), meaning: shortMeaning });
  };

  for (const item of daily.items) {
    pushChip(item.word);
    if (highlightWords.length >= 4) break;
  }
  if (highlightWords.length < 4) {
    const recentStudied = activeWords
      .filter((w) => w.lastReviewedAt && w.lastReviewedAt > 0)
      .sort((a, b) => (b.lastReviewedAt || 0) - (a.lastReviewedAt || 0));
    for (const w of recentStudied) {
      pushChip(w);
      if (highlightWords.length >= 4) break;
    }
  }

  const mode: CheckinPosterData['mode'] = daily.totalWords > 0 ? 'daily' : 'achievement';
  const bookName = input.activeBookName.trim() || '全部词书';

  return {
    mode,
    dateKey,
    dateLabel,
    bookName,
    streakDays: stats.streakDays,
    todayWords: daily.totalWords,
    todayNewWords: daily.newWordsCount,
    todayReviewWords: daily.reviewWordsCount,
    todayActions: daily.totalActions,
    avgRetention: stats.avgRetention,
    masteredWords: stats.masteredWords,
    totalWords: stats.totalWords,
    bookProgressPct,
    achievementTitle: getPosterAchievementTitle(stats.streakDays, stats.masteredWords),
    quote: getPosterQuote(stats.streakDays, daily.totalWords),
    heatmap28,
    activeDays28,
    highlightWords,
    siteUrl: input.siteUrl?.trim() || resolvePosterSiteUrl(),
  };
}

// ---------------------------------------------------------------------------
// Canvas 2D Drawing Helpers
// ---------------------------------------------------------------------------

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawGlassPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  theme: PosterThemeSpec,
  inner = false
): void {
  ctx.save();
  if (!inner) {
    ctx.shadowColor = theme.shadowColor;
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 20;
  }
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = inner ? theme.glassInnerFill : theme.glassFill;
  ctx.fill();
  ctx.restore();

  // 顶部柔和镜面高光层
  ctx.save();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.48);
  sheen.addColorStop(0, theme.isDark ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.58)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h * 0.48);
  ctx.restore();

  // 玻璃边缘折射描边
  ctx.save();
  roundRectPath(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r);
  const borderGrad = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
  borderGrad.addColorStop(0, theme.glassBorder);
  borderGrad.addColorStop(0.55, theme.glassBorderOuter);
  borderGrad.addColorStop(
    1,
    theme.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.65)'
  );
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = inner ? 1.5 : 2;
  ctx.stroke();
  ctx.restore();
}

function drawBrandIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  roundRectPath(ctx, x, y, size, size, size * 0.25);
  const bg = ctx.createLinearGradient(x, y, x + size, y + size);
  bg.addColorStop(0, '#3b82f6');
  bg.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = bg;
  ctx.fill();

  const s = size / 128;
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(24, 38);
  ctx.bezierCurveTo(36, 86, 52, 94, 62, 50);
  ctx.bezierCurveTo(70, 84, 86, 88, 104, 58);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(62, 50, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#93c5fd';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(104, 58, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#86efac';
  ctx.fill();
  ctx.restore();
}

function drawQrCodeBox(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number,
  fgColor: string
): void {
  const { size, grid } = encodeQrMatrix(url);
  const pad = 12;
  const inner = boxSize - pad * 2;
  const cell = inner / size;

  ctx.save();
  roundRectPath(ctx, x, y, boxSize, boxSize, 22);
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(15, 23, 42, 0.12)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = fgColor;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!grid[r][c]) continue;
      const px = x + pad + c * cell;
      const py = y + pad + r * cell;
      const isFinder =
        (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
      if (isFinder) {
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
      } else {
        roundRectPath(ctx, px + 0.2, py + 0.2, cell - 0.3, cell - 0.3, cell * 0.28);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  fontSize = 23,
  padX = 22,
  height = 46
): number {
  ctx.save();
  ctx.font = `600 ${fontSize}px ${FONT_SANS}`;
  const w = ctx.measureText(text).width + padX * 2;
  roundRectPath(ctx, x, y, w, height, height / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + height / 2 + 1);
  ctx.restore();
  return w;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * 将海报数据绘制到目标 1080×1440 Canvas 上
 */
export function renderCheckinPosterToCanvas(
  canvas: HTMLCanvasElement,
  data: CheckinPosterData,
  options: CheckinPosterOptions
): void {
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持 Canvas 2D 渲染');
  }

  const W = POSTER_WIDTH;
  const H = POSTER_HEIGHT;
  const theme = POSTER_THEMES[options.theme] ?? POSTER_THEMES.sky;
  const isAchievementMode = data.mode === 'achievement';

  // 1. 流光渐变底图 + 柔光氛围球
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, theme.bgStops[0]);
  bgGrad.addColorStop(0.5, theme.bgStops[1]);
  bgGrad.addColorStop(1, theme.bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  for (const orb of theme.orbs) {
    const rg = ctx.createRadialGradient(
      W * orb.x,
      H * orb.y,
      0,
      W * orb.x,
      H * orb.y,
      W * orb.r
    );
    rg.addColorStop(0, orb.color);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  // 远景艾宾浩斯装饰曲线
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-40, 420);
  ctx.bezierCurveTo(180, 620, 380, 260, 560, 460);
  ctx.bezierCurveTo(740, 650, 900, 310, 1120, 410);
  ctx.strokeStyle = theme.isDark ? 'rgba(147, 197, 253, 0.08)' : 'rgba(37, 99, 235, 0.07)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  const M = 68;
  const innerW = W - M * 2;

  // 2. 顶部品牌栏与日期胶囊
  drawBrandIcon(ctx, M, 58, 66);
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `700 32px ${FONT_SANS}`;
  ctx.textBaseline = 'top';
  ctx.fillText('艾宾浩斯背单词', M + 84, 60);

  ctx.fillStyle = theme.textMuted;
  ctx.font = `500 20px ${FONT_SANS}`;
  ctx.fillText('EBBINGHAUS VOCAB', M + 84, 100);

  ctx.font = `600 22px ${FONT_SANS}`;
  const dateW = ctx.measureText(data.dateLabel).width + 38;
  drawGlassPanel(ctx, W - M - dateW, 67, dateW, 48, 24, theme, true);
  ctx.fillStyle = theme.textSecondary;
  ctx.textBaseline = 'middle';
  ctx.fillText(data.dateLabel, W - M - dateW + 19, 92);

  // 3. 主视觉玻璃卡片
  const heroY = 154;
  const heroH = 636;
  drawGlassPanel(ctx, M, heroY, innerW, heroH, 44, theme, false);

  const statusText = isAchievementMode ? '✦ 阶段学习成就档案' : '✓ 今日学习打卡达成';
  drawPill(ctx, M + 42, heroY + 38, statusText, theme.badgeBg, theme.badgeText, 23, 24, 46);

  ctx.font = `600 22px ${FONT_SANS}`;
  const badgeW = ctx.measureText(data.achievementTitle).width + 44;
  drawPill(
    ctx,
    W - M - 42 - badgeW,
    heroY + 38,
    data.achievementTitle,
    theme.pillBg,
    theme.pillText,
    22,
    22,
    46
  );

  // 核心超大数字
  const heroValue = isAchievementMode ? String(data.masteredWords) : String(Math.max(1, data.streakDays));
  const heroUnit = isAchievementMode ? '词' : '天';
  const heroLabel = isAchievementMode ? '累计已掌握词汇' : '连续抗遗忘打卡';

  ctx.save();
  ctx.font = `800 150px ${FONT_SANS}`;
  const valW = ctx.measureText(heroValue).width;
  ctx.font = `700 42px ${FONT_SANS}`;
  const unitW = ctx.measureText(heroUnit).width;
  const totalHeroW = valW + unitW + 16;
  const startX = W / 2 - totalHeroW / 2;

  const numGrad = ctx.createLinearGradient(startX, heroY + 115, startX + valW, heroY + 265);
  numGrad.addColorStop(0, theme.accentGrad[0]);
  numGrad.addColorStop(0.55, theme.accentGrad[1]);
  numGrad.addColorStop(1, theme.accentGrad[2]);

  ctx.font = `800 150px ${FONT_SANS}`;
  ctx.fillStyle = numGrad;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(heroValue, startX, heroY + 252);

  ctx.font = `700 42px ${FONT_SANS}`;
  ctx.fillStyle = theme.textSecondary;
  ctx.fillText(heroUnit, startX + valW + 16, heroY + 244);
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `600 30px ${FONT_SANS}`;
  ctx.fillStyle = theme.textPrimary;
  ctx.fillText(heroLabel, W / 2, heroY + 276);

  ctx.font = `400 23px ${FONT_SANS}`;
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(data.quote, W / 2, heroY + 322);
  ctx.restore();

  // 4. 四宫格关键指标
  const gridX = M + 42;
  const gridY = heroY + 382;
  const gap = 20;
  const tileW = (innerW - 84 - gap) / 2;
  const tileH = 104;

  const tiles: { label: string; value: string; sub: string; smallVal?: boolean }[] =
    isAchievementMode
      ? [
          { label: '连续打卡', value: `${data.streakDays} 天`, sub: '稳步推进' },
          { label: '记忆保持率', value: `${data.avgRetention}%`, sub: '平均稳态' },
          {
            label: '当前词书',
            value: data.bookName,
            sub: `进度 ${data.bookProgressPct}%`,
            smallVal: true,
          },
          { label: '词库总量', value: `${data.totalWords} 词`, sub: '累计收录' },
        ]
      : [
          {
            label: '今日学习',
            value: `${data.todayWords} 词`,
            sub: `新学 ${data.todayNewWords} · 复习 ${data.todayReviewWords}`,
          },
          { label: '记忆保持率', value: `${data.avgRetention}%`, sub: '平均稳态' },
          {
            label: '累计已掌握',
            value: `${data.masteredWords} 词`,
            sub: `${data.bookName} · ${data.bookProgressPct}%`,
          },
          { label: '今日巩固', value: `${data.todayActions} 次`, sub: '有效复习' },
        ];

  tiles.forEach((tile, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = gridX + col * (tileW + gap);
    const ty = gridY + row * (tileH + gap);
    drawGlassPanel(ctx, tx, ty, tileW, tileH, 24, theme, true);

    ctx.save();
    ctx.textBaseline = 'top';
    ctx.font = `500 21px ${FONT_SANS}`;
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(tile.label, tx + 24, ty + 18);

    ctx.font = tile.smallVal ? `700 28px ${FONT_SANS}` : `700 34px ${FONT_SANS}`;
    ctx.fillStyle = theme.textPrimary;
    ctx.fillText(truncateText(ctx, tile.value, tileW - 48), tx + 24, ty + 48);

    ctx.textAlign = 'right';
    ctx.font = `500 19px ${FONT_SANS}`;
    ctx.fillStyle = theme.textSecondary;
    ctx.fillText(truncateText(ctx, tile.sub, tileW - 184), tx + tileW - 22, ty + 20);
    ctx.restore();
  });

  // 5. 中下部可选模块（自动在主卡与页脚间垂直居中）
  const footerY = H - 200;
  const shouldShowWords = options.showWords && data.highlightWords.length > 0;
  const hmH = 204;
  const wH = 144;
  const midGap = 24;
  const blocksH =
    (options.showHeatmap ? hmH : 0) +
    (shouldShowWords ? wH : 0) +
    (options.showHeatmap && shouldShowWords ? midGap : 0);
  const midZoneTop = heroY + heroH;
  const midZoneH = footerY - midZoneTop;
  let cursorY = midZoneTop + Math.max(24, Math.round((midZoneH - blocksH) / 2));

  if (options.showHeatmap) {
    drawGlassPanel(ctx, M, cursorY, innerW, hmH, 34, theme, false);

    ctx.save();
    ctx.textBaseline = 'top';
    ctx.font = `600 25px ${FONT_SANS}`;
    ctx.fillStyle = theme.textPrimary;
    ctx.fillText('近 28 天记忆足迹', M + 38, cursorY + 26);

    ctx.textAlign = 'right';
    ctx.font = `500 21px ${FONT_SANS}`;
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(
      truncateText(ctx, `出勤 ${data.activeDays28} / 28 天 · ${data.bookName}`, innerW - 320),
      W - M - 38,
      cursorY + 29
    );
    ctx.restore();

    const cols = 14;
    const cellGap = 14;
    const usableW = innerW - 76;
    const cellSize = (usableW - cellGap * (cols - 1)) / cols;
    const startHmX = M + 38;
    const startHmY = cursorY + 72;

    for (let idx = 0; idx < 28; idx++) {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const lv = data.heatmap28[idx] ?? 0;
      const cx = startHmX + c * (cellSize + cellGap);
      const cy = startHmY + r * (cellSize + cellGap);

      ctx.save();
      roundRectPath(ctx, cx, cy, cellSize, cellSize, 13);
      ctx.fillStyle = theme.heatColors[lv] ?? theme.heatColors[0];
      ctx.fill();
      if (idx === 27) {
        ctx.strokeStyle = theme.isDark ? '#ffffff' : theme.accent;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }

    cursorY += hmH + midGap;
  }

  if (shouldShowWords) {
    drawGlassPanel(ctx, M, cursorY, innerW, wH, 32, theme, false);

    ctx.save();
    ctx.textBaseline = 'top';
    ctx.font = `600 23px ${FONT_SANS}`;
    ctx.fillStyle = theme.textPrimary;
    ctx.fillText(isAchievementMode ? '近期记忆词卡' : '今日记忆词卡', M + 38, cursorY + 26);
    ctx.restore();

    let px = M + 38;
    const py = cursorY + 70;
    const maxX = W - M - 38;

    for (const item of data.highlightWords) {
      ctx.font = `700 22px ${FONT_SANS}`;
      const ew = ctx.measureText(item.word).width;
      ctx.font = `400 20px ${FONT_SANS}`;
      const meaningText = ` · ${item.meaning}`;
      const mw = ctx.measureText(meaningText).width;
      const pillW = ew + mw + 36;
      if (px + pillW > maxX) break;

      ctx.save();
      roundRectPath(ctx, px, py, pillW, 48, 24);
      ctx.fillStyle = theme.wordPillBg;
      ctx.fill();
      ctx.strokeStyle = theme.wordPillBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.font = `700 22px ${FONT_SANS}`;
      ctx.fillStyle = theme.textPrimary;
      ctx.fillText(item.word, px + 18, py + 25);

      ctx.font = `400 20px ${FONT_SANS}`;
      ctx.fillStyle = theme.textMuted;
      ctx.fillText(meaningText, px + 18 + ew, py + 25);
      ctx.restore();

      px += pillW + 14;
    }
  }

  // 6. 底部引流条（可选二维码）
  if (options.showQr) {
    const qrSize = 136;
    drawQrCodeBox(ctx, data.siteUrl, W - M - qrSize, footerY, qrSize, theme.qrFg);

    ctx.save();
    ctx.textBaseline = 'top';
    ctx.font = `700 28px ${FONT_SANS}`;
    ctx.fillStyle = theme.textPrimary;
    ctx.fillText('艾宾浩斯背单词', M + 8, footerY + 18);

    ctx.font = `500 22px ${FONT_SANS}`;
    ctx.fillStyle = theme.textSecondary;
    ctx.fillText('科学抗遗忘 · 跨端词卡', M + 8, footerY + 60);

    ctx.font = `500 20px ${FONT_SANS}`;
    ctx.fillStyle = theme.accent;
    const cleanUrl = data.siteUrl.replace(/^https?:\/\//, '');
    ctx.fillText(truncateText(ctx, cleanUrl, innerW - qrSize - 40), M + 8, footerY + 98);
    ctx.restore();
  } else {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 23px ${FONT_SANS}`;
    ctx.fillStyle = theme.textMuted;
    ctx.fillText('艾宾浩斯背单词 · Ebbinghaus Vocab', W / 2, footerY + 72);
    ctx.restore();
  }
}

/**
 * 离屏生成 1080×1440 PNG 海报（同时产出 Blob 与 Data URL 供预览、长按保存与跨端分享）
 */
export async function generateCheckinPoster(
  data: CheckinPosterData,
  options: CheckinPosterOptions
): Promise<RenderedPosterResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const canvas = document.createElement('canvas');
  renderCheckinPosterToCanvas(canvas, data, options);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error('海报 PNG 编码失败'));
      }
    }, 'image/png');
  });

  const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    blob,
    dataUrl,
    filename: `ebbinghaus-checkin-${data.dateKey}.png`,
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    renderMs: Math.max(1, Math.round(finishedAt - startedAt)),
  };
}

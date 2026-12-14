export type WordStatus = 'new' | 'learning' | 'mastered';

export type ReviewRating = 1 | 2 | 3 | 4; // 1: 忘记, 2: 模糊, 3: 记得, 4: 简单

export type AccentType = 'en-US' | 'en-GB';

export type ThemeMode = 'light' | 'dark' | 'system';

export type SyncProvider = 'none' | 'supabase' | 'gist';

export type IntervalPresetId = 'standard' | 'relaxed' | 'intensive' | 'custom';

export type TabKey = 'study' | 'vocab' | 'stats' | 'settings';

export interface WordItem {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  example: string;
  exampleCn: string;
  /** 0 = 未学习, 1..N = 当前艾宾浩斯阶段 */
  stage: number;
  /** 难度调节系数 (0.7 ~ 1.5), 默认 1.0 */
  ease: number;
  /** 记忆稳定性 (小时), 用于 R = e^(-t/S) 保持率计算 */
  stabilityHours: number;
  /** 下次计划复习时间戳 (ms), 0 表示新词 */
  nextReviewAt: number;
  /** 上次复习时间戳 (ms) */
  lastReviewedAt: number | null;
  reviewCount: number;
  lapseCount: number;
  /** 会话内短期巩固标记：忘记/模糊后若中途退出，下次打开优先出现 */
  inSessionRetry: boolean;
  status: WordStatus;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface ReviewLog {
  id: string;
  wordId: string;
  rating: ReviewRating;
  prevStage: number;
  nextStage: number;
  reviewedAt: number;
  /** YYYY-MM-DD 本地日期键 */
  dateKey: string;
}

export interface UserSettings {
  dailyNewLimit: number;
  dailyReviewLimit: number;
  accent: AccentType;
  autoSpeak: boolean;
  theme: ThemeMode;
  intervalPreset: IntervalPresetId;
  /** 跨天基准艾宾浩斯间隔序列 (单位: 小时) */
  intervalsHours: number[];
  syncProvider: SyncProvider;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseTable: string;
  supabaseProfileId: string;
  gistToken: string;
  gistId: string;
  lastSyncedAt: number | null;
}

export interface SyncPayload {
  version: number;
  exportedAt: number;
  words: WordItem[];
  reviewLogs: ReviewLog[];
  settings?: Partial<UserSettings>;
}

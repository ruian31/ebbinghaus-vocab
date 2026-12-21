export type WordStatus = 'new' | 'learning' | 'mastered';

export type ReviewRating = 1 | 2 | 3 | 4; // 1: 忘记, 2: 模糊, 3: 记得, 4: 简单

export type AccentType = 'en-US' | 'en-GB';

export type ThemeMode = 'light' | 'dark' | 'system';

export type SyncProvider = 'none' | 'supabase' | 'gist';

export type SupabaseAuthMode = 'account' | 'passphrase';

export type IntervalPresetId = 'standard' | 'relaxed' | 'intensive' | 'custom';

export type MobileRatingLayout = 'row4' | 'grid2x2' | 'tiered' | 'slider';

export type TabKey = 'study' | 'vocab' | 'stats' | 'settings';

export type SettingsSection = 'plan' | 'shortcuts' | 'sync';

export type ShortcutAction = 'reveal' | 'speak' | 'undo' | 'rate1' | 'rate2' | 'rate3' | 'rate4';

export interface ShortcutMap {
  reveal: string;
  speak: string;
  undo: string;
  rate1: string;
  rate2: string;
  rate3: string;
  rate4: string;
}

export interface DictBookMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  count: number;
  file: string;
  builtIn?: boolean;
  /** 词书内容版本签名（SHA-256 前 12 位），用于 App 端云端热更比对 */
  version?: string;
  /** 仅存在于远端（APK 内置基线中尚未包含的新词书） */
  remoteOnly?: boolean;
  /** 远端存在比 APK 内置更新的内容版本 */
  hasRemoteUpdate?: boolean;
}

export interface WordItem {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  example: string;
  exampleCn: string;
  /** 当前生效的助记（与 mnemonics[activeMnemonicIndex] 保持同步） */
  mnemonic?: string;
  /** 多条候选助记（多版本词根/联想记忆法 + 同根词 + 高频搭配 + 个人自定义） */
  mnemonics?: string[];
  /** 用户当前选中的助记下标 */
  activeMnemonicIndex?: number;
  /** 所属词书 ID 列表，同一单词跨词书自动共享记忆进度 */
  bookIds?: string[];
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
  /** 本轮短期巩固剩余还需连续点「记得」的次数（忘记=3，模糊=2，兼容旧数据缺省按 1 处理） */
  retryRemaining?: number;
  /** 本轮短期巩固总目标次数（忘记=3，模糊=2） */
  retryTarget?: number;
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
  /** 撤销评分后的墓碑标记，跨端同步时防止误评日志复活 */
  deleted?: boolean;
}

export interface UserSettings {
  dailyNewLimit: number;
  dailyReviewLimit: number;
  accent: AccentType;
  autoSpeak: boolean;
  theme: ThemeMode;
  /** 是否开启 WebGL2 液态玻璃动效（默认开启，关闭可切换为轻量模式提升低配设备流畅度） */
  liquidGlass: boolean;
  /** 手机端评分按钮布局：row4=经典四列, grid2x2=2×2大网格, tiered=主次分层, slider=单手滑动条 */
  mobileRatingLayout: MobileRatingLayout;
  /** 手机端评分栏是否吸底固定在底部导航栏上方 */
  mobileRatingSticky: boolean;
  /** App 原生触觉反馈开关（默认开启，仅移动端/原生环境生效） */
  hapticsEnabled: boolean;
  /** App 艾宾浩斯遗忘节点本地推送提醒开关 */
  reminderEnabled: boolean;
  /** 每日兜底复习提醒时间（HH:mm，例如 '20:30'） */
  reminderDailyTime: string;
  /** 免打扰开始时间（HH:mm，例如 '22:30'） */
  reminderQuietStart: string;
  /** 免打扰结束时间（HH:mm，例如 '08:00'） */
  reminderQuietEnd: string;
  intervalPreset: IntervalPresetId;
  /** 跨天基准艾宾浩斯间隔序列 (单位: 小时) */
  intervalsHours: number[];
  /** 当前学习的词书 ID，'all' 表示全部已选词书混合 */
  activeBookId: string;
  /** 已下载/加入本地 IndexedDB 的词书 ID 列表 */
  installedBookIds: string[];
  /** 词书选用/切换/卸载状态的最后修改时间戳 (ms)，用于跨端同步 LWW */
  bookStateUpdatedAt: number;
  /** 最近一次「重置全部学习进度」的时间戳 (ms)，用于跨端同步丢弃重置前的旧日志与进度 */
  progressResetAt: number;
  /** 桌面端自定义快捷键映射（使用 KeyboardEvent.code） */
  shortcuts: ShortcutMap;
  syncProvider: SyncProvider;
  supabaseAuthMode: SupabaseAuthMode;
  /** 开发者模式：关闭时隐藏后端切换、URL/Key 与建表 SQL，防止普通用户误改 */
  developerMode: boolean;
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
  installedBookIds?: string[];
  activeBookId?: string;
  bookStateUpdatedAt?: number;
  progressResetAt?: number;
  settings?: Partial<UserSettings>;
}

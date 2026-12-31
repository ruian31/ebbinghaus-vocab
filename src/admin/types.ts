import type { PlacementResult } from '../types/vocab';

export type AdminTabKey = 'overview' | 'users' | 'audit';

export type AdminAuthSource =
  | 'user_id_allowlist'
  | 'username_allowlist'
  | 'app_metadata_role';

export interface AdminActor {
  userId: string;
  username: string;
  email: string;
  source: AdminAuthSource;
}

export interface AdminOverviewKpis {
  totalUsers: number;
  newUsersToday: number;
  newUsers7d: number;
  newUsers30d: number;
  bannedUsers: number;
  syncedUsers: number;
  synced24h: number;
  dauToday: number;
  dauYesterday: number;
  wau: number;
  mau: number;
  reviewsToday: number;
  reviews7d: number;
  totalReviews: number;
  totalLearnedWords: number;
  totalMasteredWords: number;
  totalPayloadBytes: number;
  maxPayloadBytes: number;
  payloadWarningUsers: number;
  aiSyncUsers: number;
  placementUsers: number;
}

export interface AdminPassphraseStats {
  totalSpaces: number;
  active7d: number;
  active30d: number;
  totalPayloadBytes: number;
  maxPayloadBytes: number;
  warningSpaces: number;
  totalReviews: number;
}

export interface RegistrationTrendPoint {
  date: string;
  newUsers: number;
  cumulativeUsers: number;
}

export interface ActivityTrendPoint {
  date: string;
  dau: number;
  reviews: number;
  masters: number;
}

export interface TopBookStat {
  bookId: string;
  installedCount: number;
  activeCount: number;
}

export interface BucketCountItem {
  label: string;
  count: number;
}

export interface PayloadWarningUser {
  userId: string;
  email: string | null;
  username: string;
  payloadBytes: number;
  learnedWordCount: number;
  totalReviewCount: number;
  updatedAt: string | null;
}

export interface AdminOverviewResponse {
  days: number;
  generatedAt: string;
  kpis: AdminOverviewKpis;
  passphraseStats: AdminPassphraseStats;
  registrationTrend: RegistrationTrendPoint[];
  activityTrend: ActivityTrendPoint[];
  topBooks: TopBookStat[];
  vocabDistribution: BucketCountItem[];
  activeDaysDistribution: BucketCountItem[];
  payloadBuckets: BucketCountItem[];
  payloadWarnings: PayloadWarningUser[];
}

export interface AdminUserListItem {
  userId: string;
  email: string | null;
  username: string;
  createdAt: string;
  lastSignInAt: string | null;
  bannedUntil: string | null;
  isBanned: boolean;
  hasSynced: boolean;
  payloadBytes: number;
  learnedWordCount: number;
  masteredWordCount: number;
  customWordCount: number;
  totalReviewCount: number;
  activeDayCount: number;
  lastStudyDate: string | null;
  activeBookId: string | null;
  installedBookCount: number;
  estimatedVocab: number | null;
  placementLevel: string | null;
  hasEncryptedAiConfig: boolean;
  lastSyncedAt: string | null;
}

export interface AdminUserListResponse {
  total: number;
  page: number;
  pageSize: number;
  items: AdminUserListItem[];
}

export type AdminUserSortBy =
  | 'created_at'
  | 'last_sign_in_at'
  | 'last_synced_at'
  | 'learned_word_count'
  | 'total_review_count'
  | 'payload_bytes';

export interface AdminUserDetailUser extends AdminUserListItem {
  appRole: string | null;
  syncedWordCount: number;
  lastReviewedAt: string | null;
  installedBookIds: string[];
  placementTestedAt: string | null;
  exportedAt: string | null;
}

export interface UserDailyActivityPoint {
  date: string;
  reviews: number;
  masters: number;
}

export interface AdminAuditLogItem {
  id: number;
  createdAt: string;
  actorUserId: string;
  actorUsername: string;
  action: string;
  targetUserId: string | null;
  targetUsername: string | null;
  detail: Record<string, unknown>;
  ipAddress: string | null;
}

export interface AdminUserDetailResponse {
  user: AdminUserDetailUser;
  placementResult: PlacementResult | null;
  dailyActivity: UserDailyActivityPoint[];
  recentAuditLogs: AdminAuditLogItem[];
}

export interface AdminAuditLogsResponse {
  total: number;
  page: number;
  pageSize: number;
  items: AdminAuditLogItem[];
}

export interface AdminBackfillResponse {
  ok: boolean;
  result: {
    userSummariesBackfilled: number;
    passphraseSummariesBackfilled: number;
    executedAt: string;
  };
}

-- ============================================================================
-- Ebbinghaus Vocab — 后台管理系统 Supabase 数据库迁移脚本
-- ============================================================================
-- 功能：
--   1. 创建轻量用户同步摘要表（admin_user_sync_summary）与按日活跃表（admin_daily_user_activity）
--   2. 创建口令同步聚合摘要表（admin_passphrase_sync_summary，仅用于聚合统计，不暴露明细）
--   3. 创建管理员操作审计日志表（admin_audit_logs）
--   4. 在 ebbinghaus_user_sync / ebbinghaus_sync 上挂载容错触发器，用户同步时自动更新统计
--   5. 提供仅限 service_role 调用的高效看板/用户列表/详情 RPC 函数
--   6. 脚本末尾自动执行一次历史数据回填（幂等，可随时重复运行）
--
-- 安全说明：
--   - 所有表均开启 RLS 且回收 anon/authenticated 权限，仅 Cloudflare Worker 持有的 service_role 可访问
--   - 触发器使用 EXCEPTION 兜底，确保绝不影响客户端正常同步
-- ============================================================================

-- 1. 用户同步轻量摘要表（每注册用户最多 1 行）
create table if not exists public.admin_user_sync_summary (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload_bytes integer not null default 0,
  synced_word_count integer not null default 0,
  learned_word_count integer not null default 0,
  mastered_word_count integer not null default 0,
  custom_word_count integer not null default 0,
  total_review_count integer not null default 0,
  active_day_count integer not null default 0,
  last_study_date date,
  last_reviewed_at timestamptz,
  installed_book_ids text[] not null default '{}',
  active_book_id text,
  estimated_vocab integer,
  placement_level text,
  placement_tested_at timestamptz,
  has_encrypted_ai_config boolean not null default false,
  exported_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_user_sync_summary_updated_at
  on public.admin_user_sync_summary (updated_at desc);
create index if not exists idx_admin_user_sync_summary_payload_bytes
  on public.admin_user_sync_summary (payload_bytes desc);
create index if not exists idx_admin_user_sync_summary_total_reviews
  on public.admin_user_sync_summary (total_review_count desc);
create index if not exists idx_admin_user_sync_summary_learned_words
  on public.admin_user_sync_summary (learned_word_count desc);
create index if not exists idx_admin_user_sync_summary_last_study_date
  on public.admin_user_sync_summary (last_study_date desc);

alter table public.admin_user_sync_summary enable row level security;
revoke all on table public.admin_user_sync_summary from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_user_sync_summary to service_role;

-- 2. 按日学习活跃明细表（用于毫秒级计算 DAU / WAU / MAU 及趋势曲线）
create table if not exists public.admin_daily_user_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  study_date date not null,
  review_count integer not null default 0,
  master_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, study_date)
);

create index if not exists idx_admin_daily_user_activity_date_user
  on public.admin_daily_user_activity (study_date desc, user_id);

alter table public.admin_daily_user_activity enable row level security;
revoke all on table public.admin_daily_user_activity from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_daily_user_activity to service_role;

-- 3. 口令同步空间轻量聚合表（仅用于全站聚合指标，API 不对外暴露单条哈希或内容）
create table if not exists public.admin_passphrase_sync_summary (
  sync_id text primary key references public.ebbinghaus_sync(id) on delete cascade,
  payload_bytes integer not null default 0,
  learned_word_count integer not null default 0,
  mastered_word_count integer not null default 0,
  total_review_count integer not null default 0,
  last_study_date date,
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_passphrase_sync_summary_updated_at
  on public.admin_passphrase_sync_summary (updated_at desc);
create index if not exists idx_admin_passphrase_sync_summary_payload_bytes
  on public.admin_passphrase_sync_summary (payload_bytes desc);

alter table public.admin_passphrase_sync_summary enable row level security;
revoke all on table public.admin_passphrase_sync_summary from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_passphrase_sync_summary to service_role;

-- 4. 管理员敏感操作审计日志表
create table if not exists public.admin_audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_user_id uuid not null,
  actor_username text not null,
  action text not null,
  target_user_id uuid,
  target_username text,
  detail jsonb not null default '{}'::jsonb,
  ip_address text
);

create index if not exists idx_admin_audit_logs_created_at
  on public.admin_audit_logs (created_at desc);
create index if not exists idx_admin_audit_logs_action_created_at
  on public.admin_audit_logs (action, created_at desc);
create index if not exists idx_admin_audit_logs_target_user
  on public.admin_audit_logs (target_user_id, created_at desc);

alter table public.admin_audit_logs enable row level security;
revoke all on table public.admin_audit_logs from public, anon, authenticated;
grant select, insert on table public.admin_audit_logs to service_role;
grant usage, select on sequence public.admin_audit_logs_id_seq to service_role;

-- ============================================================================
-- 5. 摘要抽取与触发器同步函数
-- ============================================================================

create or replace function public.admin_refresh_user_sync_summary(
  p_user_id uuid,
  p_payload jsonb,
  p_updated_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_payload_bytes integer := coalesce(pg_catalog.pg_column_size(p_payload), 0);
  v_synced_words integer := 0;
  v_learned_words integer := 0;
  v_mastered_words integer := 0;
  v_custom_words integer := 0;
  v_total_reviews integer := 0;
  v_active_days integer := 0;
  v_last_study_date date := null;
  v_last_reviewed_ms bigint := null;
  v_last_reviewed_at timestamptz := null;
  v_installed_books text[] := '{}';
  v_active_book_id text := null;
  v_estimated_vocab integer := null;
  v_placement_level text := null;
  v_placement_tested_at timestamptz := null;
  v_has_encrypted_ai boolean := false;
  v_exported_at timestamptz := null;
  v_now timestamptz := coalesce(p_updated_at, now());
begin
  -- 解析单词指标
  if jsonb_typeof(v_payload->'words') = 'array' then
    select
      count(*) filter (where coalesce((elem->>'deleted')::boolean, false) = false),
      count(*) filter (
        where coalesce((elem->>'deleted')::boolean, false) = false
          and (
            coalesce(elem->>'status', 'new') in ('learning', 'mastered')
            or (
              (elem->>'reviewCount') ~ '^[0-9]+$'
              and (elem->>'reviewCount')::integer > 0
            )
          )
      ),
      count(*) filter (
        where coalesce((elem->>'deleted')::boolean, false) = false
          and coalesce(elem->>'status', '') = 'mastered'
      ),
      count(*) filter (
        where coalesce((elem->>'deleted')::boolean, false) = false
          and left(coalesce(elem->>'id', ''), 5) <> 'dict-'
      )
    into
      v_synced_words,
      v_learned_words,
      v_mastered_words,
      v_custom_words
    from jsonb_array_elements(v_payload->'words') as elem;
  end if;

  -- 解析已安装词书列表
  if jsonb_typeof(v_payload->'installedBookIds') = 'array' then
    select coalesce(array_agg(distinct trim(val)), '{}')
    into v_installed_books
    from jsonb_array_elements_text(v_payload->'installedBookIds') as val
    where trim(coalesce(val, '')) <> '';
  end if;

  v_active_book_id := nullif(trim(coalesce(v_payload->>'activeBookId', '')), '');

  -- 解析水平测验结果
  if jsonb_typeof(v_payload->'placementResult') = 'object' then
    if (v_payload->'placementResult'->>'estimatedVocab') ~ '^[0-9]+$' then
      v_estimated_vocab := (v_payload->'placementResult'->>'estimatedVocab')::integer;
    end if;
    v_placement_level := nullif(trim(coalesce(v_payload->'placementResult'->>'levelLabel', '')), '');
    if (v_payload->'placementResult'->>'testedAt') ~ '^[0-9]{10,15}$' then
      v_placement_tested_at := to_timestamp(((v_payload->'placementResult'->>'testedAt')::double precision) / 1000.0);
    end if;
  end if;

  -- 是否启用加密 AI 配置同步
  v_has_encrypted_ai := (
    jsonb_typeof(v_payload->'encryptedAiConfig') = 'object'
    and coalesce(v_payload->'encryptedAiConfig'->>'ciphertext', '') <> ''
  );

  if (v_payload->>'exportedAt') ~ '^[0-9]{10,15}$' then
    v_exported_at := to_timestamp(((v_payload->>'exportedAt')::double precision) / 1000.0);
  end if;

  -- 刷新按日活跃明细表（先删后插该用户数据，保持与最新快照完全一致）
  delete from public.admin_daily_user_activity
  where user_id = p_user_id;

  if jsonb_typeof(v_payload->'reviewLogs') = 'array' then
    insert into public.admin_daily_user_activity (user_id, study_date, review_count, master_count, updated_at)
    select
      p_user_id,
      (elem->>'dateKey')::date as study_date,
      count(*)::integer as review_count,
      count(*) filter (where coalesce(elem->>'action', 'rate') = 'master')::integer as master_count,
      v_now
    from jsonb_array_elements(v_payload->'reviewLogs') as elem
    where coalesce((elem->>'deleted')::boolean, false) = false
      and (elem->>'dateKey') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    group by (elem->>'dateKey')::date;

    select
      count(*) filter (where coalesce((elem->>'deleted')::boolean, false) = false),
      max(
        case
          when coalesce((elem->>'deleted')::boolean, false) = false
            and (elem->>'reviewedAt') ~ '^[0-9]{10,15}$'
          then (elem->>'reviewedAt')::bigint
          else null
        end
      )
    into v_total_reviews, v_last_reviewed_ms
    from jsonb_array_elements(v_payload->'reviewLogs') as elem;

    if v_last_reviewed_ms is not null then
      v_last_reviewed_at := to_timestamp((v_last_reviewed_ms::double precision) / 1000.0);
    end if;
  end if;

  select
    count(*)::integer,
    max(study_date)
  into v_active_days, v_last_study_date
  from public.admin_daily_user_activity
  where user_id = p_user_id;

  insert into public.admin_user_sync_summary (
    user_id,
    payload_bytes,
    synced_word_count,
    learned_word_count,
    mastered_word_count,
    custom_word_count,
    total_review_count,
    active_day_count,
    last_study_date,
    last_reviewed_at,
    installed_book_ids,
    active_book_id,
    estimated_vocab,
    placement_level,
    placement_tested_at,
    has_encrypted_ai_config,
    exported_at,
    updated_at
  )
  values (
    p_user_id,
    v_payload_bytes,
    coalesce(v_synced_words, 0),
    coalesce(v_learned_words, 0),
    coalesce(v_mastered_words, 0),
    coalesce(v_custom_words, 0),
    coalesce(v_total_reviews, 0),
    coalesce(v_active_days, 0),
    v_last_study_date,
    v_last_reviewed_at,
    coalesce(v_installed_books, '{}'),
    v_active_book_id,
    v_estimated_vocab,
    v_placement_level,
    v_placement_tested_at,
    v_has_encrypted_ai,
    v_exported_at,
    v_now
  )
  on conflict (user_id) do update set
    payload_bytes = excluded.payload_bytes,
    synced_word_count = excluded.synced_word_count,
    learned_word_count = excluded.learned_word_count,
    mastered_word_count = excluded.mastered_word_count,
    custom_word_count = excluded.custom_word_count,
    total_review_count = excluded.total_review_count,
    active_day_count = excluded.active_day_count,
    last_study_date = excluded.last_study_date,
    last_reviewed_at = excluded.last_reviewed_at,
    installed_book_ids = excluded.installed_book_ids,
    active_book_id = excluded.active_book_id,
    estimated_vocab = excluded.estimated_vocab,
    placement_level = excluded.placement_level,
    placement_tested_at = excluded.placement_tested_at,
    has_encrypted_ai_config = excluded.has_encrypted_ai_config,
    exported_at = excluded.exported_at,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.admin_refresh_user_sync_summary(uuid, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.admin_refresh_user_sync_summary(uuid, jsonb, timestamptz)
  to service_role;

create or replace function public.trg_ebbinghaus_user_sync_admin_summary()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.admin_user_sync_summary where user_id = old.user_id;
    delete from public.admin_daily_user_activity where user_id = old.user_id;
    return old;
  end if;

  begin
    perform public.admin_refresh_user_sync_summary(new.user_id, new.payload, new.updated_at);
  exception when others then
    raise warning 'admin_refresh_user_sync_summary failed for user %: %', new.user_id, sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.trg_ebbinghaus_user_sync_admin_summary()
  from public, anon, authenticated;

drop trigger if exists trg_ebbinghaus_user_sync_admin_summary on public.ebbinghaus_user_sync;
create trigger trg_ebbinghaus_user_sync_admin_summary
  after insert or update or delete on public.ebbinghaus_user_sync
  for each row execute function public.trg_ebbinghaus_user_sync_admin_summary();

-- 口令同步摘要刷新函数与触发器
create or replace function public.admin_refresh_passphrase_summary(
  p_sync_id text,
  p_payload jsonb,
  p_updated_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_payload_bytes integer := coalesce(pg_catalog.pg_column_size(p_payload), 0);
  v_learned_words integer := 0;
  v_mastered_words integer := 0;
  v_total_reviews integer := 0;
  v_last_study_date date := null;
  v_now timestamptz := coalesce(p_updated_at, now());
begin
  if jsonb_typeof(v_payload->'words') = 'array' then
    select
      count(*) filter (
        where coalesce((elem->>'deleted')::boolean, false) = false
          and (
            coalesce(elem->>'status', 'new') in ('learning', 'mastered')
            or (
              (elem->>'reviewCount') ~ '^[0-9]+$'
              and (elem->>'reviewCount')::integer > 0
            )
          )
      ),
      count(*) filter (
        where coalesce((elem->>'deleted')::boolean, false) = false
          and coalesce(elem->>'status', '') = 'mastered'
      )
    into v_learned_words, v_mastered_words
    from jsonb_array_elements(v_payload->'words') as elem;
  end if;

  if jsonb_typeof(v_payload->'reviewLogs') = 'array' then
    select
      count(*) filter (where coalesce((elem->>'deleted')::boolean, false) = false),
      max(
        case
          when coalesce((elem->>'deleted')::boolean, false) = false
            and (elem->>'dateKey') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then (elem->>'dateKey')::date
          else null
        end
      )
    into v_total_reviews, v_last_study_date
    from jsonb_array_elements(v_payload->'reviewLogs') as elem;
  end if;

  insert into public.admin_passphrase_sync_summary (
    sync_id,
    payload_bytes,
    learned_word_count,
    mastered_word_count,
    total_review_count,
    last_study_date,
    updated_at
  )
  values (
    p_sync_id,
    v_payload_bytes,
    coalesce(v_learned_words, 0),
    coalesce(v_mastered_words, 0),
    coalesce(v_total_reviews, 0),
    v_last_study_date,
    v_now
  )
  on conflict (sync_id) do update set
    payload_bytes = excluded.payload_bytes,
    learned_word_count = excluded.learned_word_count,
    mastered_word_count = excluded.mastered_word_count,
    total_review_count = excluded.total_review_count,
    last_study_date = excluded.last_study_date,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.admin_refresh_passphrase_summary(text, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.admin_refresh_passphrase_summary(text, jsonb, timestamptz)
  to service_role;

create or replace function public.trg_ebbinghaus_sync_admin_summary()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.admin_passphrase_sync_summary where sync_id = old.id;
    return old;
  end if;

  begin
    perform public.admin_refresh_passphrase_summary(new.id, new.payload, new.updated_at);
  exception when others then
    raise warning 'admin_refresh_passphrase_summary failed for sync_id: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.trg_ebbinghaus_sync_admin_summary()
  from public, anon, authenticated;

drop trigger if exists trg_ebbinghaus_sync_admin_summary on public.ebbinghaus_sync;
create trigger trg_ebbinghaus_sync_admin_summary
  after insert or update or delete on public.ebbinghaus_sync
  for each row execute function public.trg_ebbinghaus_sync_admin_summary();

-- 一键历史数据回填函数（幂等）
create or replace function public.admin_backfill_sync_summaries()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_user record;
  r_pass record;
  v_user_count integer := 0;
  v_pass_count integer := 0;
begin
  for r_user in
    select user_id, payload, updated_at from public.ebbinghaus_user_sync
  loop
    begin
      perform public.admin_refresh_user_sync_summary(r_user.user_id, r_user.payload, r_user.updated_at);
      v_user_count := v_user_count + 1;
    exception when others then
      raise warning 'admin_backfill_sync_summaries skipped user %: %', r_user.user_id, sqlerrm;
    end;
  end loop;

  for r_pass in
    select id, payload, updated_at from public.ebbinghaus_sync
  loop
    begin
      perform public.admin_refresh_passphrase_summary(r_pass.id, r_pass.payload, r_pass.updated_at);
      v_pass_count := v_pass_count + 1;
    exception when others then
      raise warning 'admin_backfill_sync_summaries skipped passphrase row: %', sqlerrm;
    end;
  end loop;

  return jsonb_build_object(
    'userSummariesBackfilled', v_user_count,
    'passphraseSummariesBackfilled', v_pass_count,
    'executedAt', now()
  );
end;
$$;

revoke all on function public.admin_backfill_sync_summaries()
  from public, anon, authenticated;
grant execute on function public.admin_backfill_sync_summaries()
  to service_role;

-- ============================================================================
-- 6. 后台看板与用户管理高效 RPC（全部仅允许 service_role 执行）
-- ============================================================================

-- 6.1 总览看板聚合 RPC
create or replace function public.admin_get_overview(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 30), 90));
  v_today date := (now() at time zone 'Asia/Shanghai')::date;
  v_start_date date := ((now() at time zone 'Asia/Shanghai')::date) - (greatest(7, least(coalesce(p_days, 30), 90)) - 1);
  v_warn_bytes integer := 3670016; -- 3.5 MB (70% of 5MB limit)
  v_kpis jsonb;
  v_reg_trend jsonb;
  v_activity_trend jsonb;
  v_top_books jsonb;
  v_vocab_dist jsonb;
  v_active_days_dist jsonb;
  v_payload_buckets jsonb;
  v_payload_warnings jsonb;
  v_passphrase_stats jsonb;
begin
  -- KPI 汇总
  with user_agg as (
    select
      count(*)::integer as total_users,
      count(*) filter (where (created_at at time zone 'Asia/Shanghai')::date = v_today)::integer as new_today,
      count(*) filter (where (created_at at time zone 'Asia/Shanghai')::date >= v_today - 6)::integer as new_7d,
      count(*) filter (where (created_at at time zone 'Asia/Shanghai')::date >= v_today - 29)::integer as new_30d,
      count(*) filter (where banned_until is not null and banned_until > now())::integer as banned_users
    from auth.users
  ),
  sync_agg as (
    select
      count(*)::integer as synced_users,
      coalesce(sum(learned_word_count), 0)::bigint as total_learned_words,
      coalesce(sum(mastered_word_count), 0)::bigint as total_mastered_words,
      coalesce(sum(total_review_count), 0)::bigint as total_reviews,
      coalesce(sum(payload_bytes), 0)::bigint as total_payload_bytes,
      coalesce(max(payload_bytes), 0)::integer as max_payload_bytes,
      count(*) filter (where updated_at >= now() - interval '24 hours')::integer as synced_24h,
      count(*) filter (where payload_bytes >= v_warn_bytes)::integer as payload_warning_users,
      count(*) filter (where has_encrypted_ai_config)::integer as ai_sync_users,
      count(*) filter (where estimated_vocab is not null)::integer as placement_users
    from public.admin_user_sync_summary
  ),
  act_agg as (
    select
      count(distinct user_id) filter (where study_date = v_today)::integer as dau_today,
      count(distinct user_id) filter (where study_date = v_today - 1)::integer as dau_yesterday,
      count(distinct user_id) filter (where study_date >= v_today - 6)::integer as wau,
      count(distinct user_id) filter (where study_date >= v_today - 29)::integer as mau,
      coalesce(sum(review_count) filter (where study_date = v_today), 0)::bigint as reviews_today,
      coalesce(sum(review_count) filter (where study_date >= v_today - 6), 0)::bigint as reviews_7d
    from public.admin_daily_user_activity
    where study_date >= v_today - 29
  ),
  pass_agg as (
    select
      count(*)::integer as total_spaces,
      count(*) filter (where updated_at >= now() - interval '7 days')::integer as active_7d,
      count(*) filter (where updated_at >= now() - interval '30 days')::integer as active_30d,
      coalesce(sum(payload_bytes), 0)::bigint as total_payload_bytes,
      coalesce(max(payload_bytes), 0)::integer as max_payload_bytes,
      count(*) filter (where payload_bytes >= v_warn_bytes)::integer as warning_spaces,
      coalesce(sum(total_review_count), 0)::bigint as total_reviews
    from public.admin_passphrase_sync_summary
  )
  select
    jsonb_build_object(
      'totalUsers', u.total_users,
      'newUsersToday', u.new_today,
      'newUsers7d', u.new_7d,
      'newUsers30d', u.new_30d,
      'bannedUsers', u.banned_users,
      'syncedUsers', s.synced_users,
      'synced24h', s.synced_24h,
      'dauToday', a.dau_today,
      'dauYesterday', a.dau_yesterday,
      'wau', a.wau,
      'mau', a.mau,
      'reviewsToday', a.reviews_today,
      'reviews7d', a.reviews_7d,
      'totalReviews', s.total_reviews,
      'totalLearnedWords', s.total_learned_words,
      'totalMasteredWords', s.total_mastered_words,
      'totalPayloadBytes', s.total_payload_bytes,
      'maxPayloadBytes', s.max_payload_bytes,
      'payloadWarningUsers', s.payload_warning_users,
      'aiSyncUsers', s.ai_sync_users,
      'placementUsers', s.placement_users
    ),
    jsonb_build_object(
      'totalSpaces', p.total_spaces,
      'active7d', p.active_7d,
      'active30d', p.active_30d,
      'totalPayloadBytes', p.total_payload_bytes,
      'maxPayloadBytes', p.max_payload_bytes,
      'warningSpaces', p.warning_spaces,
      'totalReviews', p.total_reviews
    )
  into v_kpis, v_passphrase_stats
  from user_agg u, sync_agg s, act_agg a, pass_agg p;

  -- 每日注册趋势（含累计总数）
  with days as (
    select generate_series(v_start_date, v_today, interval '1 day')::date as day
  ),
  base_before as (
    select count(*)::integer as cnt
    from auth.users
    where (created_at at time zone 'Asia/Shanghai')::date < v_start_date
  ),
  daily_new as (
    select
      (created_at at time zone 'Asia/Shanghai')::date as day,
      count(*)::integer as new_users
    from auth.users
    where (created_at at time zone 'Asia/Shanghai')::date >= v_start_date
    group by 1
  ),
  joined as (
    select
      d.day,
      coalesce(n.new_users, 0) as new_users,
      (select cnt from base_before) + sum(coalesce(n.new_users, 0)) over (order by d.day) as cumulative_users
    from days d
    left join daily_new n on n.day = d.day
    order by d.day
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(day, 'YYYY-MM-DD'),
        'newUsers', new_users,
        'cumulativeUsers', cumulative_users
      )
      order by day
    ),
    '[]'::jsonb
  )
  into v_reg_trend
  from joined;

  -- 每日活跃用户 & 复习总量趋势
  with days as (
    select generate_series(v_start_date, v_today, interval '1 day')::date as day
  ),
  daily_act as (
    select
      study_date as day,
      count(distinct user_id)::integer as dau,
      coalesce(sum(review_count), 0)::bigint as reviews,
      coalesce(sum(master_count), 0)::bigint as masters
    from public.admin_daily_user_activity
    where study_date >= v_start_date and study_date <= v_today
    group by 1
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'dau', coalesce(a.dau, 0),
        'reviews', coalesce(a.reviews, 0),
        'masters', coalesce(a.masters, 0)
      )
      order by d.day
    ),
    '[]'::jsonb
  )
  into v_activity_trend
  from days d
  left join daily_act a on a.day = d.day;

  -- 热门词书 Top 15（已安装人数 + 当前在学人数）
  with installed_counts as (
    select
      book_id,
      count(distinct user_id)::integer as installed_count
    from public.admin_user_sync_summary,
      unnest(installed_book_ids) as book_id
    where book_id is not null and book_id <> '' and book_id <> 'all' and book_id <> 'none'
    group by book_id
  ),
  active_counts as (
    select
      trim(book_id) as book_id,
      count(distinct user_id)::integer as active_count
    from public.admin_user_sync_summary,
      unnest(string_to_array(coalesce(active_book_id, ''), ',')) as book_id
    where trim(book_id) <> '' and trim(book_id) <> 'all' and trim(book_id) <> 'none'
    group by 1
  ),
  combined as (
    select
      coalesce(i.book_id, a.book_id) as book_id,
      coalesce(i.installed_count, 0) as installed_count,
      coalesce(a.active_count, 0) as active_count
    from installed_counts i
    full outer join active_counts a on a.book_id = i.book_id
    order by coalesce(a.active_count, 0) desc, coalesce(i.installed_count, 0) desc
    limit 15
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'bookId', book_id,
        'installedCount', installed_count,
        'activeCount', active_count
      )
      order by active_count desc, installed_count desc
    ),
    '[]'::jsonb
  )
  into v_top_books
  from combined;

  -- 词汇量水平测验分布
  with buckets(sort_order, label, min_val, max_val) as (
    values
      (1, '< 1,500', 0, 1499),
      (2, '1,500 - 3,000', 1500, 2999),
      (3, '3,000 - 5,000', 3000, 4999),
      (4, '5,000 - 8,000', 5000, 7999),
      (5, '8,000+', 8000, 9999999)
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'label', b.label,
        'count', coalesce(c.cnt, 0)
      )
      order by b.sort_order
    ),
    '[]'::jsonb
  )
  into v_vocab_dist
  from buckets b
  left join lateral (
    select count(*)::integer as cnt
    from public.admin_user_sync_summary s
    where s.estimated_vocab is not null
      and s.estimated_vocab >= b.min_val
      and s.estimated_vocab <= b.max_val
  ) c on true;

  -- 活跃学习天数分布
  with buckets(sort_order, label, min_val, max_val) as (
    values
      (1, '尚未打卡', 0, 0),
      (2, '1 - 3 天', 1, 3),
      (3, '4 - 14 天', 4, 14),
      (4, '15 - 30 天', 15, 30),
      (5, '31 天+', 31, 999999)
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'label', b.label,
        'count', coalesce(c.cnt, 0)
      )
      order by b.sort_order
    ),
    '[]'::jsonb
  )
  into v_active_days_dist
  from buckets b
  left join lateral (
    select count(*)::integer as cnt
    from public.admin_user_sync_summary s
    where s.active_day_count >= b.min_val
      and s.active_day_count <= b.max_val
  ) c on true;

  -- Payload 体积分布桶（对照 5MB 上限）
  with buckets(sort_order, label, min_bytes, max_bytes) as (
    values
      (1, '< 100 KB', 0, 102399),
      (2, '100 - 500 KB', 102400, 511999),
      (3, '500 KB - 1 MB', 512000, 1048575),
      (4, '1 - 3.5 MB', 1048576, 3670015),
      (5, '>= 3.5 MB 预警', 3670016, 2147483647)
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'label', b.label,
        'count', coalesce(c.cnt, 0)
      )
      order by b.sort_order
    ),
    '[]'::jsonb
  )
  into v_payload_buckets
  from buckets b
  left join lateral (
    select count(*)::integer as cnt
    from public.admin_user_sync_summary s
    where s.payload_bytes >= b.min_bytes
      and s.payload_bytes <= b.max_bytes
  ) c on true;

  -- Payload 体积 Top 10 预警/占用榜
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'userId', t.user_id,
        'email', t.email,
        'payloadBytes', t.payload_bytes,
        'learnedWordCount', t.learned_word_count,
        'totalReviewCount', t.total_review_count,
        'updatedAt', t.updated_at
      )
      order by t.payload_bytes desc
    ),
    '[]'::jsonb
  )
  into v_payload_warnings
  from (
    select
      s.user_id,
      u.email,
      s.payload_bytes,
      s.learned_word_count,
      s.total_review_count,
      s.updated_at
    from public.admin_user_sync_summary s
    join auth.users u on u.id = s.user_id
    where s.payload_bytes > 0
    order by s.payload_bytes desc
    limit 10
  ) t;

  return jsonb_build_object(
    'days', v_days,
    'generatedAt', now(),
    'kpis', v_kpis,
    'passphraseStats', v_passphrase_stats,
    'registrationTrend', v_reg_trend,
    'activityTrend', v_activity_trend,
    'topBooks', v_top_books,
    'vocabDistribution', v_vocab_dist,
    'activeDaysDistribution', v_active_days_dist,
    'payloadBuckets', v_payload_buckets,
    'payloadWarnings', v_payload_warnings
  );
end;
$$;

revoke all on function public.admin_get_overview(integer)
  from public, anon, authenticated;
grant execute on function public.admin_get_overview(integer)
  to service_role;

-- 6.2 用户分页搜索与排序列表 RPC
create or replace function public.admin_list_users(
  p_search text default '',
  p_status text default 'all',
  p_sync_filter text default 'all',
  p_sort_by text default 'created_at',
  p_sort_dir text default 'desc',
  p_page integer default 1,
  p_page_size integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_search text := lower(trim(coalesce(p_search, '')));
  v_status text := lower(trim(coalesce(p_status, 'all')));
  v_sync text := lower(trim(coalesce(p_sync_filter, 'all')));
  v_sort_by text := lower(trim(coalesce(p_sort_by, 'created_at')));
  v_sort_dir text := case when lower(trim(coalesce(p_sort_dir, 'desc'))) = 'asc' then 'asc' else 'desc' end;
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_page_size integer := greatest(1, least(coalesce(p_page_size, 20), 100));
  v_offset integer := (greatest(1, coalesce(p_page, 1)) - 1) * greatest(1, least(coalesce(p_page_size, 20), 100));
  v_warn_bytes integer := 3670016;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  with filtered as (
    select
      u.id as user_id,
      u.email,
      u.created_at,
      u.last_sign_in_at,
      u.banned_until,
      (u.banned_until is not null and u.banned_until > now()) as is_banned,
      (s.user_id is not null) as has_synced,
      coalesce(s.payload_bytes, 0) as payload_bytes,
      coalesce(s.learned_word_count, 0) as learned_word_count,
      coalesce(s.mastered_word_count, 0) as mastered_word_count,
      coalesce(s.custom_word_count, 0) as custom_word_count,
      coalesce(s.total_review_count, 0) as total_review_count,
      coalesce(s.active_day_count, 0) as active_day_count,
      s.last_study_date,
      s.active_book_id,
      coalesce(array_length(s.installed_book_ids, 1), 0) as installed_book_count,
      s.estimated_vocab,
      s.placement_level,
      coalesce(s.has_encrypted_ai_config, false) as has_encrypted_ai_config,
      s.updated_at as last_synced_at
    from auth.users u
    left join public.admin_user_sync_summary s on s.user_id = u.id
    where (
        v_search = ''
        or lower(coalesce(u.email, '')) like '%' || v_search || '%'
        or u.id::text like '%' || v_search || '%'
      )
      and (
        v_status = 'all'
        or (v_status = 'banned' and u.banned_until is not null and u.banned_until > now())
        or (v_status = 'active' and (u.banned_until is null or u.banned_until <= now()))
      )
      and (
        v_sync = 'all'
        or (v_sync = 'synced' and s.user_id is not null)
        or (v_sync = 'unsynced' and s.user_id is null)
        or (v_sync = 'warning' and coalesce(s.payload_bytes, 0) >= v_warn_bytes)
      )
  ),
  counted as (
    select count(*)::integer as total from filtered
  ),
  ordered as (
    select
      f.*,
      row_number() over (
        order by
          case when v_sort_by = 'created_at' and v_sort_dir = 'asc' then f.created_at end asc nulls last,
          case when v_sort_by = 'created_at' and v_sort_dir = 'desc' then f.created_at end desc nulls last,
          case when v_sort_by = 'last_sign_in_at' and v_sort_dir = 'asc' then f.last_sign_in_at end asc nulls last,
          case when v_sort_by = 'last_sign_in_at' and v_sort_dir = 'desc' then f.last_sign_in_at end desc nulls last,
          case when v_sort_by = 'last_synced_at' and v_sort_dir = 'asc' then f.last_synced_at end asc nulls last,
          case when v_sort_by = 'last_synced_at' and v_sort_dir = 'desc' then f.last_synced_at end desc nulls last,
          case when v_sort_by = 'learned_word_count' and v_sort_dir = 'asc' then f.learned_word_count end asc,
          case when v_sort_by = 'learned_word_count' and v_sort_dir = 'desc' then f.learned_word_count end desc,
          case when v_sort_by = 'total_review_count' and v_sort_dir = 'asc' then f.total_review_count end asc,
          case when v_sort_by = 'total_review_count' and v_sort_dir = 'desc' then f.total_review_count end desc,
          case when v_sort_by = 'payload_bytes' and v_sort_dir = 'asc' then f.payload_bytes end asc,
          case when v_sort_by = 'payload_bytes' and v_sort_dir = 'desc' then f.payload_bytes end desc,
          f.created_at desc
      ) as rn
    from filtered f
  ),
  paged as (
    select *
    from ordered
    where rn > v_offset and rn <= v_offset + v_page_size
  )
  select
    (select total from counted),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'userId', user_id,
            'email', email,
            'createdAt', created_at,
            'lastSignInAt', last_sign_in_at,
            'bannedUntil', banned_until,
            'isBanned', is_banned,
            'hasSynced', has_synced,
            'payloadBytes', payload_bytes,
            'learnedWordCount', learned_word_count,
            'masteredWordCount', mastered_word_count,
            'customWordCount', custom_word_count,
            'totalReviewCount', total_review_count,
            'activeDayCount', active_day_count,
            'lastStudyDate', last_study_date,
            'activeBookId', active_book_id,
            'installedBookCount', installed_book_count,
            'estimatedVocab', estimated_vocab,
            'placementLevel', placement_level,
            'hasEncryptedAiConfig', has_encrypted_ai_config,
            'lastSyncedAt', last_synced_at
          )
          order by rn
        )
        from paged
      ),
      '[]'::jsonb
    )
  into v_total, v_items;

  return jsonb_build_object(
    'total', v_total,
    'page', v_page,
    'pageSize', v_page_size,
    'items', v_items
  );
end;
$$;

revoke all on function public.admin_list_users(text, text, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.admin_list_users(text, text, text, text, text, integer, integer)
  to service_role;

-- 6.3 单用户详情 RPC（隐私友好：仅返回汇总指标、词书、测评与近期复习曲线，不平铺私密词条）
create or replace function public.admin_get_user_detail(
  p_user_id uuid,
  p_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 30), 90));
  v_today date := (now() at time zone 'Asia/Shanghai')::date;
  v_start_date date := ((now() at time zone 'Asia/Shanghai')::date) - (greatest(7, least(coalesce(p_days, 30), 90)) - 1);
  v_user jsonb;
  v_activity jsonb;
  v_placement jsonb;
  v_audits jsonb;
begin
  select jsonb_build_object(
    'userId', u.id,
    'email', u.email,
    'createdAt', u.created_at,
    'lastSignInAt', u.last_sign_in_at,
    'bannedUntil', u.banned_until,
    'isBanned', (u.banned_until is not null and u.banned_until > now()),
    'appRole', u.raw_app_meta_data->>'role',
    'hasSynced', (s.user_id is not null),
    'payloadBytes', coalesce(s.payload_bytes, 0),
    'syncedWordCount', coalesce(s.synced_word_count, 0),
    'learnedWordCount', coalesce(s.learned_word_count, 0),
    'masteredWordCount', coalesce(s.mastered_word_count, 0),
    'customWordCount', coalesce(s.custom_word_count, 0),
    'totalReviewCount', coalesce(s.total_review_count, 0),
    'activeDayCount', coalesce(s.active_day_count, 0),
    'lastStudyDate', s.last_study_date,
    'lastReviewedAt', s.last_reviewed_at,
    'installedBookIds', coalesce(s.installed_book_ids, '{}'),
    'activeBookId', s.active_book_id,
    'estimatedVocab', s.estimated_vocab,
    'placementLevel', s.placement_level,
    'placementTestedAt', s.placement_tested_at,
    'hasEncryptedAiConfig', coalesce(s.has_encrypted_ai_config, false),
    'exportedAt', s.exported_at,
    'lastSyncedAt', s.updated_at
  )
  into v_user
  from auth.users u
  left join public.admin_user_sync_summary s on s.user_id = u.id
  where u.id = p_user_id;

  if v_user is null then
    return null;
  end if;

  select payload->'placementResult'
  into v_placement
  from public.ebbinghaus_user_sync
  where user_id = p_user_id;

  with days as (
    select generate_series(v_start_date, v_today, interval '1 day')::date as day
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'reviews', coalesce(a.review_count, 0),
        'masters', coalesce(a.master_count, 0)
      )
      order by d.day
    ),
    '[]'::jsonb
  )
  into v_activity
  from days d
  left join public.admin_daily_user_activity a
    on a.user_id = p_user_id and a.study_date = d.day;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'createdAt', l.created_at,
        'actorUserId', l.actor_user_id,
        'actorUsername', l.actor_username,
        'action', l.action,
        'targetUserId', l.target_user_id,
        'targetUsername', l.target_username,
        'detail', l.detail,
        'ipAddress', l.ip_address
      )
      order by l.created_at desc
    ),
    '[]'::jsonb
  )
  into v_audits
  from (
    select *
    from public.admin_audit_logs
    where target_user_id = p_user_id
    order by created_at desc
    limit 20
  ) l;

  return jsonb_build_object(
    'user', v_user,
    'placementResult', v_placement,
    'dailyActivity', v_activity,
    'recentAuditLogs', v_audits
  );
end;
$$;

revoke all on function public.admin_get_user_detail(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admin_get_user_detail(uuid, integer)
  to service_role;

-- ============================================================================
-- 7. 首次执行迁移时自动回填全部存量用户的同步摘要
-- ============================================================================
select public.admin_backfill_sync_summaries();

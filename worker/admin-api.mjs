const USERNAME_EMAIL_DOMAIN = 'user.ebbinghaus.app';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_BAN_DURATIONS = new Set(['24h', '168h', '720h', '876000h']);
const MAX_ADMIN_BODY_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 20_000;

export function authEmailToDisplayName(email) {
  if (!email || typeof email !== 'string') return '';
  const suffix = `@${USERNAME_EMAIL_DOMAIN}`;
  if (email.toLowerCase().endsWith(suffix)) {
    return email.slice(0, -suffix.length);
  }
  return email;
}

export function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function parseCsvList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  return items
    .map((item) => String(item || '').trim().toLowerCase())
    .filter(Boolean);
}

/**
 * 校验当前 Supabase Auth 用户是否具备管理员身份：
 * 1. ADMIN_USER_IDS（UUID 白名单）
 * 2. ADMIN_USERNAMES（用户名或邮箱白名单；纯用户名自动映射 @user.ebbinghaus.app）
 * 3. Supabase Auth 服务端字段 app_metadata.role === 'admin'
 */
export function evaluateAdminAuthorization(user, config = {}) {
  if (!user || typeof user !== 'object' || !user.id) {
    return { ok: false, reason: '无效的用户会话' };
  }

  if (user.banned_until) {
    const bannedTs = Date.parse(user.banned_until);
    if (Number.isFinite(bannedTs) && bannedTs > Date.now()) {
      return { ok: false, reason: '该账号已被禁用' };
    }
  }

  const userId = String(user.id).toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  const displayName = authEmailToDisplayName(email).toLowerCase();

  const allowedIds = new Set(parseCsvList(config.adminUserIds));
  if (allowedIds.has(userId)) {
    return { ok: true, source: 'user_id_allowlist' };
  }

  const allowedNames = parseCsvList(config.adminUsernames);
  if (allowedNames.length > 0) {
    const expanded = new Set();
    for (const entry of allowedNames) {
      expanded.add(entry);
      if (!entry.includes('@')) {
        expanded.add(`${entry}@${USERNAME_EMAIL_DOMAIN}`);
      }
    }
    if ((email && expanded.has(email)) || (displayName && expanded.has(displayName))) {
      return { ok: true, source: 'username_allowlist' };
    }
  }

  const appRole = String(user.app_metadata?.role || '').trim().toLowerCase();
  if (appRole === 'admin') {
    return { ok: true, source: 'app_metadata_role' };
  }

  return { ok: false, reason: '当前账号无后台管理员权限' };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders,
    },
  });
}

function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return null;
}

function normalizeOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return null;
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function isLocalhostHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function validateMutationOrigin(request, options) {
  const allowLocalhost = Boolean(options.allowLocalhost);
  let requestOrigin = null;
  try {
    requestOrigin = new URL(request.url).origin.toLowerCase();
  } catch {
    return { ok: false, error: '请求地址无效' };
  }

  const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return { ok: false, error: '管理操作仅允许同源发起' };
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null) {
    const normalized = normalizeOrigin(originHeader);
    if (!normalized) {
      return { ok: false, error: '请求来源 Origin 无效' };
    }
    if (normalized === requestOrigin) return { ok: true };
    if (allowLocalhost) {
      try {
        if (isLocalhostHost(new URL(normalized).hostname)) return { ok: true };
      } catch {
        // ignore
      }
    }
    return { ok: false, error: '禁止跨站发起管理操作' };
  }

  return { ok: true };
}

async function fetchWithTimeout(fetchImpl, url, init = {}, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function buildServiceHeaders(serviceRoleKey, extra = {}) {
  const key = String(serviceRoleKey || '').trim();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (raw.length > MAX_ADMIN_BODY_BYTES) {
    return { ok: false, status: 413, error: '请求体过大' };
  }
  if (!raw.trim()) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: '请求体必须为 JSON 对象' };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: '请求体不是合法 JSON' };
  }
}

async function verifyAdminSession(request, env, fetchImpl) {
  const authHeader = String(request.headers.get('authorization') || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match || !match[1]?.trim()) {
    return { ok: false, status: 401, error: '请先使用管理员账号登录' };
  }
  const accessToken = match[1].trim();

  const supabaseUrl = normalizeBaseUrl(env.supabaseUrl);
  const serviceRoleKey = String(env.serviceRoleKey || '').trim();

  let userRes;
  try {
    userRes = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    return { ok: false, status: 502, error: '无法连接 Supabase 认证服务，请稍后重试' };
  }

  if (!userRes.ok) {
    return { ok: false, status: 401, error: '登录会话已失效，请重新登录' };
  }

  let user;
  try {
    user = await userRes.json();
  } catch {
    return { ok: false, status: 502, error: '无法解析认证服务返回的用户信息' };
  }

  const authCheck = evaluateAdminAuthorization(user, {
    adminUserIds: env.adminUserIds,
    adminUsernames: env.adminUsernames,
  });

  if (!authCheck.ok) {
    return { ok: false, status: 403, error: authCheck.reason };
  }

  return {
    ok: true,
    actor: {
      userId: String(user.id),
      email: String(user.email || ''),
      username: authEmailToDisplayName(user.email) || String(user.id),
      source: authCheck.source,
    },
  };
}

async function callSupabaseRpc(env, fetchImpl, rpcName, payload = {}) {
  const supabaseUrl = normalizeBaseUrl(env.supabaseUrl);
  const res = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: buildServiceHeaders(env.serviceRoleKey),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const missingFn = text.includes('PGRST202') || text.includes('Could not find the function');
    const message = missingFn
      ? `数据库尚未执行后台迁移脚本（缺少函数 ${rpcName}），请先在 Supabase SQL Editor 运行 supabase/admin_dashboard.sql`
      : `查询统计数据失败 (${res.status}): ${text.slice(0, 180)}`;
    const err = new Error(message);
    err.status = missingFn ? 503 : 502;
    throw err;
  }

  return res.json();
}

async function recordAuditLog(env, fetchImpl, entry) {
  const supabaseUrl = normalizeBaseUrl(env.supabaseUrl);
  try {
    await fetchWithTimeout(fetchImpl, `${supabaseUrl}/rest/v1/admin_audit_logs`, {
      method: 'POST',
      headers: buildServiceHeaders(env.serviceRoleKey, {
        Prefer: 'return=minimal',
      }),
      body: JSON.stringify({
        actor_user_id: entry.actorUserId,
        actor_username: entry.actorUsername,
        action: entry.action,
        target_user_id: entry.targetUserId || null,
        target_username: entry.targetUsername || null,
        detail: entry.detail || {},
        ip_address: entry.ipAddress || null,
      }),
    });
  } catch {
    // 审计表若尚未就绪或短暂网络波动，不覆盖主操作错误，但记录告警日志
    console.warn(
      JSON.stringify({
        event: 'admin_audit_log_write_failed',
        action: entry.action,
        actorUserId: entry.actorUserId,
      })
    );
  }
}

async function fetchAuthUserById(env, fetchImpl, userId) {
  const supabaseUrl = normalizeBaseUrl(env.supabaseUrl);
  const res = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'GET',
      headers: buildServiceHeaders(env.serviceRoleKey),
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`读取用户信息失败 (${res.status}): ${text.slice(0, 120)}`);
    err.status = 502;
    throw err;
  }
  return res.json();
}

function attachUsername(record) {
  if (!record || typeof record !== 'object') return record;
  return {
    ...record,
    username: authEmailToDisplayName(record.email) || record.userId || '',
  };
}

function parsePositiveInt(raw, fallback, min, max) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeFilenameSegment(raw) {
  return String(raw || 'user')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'user';
}

function parseContentRangeTotal(headerValue, fallbackLength) {
  if (!headerValue) return fallbackLength;
  const slashIdx = headerValue.lastIndexOf('/');
  if (slashIdx === -1) return fallbackLength;
  const total = Number.parseInt(headerValue.slice(slashIdx + 1), 10);
  return Number.isFinite(total) ? total : fallbackLength;
}

/**
 * 后台管理系统服务端 BFF 处理器（同时供 Cloudflare Worker 与 Vite 本地开发中间件复用）
 */
export async function handleAdminApiRequest(request, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const env = {
    supabaseUrl: normalizeBaseUrl(options.supabaseUrl),
    serviceRoleKey: String(options.serviceRoleKey || '').trim(),
    adminUserIds: options.adminUserIds,
    adminUsernames: options.adminUsernames,
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  if (!env.supabaseUrl || !env.serviceRoleKey) {
    return jsonResponse(
      {
        error: {
          code: 'ADMIN_NOT_CONFIGURED',
          message:
            '后台服务端尚未配置 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY，请参考部署文档配置环境变量/Secret',
        },
      },
      503
    );
  }

  if (env.serviceRoleKey.startsWith('sb_publishable_')) {
    return jsonResponse(
      {
        error: {
          code: 'ADMIN_INVALID_SERVICE_KEY',
          message:
            'SUPABASE_SERVICE_ROLE_KEY 误填为了公开密钥（sb_publishable_...），请替换为 Supabase 服务端 Secret Key（sb_secret_...）或 Legacy service_role 密钥',
        },
      },
      503
    );
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const originCheck = validateMutationOrigin(request, options);
    if (!originCheck.ok) {
      return jsonResponse({ error: { message: originCheck.error } }, 403);
    }
  }

  const session = await verifyAdminSession(request, env, fetchImpl);
  if (!session.ok) {
    return jsonResponse({ error: { message: session.error } }, session.status);
  }

  const actor = session.actor;
  const clientIp = getClientIp(request);
  const url = new URL(request.url);
  const subPath = url.pathname.replace(/^\/api\/admin\/?/, '').replace(/\/+$/, '');

  try {
    // 1. 当前管理员身份信息
    if (subPath === 'me' && request.method === 'GET') {
      return jsonResponse({
        actor,
      });
    }

    // 2. 总览看板数据
    if (subPath === 'overview' && request.method === 'GET') {
      const days = parsePositiveInt(url.searchParams.get('days'), 30, 7, 90);
      const data = await callSupabaseRpc(env, fetchImpl, 'admin_get_overview', {
        p_days: days,
      });
      if (Array.isArray(data?.payloadWarnings)) {
        data.payloadWarnings = data.payloadWarnings.map(attachUsername);
      }
      return jsonResponse(data);
    }

    // 3. 用户列表（搜索 / 状态筛选 / 同步筛选 / 多列排序 / 分页）
    if (subPath === 'users' && request.method === 'GET') {
      const search = String(url.searchParams.get('search') || '').trim().slice(0, 80);
      const status = String(url.searchParams.get('status') || 'all').trim();
      const syncFilter = String(url.searchParams.get('sync') || 'all').trim();
      const sortBy = String(url.searchParams.get('sortBy') || 'created_at').trim();
      const sortDir = String(url.searchParams.get('sortDir') || 'desc').trim();
      const page = parsePositiveInt(url.searchParams.get('page'), 1, 1, 10_000);
      const pageSize = parsePositiveInt(url.searchParams.get('pageSize'), 20, 5, 100);

      const data = await callSupabaseRpc(env, fetchImpl, 'admin_list_users', {
        p_search: search,
        p_status: status,
        p_sync_filter: syncFilter,
        p_sort_by: sortBy,
        p_sort_dir: sortDir,
        p_page: page,
        p_page_size: pageSize,
      });
      if (Array.isArray(data?.items)) {
        data.items = data.items.map(attachUsername);
      }
      return jsonResponse(data);
    }

    // 4. 用户详情与写操作：/api/admin/users/:userId(/reset-password|/ban|/export)
    const userRouteMatch = /^users\/([^/]+)(?:\/(reset-password|ban|export))?$/.exec(subPath);
    if (userRouteMatch) {
      const targetUserId = decodeURIComponent(userRouteMatch[1]);
      const actionSegment = userRouteMatch[2] || '';

      if (!UUID_RE.test(targetUserId)) {
        return jsonResponse({ error: { message: '用户 ID 格式无效' } }, 400);
      }

      // 4.1 单用户详情
      if (!actionSegment && request.method === 'GET') {
        const days = parsePositiveInt(url.searchParams.get('days'), 30, 7, 90);
        const detail = await callSupabaseRpc(env, fetchImpl, 'admin_get_user_detail', {
          p_user_id: targetUserId,
          p_days: days,
        });
        if (!detail || !detail.user) {
          return jsonResponse({ error: { message: '未找到对应用户' } }, 404);
        }
        detail.user = attachUsername(detail.user);
        return jsonResponse(detail);
      }

      // 4.2 管理员代重置密码
      if (actionSegment === 'reset-password' && request.method === 'POST') {
        if (targetUserId === actor.userId) {
          return jsonResponse(
            { error: { message: '为避免误锁后台，请不要在此处重置当前登录管理员自身密码' } },
            400
          );
        }
        const parsedBody = await readJsonBody(request);
        if (!parsedBody.ok) {
          return jsonResponse({ error: { message: parsedBody.error } }, parsedBody.status);
        }
        const newPassword = String(parsedBody.data.newPassword || '');
        const reason = String(parsedBody.data.reason || '').trim().slice(0, 200);
        if (newPassword.length < 6 || newPassword.length > 128) {
          return jsonResponse({ error: { message: '新密码长度需在 6 ~ 128 位之间' } }, 400);
        }

        const targetUser = await fetchAuthUserById(env, fetchImpl, targetUserId);
        if (!targetUser) {
          return jsonResponse({ error: { message: '未找到对应用户' } }, 404);
        }

        const updateRes = await fetchWithTimeout(
          fetchImpl,
          `${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`,
          {
            method: 'PUT',
            headers: buildServiceHeaders(env.serviceRoleKey),
            body: JSON.stringify({ password: newPassword }),
          }
        );

        if (!updateRes.ok) {
          const text = await updateRes.text().catch(() => '');
          return jsonResponse(
            { error: { message: `重置密码失败 (${updateRes.status}): ${text.slice(0, 120)}` } },
            502
          );
        }

        const targetUsername = authEmailToDisplayName(targetUser.email) || targetUserId;
        await recordAuditLog(env, fetchImpl, {
          actorUserId: actor.userId,
          actorUsername: actor.username,
          action: 'reset_password',
          targetUserId,
          targetUsername,
          detail: {
            reason: reason || '管理员代重置临时密码',
          },
          ipAddress: clientIp,
        });

        return jsonResponse({
          ok: true,
          userId: targetUserId,
          username: targetUsername,
          updatedAt: new Date().toISOString(),
        });
      }

      // 4.3 封禁 / 解封账号
      if (actionSegment === 'ban' && request.method === 'POST') {
        if (targetUserId === actor.userId) {
          return jsonResponse(
            { error: { message: '不允许封禁当前正在操作的管理员账号' } },
            400
          );
        }
        const parsedBody = await readJsonBody(request);
        if (!parsedBody.ok) {
          return jsonResponse({ error: { message: parsedBody.error } }, parsedBody.status);
        }
        const banned = Boolean(parsedBody.data.banned);
        const requestedDuration = String(parsedBody.data.duration || '876000h').trim();
        const reason = String(parsedBody.data.reason || '').trim().slice(0, 200);

        const banDuration = banned
          ? ALLOWED_BAN_DURATIONS.has(requestedDuration)
            ? requestedDuration
            : '876000h'
          : 'none';

        const targetUser = await fetchAuthUserById(env, fetchImpl, targetUserId);
        if (!targetUser) {
          return jsonResponse({ error: { message: '未找到对应用户' } }, 404);
        }

        const updateRes = await fetchWithTimeout(
          fetchImpl,
          `${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`,
          {
            method: 'PUT',
            headers: buildServiceHeaders(env.serviceRoleKey),
            body: JSON.stringify({ ban_duration: banDuration }),
          }
        );

        if (!updateRes.ok) {
          const text = await updateRes.text().catch(() => '');
          return jsonResponse(
            { error: { message: `更新封禁状态失败 (${updateRes.status}): ${text.slice(0, 120)}` } },
            502
          );
        }

        const updatedUser = await updateRes.json().catch(() => ({}));
        const targetUsername = authEmailToDisplayName(targetUser.email) || targetUserId;

        await recordAuditLog(env, fetchImpl, {
          actorUserId: actor.userId,
          actorUsername: actor.username,
          action: banned ? 'ban_user' : 'unban_user',
          targetUserId,
          targetUsername,
          detail: {
            duration: banned ? banDuration : 'none',
            reason: reason || (banned ? '管理员手动封禁' : '管理员手动解封'),
          },
          ipAddress: clientIp,
        });

        return jsonResponse({
          ok: true,
          userId: targetUserId,
          username: targetUsername,
          isBanned: banned,
          bannedUntil: updatedUser?.banned_until || null,
        });
      }

      // 4.4 导出单用户云端快照 JSON（强制写入审计日志）
      if (actionSegment === 'export' && request.method === 'GET') {
        const targetUser = await fetchAuthUserById(env, fetchImpl, targetUserId);
        if (!targetUser) {
          return jsonResponse({ error: { message: '未找到对应用户' } }, 404);
        }
        const targetUsername = authEmailToDisplayName(targetUser.email) || targetUserId;

        const syncRes = await fetchWithTimeout(
          fetchImpl,
          `${env.supabaseUrl}/rest/v1/ebbinghaus_user_sync?user_id=eq.${encodeURIComponent(
            targetUserId
          )}&select=user_id,payload,updated_at`,
          {
            method: 'GET',
            headers: buildServiceHeaders(env.serviceRoleKey),
          }
        );

        if (!syncRes.ok) {
          const text = await syncRes.text().catch(() => '');
          return jsonResponse(
            { error: { message: `读取云端快照失败 (${syncRes.status}): ${text.slice(0, 120)}` } },
            502
          );
        }

        const rows = await syncRes.json();
        const row = Array.isArray(rows) ? rows[0] : null;
        if (!row || !row.payload) {
          return jsonResponse({ error: { message: '该用户尚未在云端产生同步快照' } }, 404);
        }

        const exportEnvelope = {
          exportedByAdmin: actor.username,
          exportedAt: new Date().toISOString(),
          user: {
            userId: targetUserId,
            username: targetUsername,
            syncUpdatedAt: row.updated_at || null,
          },
          payload: row.payload,
        };
        const serialized = JSON.stringify(exportEnvelope, null, 2);

        await recordAuditLog(env, fetchImpl, {
          actorUserId: actor.userId,
          actorUsername: actor.username,
          action: 'export_snapshot',
          targetUserId,
          targetUsername,
          detail: {
            wordCount: Array.isArray(row.payload?.words) ? row.payload.words.length : 0,
            reviewLogCount: Array.isArray(row.payload?.reviewLogs)
              ? row.payload.reviewLogs.length
              : 0,
            exportBytes: serialized.length,
          },
          ipAddress: clientIp,
        });

        const safeName = sanitizeFilenameSegment(targetUsername);
        const dateTag = new Date().toISOString().slice(0, 10);
        return new Response(serialized, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="ebbinghaus-snapshot-${safeName}-${dateTag}.json"`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        });
      }
    }

    // 5. 审计日志分页查询
    if (subPath === 'audit-logs' && request.method === 'GET') {
      const actionFilter = String(url.searchParams.get('action') || 'all').trim();
      const search = String(url.searchParams.get('search') || '')
        .trim()
        .replace(/[%*,()]/g, '')
        .slice(0, 60);
      const page = parsePositiveInt(url.searchParams.get('page'), 1, 1, 10_000);
      const pageSize = parsePositiveInt(url.searchParams.get('pageSize'), 20, 5, 100);
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      const params = new URLSearchParams({
        select:
          'id,created_at,actor_user_id,actor_username,action,target_user_id,target_username,detail,ip_address',
        order: 'created_at.desc',
      });
      if (actionFilter && actionFilter !== 'all') {
        params.set('action', `eq.${actionFilter}`);
      }
      if (search) {
        params.set(
          'or',
          `(actor_username.ilike.*${search}*,target_username.ilike.*${search}*,action.ilike.*${search}*)`
        );
      }

      const logsRes = await fetchWithTimeout(
        fetchImpl,
        `${env.supabaseUrl}/rest/v1/admin_audit_logs?${params.toString()}`,
        {
          method: 'GET',
          headers: buildServiceHeaders(env.serviceRoleKey, {
            Prefer: 'count=exact',
            Range: `${from}-${to}`,
            'Range-Unit': 'items',
          }),
        }
      );

      if (!logsRes.ok) {
        const text = await logsRes.text().catch(() => '');
        const missingTable = text.includes('PGRST205') || text.includes('admin_audit_logs');
        return jsonResponse(
          {
            error: {
              message: missingTable
                ? '数据库尚未创建 admin_audit_logs 表，请先运行 supabase/admin_dashboard.sql'
                : `读取审计日志失败 (${logsRes.status}): ${text.slice(0, 120)}`,
            },
          },
          missingTable ? 503 : 502
        );
      }

      const rows = await logsRes.json();
      const items = (Array.isArray(rows) ? rows : []).map((row) => ({
        id: row.id,
        createdAt: row.created_at,
        actorUserId: row.actor_user_id,
        actorUsername: row.actor_username,
        action: row.action,
        targetUserId: row.target_user_id,
        targetUsername: row.target_username,
        detail: row.detail || {},
        ipAddress: row.ip_address || null,
      }));
      const total = parseContentRangeTotal(logsRes.headers.get('content-range'), items.length);

      return jsonResponse({
        total,
        page,
        pageSize,
        items,
      });
    }

    // 6. 手动触发存量同步摘要回填校准
    if (subPath === 'backfill' && request.method === 'POST') {
      const result = await callSupabaseRpc(env, fetchImpl, 'admin_backfill_sync_summaries', {});
      await recordAuditLog(env, fetchImpl, {
        actorUserId: actor.userId,
        actorUsername: actor.username,
        action: 'backfill_summaries',
        detail: result || {},
        ipAddress: clientIp,
      });
      return jsonResponse({ ok: true, result });
    }

    return jsonResponse({ error: { message: '未找到对应的后台管理接口' } }, 404);
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    const message =
      err instanceof Error && err.message ? err.message : '后台接口执行异常，请稍后重试';
    console.error(
      JSON.stringify({
        event: 'admin_api_error',
        path: url.pathname,
        method: request.method,
        status,
        message,
      })
    );
    return jsonResponse({ error: { message } }, status);
  }
}

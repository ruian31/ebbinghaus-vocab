import { describe, expect, it } from 'vitest';
// @ts-expect-error worker/admin-api.mjs 为纯 ESM 模块
import { evaluateAdminAuthorization, handleAdminApiRequest } from '../../../worker/admin-api.mjs';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';

function createMockFetch(
  handlers: Array<{
    match: (url: string, init?: RequestInit) => boolean;
    respond: (url: string, init?: RequestInit) => Response | Promise<Response>;
  }>
) {
  const calls: Array<{ url: string; method: string; body: string | null }> = [];
  const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : null;
    calls.push({ url, method, body });
    for (const h of handlers) {
      if (h.match(url, init)) {
        return h.respond(url, init);
      }
    }
    return new Response(JSON.stringify({ message: `Unmatched mock: ${method} ${url}` }), {
      status: 500,
    });
  };
  return { fetchImpl, calls };
}

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('evaluateAdminAuthorization', () => {
  it('supports UUID allowlist, username allowlist, and app_metadata role', () => {
    expect(
      evaluateAdminAuthorization(
        { id: ADMIN_ID, email: 'alice@user.ebbinghaus.app' },
        { adminUserIds: ADMIN_ID }
      )
    ).toEqual({ ok: true, source: 'user_id_allowlist' });

    expect(
      evaluateAdminAuthorization(
        { id: ADMIN_ID, email: 'alice@user.ebbinghaus.app' },
        { adminUsernames: 'alice, bob' }
      )
    ).toEqual({ ok: true, source: 'username_allowlist' });

    expect(
      evaluateAdminAuthorization(
        { id: ADMIN_ID, email: 'ops@example.com', app_metadata: { role: 'admin' } },
        {}
      )
    ).toEqual({ ok: true, source: 'app_metadata_role' });
  });

  it('rejects non-admin or banned accounts', () => {
    const nonAdmin = evaluateAdminAuthorization(
      { id: TARGET_ID, email: 'normal@user.ebbinghaus.app', user_metadata: { role: 'admin' } },
      { adminUsernames: 'alice' }
    );
    expect(nonAdmin.ok).toBe(false);

    const bannedAdmin = evaluateAdminAuthorization(
      {
        id: ADMIN_ID,
        email: 'alice@user.ebbinghaus.app',
        banned_until: new Date(Date.now() + 3600_000).toISOString(),
      },
      { adminUsernames: 'alice' }
    );
    expect(bannedAdmin.ok).toBe(false);
  });
});

describe('handleAdminApiRequest', () => {
  const baseOptions = {
    supabaseUrl: 'https://demo.supabase.co',
    serviceRoleKey: 'service-role-secret-key',
    adminUsernames: 'admin_ryan',
    allowLocalhost: false,
  };

  it('returns 503 when server secrets are missing', async () => {
    const req = new Request('https://app.example.com/api/admin/me');
    const res = await handleAdminApiRequest(req, {
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: '',
    });
    expect(res.status).toBe(503);
  });

  it('returns 401 when Authorization header is absent', async () => {
    const req = new Request('https://app.example.com/api/admin/me');
    const res = await handleAdminApiRequest(req, baseOptions);
    expect(res.status).toBe(401);
  });

  it('returns 403 for cross-origin mutation requests', async () => {
    const req = new Request(`https://app.example.com/api/admin/users/${TARGET_ID}/ban`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-token',
        Origin: 'https://evil.example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ banned: true }),
    });
    const res = await handleAdminApiRequest(req, baseOptions);
    expect(res.status).toBe(403);
  });

  it('handles /api/admin/me and /api/admin/overview with username normalization', async () => {
    const { fetchImpl } = createMockFetch([
      {
        match: (url) => url.endsWith('/auth/v1/user'),
        respond: () => jsonRes({ id: ADMIN_ID, email: 'admin_ryan@user.ebbinghaus.app' }),
      },
      {
        match: (url) => url.endsWith('/rest/v1/rpc/admin_get_overview'),
        respond: () =>
          jsonRes({
            days: 30,
            kpis: { totalUsers: 12 },
            payloadWarnings: [
              {
                userId: TARGET_ID,
                email: 'learner01@user.ebbinghaus.app',
                payloadBytes: 4_000_000,
              },
            ],
          }),
      },
    ]);

    const meRes = await handleAdminApiRequest(
      new Request('https://app.example.com/api/admin/me', {
        headers: { Authorization: 'Bearer token-123' },
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.actor.username).toBe('admin_ryan');
    expect(meJson.actor.source).toBe('username_allowlist');

    const overviewRes = await handleAdminApiRequest(
      new Request('https://app.example.com/api/admin/overview?days=30', {
        headers: { Authorization: 'Bearer token-123' },
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(overviewRes.status).toBe(200);
    const overviewJson = await overviewRes.json();
    expect(overviewJson.payloadWarnings[0].username).toBe('learner01');
  });

  it('resets target user password without logging plaintext password and blocks self-reset', async () => {
    const { fetchImpl, calls } = createMockFetch([
      {
        match: (url) => url.endsWith('/auth/v1/user'),
        respond: () => jsonRes({ id: ADMIN_ID, email: 'admin_ryan@user.ebbinghaus.app' }),
      },
      {
        match: (url, init) =>
          url.endsWith(`/auth/v1/admin/users/${TARGET_ID}`) &&
          (init?.method || 'GET').toUpperCase() === 'GET',
        respond: () => jsonRes({ id: TARGET_ID, email: 'student@user.ebbinghaus.app' }),
      },
      {
        match: (url, init) =>
          url.endsWith(`/auth/v1/admin/users/${TARGET_ID}`) &&
          (init?.method || '').toUpperCase() === 'PUT',
        respond: () => jsonRes({ id: TARGET_ID, email: 'student@user.ebbinghaus.app' }),
      },
      {
        match: (url, init) =>
          url.endsWith('/rest/v1/admin_audit_logs') &&
          (init?.method || '').toUpperCase() === 'POST',
        respond: () => new Response(null, { status: 201 }),
      },
    ]);

    // 禁止重置管理员自身密码
    const selfRes = await handleAdminApiRequest(
      new Request(`https://app.example.com/api/admin/users/${ADMIN_ID}/reset-password`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-123',
          Origin: 'https://app.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ newPassword: 'NewPassword123!' }),
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(selfRes.status).toBe(400);

    // 正常重置目标用户密码
    const res = await handleAdminApiRequest(
      new Request(`https://app.example.com/api/admin/users/${TARGET_ID}/reset-password`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-123',
          Origin: 'https://app.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ newPassword: 'TempSecret#99', reason: '用户忘记密码' }),
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(res.status).toBe(200);

    const auditCall = calls.find((c) => c.url.endsWith('/rest/v1/admin_audit_logs'));
    expect(auditCall).toBeDefined();
    expect(auditCall?.body).toContain('reset_password');
    expect(auditCall?.body).not.toContain('TempSecret#99');
  });

  it('blocks self-ban and records audit log on ban/export', async () => {
    const { fetchImpl, calls } = createMockFetch([
      {
        match: (url) => url.endsWith('/auth/v1/user'),
        respond: () => jsonRes({ id: ADMIN_ID, email: 'admin_ryan@user.ebbinghaus.app' }),
      },
      {
        match: (url, init) =>
          url.endsWith(`/auth/v1/admin/users/${TARGET_ID}`) &&
          (init?.method || 'GET').toUpperCase() === 'GET',
        respond: () => jsonRes({ id: TARGET_ID, email: 'student@user.ebbinghaus.app' }),
      },
      {
        match: (url, init) =>
          url.endsWith(`/auth/v1/admin/users/${TARGET_ID}`) &&
          (init?.method || '').toUpperCase() === 'PUT',
        respond: () =>
          jsonRes({ id: TARGET_ID, banned_until: '2099-01-01T00:00:00Z' }),
      },
      {
        match: (url) => url.includes('/rest/v1/ebbinghaus_user_sync?'),
        respond: () =>
          jsonRes([
            {
              user_id: TARGET_ID,
              updated_at: '2026-12-30T10:00:00Z',
              payload: { version: 1, words: [{ id: 'w1' }], reviewLogs: [{ id: 'r1' }] },
            },
          ]),
      },
      {
        match: (url, init) =>
          url.endsWith('/rest/v1/admin_audit_logs') &&
          (init?.method || '').toUpperCase() === 'POST',
        respond: () => new Response(null, { status: 201 }),
      },
    ]);

    const selfBan = await handleAdminApiRequest(
      new Request(`https://app.example.com/api/admin/users/${ADMIN_ID}/ban`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-123',
          Origin: 'https://app.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ banned: true }),
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(selfBan.status).toBe(400);

    const banRes = await handleAdminApiRequest(
      new Request(`https://app.example.com/api/admin/users/${TARGET_ID}/ban`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-123',
          Origin: 'https://app.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ banned: true, duration: '168h', reason: '滥用接口' }),
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(banRes.status).toBe(200);

    const exportRes = await handleAdminApiRequest(
      new Request(`https://app.example.com/api/admin/users/${TARGET_ID}/export`, {
        headers: { Authorization: 'Bearer token-123' },
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-disposition')).toContain('ebbinghaus-snapshot-student-');
    const exported = await exportRes.json();
    expect(exported.user.username).toBe('student');
    expect(exported.payload.words).toHaveLength(1);

    const auditActions = calls
      .filter((c) => c.url.endsWith('/rest/v1/admin_audit_logs'))
      .map((c) => JSON.parse(c.body || '{}').action);
    expect(auditActions).toEqual(['ban_user', 'export_snapshot']);
  });

  it('lists audit logs with Content-Range pagination', async () => {
    const { fetchImpl } = createMockFetch([
      {
        match: (url) => url.endsWith('/auth/v1/user'),
        respond: () => jsonRes({ id: ADMIN_ID, email: 'admin_ryan@user.ebbinghaus.app' }),
      },
      {
        match: (url) => url.includes('/rest/v1/admin_audit_logs?'),
        respond: () =>
          jsonRes(
            [
              {
                id: 7,
                created_at: '2026-12-30T12:00:00Z',
                actor_user_id: ADMIN_ID,
                actor_username: 'admin_ryan',
                action: 'reset_password',
                target_user_id: TARGET_ID,
                target_username: 'student',
                detail: { reason: '忘密重置' },
                ip_address: '1.2.3.4',
              },
            ],
            200,
            { 'content-range': '0-0/42' }
          ),
      },
    ]);

    const res = await handleAdminApiRequest(
      new Request('https://app.example.com/api/admin/audit-logs?page=1&pageSize=20', {
        headers: { Authorization: 'Bearer token-123' },
      }),
      { ...baseOptions, fetchImpl }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.total).toBe(42);
    expect(json.items).toHaveLength(1);
    expect(json.items[0].action).toBe('reset_password');
  });

  it('sends both apikey and Authorization Bearer for sb_secret_ keys and rejects sb_publishable_', async () => {
    const pubRes = await handleAdminApiRequest(
      new Request('https://app.example.com/api/admin/me', {
        headers: { Authorization: 'Bearer user-jwt-token' },
      }),
      {
        ...baseOptions,
        serviceRoleKey: 'sb_publishable_wrong_key',
      }
    );
    expect(pubRes.status).toBe(503);

    const seenHeaders: Array<Record<string, string>> = [];
    const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      const rawHeaders = (init?.headers || {}) as Record<string, string>;
      seenHeaders.push(rawHeaders);
      if (url.endsWith('/auth/v1/user')) {
        return jsonRes({ id: ADMIN_ID, email: 'admin_ryan@user.ebbinghaus.app' });
      }
      return jsonRes({ days: 7, kpis: { totalUsers: 1 }, payloadWarnings: [] });
    };

    const res = await handleAdminApiRequest(
      new Request('https://app.example.com/api/admin/overview?days=7', {
        headers: { Authorization: 'Bearer user-jwt-token' },
      }),
      {
        ...baseOptions,
        serviceRoleKey: 'sb_secret_modern_key',
        fetchImpl,
      }
    );
    expect(res.status).toBe(200);
    // 与 @supabase/supabase-js 官方 PostgREST 客户端一致，同时携带 apikey 与 Authorization: Bearer
    expect(seenHeaders[1]?.apikey).toBe('sb_secret_modern_key');
    expect(seenHeaders[1]?.Authorization).toBe('Bearer sb_secret_modern_key');
  });
});

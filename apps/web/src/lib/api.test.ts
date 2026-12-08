import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, session } from './api';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockFetch(handler: Handler) {
  const fn = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => Promise.resolve(handler(String(input), init)));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe('api client (S4: token in memory, refresh cookie)', () => {
  beforeEach(() => {
    session.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sends the access token and the active sede under /api', async () => {
    session.setAccessToken('t1');
    session.setSede('sede-1');
    const fetch = mockFetch(() => json(200, { ok: true }));

    await expect(api.get('/pacientes')).resolves.toEqual({ ok: true });
    const [url, init = {}] = fetch.mock.calls[0];
    expect(url).toBe('/api/pacientes');
    expect(header(init, 'Authorization')).toBe('Bearer t1');
    expect(header(init, 'x-sede-id')).toBe('sede-1');
    expect(init.credentials).toBe('same-origin');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    session.setAccessToken('viejo');
    const fetch = mockFetch((url, init) => {
      if (url === '/api/auth/refresh') return json(200, { accessToken: 'nuevo', expiresIn: 900 });
      return header(init, 'Authorization') === 'Bearer nuevo' ? json(200, { id: 1 }) : json(401, { message: 'No autenticado.' });
    });

    await expect(api.get('/auth/me')).resolves.toEqual({ id: 1 });
    expect(fetch.mock.calls.map(([u]) => u)).toEqual(['/api/auth/me', '/api/auth/refresh', '/api/auth/me']);
    expect(session.accessToken()).toBe('nuevo');
  });

  it('shares a single refresh between concurrent requests', async () => {
    session.setAccessToken('viejo');
    const fetch = mockFetch(async (url, init) => {
      if (url === '/api/auth/refresh') {
        await new Promise((r) => setTimeout(r, 10));
        return json(200, { accessToken: 'nuevo', expiresIn: 900 });
      }
      return header(init, 'Authorization') === 'Bearer nuevo' ? json(200, {}) : json(401, {});
    });

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(fetch.mock.calls.filter(([u]) => u === '/api/auth/refresh')).toHaveLength(1);
  });

  it('retries the refresh once when another tab rotated the cookie (409)', async () => {
    let refreshes = 0;
    mockFetch((url) => {
      if (url === '/api/auth/refresh') {
        refreshes += 1;
        return refreshes === 1 ? json(409, {}) : json(200, { accessToken: 'nuevo', expiresIn: 900 });
      }
      return json(200, {});
    });

    await expect(session.refresh()).resolves.toBe(true);
    expect(refreshes).toBe(2);
  });

  it('ends the session when the refresh fails', async () => {
    session.setAccessToken('viejo');
    const expired = vi.fn();
    session.onExpired(expired);
    mockFetch((url) => (url === '/api/auth/refresh' ? json(401, {}) : json(401, { message: 'No autenticado.' })));

    const error = await api.get('/auth/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(session.accessToken()).toBeNull();
  });

  it('normalizes API error messages (string or list)', async () => {
    mockFetch(() => json(400, { message: ['Uno.', 'Dos.'], statusCode: 400 }));
    const error = (await api.post('/x', {}, { auth: false }).catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(400);
    expect(error.messages).toEqual(['Uno.', 'Dos.']);
    expect(error.message).toBe('Uno. Dos.');
  });

  it('reports activity only for successful authenticated requests (inactivity window)', async () => {
    session.setAccessToken('t');
    const activity = vi.fn();
    session.onActivity(activity);
    mockFetch((url) => (url === '/api/falla' ? json(500, {}) : json(200, {})));

    await api.get('/ok');
    await api.post('/auth/login', {}, { auth: false });
    await api.get('/falla').catch(() => undefined);
    expect(activity).toHaveBeenCalledTimes(1);
  });

  it('answers undefined for 204 No Content', async () => {
    session.setAccessToken('t');
    mockFetch(() => new Response(null, { status: 204 }));
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
  });

  it('remembers the pending steps reported by the refresh', async () => {
    mockFetch(() => json(200, { accessToken: 'x', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: true }));
    await session.refresh();
    expect(session.pendientes()).toEqual({ debeCambiarContrasena: false, configurar2fa: true });
  });
});

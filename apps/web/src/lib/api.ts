/**
 * HTTP client for the RutaVital API (S4).
 * - The access token lives only in memory (never localStorage).
 * - The refresh token is an HttpOnly cookie the browser sends to /api/auth.
 * - A 401 triggers one shared refresh, then the request is retried once.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly messages: string[];

  constructor(status: number, messages: string[]) {
    super(messages.join(' ') || `Error ${status}`);
    this.status = status;
    this.messages = messages;
  }
}

const BASE = '/api';
const CONFLICT_RETRY_MS = 300;

export interface PasosPendientes {
  debeCambiarContrasena: boolean;
  configurar2fa: boolean;
}

let accessToken: string | null = null;
let pendientes: PasosPendientes = { debeCambiarContrasena: false, configurar2fa: false };
let sedeId: string | null = null;
let refreshing: Promise<boolean> | null = null;
let expiredListener: (() => void) | null = null;
let activityListener: (() => void) | null = null;

async function toApiError(response: Response): Promise<ApiError> {
  let messages: string[] = [];
  try {
    const body = (await response.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) messages = body.message.map(String);
    else if (typeof body.message === 'string') messages = [body.message];
  } catch {
    // Empty or non-JSON body.
  }
  return new ApiError(response.status, messages);
}

async function refreshOnce(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin' });
    if (response.ok) {
      const body = (await response.json()) as { accessToken: string } & Partial<PasosPendientes>;
      accessToken = body.accessToken;
      pendientes = {
        debeCambiarContrasena: body.debeCambiarContrasena ?? false,
        configurar2fa: body.configurar2fa ?? false,
      };
      return true;
    }
    // 409: another tab rotated the cookie a moment ago; the browser now holds the new one.
    if (response.status !== 409) break;
    await new Promise((r) => setTimeout(r, CONFLICT_RETRY_MS));
  }
  accessToken = null;
  return false;
}

export const session = {
  accessToken: () => accessToken,
  setAccessToken(token: string | null) {
    accessToken = token;
  },
  /** Steps the server still requires (from the last login or refresh). */
  pendientes: () => pendientes,
  setPendientes(p: PasosPendientes) {
    pendientes = p;
  },
  sede: () => sedeId,
  setSede(id: string | null) {
    sedeId = id;
  },
  clear() {
    accessToken = null;
    sedeId = null;
    pendientes = { debeCambiarContrasena: false, configurar2fa: false };
    refreshing = null;
  },
  /** One refresh at a time: concurrent callers share the same promise. */
  refresh(): Promise<boolean> {
    refreshing ??= refreshOnce().finally(() => {
      refreshing = null;
    });
    return refreshing;
  },
  onExpired(listener: (() => void) | null) {
    expiredListener = listener;
  },
  /** Called after each successful authenticated request: the server renews its inactivity window then. */
  onActivity(listener: (() => void) | null) {
    activityListener = listener;
  },
};

interface RequestOptions {
  /** Send the access token and refresh on 401 (default true). */
  auth?: boolean;
  /** Act on this sede instead of the active one (the API still checks the permission there). */
  sede?: string;
  /** Read the response as a file instead of JSON. */
  blob?: boolean;
}

async function request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const auth = options.auth ?? true;

  const send = () => {
    const headers = new Headers();
    // A FormData body sets its own multipart boundary; everything else is JSON.
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json');
    if (auth && accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    const sede = options.sede ?? sedeId;
    if (auth && sede) headers.set('x-sede-id', sede);
    return fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : multipart ? (body as FormData) : JSON.stringify(body),
    });
  };

  let response = await send();
  if (response.status === 401 && auth) {
    if (await session.refresh()) {
      response = await send();
    } else {
      expiredListener?.();
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      accessToken = null;
    }
    throw await toApiError(response);
  }
  if (auth) activityListener?.();
  if (response.status === 204) return undefined as T;
  if (options.blob) return (await response.blob()) as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>('GET', path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('POST', path, body, options),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('PATCH', path, body, options),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('PUT', path, body, options),
  /** Downloads an authenticated file (the token never goes in a URL). */
  blob: (path: string) => request<Blob>('GET', path, undefined, { blob: true }),
};

import { vi } from 'vitest';

export type Respuesta = { status: number; body?: unknown };
export type Ruta = Respuesta | ((body: unknown, url: string) => Respuesta);
export interface Llamada {
  key: string;
  url: string;
  body: unknown;
}

export const YO = { id: 'u1', usuario: 'adm', nombres: 'Ana', apellidos: 'Admisiones', email: 'a@ips.co' };

/** Session already open in one sede; `routes` are keyed "METHOD /path" (query string ignored). */
export function apiFalsa(permisos: string[], routes: Record<string, Ruta>): Llamada[] {
  const calls: Llamada[] = [];
  const sede = { sedeId: 'a', nombre: 'Sede Centro', roles: ['admisionista'], permisos };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input).replace(/^\/api/, '');
      const key = `${init.method ?? 'GET'} ${url.split('?')[0]}`;
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, url, body });
      const todas: Record<string, Ruta> = {
        'POST /auth/refresh': { status: 200, body: { accessToken: 't', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: false } },
        'GET /auth/me': { status: 200, body: YO },
        'GET /auth/sedes': { status: 200, body: [sede] },
        'GET /catalogos/tipo-documento': { status: 200, body: [{ codigo: 'CC', nombre: 'Cédula de ciudadanía' }] },
        ...routes,
      };
      const ruta = todas[key];
      if (!ruta) throw new Error(`Unexpected request: ${key}`);
      const r = typeof ruta === 'function' ? ruta(body, url) : ruta;
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
    }),
  );
  return calls;
}

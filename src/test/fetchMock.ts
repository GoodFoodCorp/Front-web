import { vi } from 'vitest';

type Handler = unknown | ((url: URL, init: RequestInit) => unknown);

export interface FetchCall {
  method: string;
  path: string;
  search: string;
  url: URL;
  body: unknown;
  init: RequestInit;
}

/**
 * Remplace fetch par un routeur minimal. Les clés ont la forme "GET /api/x"
 * (chemin sans query). Une route inconnue répond 404 {error}. Une valeur
 * fonction reçoit (url, init) ; une instance de Response est renvoyée telle quelle.
 */
export function mockFetch(routes: Record<string, Handler> = {}) {
  const calls: FetchCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    let body: unknown;
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    } else body = init.body;
    calls.push({ method, path: url.pathname, search: url.search, url, body, init });

    const handler = routes[`${method} ${url.pathname}`];
    if (handler === undefined) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'not found' }), { status: 404 }));
    }
    const value = typeof handler === 'function' ? (handler as (u: URL, i: RequestInit) => unknown)(url, init) : handler;
    if (value instanceof Response) return Promise.resolve(value);
    if (value === null) return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(new Response(JSON.stringify(value), { status: 200 }));
  });
  return {
    spy,
    calls,
    last: () => calls[calls.length - 1],
    find: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path),
  };
}

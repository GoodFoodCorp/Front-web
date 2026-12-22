/* oxlint-disable react/only-export-components -- utilitaire de test, pas de rechargement à chaud */
import type { ReactElement, ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, type To } from 'react-router-dom';
import { render, renderHook, type RenderHookOptions } from '@testing-library/react';

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
}

export function Providers({ children, route = '/', client }: { children: ReactNode; route?: To | { pathname: string; state?: unknown }; client?: QueryClient }) {
  return (
    <QueryClientProvider client={client ?? newQueryClient()}>
      <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

/** Monte une page dans un routeur mémoire ; `path` sert aux routes à paramètres. */
export function renderPage(ui: ReactElement, opts: { route?: string | { pathname: string; state?: unknown }; path?: string } = {}) {
  const client = newQueryClient();
  const content = opts.path ? (
    <Routes>
      <Route path={opts.path} element={ui} />
      <Route path="*" element={<div>autre page</div>} />
    </Routes>
  ) : (
    ui
  );
  const utils = render(
    <Providers route={opts.route} client={client}>
      {content}
    </Providers>,
  );
  return { ...utils, client };
}

export function renderQueryHook<T>(hook: () => T, options: Omit<RenderHookOptions<unknown>, 'wrapper'> = {}) {
  return renderHook(hook, {
    ...options,
    wrapper: ({ children }) => <Providers>{children}</Providers>,
  });
}

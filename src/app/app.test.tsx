import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { mockFetch } from '../test/fetchMock';
import { newQueryClient } from '../test/render';
import { restaurant, signIn, signOut } from '../test/fixtures';
import { useCartStore } from '../store/cartStore';

vi.mock('../services/realtime', () => ({
  realtime: () => ({ on: vi.fn(), off: vi.fn() }),
  ask: () => Promise.resolve({ ok: true }),
  closeRealtime: vi.fn(),
}));
vi.mock('../features/tracking/LiveMap', () => ({ LiveMap: () => <div>carte</div> }));

import { AppRouter } from './router';
import { AppProviders } from './providers';
import App from './App';

const routes = () => ({
  'GET /api/restaurants': [restaurant()],
  'GET /api/promos/welcome': { code: 'X', percent_off: 10, available: false, eligible: false },
  'GET /api/reviews/summary': [],
  'GET /api/auth/oauth/providers': [],
  'GET /api/notifications': { items: [], unread: 0 },
  'GET /api/analytics/network': { period_days: 30, revenue_cents: 0, orders_count: 0, cancelled_count: 0, average_basket_cents: 0, orders_by_status: {}, revenue_by_day: [], top_dishes: [], top_restaurants: [], computed_at: '', restaurant_id: null, restaurant_name: null },
});

function mountRouter(route: string) {
  return render(
    <QueryClientProvider client={newQueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <AppRouter />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => mockFetch(routes()));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useCartStore.getState().clear();
});

describe('AppRouter', () => {
  it('sert l\'accueil public avec la liste des restaurants', async () => {
    mountRouter('/');
    expect(await screen.findByText('Bienvenue chez Good Food !')).toBeTruthy();
  });

  it('sert une page publique dans la boutique', async () => {
    mountRouter('/about');
    expect(await screen.findByRole('heading', { level: 1, name: 'À propos de Good Food' })).toBeTruthy();
  });

  it('sert la page de connexion hors boutique', async () => {
    mountRouter('/login');
    expect(await screen.findByRole('button', { name: /Se connecter/ })).toBeTruthy();
  });

  it('une route inconnue ramène à l\'accueil', async () => {
    mountRouter('/n-importe-quoi');
    expect(await screen.findByText('Bienvenue chez Good Food !')).toBeTruthy();
  });

  it('une page protégée renvoie un visiteur vers la connexion', async () => {
    mountRouter('/orders');
    expect(await screen.findByRole('button', { name: /Se connecter/ })).toBeTruthy();
  });

  it('un client ne passe pas dans le portail siège et retrouve l\'accueil client', async () => {
    signIn(['user']);
    mountRouter('/admin');
    expect(await screen.findByText('Bienvenue chez Good Food !')).toBeTruthy();
  });

  it('le siège ouvre son tableau de bord', async () => {
    signIn(['admin'], { tenantId: null });
    mountRouter('/admin');
    expect(await screen.findByText('Portail Siège')).toBeTruthy();
    expect(await screen.findByText('Vue globale du réseau de franchises')).toBeTruthy();
  });

  it('un gérant ouvre son portail franchisé', async () => {
    signIn(['manager']);
    mountRouter('/portal/suppliers');
    expect(await screen.findByText('Portail Franchisé')).toBeTruthy();
  });

  it('un livreur ouvre son espace', async () => {
    signIn(['livreur']);
    mountRouter('/courier');
    expect(await screen.findByText('Espace livreur')).toBeTruthy();
  });
});

describe('App', () => {
  it('assemble fournisseurs, routes, assistant et notifications', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(await screen.findByText('Bienvenue chez Good Food !')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ouvrir le chat' })).toBeTruthy());
  });

  it('AppProviders fournit le routeur et le cache de requêtes', async () => {
    window.history.pushState({}, '', '/about');
    render(
      <AppProviders>
        <p>contenu enfant</p>
      </AppProviders>,
    );
    expect(screen.getByText('contenu enfant')).toBeTruthy();
  });
});

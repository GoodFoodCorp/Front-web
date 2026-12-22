import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { mockFetch } from '../test/fetchMock';
import { newQueryClient } from '../test/render';
import { dish, dishDto, restaurant, signIn, signOut } from '../test/fixtures';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useNotificationStore } from '../features/notifications/notificationStore';
import { StorefrontLayout } from './StorefrontLayout';
import { AdminLayout } from './AdminLayout';
import { PortalLayout } from './PortalLayout';

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function mount(layout: React.ReactElement, route = '/') {
  return render(
    <QueryClientProvider client={newQueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route element={layout}>
            <Route path="*" element={<Where />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const where = () => screen.getByTestId('where').textContent;

const baseRoutes = () => ({
  'GET /api/restaurants': [restaurant(), restaurant({ id: 'r2', name: 'Pizzeria Roma', city: 'Rome' })],
  'GET /api/menu/search': [dishDto({ name: 'Pizza Margherita', price_cents: 900 })],
  'GET /api/notifications': { items: [], unread: 0 },
  'POST /api/auth/logout': null,
});

beforeEach(() => useCartStore.getState().clear());
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useCartStore.getState().clear();
  useNotificationStore.setState({ items: [], toasts: [], ownerId: null });
});

describe('StorefrontLayout', () => {
  it('affiche le contenu, le pied de page et mène à la connexion pour un visiteur', async () => {
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />, '/restaurants');
    expect(where()).toBe('/restaurants');
    expect(screen.getAllByAltText('Good Food').length).toBe(2);
    await userEvent.click(screen.getByRole('button', { name: 'Compte' }));
    expect(where()).toBe('/login');
  });

  it('le panier affiche le nombre d\'articles et ouvre la page panier', async () => {
    useCartStore.getState().add(dish(), { id: 'r1', name: 'GoodFood Lyon' });
    useCartStore.getState().add(dish(), { id: 'r1', name: 'GoodFood Lyon' });
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    const cart = screen.getByRole('button', { name: 'Panier' });
    expect(cart.textContent).toBe('2');
    await userEvent.click(cart);
    expect(where()).toBe('/cart');
  });

  it('suggère restaurants et plats pendant la frappe', async () => {
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    await userEvent.type(screen.getByLabelText('Rechercher un plat ou un restaurant'), 'pizz');
    expect(await screen.findByText('Pizzeria Roma')).toBeTruthy();
    expect(await screen.findByText('Pizza Margherita')).toBeTruthy();
    await userEvent.click(screen.getByText('Pizzeria Roma'));
    expect(where()).toBe('/restaurants/r2');
  });

  it('un plat suggéré ouvre les résultats de recherche', async () => {
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    await userEvent.type(screen.getByLabelText('Rechercher un plat ou un restaurant'), 'pizz');
    await userEvent.click(await screen.findByText('Pizza Margherita'));
    expect(where()).toBe('/search?q=Pizza%20Margherita');
  });

  it('valide la recherche avec Entrée et propose tous les résultats', async () => {
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    const input = screen.getByLabelText('Rechercher un plat ou un restaurant');
    await userEvent.type(input, 'pizz{Enter}');
    expect(where()).toBe('/search?q=pizz');
  });

  it('annonce l\'absence de résultat et se ferme avec Échap', async () => {
    mockFetch({ ...baseRoutes(), 'GET /api/menu/search': [], 'GET /api/restaurants': [] });
    mount(<StorefrontLayout />);
    const input = screen.getByLabelText('Rechercher un plat ou un restaurant');
    await userEvent.type(input, 'zzzz');
    expect(await screen.findByText(/Aucun résultat pour « zzzz »/)).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByText(/Aucun résultat pour/)).toBeNull();
  });

  it('le menu du compte propose les portails selon les rôles et déconnecte', async () => {
    signIn(['user', 'manager', 'admin', 'livreur'], { email: 'multi@example.com' });
    const f = mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    await userEvent.click(screen.getByRole('button', { name: 'Compte' }));
    expect(screen.getByText('multi@example.com')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Portail franchisé/ }).getAttribute('href')).toBe('/portal');
    expect(screen.getByRole('link', { name: /Portail siège/ }).getAttribute('href')).toBe('/admin');
    expect(screen.getByRole('link', { name: /Espace livreur/ }).getAttribute('href')).toBe('/courier');
    await userEvent.click(screen.getByRole('link', { name: /Mes commandes/ }));
    expect(where()).toBe('/orders');
    await userEvent.click(screen.getByRole('button', { name: 'Compte' }));
    await userEvent.click(screen.getByRole('button', { name: /Déconnexion/ }));
    await waitFor(() => expect(useAuthStore.getState().userId).toBeNull());
    await waitFor(() => expect(f.find('POST', '/api/auth/logout')).toHaveLength(1));
  });

  it('un client simple ne voit aucun portail', async () => {
    signIn(['user']);
    mockFetch(baseRoutes());
    mount(<StorefrontLayout />);
    await userEvent.click(screen.getByRole('button', { name: 'Compte' }));
    expect(screen.queryByRole('link', { name: /Portail/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Réservations/ })).toBeTruthy();
  });
});

describe('BackOffice layouts', () => {
  beforeEach(() => signIn(['admin'], { tenantId: null, email: 'siege@example.com' }));

  it('le portail siège liste ses rubriques et navigue', async () => {
    mockFetch(baseRoutes());
    mount(<AdminLayout />, '/admin');
    expect(screen.getByText('Portail Siège')).toBeTruthy();
    const nav = screen.getByRole('navigation');
    expect(within(nav).getAllByRole('link')).toHaveLength(8);
    await userEvent.click(within(nav).getByRole('link', { name: /Promotions/ }));
    expect(where()).toBe('/admin/promotions');
    expect(screen.getByText('siege@example.com')).toBeTruthy();
  });

  it('le portail franchisé a ses propres rubriques et un lien vers le site', async () => {
    mockFetch(baseRoutes());
    mount(<PortalLayout />, '/portal');
    expect(screen.getByText('Portail Franchisé')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Fournisseurs/ }).getAttribute('href')).toBe('/portal/suppliers');
    await userEvent.click(screen.getByRole('link', { name: /Voir le site/ }));
    expect(where()).toBe('/');
  });

  it('le tiroir mobile s\'ouvre, se ferme et la déconnexion vide la session', async () => {
    const f = mockFetch(baseRoutes());
    mount(<AdminLayout />, '/admin');
    const aside = document.querySelector('aside') as HTMLElement;
    expect(aside.className).toContain('-translate-x-full');
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(aside.className).toContain('translate-x-0');
    await userEvent.click(within(aside).getAllByRole('button', { name: 'Fermer le menu' })[0]);
    expect(aside.className).toContain('-translate-x-full');
    await userEvent.click(screen.getByTitle('Se déconnecter'));
    await waitFor(() => expect(useAuthStore.getState().userId).toBeNull());
    await waitFor(() => expect(f.find('POST', '/api/auth/logout')).toHaveLength(1));
  });
});

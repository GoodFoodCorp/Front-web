import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { dish, dishDto, planDto, restaurant, reviewSummary, signIn, signOut } from '../test/fixtures';
import { useCartStore } from '../store/cartStore';
import { RestaurantMenuPage } from './RestaurantMenuPage';

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /api/restaurants': [restaurant()],
  'GET /api/menu': [
    dishDto(),
    dishDto({ id: 'd2', name: 'Salade César', category: 'Salades', description: 'Poulet, parmesan', allergens: ['lait'] }),
  ],
  'GET /api/menu-plans': [planDto(), planDto({ id: 'p2', name: 'Menu caché', available: false })],
  'GET /api/reviews/summary': [reviewSummary()],
  'GET /api/reviews': { ...reviewSummary(), items: [{ id: 'rv1', rating: 5, comment: 'Excellent', ordered_at: '2025-02-01T10:00:00Z', created_at: '2025-02-02T10:00:00Z' }] },
  'GET /api/users/me/favorites': [],
  ...over,
});

beforeEach(() => useCartStore.getState().clear());
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useCartStore.getState().clear();
});

const renderMenu = (search = '') => renderPage(<RestaurantMenuPage />, { route: `/restaurants/r1${search}`, path: '/restaurants/:id' });

describe('RestaurantMenuPage', () => {
  it('affiche la carte, les formules et les horaires', async () => {
    mockFetch(routes());
    renderMenu();
    expect(await screen.findByRole('heading', { name: 'GoodFood Lyon' })).toBeTruthy();
    expect(await screen.findByText('Burger Classic')).toBeTruthy();
    expect(screen.getByText('Menu Duo')).toBeTruthy();
    expect(screen.queryByText('Menu caché')).toBeNull();
    expect(screen.getByText('Salade César')).toBeTruthy();
    expect(screen.getByText(/Prêt en ~15 min/)).toBeTruthy();
    expect(screen.getByText(/Livraison/)).toBeTruthy();
    expect(screen.getByText('Horaires de la semaine')).toBeTruthy();
    expect(screen.getAllByText(/^10.*22/).length).toBeGreaterThan(0);
  });

  it.each([
    ['la photo par défaut du plat', ''],
    ['la photo ajoutée sur le plat', 'data:image/png;base64,AAAA'],
  ])('illustre une formule avec %s qui l\'ouvre', async (_label, image) => {
    mockFetch(routes({ 'GET /api/menu': [dishDto({ image_data_url: image })] }));
    renderMenu();
    await screen.findByText('Menu Duo');
    const formule = screen.getByRole('img', { name: 'Menu Duo' });
    const plat = screen.getByRole('img', { name: 'Burger Classic' });
    expect(formule.style.backgroundImage).toBe(plat.style.backgroundImage);
  });

  it('filtre par catégorie', async () => {
    mockFetch(routes());
    renderMenu();
    await screen.findByText('Burger Classic');
    await userEvent.click(screen.getByRole('tab', { name: 'Salades' }));
    expect(screen.queryByText('Burger Classic')).toBeNull();
    expect(screen.getByText('Salade César')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Formules' }));
    expect(screen.getByText('Menu Duo')).toBeTruthy();
  });

  it('applique la recherche de l\'URL et permet de la retirer', async () => {
    mockFetch(routes());
    renderMenu('?q=parmesan');
    expect(await screen.findByText('Salade César')).toBeTruthy();
    expect(screen.queryByText('Burger Classic')).toBeNull();
    expect(screen.getByText('parmesan', { selector: 'strong' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Voir toute la carte/ }));
    expect(await screen.findByText('Burger Classic')).toBeTruthy();
  });

  it('indique l\'absence de résultat', async () => {
    mockFetch(routes());
    renderMenu('?q=zzzz');
    expect(await screen.findByText('Aucun résultat')).toBeTruthy();
  });

  it('affiche une carte vide', async () => {
    mockFetch(routes({ 'GET /api/menu': [], 'GET /api/menu-plans': [] }));
    renderMenu();
    expect(await screen.findByText('Menu vide')).toBeTruthy();
  });

  it('ajoute au panier et propose d\'ouvrir le panier', async () => {
    mockFetch(routes());
    renderMenu();
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter Burger Classic au panier' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter Burger Classic au panier' }));
    expect(useCartStore.getState().count()).toBe(2);
    expect(screen.getByText('2 articles')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Voir mon panier/ }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });

  it('demande confirmation avant de vider un panier d\'un autre restaurant', async () => {
    useCartStore.getState().add(dish({ id: 'x', name: 'Pizza', restaurantId: 'r9' }), { id: 'r9', name: 'Autre resto' });
    mockFetch(routes());
    renderMenu();
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter Burger Classic au panier' }));
    expect(await screen.findByText('Commencer un nouveau panier ?')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Garder mon panier' }));
    expect(useCartStore.getState().restaurantId).toBe('r9');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter Burger Classic au panier' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vider et ajouter' }));
    expect(useCartStore.getState().restaurantId).toBe('r1');
    expect(useCartStore.getState().lines).toHaveLength(1);
  });

  it('un restaurant fermé bloque l\'ajout au panier', async () => {
    mockFetch(routes({ 'GET /api/restaurants': [restaurant({ isOpenNow: false, openState: 'CLOSED_BY_RESTAURANT', acceptingOrders: false })] }));
    renderMenu();
    expect((await screen.findAllByText(/fermé temporairement/)).length).toBeGreaterThan(0);
    expect((await screen.findByRole('button', { name: 'Ajouter Burger Classic au panier' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    ['NO_HOURS', /pas encore communiqué ses horaires/],
    ['INACTIVE', /ne prend pas de commandes pour le moment/],
  ] as const)('explique la fermeture (%s)', async (openState, message) => {
    mockFetch(routes({ 'GET /api/restaurants': [restaurant({ isOpenNow: false, openState })] }));
    renderMenu();
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(message);
  });

  it('un client connecté peut ajouter un plat en favori', async () => {
    signIn();
    const f = mockFetch(routes({ 'POST /api/users/me/favorites': { id: 'f1', kind: 'dish', target_id: 'd1', created_at: '2025-01-01T00:00:00Z' } }));
    renderMenu();
    await screen.findByText('Burger Classic');
    const hearts = await screen.findAllByRole('button', { name: /favori/i });
    await userEvent.click(hearts[hearts.length - 1]);
    await waitFor(() => expect(f.find('POST', '/api/users/me/favorites')).toHaveLength(1));
  });
});

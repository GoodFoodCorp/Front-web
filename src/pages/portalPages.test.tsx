import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { dishDto, metricsDto, order, restaurant, signIn, signOut, stockItem } from '../test/fixtures';
import { useLocationStore } from '../store/locationStore';
import { SearchPage } from './SearchPage';
import { PortalOrdersPage } from './PortalOrdersPage';
import { DashboardPage } from './DashboardPage';

afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useLocationStore.getState().setPlace(null);
});

describe('SearchPage', () => {
  const routes = (over: Record<string, unknown> = {}) => ({
    'GET /api/restaurants': [
      restaurant(),
      restaurant({ id: 'r2', name: 'Pizzeria Roma', city: 'Rome', isOpenNow: false, openState: 'OUTSIDE_HOURS' }),
      ...Array.from({ length: 4 }, (_, i) => restaurant({ id: `x${i}`, name: `Annexe ${i}`, city: 'Lyon' })),
    ],
    'GET /api/menu/search': [
      dishDto({ id: 'g1', name: 'Pizza Margherita', is_global: true, category: 'Pizzas', description: 'Tomate, mozzarella' }),
    ],
    ...over,
  });

  it('invite à taper au moins deux lettres', async () => {
    mockFetch(routes());
    renderPage(<SearchPage />, { route: '/search', path: '/search' });
    expect(screen.getByText('Que cherchez-vous ?')).toBeTruthy();
  });

  it('cherche restaurants et plats, avec les restaurants qui servent le plat', async () => {
    const f = mockFetch(routes());
    renderPage(<SearchPage />, { route: '/search?q=pizz', path: '/search' });
    expect(await screen.findByText('Restaurants (1)')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Pizzeria Roma/ }).getAttribute('href')).toBe('/restaurants/r2');
    expect(await screen.findByText('Plats (1)')).toBeTruthy();
    expect(screen.getByText(/Dans 6 restaurants, à partir de/)).toBeTruthy();
    expect(f.calls.some((c) => c.path === '/api/menu/search' && c.search.includes('q=pizz'))).toBe(true);
    expect(screen.getAllByRole('link', { name: /Commander Pizza Margherita chez/ })).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Voir les 6 restaurants' }));
    expect(screen.getAllByRole('link', { name: /Commander Pizza Margherita chez/ })).toHaveLength(6);
    expect(screen.getByText(/fermé pour le moment/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Voir moins' }));
    expect(screen.getAllByRole('link', { name: /Commander Pizza Margherita chez/ })).toHaveLength(4);
  });

  it('suit la saisie et met l\'adresse à jour', async () => {
    const f = mockFetch(routes());
    renderPage(<SearchPage />, { route: '/search', path: '/search' });
    await userEvent.type(screen.getByLabelText('Rechercher un plat ou un restaurant'), 'lyon');
    expect(await screen.findByText('Restaurants (5)')).toBeTruthy();
    await waitFor(() => expect(f.calls.some((c) => c.path === '/api/menu/search' && c.search.includes('q=lyon'))).toBe(true));
  });

  it('annonce l\'absence de résultat', async () => {
    mockFetch(routes({ 'GET /api/menu/search': [] }));
    renderPage(<SearchPage />, { route: '/search?q=zzzz', path: '/search' });
    expect(await screen.findByText('Aucun résultat pour « zzzz »')).toBeTruthy();
  });

  it('rappelle le lieu choisi pour classer par distance', async () => {
    useLocationStore.getState().setPlace({ label: 'Paris 75006', lat: 48.85, lng: 2.33 });
    mockFetch(routes());
    renderPage(<SearchPage />, { route: '/search?q=pizz', path: '/search' });
    expect(await screen.findByText(/du plus proche au plus loin de Paris 75006/)).toBeTruthy();
    expect((await screen.findAllByText(/\d+ km/, { selector: 'span' })).length).toBeGreaterThan(0);
  });
});

describe('PortalOrdersPage', () => {
  beforeEach(() => signIn(['manager']));
  const delivery = { _id: 'dl1', orderId: 'o2', customerId: 'u', restaurantId: 'r1', livreurId: 'l1', status: 'IN_TRANSIT', pickup: { address: 'a', lat: 1, lng: 1 }, dropoff: { address: 'b', lat: 1, lng: 1 }, assignedAt: null, pickedUpAt: null, deliveredAt: null, estimatedDeliveryTime: null, courierFeeCents: 300 };
  const orders = () => [
    order({ id: 'ord00001', status: 'CONFIRMED', tip_cents: 100, items: [{ id: 'i1', menu_item_id: 'd1', menu_item_name: 'Burger', quantity: 2, unit_price_cents: 1200, special_instructions: 'sans oignon' }] }),
    order({ id: 'ord00002', status: 'IN_PREPARATION' }),
    order({ id: 'ord00003', status: 'READY_FOR_PICKUP', fulfillment: 'PICKUP' }),
    order({ id: 'ord00004', status: 'IN_DELIVERY' }),
  ];
  const routes = (over: Record<string, unknown> = {}) => ({
    'GET /api/orders': orders(),
    'GET /api/deliveries/ord00004': { delivery: { ...delivery, orderId: 'ord00004' }, lastPosition: null },
    ...over,
  });

  it('liste les commandes en cours et leur prochaine étape', async () => {
    const f = mockFetch(routes({ 'PATCH /api/orders/ord00001/status': order(), 'PATCH /api/orders/ord00002/status': order(), 'PATCH /api/orders/ord00003/status': order() }));
    renderPage(<PortalOrdersPage />);
    expect(await screen.findByText('#ord00001')).toBeTruthy();
    expect(screen.getByText(/sans oignon/)).toBeTruthy();
    expect(f.calls[0].search).toContain('restaurantId=r1');
    expect(f.calls[0].search).toContain('status=CONFIRMED,IN_PREPARATION,READY_FOR_PICKUP,IN_DELIVERY');
    await userEvent.click(screen.getByRole('button', { name: 'Démarrer la préparation' }));
    await waitFor(() => expect(f.find('PATCH', '/api/orders/ord00001/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/orders/ord00001/status')[0].body).toEqual({ status: 'IN_PREPARATION' });
    await userEvent.click(screen.getByRole('button', { name: 'Prête pour le livreur' }));
    await waitFor(() => expect(f.find('PATCH', '/api/orders/ord00002/status')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Remise au client' }));
    await waitFor(() => expect(f.find('PATCH', '/api/orders/ord00003/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/orders/ord00003/status')[0].body).toEqual({ status: 'DELIVERED' });
  });

  it('refuse une commande avec un motif', async () => {
    const f = mockFetch(routes({ 'POST /api/orders/ord00001/cancel': order({ status: 'CANCELLED' }) }));
    renderPage(<PortalOrdersPage />);
    await screen.findByText('#ord00001');
    await userEvent.click(screen.getAllByRole('button', { name: 'Annuler' })[0]);
    await userEvent.click(await screen.findByLabelText('Produit en rupture'));
    const confirm = screen.getAllByRole('button', { name: 'Annuler la commande' });
    await userEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(f.find('POST', '/api/orders/ord00001/cancel')).toHaveLength(1));
    expect(f.find('POST', '/api/orders/ord00001/cancel')[0].body).toMatchObject({ reason: 'ITEM_UNAVAILABLE' });
  });

  it('montre l\'erreur d\'une transition refusée', async () => {
    mockFetch(routes({ 'PATCH /api/orders/ord00001/status': new Response('{"error":"x"}', { status: 409 }) }));
    renderPage(<PortalOrdersPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Démarrer la préparation' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
  });

  it('onglet des commandes terminées, avec motif d\'annulation', async () => {
    const f = mockFetch(routes({
      'GET /api/orders': [order({ id: 'ord00009', status: 'CANCELLED', cancellation: { by: 'CUSTOMER', reason: 'CHANGED_MIND', comment: 'trop long' } })],
    }));
    renderPage(<PortalOrdersPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Terminées' }));
    expect(await screen.findByText(/J’ai changé d’avis/)).toBeTruthy();
    expect(screen.getByText(/« trop long »/)).toBeTruthy();
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('status=DELIVERED,CANCELLED'))).toBe(true));
  });

  it('affiche l\'état vide', async () => {
    mockFetch(routes({ 'GET /api/orders': [] }));
    renderPage(<PortalOrdersPage />);
    expect(await screen.findByText('Aucune commande en cours')).toBeTruthy();
  });

  it('charge la page suivante', async () => {
    const page = Array.from({ length: 20 }, (_, i) => order({ id: `ordp${String(i).padStart(4, '0')}`, status: 'CONFIRMED' }));
    const f = mockFetch(routes({ 'GET /api/orders': (url: URL) => (url.searchParams.get('offset') === '0' ? page : []) }));
    renderPage(<PortalOrdersPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Afficher plus de commandes' }));
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('offset=20'))).toBe(true));
  });
});

describe('DashboardPage', () => {
  beforeEach(() => signIn(['manager']));

  it('affiche les indicateurs du restaurant, le stock et les commandes à préparer', async () => {
    const f = mockFetch({
      'GET /api/analytics/restaurant': metricsDto(),
      'GET /api/stocks': [stockItem({ isBelowMinimum: true }), stockItem({ id: 's2', isBelowMinimum: true }), stockItem({ id: 's3' })],
      'GET /api/restaurants': [restaurant()],
    });
    renderPage(<DashboardPage />);
    expect(await screen.findByText('Total des ventes')).toBeTruthy();
    expect(screen.getByText("Prix moyen d'un panier")).toBeTruthy();
    expect(await screen.findByText(/articles/)).toBeTruthy();
    expect(screen.getByText('4', { selector: 'span.text-brand' })).toBeTruthy();
    expect(await screen.findByText('GoodFood Lyon')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '90 jours' }));
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('days=90'))).toBe(true));
  });

  it('indique quand tous les stocks sont suffisants', async () => {
    mockFetch({ 'GET /api/analytics/restaurant': metricsDto({ orders_by_status: { CONFIRMED: 1 } }), 'GET /api/stocks': [stockItem()], 'GET /api/restaurants': [restaurant()] });
    renderPage(<DashboardPage />);
    expect(await screen.findByText(/Tous les stocks sont au-dessus du seuil/)).toBeTruthy();
    expect(screen.getByText(/commande payée attend/)).toBeTruthy();
  });

  it('signale des indicateurs indisponibles', async () => {
    mockFetch({ 'GET /api/analytics/restaurant': new Response('{"error":"x"}', { status: 500 }), 'GET /api/stocks': [], 'GET /api/restaurants': [] });
    renderPage(<DashboardPage />);
    expect(await screen.findByText('Indicateurs indisponibles')).toBeTruthy();
  });
});

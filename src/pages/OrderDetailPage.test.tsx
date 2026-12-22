import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { order, restaurant, signIn, signOut } from '../test/fixtures';

vi.mock('../services/realtime', () => ({
  realtime: () => ({ on: vi.fn(), off: vi.fn() }),
  ask: () => Promise.resolve({ ok: true }),
  closeRealtime: vi.fn(),
}));
vi.mock('../features/tracking/LiveMap', () => ({
  LiveMap: ({ towards }: { towards: string }) => <div data-testid="live-map">carte vers {towards}</div>,
}));

import { OrderDetailPage } from './OrderDetailPage';

const geo = { address: '1 rue du Resto', lat: 45.7, lng: 4.8 };
const delivery = (over: Record<string, unknown> = {}) => ({
  _id: 'dl1',
  orderId: 'o1',
  customerId: 'u1',
  restaurantId: 'r1',
  livreurId: 'l1',
  status: 'ASSIGNED',
  pickup: geo,
  dropoff: { address: '2 rue Victor Hugo', lat: 45.8, lng: 4.9 },
  assignedAt: null,
  pickedUpAt: null,
  deliveredAt: null,
  estimatedDeliveryTime: null,
  courierFeeCents: 400,
  ...over,
});

const routes = (extra: Record<string, unknown> = {}) => ({
  'GET /api/restaurants/r1': restaurant(),
  'GET /api/payments/methods': [],
  'GET /api/orders/o1/review': new Response('', { status: 404 }),
  ...extra,
});

beforeEach(() => signIn(['user']));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const renderDetail = (state?: unknown) =>
  renderPage(<OrderDetailPage />, { route: { pathname: '/orders/o1', state }, path: '/orders/:id' });

describe('OrderDetailPage', () => {
  it('indique une commande introuvable', async () => {
    mockFetch({ 'GET /api/orders/o1': new Response(JSON.stringify({ error: 'order not found' }), { status: 404 }) });
    renderDetail();
    expect(await screen.findByText('Commande introuvable.')).toBeTruthy();
  });

  it('détaille la commande, la progression et la facture', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'CONFIRMED', confirmed_at: '2025-03-01T12:05:00Z', discount_cents: 200, promo_code: 'BIENVENUE', tip_cents: 100 }),
    }));
    renderDetail({ justPaid: true, cardSaved: true });
    expect(await screen.findByText('Commande #o1')).toBeTruthy();
    expect(screen.getByText('Paiement confirmé !')).toBeTruthy();
    expect(screen.getByText(/Votre carte est enregistrée/)).toBeTruthy();
    expect(await screen.findByText(/GoodFood Lyon/)).toBeTruthy();
    expect(screen.getByText('Réduction (BIENVENUE)')).toBeTruthy();
    expect(screen.getByText('Pourboire')).toBeTruthy();
    expect(screen.getByText('Frais de livraison')).toBeTruthy();
    expect(screen.getByText('2 rue Victor Hugo, Lyon')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voir la facture/ }).getAttribute('href')).toContain('/api/orders/o1/invoice');
    expect(screen.getAllByText('Confirmée').length).toBeGreaterThan(1);
  });

  it('signale une carte non enregistrée après paiement', async () => {
    mockFetch(routes({ 'GET /api/orders/o1': order({ status: 'CONFIRMED' }) }));
    renderDetail({ justPaid: true, cardSaved: false });
    expect(await screen.findByText(/n'a pas pu être enregistrée/)).toBeTruthy();
  });

  it('commande à emporter : pas de livraison', async () => {
    mockFetch(routes({ 'GET /api/orders/o1': order({ status: 'IN_PREPARATION', fulfillment: 'PICKUP' }) }));
    renderDetail();
    expect(await screen.findByText('À retirer au restaurant')).toBeTruthy();
    expect(screen.queryByText('Livraison', { selector: 'h2' })).toBeNull();
  });

  it('paie une commande en attente avec la carte par défaut', async () => {
    const f = mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'PAYMENT_PENDING' }),
      'POST /api/orders/o1/payment-intent': { intent_id: 'pi', amount_cents: 2400, currency: 'eur' },
      'POST /api/orders/o1/confirm': order({ status: 'CONFIRMED' }),
    }));
    renderDetail();
    expect(await screen.findByRole('heading', { name: 'Paiement en attente' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Payer/ }));
    await waitFor(() => expect(f.find('POST', '/api/orders/o1/confirm')).toHaveLength(1));
    expect(f.find('POST', '/api/orders/o1/payment-intent')[0].body).toEqual({ payment_method_id: '' });
  });

  it('affiche l\'erreur d\'un paiement refusé', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'PLACED' }),
      'POST /api/orders/o1/payment-intent': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }),
    }));
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: /Payer/ }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
  });

  it('annule la commande avec un motif', async () => {
    const f = mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'CONFIRMED' }),
      'POST /api/orders/o1/cancel': order({ status: 'CANCELLED' }),
    }));
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la commande' }));
    await userEvent.click(await screen.findByLabelText('J’ai changé d’avis'));
    const confirm = screen.getAllByRole('button', { name: 'Annuler la commande' });
    await userEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(f.find('POST', '/api/orders/o1/cancel')).toHaveLength(1));
    expect(f.find('POST', '/api/orders/o1/cancel')[0].body).toMatchObject({ reason: 'CHANGED_MIND' });
  });

  it('affiche l\'annulation décidée par le restaurant', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'CANCELLED', cancellation: { by: 'RESTAURANT', reason: 'ITEM_UNAVAILABLE', comment: 'plus de pain' } }),
    }));
    renderDetail();
    expect(await screen.findByText(/Produit en rupture/)).toBeTruthy();
    expect(screen.getByText('« plus de pain »')).toBeTruthy();
    expect(screen.queryByText('Confirmée')).toBeNull();
  });

  it('cherche un livreur tant que la livraison n\'est pas attribuée', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'IN_PREPARATION' }),
      'GET /api/deliveries/o1': { delivery: delivery({ status: 'UNASSIGNED', livreurId: null, estimatedDeliveryTime: '2025-03-01T12:40:00Z' }), lastPosition: null, handoverCode: '4321' },
    }));
    renderDetail();
    expect(await screen.findByText(/Nous cherchons un livreur/)).toBeTruthy();
    expect(screen.getByText('4321')).toBeTruthy();
    expect(screen.getByText(/Arrivée estimée vers/)).toBeTruthy();
  });

  it('suit le livreur en route avec la carte', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'IN_DELIVERY' }),
      'GET /api/deliveries/o1': { delivery: delivery({ status: 'IN_TRANSIT' }), lastPosition: { lat: 45.75, lng: 4.85, timestamp: '2025-03-01T12:20:00Z' }, handoverCode: '1234' },
      'GET /api/deliveries/dl1/route': { route: null, etaAt: new Date(Date.now() + 8 * 60_000).toISOString(), remainingKm: 1.5 },
    }));
    renderDetail();
    expect(await screen.findByText('Votre livreur arrive')).toBeTruthy();
    expect(screen.getByTestId('live-map').textContent).toContain('customer');
    expect(await screen.findByText(/dans \d+ min/)).toBeTruthy();
  });

  it('livrée : avis sur le restaurant et note du livreur', async () => {
    const f = mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'DELIVERED' }),
      'GET /api/deliveries/o1': { delivery: delivery({ status: 'DELIVERED', deliveredAt: '2025-03-01T12:50:00Z' }), lastPosition: null },
      'POST /api/deliveries/dl1/rating': delivery({ status: 'DELIVERED', rating: 5 }),
    }));
    renderDetail();
    expect(await screen.findByText(/Livrée le/)).toBeTruthy();
    expect(await screen.findByText('Comment s’est passée la livraison ?')).toBeTruthy();
    const submit = screen.getByRole('button', { name: 'Envoyer ma note' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await userEvent.click(screen.getAllByLabelText(/5 étoiles/)[1]);
    await userEvent.click(submit);
    await waitFor(() => expect(f.find('POST', '/api/deliveries/dl1/rating')).toHaveLength(1));
    expect(f.find('POST', '/api/deliveries/dl1/rating')[0].body).toEqual({ rating: 5 });
  });

  it('livrée : affiche la note déjà donnée', async () => {
    mockFetch(routes({
      'GET /api/orders/o1': order({ status: 'DELIVERED' }),
      'GET /api/deliveries/o1': { delivery: delivery({ status: 'DELIVERED', deliveredAt: '2025-03-01T12:50:00Z', rating: 4 }), lastPosition: null },
    }));
    renderDetail();
    expect(await screen.findByText('Votre note pour le livreur')).toBeTruthy();
  });
});

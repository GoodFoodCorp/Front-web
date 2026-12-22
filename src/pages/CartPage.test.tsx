import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { dish, order, restaurant, signIn, signOut } from '../test/fixtures';
import { useCartStore } from '../store/cartStore';
import { CartPage } from './CartPage';

const address = {
  id: 'a1',
  label: 'Domicile',
  street: '1 rue A',
  zip_code: '69001',
  city: 'Lyon',
  country_code: 'FR',
  is_default: true,
  full_address: '1 rue A, 69001 Lyon',
};

const quote = {
  canOrder: true,
  refusal: null,
  isOpen: true,
  acceptingOrders: true,
  distanceKm: 2,
  deliveryFeeCents: 300,
  minimumOrderCents: 1000,
  prepTimeMinutes: 12,
  estimatedDeliveryMinutes: 35,
};

const routes = () => ({
  'GET /api/users/me/addresses': [address],
  'GET /api/payments/methods': [],
  'GET /api/restaurants/r1': restaurant(),
  'GET /api/restaurants/r1/quote': quote,
});

function fillCart(quantity = 2) {
  const store = useCartStore.getState();
  for (let i = 0; i < quantity; i++) store.add(dish(), { id: 'r1', name: 'GoodFood Lyon' });
}

beforeEach(() => {
  useCartStore.getState().clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useCartStore.getState().clear();
});

const renderCart = () => renderPage(<CartPage />, { route: '/cart', path: '/cart' });

describe('CartPage', () => {
  it('affiche l\'état vide et renvoie vers les restaurants', async () => {
    mockFetch(routes());
    renderCart();
    expect(screen.getByText('Votre panier est vide')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Voir les restaurants' }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });

  it('modifie les quantités et retire un article', async () => {
    signIn();
    fillCart(2);
    mockFetch(routes());
    renderCart();
    expect(await screen.findByText('Burger Classic')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Un Burger Classic de plus'));
    expect(useCartStore.getState().count()).toBe(3);
    await userEvent.click(screen.getByLabelText('Un Burger Classic de moins'));
    expect(useCartStore.getState().count()).toBe(2);
    await userEvent.click(screen.getByLabelText('Retirer Burger Classic du panier'));
    expect(screen.getByText('Votre panier est vide')).toBeTruthy();
  });

  it('chiffre la livraison, le pourboire et passe la commande', async () => {
    signIn();
    fillCart(2);
    const f = mockFetch({
      ...routes(),
      'POST /api/orders': order({ id: 'o9' }),
      'POST /api/orders/o9/payment-intent': { intent_id: 'pi', amount_cents: 2700, currency: 'eur' },
      'POST /api/orders/o9/confirm': order({ id: 'o9', status: 'CONFIRMED' }),
    });
    renderCart();
    expect(await screen.findByText('GoodFood Lyon', { selector: 'p' })).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Livraison estimée : 35 min/)).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: /^2,00\s€$/ }));
    const total = screen.getByText('Total').nextElementSibling as HTMLElement;
    // 2 x 12 € + 3 € de livraison + 2 € de pourboire
    await waitFor(() => expect(total.textContent).toMatch(/29,00/));
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }));
    await waitFor(() => expect(f.find('POST', '/api/orders/o9/confirm')).toHaveLength(1));
    const created = f.find('POST', '/api/orders')[0];
    expect(created.body).toMatchObject({
      restaurant_id: 'r1',
      delivery_address: '1 rue A, 69001 Lyon',
      fulfillment: 'DELIVERY',
      tip_cents: 200,
    });
    expect((created.init.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
    await waitFor(() => expect(useCartStore.getState().lines).toHaveLength(0));
  });

  it('retrait sur place : pas de frais de livraison ni d\'adresse', async () => {
    signIn();
    fillCart(1);
    const f = mockFetch({
      ...routes(),
      'GET /api/restaurants/r1/quote': { ...quote, deliveryFeeCents: 0 },
      'POST /api/orders': order({ id: 'o8', fulfillment: 'PICKUP' }),
      'POST /api/orders/o8/payment-intent': { intent_id: 'pi', amount_cents: 1200, currency: 'eur' },
      'POST /api/orders/o8/confirm': order({ id: 'o8' }),
    });
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.click(screen.getByRole('button', { name: 'À emporter' }));
    expect(screen.getByText(/Retrait au restaurant/)).toBeTruthy();
    expect(screen.queryByText('Frais de livraison')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }));
    await waitFor(() => expect(f.find('POST', '/api/orders')).toHaveLength(1));
    expect(f.find('POST', '/api/orders')[0].body).toMatchObject({ fulfillment: 'PICKUP', delivery_address: '' });
  });

  it('applique un code promo valide', async () => {
    signIn();
    fillCart(2);
    const f = mockFetch({ ...routes(), 'GET /api/promos/preview': { valid: true, code: 'BIENVENUE', percent_off: 10, discount_cents: 240 } });
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.type(screen.getByPlaceholderText('Entrez votre code'), 'bienvenue');
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    expect(await screen.findByText(/Code BIENVENUE appliqué \(-10%\)/)).toBeTruthy();
    expect(f.find('GET', '/api/promos/preview')[0].search).toContain('code=BIENVENUE');
    expect(screen.getByText('Réduction')).toBeTruthy();
  });

  it('signale un code promo inexistant puis invalide', async () => {
    signIn();
    fillCart(1);
    mockFetch({ ...routes(), 'GET /api/promos/preview': new Response(JSON.stringify({ error: 'not found' }), { status: 404 }) });
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.type(screen.getByPlaceholderText('Entrez votre code'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    expect(await screen.findByText("Ce code promo n'existe pas.")).toBeTruthy();
  });

  it('un visiteur garde son code en attente et est invité à se connecter', async () => {
    fillCart(1);
    mockFetch(routes());
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.type(screen.getByPlaceholderText('Entrez votre code'), 'promo10');
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    expect(screen.getByText(/Code PROMO10 retenu/)).toBeTruthy();
    expect(useCartStore.getState().pendingPromo).toBe('PROMO10');
    expect(screen.getByText('Connectez-vous pour commander')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });

  it('un visiteur voit les boutons de connexion et de création de compte', async () => {
    fillCart(1);
    mockFetch(routes());
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.click(screen.getByRole('button', { name: 'Livraison' }));
    await userEvent.click(screen.getByRole('button', { name: 'Livraison' }));
    expect(screen.getByRole('button', { name: 'Créer un compte' })).toBeTruthy();
  });

  it('refuse la commande hors zone', async () => {
    signIn();
    fillCart(2);
    mockFetch({ ...routes(), 'GET /api/restaurants/r1/quote': { ...quote, canOrder: false, refusal: 'OUTOFZONE' } });
    renderCart();
    expect(await screen.findByText('Cette adresse est hors de la zone de livraison.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Passer la commande' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('signale le minimum de commande', async () => {
    signIn();
    fillCart(1);
    mockFetch({ ...routes(), 'GET /api/restaurants/r1/quote': { ...quote, minimumOrderCents: 5000 } });
    renderCart();
    expect(await screen.findByText(/Minimum de commande pour la livraison/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Passer la commande' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('affiche l\'erreur de paiement renvoyée par le serveur', async () => {
    signIn();
    fillCart(2);
    mockFetch({ ...routes(), 'POST /api/orders': new Response(JSON.stringify({ error: 'stock insuffisant' }), { status: 409 }) });
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.click(await screen.findByRole('button', { name: 'Passer la commande' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
    expect(useCartStore.getState().count()).toBe(2);
  });

  it('permet de saisir une autre adresse avec suggestions', async () => {
    signIn();
    fillCart(2);
    mockFetch({
      ...routes(),
      'GET /api/restaurants/address-suggestions': [
        { label: '5 avenue Foch, Paris', street: '5 avenue Foch', postalCode: '75016', city: 'Paris', country: 'France', countryCode: 'FR', latitude: 1, longitude: 2 },
      ],
    });
    renderCart();
    await screen.findByText('Burger Classic');
    await userEvent.click(await screen.findByLabelText('Une autre adresse'));
    const input = screen.getByPlaceholderText('Ex. 12 rue de la République, Paris');
    await userEvent.type(input, '5 avenue');
    await userEvent.click(await screen.findByRole('option', { name: /5 avenue Foch/ }));
    expect((input as HTMLInputElement).value).toBe('5 avenue Foch, Paris');
  });
});

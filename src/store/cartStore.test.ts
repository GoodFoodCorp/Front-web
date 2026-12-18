// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_QUANTITY, useCartStore } from './cartStore';
import type { MenuItem } from '../features/catalog/types/menu.types';

const dish = (id: string, priceCents: number): MenuItem => ({
  id, restaurantId: 'r1', name: id, description: '', priceCents, category: 'Burgers', emoji: '🍔', rating: 5,
  available: true, ingredients: [], allergens: [], isGlobal: false, hiddenForViewer: false, imageUrl: '',
});
const A = { id: 'resto-a', name: 'Résto A' };
const B = { id: 'resto-b', name: 'Résto B' };

const cart = () => useCartStore.getState();

describe('cartStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useCartStore.setState({ restaurantId: null, restaurantName: null, lines: [], pendingPromo: null, draftAddress: null });
  });

  it('adds a dish, then raises its quantity instead of duplicating the line', () => {
    cart().add(dish('d1', 1099), A);
    cart().add(dish('d1', 1099), A);
    cart().add(dish('d2', 500), A);

    expect(cart().lines.map((l) => [l.item.id, l.quantity])).toEqual([['d1', 2], ['d2', 1]]);
    expect(cart().count()).toBe(3);
    expect(cart().totalCents()).toBe(2 * 1099 + 500);
    expect(cart().restaurantName).toBe('Résto A');
  });

  it('is one cart per restaurant: ordering elsewhere starts afresh', () => {
    cart().add(dish('d1', 1099), A);
    cart().add(dish('d1', 1099), A);
    cart().add(dish('d9', 700), B);

    expect(cart().restaurantId).toBe('resto-b');
    expect(cart().lines.map((l) => [l.item.id, l.quantity])).toEqual([['d9', 1]]);
  });

  it(`never goes beyond ${MAX_QUANTITY} of one dish (the limit of order-service)`, () => {
    for (let i = 0; i < MAX_QUANTITY + 10; i++) cart().add(dish('d1', 100), A);
    expect(cart().lines[0].quantity).toBe(MAX_QUANTITY);
    cart().add(dish('d2', 100), A); // other dishes are not blocked
    expect(cart().count()).toBe(MAX_QUANTITY + 1);
  });

  it('decrements, and empties the restaurant with the last dish', () => {
    cart().add(dish('d1', 100), A);
    cart().add(dish('d1', 100), A);
    cart().decrement('d1');
    expect(cart().lines[0].quantity).toBe(1);

    cart().decrement('d1');
    expect(cart().lines).toEqual([]);
    expect(cart().restaurantId).toBeNull();
    expect(cart().restaurantName).toBeNull();
  });

  it('ignores a decrement or removal of a dish that is not in the cart', () => {
    cart().add(dish('d1', 100), A);
    cart().decrement('nope');
    cart().remove('nope');
    expect(cart().count()).toBe(1);
    expect(cart().restaurantId).toBe('resto-a');
  });

  it('removes a whole line, and frees the restaurant when it was the last', () => {
    cart().add(dish('d1', 100), A);
    cart().add(dish('d1', 100), A);
    cart().add(dish('d2', 100), A);
    cart().remove('d1');
    expect(cart().lines.map((l) => l.item.id)).toEqual(['d2']);
    cart().remove('d2');
    expect(cart().restaurantId).toBeNull();
  });

  it('clear forgets the lines, the promo code and the typed address', () => {
    cart().add(dish('d1', 100), A);
    cart().setPendingPromo('ETE10');
    cart().setDraftAddress('10 rue de Rivoli');
    cart().clear();
    expect(cart()).toMatchObject({ lines: [], restaurantId: null, pendingPromo: null, draftAddress: null });
  });

  it('keeps a visitor’s promo code and address until they sign in', () => {
    cart().setPendingPromo('BIENVENUE20');
    cart().setDraftAddress('10 rue de Rivoli');
    expect(cart().pendingPromo).toBe('BIENVENUE20');
    expect(cart().draftAddress).toBe('10 rue de Rivoli');
  });

  it('survives a page reload (persisted under goodfood.cart)', () => {
    cart().add(dish('d1', 1099), A);
    const stored = JSON.parse(localStorage.getItem('goodfood.cart') ?? '{}');
    expect(stored.state.lines[0].item.id).toBe('d1');
    expect(stored.state.restaurantId).toBe('resto-a');
  });

  it('an empty cart costs nothing', () => {
    expect(cart().totalCents()).toBe(0);
    expect(cart().count()).toBe(0);
  });
});

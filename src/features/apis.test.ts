import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../test/fetchMock';
import { payoutsApi } from './payouts/api/payoutsApi';
import { stockApi } from './stock/api/stockApi';
import { suppliersApi } from './suppliers/api/suppliersApi';
import { staffApi } from './staff/api/staffApi';
import { ordersApi } from './orders/api/ordersApi';
import { promosApi } from './promos/api/promosApi';
import { profileApi } from './profile/api/profileApi';
import { deliveryApi } from './delivery/api/deliveryApi';
import { aiSettingsApi } from './chat/api/aiSettingsApi';
import { chatApi } from './chat/api/chatApi';
import { reservationsApi } from './reservations/api/reservationsApi';
import { restaurantsApi } from './restaurants/api/restaurantsApi';
import { reviewsApi } from './reviews/reviewsApi';
import { categoryApi, menuApi, menuPlanApi, recipeApi } from './catalog/api/menuApi';
import { favoritesApi } from './favorites/api/favoritesApi';
import { paymentsApi } from './payments/api/paymentsApi';
import { analyticsApi } from './analytics/api/analyticsApi';

afterEach(() => vi.restoreAllMocks());

type Case = [name: string, run: () => Promise<unknown>, method: string, path: string, body?: unknown];

const cases: Case[] = [
  ['payouts.list', () => payoutsApi.list('pending' as never), 'GET', '/api/courier-profile/admin/withdrawals'],
  ['payouts.markPaid', () => payoutsApi.markPaid('p1'), 'PATCH', '/api/courier-profile/admin/withdrawals/p1/paid'],
  ['stock.list', () => stockApi.list(), 'GET', '/api/stocks'],
  ['stock.get', () => stockApi.get('s1'), 'GET', '/api/stocks/s1'],
  ['stock.create', () => stockApi.create({ name: 'x' } as never), 'POST', '/api/stocks', { name: 'x' }],
  ['stock.update', () => stockApi.update('s1', { name: 'y' } as never), 'PUT', '/api/stocks/s1', { name: 'y' }],
  ['stock.remove', () => stockApi.remove('s1'), 'DELETE', '/api/stocks/s1'],
  ['stock.usage', () => stockApi.usage('s1'), 'GET', '/api/stocks/s1/usage'],
  ['stock.registerMovement', () => stockApi.registerMovement('s1', { delta: 2 } as never), 'POST', '/api/stocks/s1/movements', { delta: 2 }],
  ['stock.listReplenishments', () => stockApi.listReplenishments(), 'GET', '/api/replenishment-requests'],
  ['stock.createReplenishment', () => stockApi.createReplenishment('s1', 5), 'POST', '/api/replenishment-requests', { stockItemId: 's1', quantityRequested: 5 }],
  ['stock.updateReplenishmentStatus', () => stockApi.updateReplenishmentStatus('r1', 'approved'), 'PATCH', '/api/replenishment-requests/r1/status', { status: 'approved' }],
  ['suppliers.list', () => suppliersApi.list(), 'GET', '/api/franchise/suppliers'],
  ['suppliers.create', () => suppliersApi.create({ name: 'F' } as never), 'POST', '/api/franchise/suppliers', { name: 'F' }],
  ['suppliers.remove', () => suppliersApi.remove('f1'), 'DELETE', '/api/franchise/suppliers/f1'],
  ['staff.list', () => staffApi.list(2, 'a b'), 'GET', '/api/admin/users'],
  ['staff.setAccess', () => staffApi.setAccess('u1', 'admin' as never, null), 'PUT', '/api/admin/users/u1/role', { role: 'admin', restaurant_id: '' }],
  ['orders.get', () => ordersApi.get('o1'), 'GET', '/api/orders/o1'],
  ['orders.listMine', () => ordersApi.listMine(), 'GET', '/api/orders'],
  ['orders.cancel', () => ordersApi.cancel('o1', 'r', 'c'), 'POST', '/api/orders/o1/cancel', { reason: 'r', comment: 'c' }],
  ['orders.listByRestaurant', () => ordersApi.listByRestaurant('r1', ['pending' as never]), 'GET', '/api/orders'],
  ['orders.createPaymentIntent', () => ordersApi.createPaymentIntent('o1'), 'POST', '/api/orders/o1/payment-intent', { payment_method_id: '' }],
  ['orders.confirm', () => ordersApi.confirm('o1'), 'POST', '/api/orders/o1/confirm'],
  ['orders.updateStatus', () => ordersApi.updateStatus('o1', 'ready'), 'PATCH', '/api/orders/o1/status', { status: 'ready' }],
  ['promos.list', () => promosApi.list(), 'GET', '/api/promos'],
  ['promos.create', () => promosApi.create({ code: 'A' } as never), 'POST', '/api/promos', { code: 'A' }],
  ['promos.update', () => promosApi.update('p1', { code: 'B' } as never), 'PUT', '/api/promos/p1', { code: 'B' }],
  ['promos.remove', () => promosApi.remove('p1'), 'DELETE', '/api/promos/p1'],
  ['promos.welcome', () => promosApi.welcome(), 'GET', '/api/promos/welcome'],
  ['promos.preview', () => promosApi.preview('A B', 1000), 'GET', '/api/promos/preview'],
  ['profile.export', () => profileApi.exportMyData(), 'GET', '/api/users/me/export'],
  ['profile.me', () => profileApi.me(), 'GET', '/api/users/me'],
  ['profile.update', () => profileApi.update({ firstName: 'a' } as never), 'PUT', '/api/users/me', { firstName: 'a' }],
  ['profile.listAddresses', () => profileApi.listAddresses(), 'GET', '/api/users/me/addresses'],
  ['profile.addAddress', () => profileApi.addAddress({ city: 'x' } as never), 'POST', '/api/users/me/addresses', { city: 'x' }],
  ['profile.deleteAddress', () => profileApi.deleteAddress('a1'), 'DELETE', '/api/users/me/addresses/a1'],
  ['profile.getNotifications', () => profileApi.getNotifications(), 'GET', '/api/users/me/notifications'],
  ['profile.updateNotifications', () => profileApi.updateNotifications({ email: true } as never), 'PUT', '/api/users/me/notifications', { email: true }],
  ['delivery.listAvailable', () => deliveryApi.listAvailable(), 'GET', '/api/deliveries/available'],
  ['delivery.listMine', () => deliveryApi.listMine(), 'GET', '/api/deliveries/mine'],
  ['delivery.accept', () => deliveryApi.accept('d1'), 'POST', '/api/deliveries/d1/accept'],
  ['delivery.release', () => deliveryApi.release('d1'), 'POST', '/api/deliveries/d1/release'],
  ['delivery.pickup', () => deliveryApi.pickup('d1'), 'POST', '/api/deliveries/d1/pickup'],
  ['delivery.dropoff', () => deliveryApi.dropoff('d1', '1234'), 'POST', '/api/deliveries/d1/dropoff', { code: '1234' }],
  ['delivery.rate', () => deliveryApi.rate('d1', 5), 'POST', '/api/deliveries/d1/rating', { rating: 5 }],
  ['delivery.overview', () => deliveryApi.overview(), 'GET', '/api/deliveries/history'],
  ['delivery.profile', () => deliveryApi.profile(), 'GET', '/api/courier-profile'],
  ['delivery.saveProfile', () => deliveryApi.saveProfile({ vehicle: 'bike' } as never), 'PUT', '/api/courier-profile', { vehicle: 'bike' }],
  ['delivery.setAvailability', () => deliveryApi.setAvailability(true), 'PATCH', '/api/courier-profile/availability', { isAvailable: true }],
  ['delivery.requestPayout', () => deliveryApi.requestPayout(), 'POST', '/api/courier-profile/withdrawals'],
  ['delivery.getByOrderId', () => deliveryApi.getByOrderId('o1'), 'GET', '/api/deliveries/o1'],
  ['aiSettings.get', () => aiSettingsApi.get(), 'GET', '/api/chat/admin/settings/'],
  ['aiSettings.save', () => aiSettingsApi.save({ model: 'm' } as never), 'PUT', '/api/chat/admin/settings/', { model: 'm' }],
  ['aiSettings.reset', () => aiSettingsApi.reset(), 'DELETE', '/api/chat/admin/settings/'],
  ['aiSettings.test', () => aiSettingsApi.test(), 'POST', '/api/chat/admin/settings/test'],
  ['chat.sendMessage', () => chatApi.sendMessage({ message: 'hi' } as never), 'POST', '/api/chat/messages', { message: 'hi' }],
  ['reservations.create', () => reservationsApi.create({ guests: 2 } as never), 'POST', '/api/reservations', { guests: 2 }],
  ['reservations.availability', () => reservationsApi.availability('r1', '2026-01-02'), 'GET', '/api/reservations/availability'],
  ['reservations.listMine', () => reservationsApi.listMine(), 'GET', '/api/reservations/mine'],
  ['reservations.listForMyRestaurant', () => reservationsApi.listForMyRestaurant(), 'GET', '/api/reservations/restaurant'],
  ['reservations.updateStatus', () => reservationsApi.updateStatus('v1', 'confirmed' as never), 'PATCH', '/api/reservations/v1/status', { status: 'confirmed' }],
  ['reservations.cancelMine', () => reservationsApi.cancelMine('v1'), 'PATCH', '/api/reservations/v1/cancel'],
  ['restaurants.listAll', () => restaurantsApi.listAll(), 'GET', '/api/restaurants'],
  ['restaurants.get', () => restaurantsApi.get('r1'), 'GET', '/api/restaurants/r1'],
  ['restaurants.create', () => restaurantsApi.create({ name: 'n', slug: 's', address: 'a', city: 'c', plan: 'p' }), 'POST', '/api/restaurants', { name: 'n', slug: 's', address: 'a', city: 'c', plan: 'p' }],
  ['restaurants.update', () => restaurantsApi.update('r1', { name: 'n', address: 'a', city: 'c', isActive: true }), 'PATCH', '/api/restaurants/r1'],
  ['restaurants.updateOperations', () => restaurantsApi.updateOperations('r1', { x: 1 } as never), 'PUT', '/api/restaurants/r1/operations', { x: 1 }],
  ['restaurants.setOrderIntake', () => restaurantsApi.setOrderIntake('r1', false), 'PUT', '/api/restaurants/r1/order-intake', { acceptingOrders: false }],
  ['restaurants.suggestAddresses', () => restaurantsApi.suggestAddresses('rue', { lat: 1, lng: 2 }), 'GET', '/api/restaurants/address-suggestions'],
  ['restaurants.suggestPlaces', () => restaurantsApi.suggestPlaces('café'), 'GET', '/api/restaurants/address-suggestions'],
  ['restaurants.quote', () => restaurantsApi.quote('r1', '1 rue X'), 'GET', '/api/restaurants/r1/quote'],
  ['reviews.ofRestaurant', () => reviewsApi.ofRestaurant('r1', 10), 'GET', '/api/reviews'],
  ['reviews.summaries', () => reviewsApi.summaries(['a', 'b']), 'GET', '/api/reviews/summary'],
  ['reviews.ofOrder', () => reviewsApi.ofOrder('o1'), 'GET', '/api/orders/o1/review'],
  ['reviews.create', () => reviewsApi.create('o1', 4, 'bon'), 'POST', '/api/orders/o1/review', { rating: 4, comment: 'bon' }],
  ['reviews.remove', () => reviewsApi.remove('o1'), 'DELETE', '/api/reviews/o1'],
  ['menu.create', () => menuApi.create({ name: 'p' } as never), 'POST', '/api/menu', { name: 'p' }],
  ['menu.update', () => menuApi.update('m1', { name: 'p' } as never), 'PATCH', '/api/menu/m1', { name: 'p' }],
  ['menu.remove', () => menuApi.remove('m1'), 'DELETE', '/api/menu/m1'],
  ['menu.listMine', () => menuApi.listMine(), 'GET', '/api/menu/manage'],
  ['menu.byRestaurant', () => menuApi.byRestaurant('r1'), 'GET', '/api/menu'],
  ['menu.search', () => menuApi.search('piz za'), 'GET', '/api/menu/search'],
  ['menu.byIds', () => menuApi.byIds(['a', 'b']), 'GET', '/api/menu/by-ids'],
  ['menuPlan.byRestaurant', () => menuPlanApi.byRestaurant('r1'), 'GET', '/api/menu-plans'],
  ['menuPlan.listMine', () => menuPlanApi.listMine(), 'GET', '/api/menu-plans/manage'],
  ['menuPlan.create', () => menuPlanApi.create({ name: 'f' } as never), 'POST', '/api/menu-plans', { name: 'f' }],
  ['menuPlan.update', () => menuPlanApi.update('m1', { name: 'f' } as never), 'PATCH', '/api/menu-plans/m1', { name: 'f' }],
  ['menuPlan.remove', () => menuPlanApi.remove('m1'), 'DELETE', '/api/menu-plans/m1'],
  ['category.list', () => categoryApi.list(), 'GET', '/api/menu-categories'],
  ['category.create', () => categoryApi.create('Desserts'), 'POST', '/api/menu-categories', { name: 'Desserts' }],
  ['category.remove', () => categoryApi.remove('c1'), 'DELETE', '/api/menu-categories/c1'],
  ['favorites.remove', () => favoritesApi.remove('restaurant' as never, 'r1'), 'DELETE', '/api/users/me/favorites/restaurant/r1'],
  ['payments.createCardSetup', () => paymentsApi.createCardSetup(), 'POST', '/api/payments/methods/setup-intent'],
  ['payments.removeMethod', () => paymentsApi.removeMethod('pm1'), 'DELETE', '/api/payments/methods/pm1'],
];

describe('services API : méthode, chemin et corps', () => {
  it.each(cases)('%s', async (_name, run, method, path, body) => {
    const f = mockFetch({ [`${method} ${path}`]: [] });
    // Les routes qui ne renvoient pas un tableau (objets) répondent aussi {} sans lever.
    await run().catch(() => undefined);
    const call = f.last();
    expect(call.method).toBe(method);
    expect(call.path).toBe(path);
    if (body !== undefined) expect(call.body).toEqual(body);
  });
});

describe('services API : paramètres de requête', () => {
  it('encode la recherche du personnel et pagine', async () => {
    const f = mockFetch({ 'GET /api/admin/users': { items: [] } });
    await staffApi.list(2, 'a b');
    expect(f.last().url.searchParams.get('page')).toBe('2');
    expect(f.last().url.searchParams.get('limit')).toBe('25');
    expect(f.last().url.searchParams.get('q')).toBe('a b');
  });

  it('filtre les commandes par statut', async () => {
    const f = mockFetch({ 'GET /api/orders': [] });
    await ordersApi.listByRestaurant('r1', ['pending' as never, 'ready' as never], 10, 20);
    const p = f.last().url.searchParams;
    expect([p.get('restaurantId'), p.get('limit'), p.get('offset'), p.get('status')]).toEqual(['r1', '10', '20', 'pending,ready']);
    await ordersApi.listByRestaurant('r1');
    expect(f.last().url.searchParams.has('status')).toBe(false);
  });

  it('envoie la clé d\'idempotence à la création de commande', async () => {
    const f = mockFetch({ 'POST /api/orders': { id: 'o1' } });
    await ordersApi.create({ items: [] } as never, 'key-1');
    expect((f.last().init.headers as Record<string, string>)['Idempotency-Key']).toBe('key-1');
  });

  it('transmet le moyen de paiement choisi', async () => {
    const f = mockFetch({ 'POST /api/orders/o1/payment-intent': {} });
    await ordersApi.createPaymentIntent('o1', 'pm_1');
    expect(f.last().body).toEqual({ payment_method_id: 'pm_1' });
  });

  it('aperçu de code promo : code encodé et montant', async () => {
    const f = mockFetch({ 'GET /api/promos/preview': {} });
    await promosApi.preview('A B', 1000);
    expect(f.last().url.searchParams.get('code')).toBe('A B');
    expect(f.last().url.searchParams.get('amountCents')).toBe('1000');
  });

  it('suggestions d\'adresses : proximité optionnelle', async () => {
    const f = mockFetch({ 'GET /api/restaurants/address-suggestions': [] });
    await restaurantsApi.suggestAddresses('rue');
    expect(f.last().url.searchParams.has('lat')).toBe(false);
    await restaurantsApi.suggestAddresses('rue', { lat: 1.5, lng: 2.5 });
    expect(f.last().url.searchParams.get('lat')).toBe('1.5');
    await restaurantsApi.suggestPlaces('café');
    expect(f.last().url.searchParams.get('places')).toBe('true');
  });

  it('liste des restaurants : ne garde que les actifs', async () => {
    mockFetch({ 'GET /api/restaurants': [{ id: 'a', isActive: true }, { id: 'b', isActive: false }] });
    expect(await restaurantsApi.list()).toEqual([{ id: 'a', isActive: true }]);
  });

  it('avis : pagination et résumés', async () => {
    const f = mockFetch({ 'GET /api/reviews': {}, 'GET /api/reviews/summary': [] });
    await reviewsApi.ofRestaurant('r1', 20);
    expect(f.last().url.searchParams.get('offset')).toBe('20');
    await reviewsApi.summaries(['a', 'b']);
    expect(f.last().url.searchParams.get('restaurantIds')).toBe('a,b');
  });

  it('stock : filtre par franchise', async () => {
    const f = mockFetch({ 'GET /api/stocks': [] });
    await stockApi.list('t1');
    expect(f.last().url.searchParams.get('tenantId')).toBe('t1');
  });

  it('envoie l\'avatar en multipart', async () => {
    const f = mockFetch({ 'POST /api/users/me/avatar': {} });
    await profileApi.uploadAvatar(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(f.last().body).toBeInstanceOf(FormData);
  });
});

describe('services API : conversion snake_case vers camelCase', () => {
  it('menu : plats, valeurs par défaut et image', async () => {
    mockFetch({
      'GET /api/menu': [
        { id: 'm1', restaurant_id: 'r1', name: 'Pizza', price_cents: 900, is_global: true, hidden_for_viewer: false, image_data_url: 'data:x' },
      ],
    });
    const [item] = await menuApi.byRestaurant('r1');
    expect(item).toMatchObject({ restaurantId: 'r1', priceCents: 900, isGlobal: true, imageUrl: 'data:x', ingredients: [], allergens: [] });
  });

  it('menu : liste vide sans appel réseau pour byIds', async () => {
    const f = mockFetch();
    expect(await menuApi.byIds([])).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('menu : recherche renvoie les restaurants où le plat est masqué', async () => {
    mockFetch({ 'GET /api/menu/search': [{ id: 'm1', name: 'x', hidden_in: ['r2'] }, { id: 'm2', name: 'y' }] });
    const res = await menuApi.search('x');
    expect(res.map((r) => r.hiddenIn)).toEqual([['r2'], []]);
  });

  it('menus composés : plats et image par défaut', async () => {
    mockFetch({ 'GET /api/menu-plans': [{ id: 'p1', restaurant_id: 'r1', price_cents: 1500 }] });
    expect((await menuPlanApi.byRestaurant('r1'))[0]).toMatchObject({ restaurantId: 'r1', priceCents: 1500, dishIds: [], imageUrl: '' });
  });

  it('basculer la disponibilité d\'un plat et d\'un menu', async () => {
    const f = mockFetch({ 'PATCH /api/menu/m1/toggle': { id: 'm1' }, 'PATCH /api/menu-plans/p1/toggle': { id: 'p1' } });
    expect((await menuApi.toggleAvailability('m1')).id).toBe('m1');
    expect((await menuPlanApi.toggleAvailability('p1')).id).toBe('p1');
    expect(f.calls).toHaveLength(2);
  });

  it('recette : lecture et sauvegarde', async () => {
    const f = mockFetch({
      'GET /api/menu/m1/recipe': { lines: [{ stock_item_id: 's1', stock_item_name: 'Farine', unit: 'kg', quantity: 2 }] },
      'PUT /api/menu/m1/recipe': {},
    });
    const lines = await recipeApi.get('m1');
    expect(lines).toEqual([{ stockItemId: 's1', stockItemName: 'Farine', unit: 'kg', quantity: 2 }]);
    await recipeApi.save('m1', lines);
    expect(f.last().body).toEqual({ lines: [{ stock_item_id: 's1', stock_item_name: 'Farine', unit: 'kg', quantity: 2 }] });
  });

  it('recette sans lignes', async () => {
    mockFetch({ 'GET /api/menu/m1/recipe': {} });
    expect(await recipeApi.get('m1')).toEqual([]);
  });

  it('favoris : liste et ajout', async () => {
    const f = mockFetch({
      'GET /api/users/me/favorites': [{ id: 'f1', kind: 'dish', target_id: 't1', created_at: 'd' }],
      'POST /api/users/me/favorites': { id: 'f2', kind: 'restaurant', target_id: 'r1', created_at: 'd' },
    });
    expect(await favoritesApi.list()).toEqual([{ id: 'f1', kind: 'dish', targetId: 't1', createdAt: 'd' }]);
    expect((await favoritesApi.add('restaurant' as never, 'r1')).targetId).toBe('r1');
    expect(f.last().body).toEqual({ kind: 'restaurant', target_id: 'r1' });
  });

  it('paiements : historique et moyens de paiement', async () => {
    const f = mockFetch({
      'GET /api/payments/me': [{ id: 'p1', order_id: 'o1', status: 'paid', amount_cents: 500, currency: 'eur' }],
      'GET /api/payments/methods': [
        { id: 'c1', cardholder_name: 'A', brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030, is_default: true, created_at: 'd' },
      ],
      'POST /api/payments/methods': { id: 'c2', cardholder_name: 'B', brand: 'mc', last4: '1111', exp_month: 2, exp_year: 2031, is_default: false, created_at: 'd' },
    });
    expect((await paymentsApi.history())[0]).toMatchObject({ orderId: 'o1', amountCents: 500, paidAt: null });
    expect((await paymentsApi.listMethods())[0]).toMatchObject({ cardholderName: 'A', last4: '4242', isDefault: true });
    expect((await paymentsApi.addMethod({ token: 't' } as never)).id).toBe('c2');
    expect(f.last().method).toBe('POST');
  });

  it('analytique : conversion des métriques, avec et sans restaurant', async () => {
    const dto = {
      period_days: 7, revenue_cents: 100, orders_count: 2, cancelled_count: 0, average_basket_cents: 50,
      orders_by_status: { done: 2 }, revenue_by_day: [{ day: 'd', revenue_cents: 100, orders_count: 2 }],
      top_dishes: [{ menu_item_id: 'm', name: 'n', quantity: 1, revenue_cents: 10 }],
      top_restaurants: [{ restaurant_id: 'r', name: 'R', revenue_cents: 10, orders_count: 1 }],
      computed_at: 'c', restaurant_id: 'r', restaurant_name: 'R',
    };
    const f = mockFetch({ 'GET /api/analytics/network': dto, 'GET /api/analytics/restaurant': dto });
    const m = await analyticsApi.network(7);
    expect(m).toMatchObject({ periodDays: 7, revenueCents: 100, restaurantName: 'R' });
    expect(m.topDishes[0]).toEqual({ menuItemId: 'm', name: 'n', quantity: 1, revenueCents: 10 });
    expect(m.revenueByDay[0].ordersCount).toBe(2);
    await analyticsApi.restaurant(30);
    expect(f.last().url.searchParams.has('restaurantId')).toBe(false);
    await analyticsApi.restaurant(30, 'r9');
    expect(f.last().url.searchParams.get('restaurantId')).toBe('r9');
  });
});

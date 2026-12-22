import { test, expect, APIRequestContext } from '@playwright/test';
import {
  MANAGER, availableDishes, bearer, findRestaurant, getOrder, login, openAllDay, register, setStatus, uniqueEmail,
  Dish, Order,
} from './helpers';

// Parcours "commande en retrait" au niveau API, à travers le front (nginx):
// auth -> franchise -> menu -> order -> payment (fake) -> stock.
test.describe.configure({ mode: 'serial' });

let managerToken: string;
let restaurantId: string;
let dishes: Dish[];

const lines = (picked: Dish[], quantity = 1) =>
  picked.map((d) => ({ menu_item_id: d.id, menu_item_name: d.name, quantity, unit_price_cents: d.price_cents }));

async function newCustomer(api: APIRequestContext) {
  const email = uniqueEmail('client');
  await register(api, email);
  return { email, token: await login(api, email) };
}

async function placePickupOrder(api: APIRequestContext, token: string, picked: Dish[], quantity = 1, key?: string) {
  return api.post('/api/orders', {
    headers: { ...bearer(token), ...(key ? { 'Idempotency-Key': key } : {}) },
    data: { restaurant_id: restaurantId, fulfillment: 'PICKUP', items: lines(picked, quantity) },
  });
}

async function pay(api: APIRequestContext, token: string, orderId: string): Promise<Order> {
  const intent = await api.post(`/api/orders/${orderId}/payment-intent`, { headers: bearer(token), data: {} });
  expect(intent.status(), await intent.text()).toBe(201);
  const confirm = await api.post(`/api/orders/${orderId}/confirm`, { headers: bearer(token) });
  expect(confirm.status(), await confirm.text()).toBe(200);
  return (await confirm.json()) as Order;
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  managerToken = await login(api, MANAGER.email, MANAGER.password);

  // Le manager de démo ne peut agir que sur son restaurant: on commande dans celui-là.
  const me = await (await api.get('/api/user/me', { headers: bearer(managerToken) })).json();
  expect(me.tenant_id, 'le manager de démo n\'a pas de restaurant: redémarrer auth-service après franchise').toBeTruthy();
  restaurantId = (await findRestaurant(api)).id;
  expect(restaurantId).toBe(me.tenant_id);
  await openAllDay(api, managerToken, restaurantId);

  dishes = await availableDishes(api, restaurantId);
  await api.dispose();
});

test('un client commande en retrait, paie, et le restaurant prépare puis remet la commande', async ({ request }) => {
  const { token } = await newCustomer(request);
  const picked = dishes.slice(0, 2);
  const expectedTotal = picked.reduce((sum, d) => sum + d.price_cents * 2, 0);

  // 1. Création: la commande est PLACED, au prix du catalogue.
  const created = await placePickupOrder(request, token, picked, 2);
  expect(created.status(), await created.text()).toBe(201);
  const order = (await created.json()) as Order;
  expect(order.status).toBe('PLACED');
  expect(order.fulfillment).toBe('PICKUP');
  expect(order.total_amount_cents).toBe(expectedTotal);
  expect(order.items).toHaveLength(2);

  // 2. Paiement (passerelle fake) puis confirmation.
  const confirmed = await pay(request, token, order.id);
  expect(confirmed.status).toBe('CONFIRMED');

  // 3. Le restaurant fait avancer la commande.
  for (const next of ['IN_PREPARATION', 'READY_FOR_PICKUP', 'DELIVERED']) {
    const res = await setStatus(request, managerToken, order.id, next);
    expect(res.status(), `-> ${next}: ${await res.text()}`).toBe(200);
  }

  // 4. Le client voit l'état final, et la commande est dans son historique.
  expect((await getOrder(request, token, order.id)).status).toBe('DELIVERED');
  const list = await request.get('/api/orders', { headers: bearer(token) });
  expect(list.status()).toBe(200);
  expect((await list.json() as Order[]).map((o) => o.id)).toContain(order.id);
});

test('le prix envoyé par le client est ignoré: seul le prix du catalogue compte', async ({ request }) => {
  const { token } = await newCustomer(request);
  const dish = dishes[0];

  const res = await request.post('/api/orders', {
    headers: bearer(token),
    data: {
      restaurant_id: restaurantId, fulfillment: 'PICKUP',
      items: [{ menu_item_id: dish.id, menu_item_name: dish.name, quantity: 1, unit_price_cents: 1 }],
    },
  });
  // Soit la commande est créée au vrai prix, soit elle est refusée; jamais à 1 centime.
  if (res.status() === 201) {
    expect(((await res.json()) as Order).total_amount_cents).toBe(dish.price_cents);
  } else {
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
  }
});

test('la même clé d\'idempotence ne crée qu\'une seule commande', async ({ request }) => {
  const { token } = await newCustomer(request);
  const key = `e2e-${Date.now()}`;

  const first = await placePickupOrder(request, token, [dishes[0]], 1, key);
  const second = await placePickupOrder(request, token, [dishes[0]], 1, key);
  expect(first.status()).toBe(201);
  expect([200, 201]).toContain(second.status());
  expect(((await second.json()) as Order).id).toBe(((await first.json()) as Order).id);
});

test('on ne peut pas confirmer une commande non payée', async ({ request }) => {
  const { token } = await newCustomer(request);
  const order = (await (await placePickupOrder(request, token, [dishes[0]])).json()) as Order;

  const confirm = await request.post(`/api/orders/${order.id}/confirm`, { headers: bearer(token) });
  expect(confirm.status()).toBeGreaterThanOrEqual(400);
  expect((await getOrder(request, token, order.id)).status).toBe('PLACED');
});

test('les droits sont respectés: autre client, client sur le statut, sans jeton', async ({ request }) => {
  const owner = await newCustomer(request);
  const stranger = await newCustomer(request);
  const order = (await (await placePickupOrder(request, owner.token, [dishes[0]])).json()) as Order;
  const url = `/api/orders/${order.id}`;

  // Sans jeton.
  expect((await request.get(url)).status()).toBe(401);
  expect((await request.post('/api/orders', { data: {} })).status()).toBe(401);

  // Un autre client ne voit ni ne paie la commande.
  expect([403, 404]).toContain((await request.get(url, { headers: bearer(stranger.token) })).status());
  const intent = await request.post(`${url}/payment-intent`, { headers: bearer(stranger.token), data: {} });
  expect([403, 404]).toContain(intent.status());

  // Un client ne fait pas avancer sa propre commande.
  const status = await setStatus(request, owner.token, order.id, 'IN_PREPARATION');
  expect(status.status()).toBe(403);
  expect((await getOrder(request, owner.token, order.id)).status).toBe('PLACED');
});

test('une transition interdite est refusée et ne change rien', async ({ request }) => {
  const { token } = await newCustomer(request);
  const order = (await (await placePickupOrder(request, token, [dishes[0]])).json()) as Order;
  await pay(request, token, order.id);

  // CONFIRMED -> DELIVERED saute la préparation.
  const res = await setStatus(request, managerToken, order.id, 'DELIVERED');
  expect(res.status()).toBeGreaterThanOrEqual(400);
  expect(res.status()).toBeLessThan(500);
  expect((await getOrder(request, token, order.id)).status).toBe('CONFIRMED');
});

test('le client annule sa commande payée avant la préparation', async ({ request }) => {
  const { token } = await newCustomer(request);
  const order = (await (await placePickupOrder(request, token, [dishes[0]])).json()) as Order;
  await pay(request, token, order.id);

  const cancel = await request.post(`/api/orders/${order.id}/cancel`, {
    headers: bearer(token), data: { reason: 'CHANGED_MIND', comment: 'test e2e' },
  });
  expect(cancel.status(), await cancel.text()).toBe(200);
  expect((await getOrder(request, token, order.id)).status).toBe('CANCELLED');

  // Une commande annulée est terminale.
  const after = await setStatus(request, managerToken, order.id, 'IN_PREPARATION');
  expect(after.status()).toBeGreaterThanOrEqual(400);
});

import { test, expect, APIRequestContext } from '@playwright/test';
import {
  MANAGER, bearer, findRestaurant, getOrder, login, openAllDay, register, uniqueEmail, Order,
} from './helpers';

// Parcours "stock" au niveau API, à travers le front (nginx):
// stock-service (ingrédient) + menu-service (plat et recette) + order-service (commande).
// Le stock n'est vérifié qu'à la création de la commande et consommé à la confirmation (paiement);
// une annulation le rend. Le plat et l'ingrédient sont créés par le test: aucun autre parcours n'y touche.
test.describe.configure({ mode: 'serial' });

const RECIPE_QUANTITY = 4; // unités d'ingrédient par plat
const INITIAL_STOCK = 10; //  => 2 plats possibles, pas 3

let managerToken: string;
let restaurantId: string;
let stockItemId: string;
let dishId: string;
let dishPrice = 0;

interface StockItem { id: string; name: string; quantityOnHand: number; isBelowMinimum: boolean }

async function newCustomer(api: APIRequestContext) {
  const email = uniqueEmail('client');
  await register(api, email);
  return { email, token: await login(api, email) };
}

async function stockOnHand(api: APIRequestContext): Promise<number> {
  const res = await api.get(`/api/stocks/${stockItemId}`, { headers: bearer(managerToken) });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { item: StockItem }).item.quantityOnHand;
}

function orderBody(quantity = 1) {
  return {
    restaurant_id: restaurantId,
    fulfillment: 'PICKUP',
    items: [{ menu_item_id: dishId, menu_item_name: 'Plat E2E stock', quantity, unit_price_cents: dishPrice }],
  };
}

async function place(api: APIRequestContext, token: string, quantity = 1) {
  return api.post('/api/orders', { headers: bearer(token), data: orderBody(quantity) });
}

async function pay(api: APIRequestContext, token: string, orderId: string) {
  const intent = await api.post(`/api/orders/${orderId}/payment-intent`, { headers: bearer(token), data: {} });
  expect(intent.status(), await intent.text()).toBe(201);
  const confirm = await api.post(`/api/orders/${orderId}/confirm`, { headers: bearer(token) });
  expect(confirm.status(), await confirm.text()).toBe(200);
}

/** La consommation du stock est faite après la confirmation, hors de la requête: on attend le résultat. */
async function expectStock(api: APIRequestContext, expected: number) {
  await expect.poll(() => stockOnHand(api), { message: `stock attendu: ${expected}`, timeout: 20_000 }).toBe(expected);
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  managerToken = await login(api, MANAGER.email, MANAGER.password);
  restaurantId = (await findRestaurant(api)).id;
  await openAllDay(api, managerToken, restaurantId);

  const suffix = `${Date.now()}`;
  const ingredient = await api.post('/api/stocks', {
    headers: bearer(managerToken),
    data: { name: `Ingrédient E2E ${suffix}`, unit: 'kg', quantityOnHand: INITIAL_STOCK, thresholdMin: 1, thresholdMax: 100 },
  });
  expect(ingredient.status(), await ingredient.text()).toBe(201);
  stockItemId = ((await ingredient.json()) as StockItem).id;

  // Un plat dédié, dans une catégorie existante du restaurant.
  const existing = (await (await api.get(`/api/menu?restaurantId=${restaurantId}`)).json()) as { category: string }[];
  dishPrice = 1234;
  const dish = await api.post('/api/menu', {
    headers: bearer(managerToken),
    data: { name: `Plat E2E stock ${suffix}`, description: 'créé par le test', price_cents: dishPrice, category: existing[0].category, emoji: '🧪', available: true, ingredients: [], allergens: [] },
  });
  expect(dish.status(), await dish.text()).toBe(201);
  dishId = (await dish.json()).id;

  const recipe = await api.put(`/api/menu/${dishId}/recipe`, {
    headers: bearer(managerToken),
    data: { lines: [{ stock_item_id: stockItemId, stock_item_name: `Ingrédient E2E ${suffix}`, unit: 'kg', quantity: RECIPE_QUANTITY }] },
  });
  expect(recipe.status(), await recipe.text()).toBe(200);
  await api.dispose();
});

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  await api.delete(`/api/menu/${dishId}`, { headers: bearer(managerToken) });
  await api.dispose();
});

test('commander ne touche pas au stock; le paiement le consomme selon la recette', async ({ request }) => {
  const { token } = await newCustomer(request);
  const created = await place(request, token, 1);
  expect(created.status(), await created.text()).toBe(201);
  const order = (await created.json()) as Order;

  // Créée mais pas payée: le stock est intact.
  expect(await stockOnHand(request)).toBe(INITIAL_STOCK);

  await pay(request, token, order.id);
  await expectStock(request, INITIAL_STOCK - RECIPE_QUANTITY);
  expect((await getOrder(request, token, order.id)).status).toBe('CONFIRMED');
});

test('la quantité commandée multiplie la recette, et un stock insuffisant refuse la commande', async ({ request }) => {
  const { token } = await newCustomer(request);
  // Reste 6: un plat (4) passe, deux plats (8) non.
  const tooMany = await place(request, token, 2);
  expect(tooMany.status(), 'stock insuffisant pour 2 plats').toBe(409);
  expect(JSON.stringify(await tooMany.json())).toMatch(/stock|disponible|insuffisan/i);
  expect(await stockOnHand(request), 'une commande refusée ne consomme rien').toBe(INITIAL_STOCK - RECIPE_QUANTITY);

  const second = await place(request, token, 1);
  expect(second.status(), await second.text()).toBe(201);
  await pay(request, token, ((await second.json()) as Order).id);
  await expectStock(request, INITIAL_STOCK - 2 * RECIPE_QUANTITY); // 2 restants

  // Il reste 2 sur 4 nécessaires: plus aucune commande possible.
  const none = await place(request, token, 1);
  expect(none.status(), 'plat épuisé').toBe(409);
});

test('annuler une commande payée remet le stock, et le plat redevient commandable', async ({ request }) => {
  const { token } = await newCustomer(request);
  expect((await place(request, token, 1)).status()).toBe(409); // épuisé

  // On annule la première commande confirmée du plat: son client l'annule avant préparation.
  const buyer = await newCustomer(request);
  // Remet d'abord 4 unités par un mouvement manuel pour pouvoir passer cette commande.
  const restock = await request.post(`/api/stocks/${stockItemId}/movements`, {
    headers: bearer(managerToken), data: { type: 'IN', quantity: RECIPE_QUANTITY, reason: 'réception e2e' },
  });
  expect(restock.status(), await restock.text()).toBe(201);
  expect(await stockOnHand(request)).toBe(2 + RECIPE_QUANTITY);

  const created = await place(request, buyer.token, 1);
  expect(created.status(), await created.text()).toBe(201);
  const order = (await created.json()) as Order;
  await pay(request, buyer.token, order.id);
  await expectStock(request, 2);

  const cancel = await request.post(`/api/orders/${order.id}/cancel`, { headers: bearer(buyer.token), data: { reason: 'CHANGED_MIND', comment: 'test e2e' } });
  expect(cancel.status(), await cancel.text()).toBe(200);
  await expectStock(request, 2 + RECIPE_QUANTITY);

  const again = await place(request, token, 1);
  expect(again.status(), 'le plat est de nouveau commandable').toBe(201);
});

test('les droits sur le stock sont respectés', async ({ request }) => {
  const customer = await newCustomer(request);
  const before = await stockOnHand(request);
  expect((await request.get('/api/stocks', { headers: bearer(customer.token) })).status()).toBe(403);
  expect((await request.get('/api/stocks')).status()).toBe(401);
  const move = await request.post(`/api/stocks/${stockItemId}/movements`, {
    headers: bearer(customer.token), data: { type: 'IN', quantity: 1000, reason: 'triche' },
  });
  expect(move.status()).toBe(403);
  expect(await stockOnHand(request), 'un client ne modifie pas le stock').toBe(before);
});

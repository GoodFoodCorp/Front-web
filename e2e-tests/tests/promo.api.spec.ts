import { test, expect, APIRequestContext } from '@playwright/test';
import {
  MANAGER, availableDishes, bearer, findRestaurant, login, openAllDay, register, uniqueEmail, Dish, Order,
} from './helpers';

// Parcours "promo" au niveau API, à travers le front (nginx):
// le siège crée des codes (promo-service), le client les prévisualise, les applique à une commande
// (order-service), et l'utilisation n'est consommée qu'au paiement; l'annulation la rend.
test.describe.configure({ mode: 'serial' });

const ADMIN = { email: 'admin@example.com', password: 'Admin123!' };

let adminToken: string;
let restaurantId: string;
let dish: Dish;
const unit = `${Date.now()}`.slice(-6);
let counter = 0;

interface PromoCode { id: string; code: string; percent_off: number; redemptions_used: number }

const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

/** Un code neuf par test: les compteurs d'utilisation ne se mélangent jamais. */
async function createCode(api: APIRequestContext, extra: Record<string, unknown> = {}): Promise<string> {
  const code = `E2E${unit}${++counter}`;
  const res = await api.post('/api/promos', {
    headers: bearer(adminToken),
    data: { code, percent_off: 20, min_order_amount_cents: 0, is_active: true, once_per_customer: false, ...extra },
  });
  expect(res.status(), await res.text()).toBe(201);
  return code;
}

async function usedCount(api: APIRequestContext, code: string): Promise<number> {
  const res = await api.get('/api/promos', { headers: bearer(adminToken) });
  expect(res.status(), await res.text()).toBe(200);
  const found = ((await res.json()) as PromoCode[]).find((p) => p.code === code);
  expect(found, `code ${code} introuvable dans la liste`).toBeTruthy();
  return found!.redemptions_used;
}

async function newCustomer(api: APIRequestContext) {
  const email = uniqueEmail('client');
  await register(api, email);
  return { email, token: await login(api, email) };
}

function orderBody(promoCode?: string, quantity = 2) {
  return {
    restaurant_id: restaurantId,
    fulfillment: 'PICKUP',
    items: [{ menu_item_id: dish.id, menu_item_name: dish.name, quantity, unit_price_cents: dish.price_cents }],
    ...(promoCode ? { promo_code: promoCode } : {}),
  };
}

const place = (api: APIRequestContext, token: string, promoCode?: string, quantity = 2) =>
  api.post('/api/orders', { headers: bearer(token), data: orderBody(promoCode, quantity) });

async function placeOk(api: APIRequestContext, token: string, promoCode?: string): Promise<Order & { discount_cents?: number; promo_code?: string }> {
  const res = await place(api, token, promoCode);
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

async function pay(api: APIRequestContext, token: string, orderId: string) {
  const intent = await api.post(`/api/orders/${orderId}/payment-intent`, { headers: bearer(token), data: {} });
  expect(intent.status(), await intent.text()).toBe(201);
  const confirm = await api.post(`/api/orders/${orderId}/confirm`, { headers: bearer(token) });
  expect(confirm.status(), await confirm.text()).toBe(200);
}

/** L'utilisation est consommée après la confirmation, hors de la requête: on attend le compteur. */
async function expectUsed(api: APIRequestContext, code: string, expected: number) {
  await expect.poll(() => usedCount(api, code), { message: `utilisations de ${code}`, timeout: 20_000 }).toBe(expected);
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  adminToken = await login(api, ADMIN.email, ADMIN.password);
  const managerToken = await login(api, MANAGER.email, MANAGER.password);
  restaurantId = (await findRestaurant(api)).id;
  await openAllDay(api, managerToken, restaurantId);
  dish = (await availableDishes(api, restaurantId))[0];
  await api.dispose();
});

test('un code se prévisualise, réduit la commande, et n\'est consommé qu\'au paiement', async ({ request }) => {
  const code = await createCode(request);
  const customer = await newCustomer(request);
  const amount = dish.price_cents * 2;

  const preview = await request.get(`/api/promos/preview?code=${code}&amountCents=${amount}`, { headers: bearer(customer.token) });
  expect(preview.status(), await preview.text()).toBe(200);
  const quote = (await preview.json()) as { valid: boolean; percent_off: number; discount_cents: number };
  expect(quote.valid).toBe(true);
  expect(quote.percent_off).toBe(20);
  expect(Math.abs(quote.discount_cents - amount * 0.2)).toBeLessThanOrEqual(1);

  // La commande porte la réduction calculée par promo-service, pas un montant du client.
  const order = await placeOk(request, customer.token, code);
  expect(order.promo_code).toBe(code);
  expect(order.discount_cents).toBe(quote.discount_cents);
  expect(order.amount_due_cents).toBe(order.total_amount_cents - quote.discount_cents);
  expect(await usedCount(request, code), 'créer la commande ne consomme pas le code').toBe(0);

  await pay(request, customer.token, order.id);
  await expectUsed(request, code, 1);
});

test('les codes inconnus, expirés, pas encore valables, désactivés ou sous le minimum sont refusés', async ({ request }) => {
  const customer = await newCustomer(request);
  const expired = await createCode(request, { starts_at: hours(-48), expires_at: hours(-24) });
  const future = await createCode(request, { starts_at: hours(24) });
  const inactive = await createCode(request, { is_active: false });
  const tooSmall = await createCode(request, { min_order_amount_cents: 1_000_000 });

  for (const [label, code] of [['inconnu', 'NOPE-E2E'], ['expiré', expired], ['futur', future], ['désactivé', inactive], ['sous le minimum', tooSmall]]) {
    const res = await place(request, customer.token, code);
    expect(res.status(), `code ${label}: ${await res.text()}`).toBe(400);
  }

  const preview = await request.get(`/api/promos/preview?code=${expired}&amountCents=2000`, { headers: bearer(customer.token) });
  expect(preview.ok(), 'la prévisualisation refuse aussi un code expiré').toBe(false);

  // Aucune de ces tentatives n'a consommé quoi que ce soit.
  for (const code of [expired, future, inactive, tooSmall]) expect(await usedCount(request, code)).toBe(0);
});

test('un code limité à une utilisation n\'est plus accepté une fois payé', async ({ request }) => {
  const code = await createCode(request, { max_redemptions: 1 });
  const first = await newCustomer(request);
  const second = await newCustomer(request);

  // Tant que personne n'a payé, le code est valable pour tous.
  const order = await placeOk(request, first.token, code);
  await pay(request, first.token, order.id);
  await expectUsed(request, code, 1);

  const refused = await place(request, second.token, code);
  expect(refused.status(), 'le quota est atteint').toBe(400);
});

test('un code « une fois par client » ne sert qu\'une fois à chaque client', async ({ request }) => {
  const code = await createCode(request, { once_per_customer: true });
  const first = await newCustomer(request);
  const second = await newCustomer(request);

  const order = await placeOk(request, first.token, code);
  await pay(request, first.token, order.id);
  await expectUsed(request, code, 1);

  expect((await place(request, first.token, code)).status(), 'même client, deuxième fois').toBe(400);
  const other = await placeOk(request, second.token, code);
  expect(other.promo_code).toBe(code);
});

test('annuler une commande payée rend l\'utilisation du code', async ({ request }) => {
  const code = await createCode(request, { max_redemptions: 1 });
  const first = await newCustomer(request);
  const second = await newCustomer(request);

  const order = await placeOk(request, first.token, code);
  await pay(request, first.token, order.id);
  await expectUsed(request, code, 1);
  expect((await place(request, second.token, code)).status()).toBe(400);

  const cancel = await request.post(`/api/orders/${order.id}/cancel`, {
    headers: bearer(first.token), data: { reason: 'CHANGED_MIND', comment: 'test e2e' },
  });
  expect(cancel.status(), await cancel.text()).toBe(200);
  await expectUsed(request, code, 0);

  expect((await place(request, second.token, code)).status(), 'le code est de nouveau disponible').toBe(201);
});

test('seul le siège gère les codes; l\'offre de bienvenue est publique', async ({ request }) => {
  const customer = await newCustomer(request);
  const body = { code: `HACK${unit}`, percent_off: 100, is_active: true };
  expect((await request.post('/api/promos', { headers: bearer(customer.token), data: body })).status()).toBe(403);
  expect((await request.get('/api/promos', { headers: bearer(customer.token) })).status()).toBe(403);
  expect((await request.post('/api/promos', { data: body })).status()).toBe(401);
  expect((await request.get('/api/promos/preview?code=X&amountCents=1000')).status()).toBe(401);

  // Les routes internes ne sont pas exposées par le front.
  const internal = await request.post('/internal/promos/redeem', { data: { code: 'X', order_id: 'o', customer_id: 'c', order_amount_cents: 1000 } });
  expect(internal.status()).not.toBe(200);

  const anonymous = await request.get('/api/promos/welcome');
  expect(anonymous.status(), await anonymous.text()).toBe(200);
  expect(anonymous.headers()['cache-control']).toContain('no-store');
  const offer = (await anonymous.json()) as { code: string; percent_off: number };
  expect(offer.code).toBe('BIENVENUE20');
  expect(offer.percent_off).toBe(20);
});

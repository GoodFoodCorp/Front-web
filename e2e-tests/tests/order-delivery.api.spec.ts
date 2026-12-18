import { test, expect, APIRequestContext } from '@playwright/test';
import {
  MANAGER, availableDishes, bearer, findRestaurant, getOrder, login, openAllDay, register, setStatus, uniqueEmail,
  Dish, Order,
} from './helpers';

// Parcours "commande en livraison" au niveau API, à travers le front (nginx):
// commande -> paiement (fake) -> préparation -> événement RabbitMQ -> course chez delivery-service
// -> livreur qui accepte, récupère puis remet avec le code du client.
// Le géocodage est désactivé dans la pile: la distance n'est pas contrôlée, les coordonnées
// de la course sont celles que delivery-service déduit des identifiants.
test.describe.configure({ mode: 'serial' });

const COURIER = { email: 'livreur@example.com', password: 'Livreur123!' };
const ADDRESS = '10 rue de Rivoli, 75001 Paris';

let managerToken: string;
let courierToken: string;
let restaurantId: string;
let dishes: Dish[];
let minimumOrderCents = 0;

interface Delivery {
  id: string;
  _id?: string;
  orderId: string;
  status: string;
  livreurId?: string | null;
  customerId?: string;
  dropoff?: { address?: string };
}

async function newCustomer(api: APIRequestContext) {
  const email = uniqueEmail('client');
  await register(api, email);
  return { email, token: await login(api, email) };
}

/** Assez de plats pour atteindre le minimum de commande du restaurant. */
function cart(): { picked: Dish[]; quantity: number } {
  const dish = dishes[0];
  const quantity = Math.max(1, Math.ceil(minimumOrderCents / dish.price_cents));
  return { picked: [dish], quantity };
}

async function placeDeliveryOrder(api: APIRequestContext, token: string): Promise<Order> {
  const { picked, quantity } = cart();
  const res = await api.post('/api/orders', {
    headers: bearer(token),
    data: {
      restaurant_id: restaurantId,
      fulfillment: 'DELIVERY',
      delivery_address: ADDRESS,
      items: picked.map((d) => ({ menu_item_id: d.id, menu_item_name: d.name, quantity, unit_price_cents: d.price_cents })),
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Order;
}

async function pay(api: APIRequestContext, token: string, orderId: string) {
  const intent = await api.post(`/api/orders/${orderId}/payment-intent`, { headers: bearer(token), data: {} });
  expect(intent.status(), await intent.text()).toBe(201);
  const confirm = await api.post(`/api/orders/${orderId}/confirm`, { headers: bearer(token) });
  expect(confirm.status(), await confirm.text()).toBe(200);
}

async function prepareUntilReady(api: APIRequestContext, orderId: string) {
  for (const next of ['IN_PREPARATION', 'READY_FOR_PICKUP']) {
    const res = await setStatus(api, managerToken, orderId, next);
    expect(res.status(), `-> ${next}: ${await res.text()}`).toBe(200);
  }
}

/** La course apparaît une fois l'événement RabbitMQ consommé: on attend, sans dormir à l'aveugle. */
async function waitForAvailableDelivery(api: APIRequestContext, orderId: string): Promise<Delivery> {
  let found: Delivery | undefined;
  await expect
    .poll(
      async () => {
        const res = await api.get('/api/deliveries/available', { headers: bearer(courierToken) });
        expect(res.status(), await res.text()).toBe(200);
        found = ((await res.json()) as Delivery[]).find((d) => d.orderId === orderId);
        return found !== undefined;
      },
      { message: `la course de la commande ${orderId} n'est jamais apparue: événement order ready perdu ?`, timeout: 30_000 },
    )
    .toBe(true);
  return found as Delivery;
}

async function readyDeliveryOrder(api: APIRequestContext) {
  const customer = await newCustomer(api);
  const order = await placeDeliveryOrder(api, customer.token);
  await pay(api, customer.token, order.id);
  await prepareUntilReady(api, order.id);
  const delivery = await waitForAvailableDelivery(api, order.id);
  return { customer, order, delivery };
}

async function handoverCodeOf(api: APIRequestContext, customerToken: string, deliveryId: string): Promise<string> {
  const res = await api.get(`/api/deliveries/${deliveryId}`, { headers: bearer(customerToken) });
  expect(res.status(), await res.text()).toBe(200);
  const code = ((await res.json()) as { handoverCode?: string }).handoverCode;
  expect(code, 'le client doit voir son code de remise').toMatch(/^\d{4}$/);
  return code as string;
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  managerToken = await login(api, MANAGER.email, MANAGER.password);
  courierToken = await login(api, COURIER.email, COURIER.password);

  // Un test interrompu peut avoir laissé des courses au livreur (2 courses actives au plus): on les rend.
  const leftovers = (await (await api.get('/api/deliveries/mine', { headers: bearer(courierToken) })).json()) as Delivery[];
  for (const d of leftovers.filter((x) => x.status === 'ASSIGNED')) {
    await api.post(`/api/deliveries/${d._id ?? d.id}/release`, { headers: bearer(courierToken) });
  }

  restaurantId = (await findRestaurant(api)).id;
  await openAllDay(api, managerToken, restaurantId);
  const restaurant = await (await api.get(`/api/restaurants/${restaurantId}`)).json();
  minimumOrderCents = restaurant.minimumOrderCents ?? 0;
  dishes = await availableDishes(api, restaurantId);
  await api.dispose();
});

test('une commande en livraison est préparée, prise en charge par un livreur puis remise avec le code du client', async ({ request }) => {
  const customer = await newCustomer(request);

  // 1. Commande en livraison: PLACED, avec les frais de livraison du restaurant.
  const order = await placeDeliveryOrder(request, customer.token);
  expect(order.status).toBe('PLACED');
  expect(order.fulfillment).toBe('DELIVERY');
  await pay(request, customer.token, order.id);

  // 2. Tant que la cuisine n'a pas fini, aucune course n'est proposée aux livreurs.
  const before = (await (await request.get('/api/deliveries/available', { headers: bearer(courierToken) })).json()) as Delivery[];
  expect(before.some((d) => d.orderId === order.id)).toBe(false);

  // 3. La commande est prête: delivery-service crée la course à partir de l'événement RabbitMQ.
  await prepareUntilReady(request, order.id);
  const available = await waitForAvailableDelivery(request, order.id);
  const exposed = JSON.stringify(available);
  expect(exposed, 'avant acceptation, aucune donnée client').not.toContain(customer.email);
  expect(exposed).not.toContain('Rivoli');
  expect(exposed).not.toContain(order.customer_id);

  // 4. Le livreur accepte: la course et la commande portent le livreur.
  const accepted = await request.post(`/api/deliveries/${available.id}/accept`, { headers: bearer(courierToken) });
  expect(accepted.status(), await accepted.text()).toBe(201);
  expect(((await accepted.json()) as Delivery).status).toBe('ASSIGNED');
  const mine = (await (await request.get('/api/deliveries/mine', { headers: bearer(courierToken) })).json()) as Delivery[];
  expect(mine.map((d) => d.orderId)).toContain(order.id);
  expect((await request.get('/api/deliveries/available', { headers: bearer(courierToken) }).then((r) => r.json()) as Delivery[])
    .some((d) => d.id === available.id)).toBe(false);

  // 5. Il récupère la commande au restaurant: la commande passe IN_DELIVERY.
  const pickedUp = await request.post(`/api/deliveries/${available.id}/pickup`, { headers: bearer(courierToken) });
  expect(pickedUp.status(), await pickedUp.text()).toBe(201);
  expect(((await pickedUp.json()) as Delivery).status).toBe('PICKED_UP');
  expect((await getOrder(request, customer.token, order.id)).status).toBe('IN_DELIVERY');

  // 6. Le code de remise est au client; un mauvais code est refusé, le bon valide la remise.
  const code = await handoverCodeOf(request, customer.token, available.id);
  const wrong = code === '0000' ? '1111' : '0000';
  const refused = await request.post(`/api/deliveries/${available.id}/dropoff`, { headers: bearer(courierToken), data: { code: wrong } });
  expect(refused.ok(), 'un mauvais code ne doit pas valider la remise').toBe(false);
  expect((await getOrder(request, customer.token, order.id)).status).toBe('IN_DELIVERY');

  const dropped = await request.post(`/api/deliveries/${available.id}/dropoff`, { headers: bearer(courierToken), data: { code } });
  expect(dropped.status(), await dropped.text()).toBe(201);
  expect(((await dropped.json()) as Delivery).status).toBe('DELIVERED');

  // 7. Le client voit DELIVERED; le livreur voit la course dans ses gains.
  expect((await getOrder(request, customer.token, order.id)).status).toBe('DELIVERED');
  const history = (await (await request.get('/api/deliveries/history', { headers: bearer(courierToken) })).json()) as {
    completedTrips: number; totalEarned: number; trips: { orderId: string; amount: number }[];
  };
  const trip = history.trips.find((t) => t.orderId === order.id);
  expect(trip, 'la course livrée doit figurer dans l\'historique du livreur').toBeTruthy();
  expect(trip!.amount).toBeGreaterThan(0);
  expect(history.completedTrips).toBeGreaterThan(0);
});

test('seul le client voit le code de remise, et personne d\'autre n\'accède à la course', async ({ request }) => {
  const { customer, delivery } = await readyDeliveryOrder(request);
  const accepted = await request.post(`/api/deliveries/${delivery.id}/accept`, { headers: bearer(courierToken) });
  expect(accepted.status(), await accepted.text()).toBe(201);

  const asCourier = await request.get(`/api/deliveries/${delivery.id}`, { headers: bearer(courierToken) });
  expect(asCourier.status()).toBe(200);
  expect(JSON.stringify(await asCourier.json()), 'le code est au client, jamais au livreur').not.toContain('handoverCode');
  await handoverCodeOf(request, customer.token, delivery.id);

  const stranger = await newCustomer(request);
  const asStranger = await request.get(`/api/deliveries/${delivery.id}`, { headers: bearer(stranger.token) });
  expect(asStranger.status()).toBe(403);

  // Un client n'a pas accès aux routes réservées aux livreurs.
  expect((await request.get('/api/deliveries/available', { headers: bearer(customer.token) })).status()).toBe(403);
  expect((await request.post(`/api/deliveries/${delivery.id}/accept`, { headers: bearer(customer.token) })).status()).toBe(403);
  expect((await request.get('/api/deliveries/available')).status()).toBe(401);

  // Nettoyage: le livreur rend la course pour ne pas bloquer les suivantes (2 courses actives au plus).
  const released = await request.post(`/api/deliveries/${delivery.id}/release`, { headers: bearer(courierToken) });
  expect(released.status(), await released.text()).toBe(201);
});

test('une course ne se remet pas avant d\'avoir été récupérée, et une course rendue est reproposée', async ({ request }) => {
  const { customer, delivery } = await readyDeliveryOrder(request);

  // Remise impossible avant d'avoir accepté puis récupéré.
  const early = await request.post(`/api/deliveries/${delivery.id}/dropoff`, { headers: bearer(courierToken), data: { code: '0000' } });
  expect(early.ok()).toBe(false);

  await request.post(`/api/deliveries/${delivery.id}/accept`, { headers: bearer(courierToken) });
  const stillEarly = await request.post(`/api/deliveries/${delivery.id}/dropoff`, { headers: bearer(courierToken), data: { code: '0000' } });
  expect(stillEarly.ok(), 'pas de remise avant la récupération').toBe(false);
  expect((await getOrder(request, customer.token, delivery.orderId)).status).toBe('READY_FOR_PICKUP');

  // Un second accept sur la même course (même livreur) ne la duplique pas.
  const again = await request.post(`/api/deliveries/${delivery.id}/accept`, { headers: bearer(courierToken) });
  expect(again.ok()).toBe(false);

  const released = await request.post(`/api/deliveries/${delivery.id}/release`, { headers: bearer(courierToken) });
  expect(released.status(), await released.text()).toBe(201);
  // Rendue, la course est de nouveau proposée.
  await waitForAvailableDelivery(request, delivery.orderId);
});

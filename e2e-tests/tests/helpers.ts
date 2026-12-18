import { APIRequestContext, expect, request as playwrightRequest } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3300';

// auth-service pose des cookies de session à l'inscription et à la connexion. Le contexte
// `request` d'un test les garderait et les enverrait à tous les appels suivants, y compris
// ceux qui doivent être « sans jeton » ou faits avec le jeton d'un autre compte (401 attendu,
// 403 obtenu). Les appels d'authentification passent donc par un contexte jetable.
//
// auth-service limite register/login à 60 appels par minute et par adresse IP (limite fixe dans
// le code, 429 au-delà): on attend la fin de la fenêtre au lieu d'échouer.
async function authCall(path: string, data: object) {
  const ctx = await playwrightRequest.newContext({ baseURL: BASE_URL });
  try {
    for (let attempt = 0; ; attempt++) {
      const res = await ctx.post(path, { data });
      if (res.status() !== 429 || attempt >= 12) return { status: res.status(), text: await res.text() };
      const wait = Number(res.headers()['retry-after']);
      await new Promise((r) => setTimeout(r, (Number.isFinite(wait) && wait > 0 ? wait : 5) * 1000));
    }
  } finally {
    await ctx.dispose();
  }
}

// Comptes de démonstration créés par le seeder d'auth-service
// (Auth-MicroService/internal/seeder/seeder.go).
export const MANAGER = { email: 'manager@example.com', password: 'Manager123!', restaurant: 'Good Food République' };
export const PASSWORD = 'Password123';

export interface Restaurant {
  id: string;
  name: string;
}

export interface Dish {
  id: string;
  name: string;
  price_cents: number;
  available: boolean;
}

export interface Order {
  id: string;
  customer_id: string;
  restaurant_id: string;
  status: string;
  total_amount_cents: number;
  amount_due_cents: number;
  fulfillment: string;
  items: { menu_item_id: string; quantity: number; unit_price_cents: number }[];
}

/** Email unique par exécution: les comptes créés ne se recoupent jamais. */
export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}+${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

export async function register(_api: APIRequestContext, email: string, password = PASSWORD) {
  const res = await authCall('/api/auth/register', { email, password });
  expect(res.status, res.text).toBe(201);
}

export async function login(_api: APIRequestContext, email: string, password = PASSWORD): Promise<string> {
  const res = await authCall('/api/auth/login', { email, password });
  expect(res.status, `login ${email}: ${res.text}`).toBe(200);
  return JSON.parse(res.text).access_token as string;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Le restaurant de démo du manager (sinon le premier restaurant actif). */
export async function findRestaurant(api: APIRequestContext, name = MANAGER.restaurant): Promise<Restaurant> {
  const res = await api.get('/api/restaurants');
  expect(res.status(), await res.text()).toBe(200);
  const list = (await res.json()) as Restaurant[];
  expect(list.length, 'aucun restaurant: franchise-service a-t-il fini son amorçage ?').toBeGreaterThan(0);
  return list.find((r) => r.name === name) ?? list[0];
}

/** Plats disponibles du restaurant (catalogue public). */
export async function availableDishes(api: APIRequestContext, restaurantId: string): Promise<Dish[]> {
  const res = await api.get(`/api/menu?restaurantId=${restaurantId}`);
  expect(res.status(), await res.text()).toBe(200);
  const dishes = ((await res.json()) as Dish[]).filter((d) => d.available);
  expect(dishes.length, 'aucun plat disponible: menu-service a-t-il amorcé le menu ?').toBeGreaterThan(0);
  return dishes;
}

export async function getOrder(api: APIRequestContext, token: string, id: string): Promise<Order> {
  const res = await api.get(`/api/orders/${id}`, { headers: bearer(token) });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as Order;
}

export async function setStatus(api: APIRequestContext, token: string, id: string, status: string) {
  return api.patch(`/api/orders/${id}/status`, { headers: bearer(token), data: { status } });
}

/**
 * Ouvre le restaurant 7j/7 de 00:00 à 23:59: l'ouverture dépend sinon de l'heure
 * réelle (11:00-23:00 par défaut) et la commande est refusée hors horaires
 * (« Le restaurant est fermé pour le moment »). Le test ne dépend plus de l'heure de lancement.
 */
export async function openAllDay(api: APIRequestContext, managerToken: string, restaurantId: string) {
  const current = await api.get(`/api/restaurants/${restaurantId}`);
  expect(current.status(), await current.text()).toBe(200);
  const r = await current.json();
  const res = await api.put(`/api/restaurants/${restaurantId}/operations`, {
    headers: bearer(managerToken),
    data: {
      phone: r.phone ?? '',
      timeZone: r.timeZone,
      openingHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens: '00:00', closes: '23:59' })),
      prepTimeMinutes: r.prepTimeMinutes,
      deliveryRadiusKm: r.deliveryRadiusKm,
      deliveryFeeCents: r.deliveryFeeCents,
      minimumOrderCents: r.minimumOrderCents,
      seatingCapacity: r.seatingCapacity,
    },
  });
  expect(res.status(), `ouverture du restaurant: ${await res.text()}`).toBe(200);
}

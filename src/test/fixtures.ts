import { useAuthStore } from '../store/authStore';
import type { MenuItem, MenuItemDto, MenuPlanDto } from '../features/catalog/types/menu.types';
import type { Restaurant } from '../features/restaurants/types/restaurant.types';
import type { Order } from '../features/orders/types/order.types';
import type { StockItem } from '../features/stock/types/stock.types';

/** Ouvre une session de test sans passer par l'API. */
export function signIn(roles: string[] = ['user'], extra: { userId?: string; tenantId?: string | null; email?: string } = {}) {
  useAuthStore.getState().setSession({
    accessToken: 'tok',
    userId: extra.userId ?? 'u1',
    email: extra.email ?? 'client@example.com',
    tenantId: extra.tenantId === undefined ? 'r1' : extra.tenantId,
    roles,
  });
}

export function signOut() {
  useAuthStore.getState().logout();
}

export const restaurant = (over: Partial<Restaurant> = {}): Restaurant => ({
  id: 'r1',
  name: 'GoodFood Lyon',
  slug: 'lyon',
  address: '1 rue de la Paix',
  city: 'Lyon',
  plan: 'standard',
  isActive: true,
  phone: '0400000000',
  timeZone: 'Europe/Paris',
  openingHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens: '10:00', closes: '22:00' })),
  isOpenNow: true,
  openState: 'OPEN',
  closesAt: '22:00',
  acceptingOrders: true,
  prepTimeMinutes: 15,
  deliveryRadiusKm: 5,
  deliveryFeeCents: 250,
  minimumOrderCents: 1000,
  seatingCapacity: 40,
  latitude: 45.76,
  longitude: 4.84,
  ...over,
});

export const dishDto = (over: Partial<MenuItemDto> = {}): MenuItemDto => ({
  id: 'd1',
  restaurant_id: 'r1',
  name: 'Burger Classic',
  description: 'Steak, cheddar, salade',
  price_cents: 1200,
  category: 'Burgers',
  emoji: '🍔',
  rating: 4.5,
  available: true,
  ingredients: ['Pain', 'Steak'],
  allergens: ['gluten'],
  is_global: false,
  hidden_for_viewer: false,
  image_data_url: '',
  ...over,
});

export const planDto = (over: Partial<MenuPlanDto> = {}): MenuPlanDto => ({
  id: 'p1',
  restaurant_id: 'r1',
  name: 'Menu Duo',
  description: 'Burger et boisson',
  price_cents: 1500,
  emoji: '🍱',
  available: true,
  dish_ids: ['d1'],
  is_global: false,
  hidden_for_viewer: false,
  image_data_url: '',
  ...over,
});

export const dish = (over: Partial<MenuItem> = {}): MenuItem => ({
  id: 'd1',
  restaurantId: 'r1',
  name: 'Burger Classic',
  description: 'Steak, cheddar, salade',
  priceCents: 1200,
  category: 'Burgers',
  emoji: '🍔',
  rating: 4.5,
  available: true,
  ingredients: ['Pain', 'Steak'],
  allergens: ['gluten'],
  isGlobal: false,
  hiddenForViewer: false,
  imageUrl: '',
  ...over,
});

export const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1',
  customer_id: 'u1',
  restaurant_id: 'r1',
  status: 'PLACED',
  total_amount_cents: 2400,
  amount_due_cents: 2400,
  delivery_address: '2 rue Victor Hugo, Lyon',
  items: [{ id: 'i1', menu_item_id: 'd1', menu_item_name: 'Burger Classic', quantity: 2, unit_price_cents: 1200 }],
  placed_at: '2025-03-01T12:00:00Z',
  fulfillment: 'DELIVERY',
  delivery_fee_cents: 250,
  tip_cents: 0,
  ...over,
});

export const stockItem = (over: Partial<StockItem> = {}): StockItem => ({
  id: 's1',
  tenantId: 'r1',
  name: 'Steak haché',
  unit: 'kg',
  quantityOnHand: 20,
  thresholdMin: 5,
  thresholdMax: 50,
  isBelowMinimum: false,
  updatedAt: '2025-03-01T10:00:00Z',
  ...over,
});

export const metricsDto = (over: Record<string, unknown> = {}) => ({
  period_days: 30,
  revenue_cents: 123400,
  orders_count: 42,
  cancelled_count: 3,
  average_basket_cents: 2938,
  orders_by_status: { DELIVERED: 35, CANCELLED: 3, CONFIRMED: 4 },
  revenue_by_day: [
    { day: '2025-03-01', revenue_cents: 40000, orders_count: 10 },
    { day: '2025-03-02', revenue_cents: 83400, orders_count: 32 },
  ],
  top_dishes: [{ menu_item_id: 'd1', name: 'Burger Classic', quantity: 30, revenue_cents: 36000 }],
  top_restaurants: [{ restaurant_id: 'r1', name: 'GoodFood Lyon', revenue_cents: 123400, orders_count: 42 }],
  computed_at: '2025-03-02T10:00:00Z',
  restaurant_id: null,
  restaurant_name: null,
  ...over,
});

export const reviewSummary = (over: Record<string, unknown> = {}) => ({
  restaurant_id: 'r1',
  count: 12,
  average: 4.4,
  stars: [0, 1, 1, 4, 6],
  ...over,
});

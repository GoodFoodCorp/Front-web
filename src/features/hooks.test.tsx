import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { mockFetch } from '../test/fetchMock';
import { renderQueryHook } from '../test/render';
import { useAuthStore } from '../store/authStore';
import { useNetworkAnalytics, useRestaurantAnalytics } from './analytics/hooks/useAnalytics';
import { useAiSettings, useResetAiSettings, useSaveAiSettings, useTestAiSettings } from './chat/hooks/useAiSettings';
import * as menu from './catalog/hooks/useMenu';
import * as fav from './favorites/hooks/useFavorites';
import * as payouts from './payouts/hooks/usePayouts';
import * as promos from './promos/hooks/usePromos';
import * as delivery from './delivery/hooks/useDelivery';
import * as orders from './orders/hooks/useOrders';
import * as restaurants from './restaurants/hooks/useRestaurants';
import * as stock from './stock/hooks/useStock';
import * as profile from './profile/hooks/useProfile';
import * as payments from './payments/hooks/usePayments';
import * as staff from './staff/hooks/useStaff';
import * as reservations from './reservations/hooks/useReservations';
import * as suppliers from './suppliers/hooks/useSuppliers';
import * as auth from './auth/hooks/useAuth';

const emptyMetrics = {
  revenue_by_day: [], top_dishes: [], top_restaurants: [], orders_by_status: {},
};

beforeEach(() => useAuthStore.setState({ userId: 'u1', accessToken: 'tok', roles: ['user'] }));
afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.getState().logout();
});

type QueryCase = [name: string, hook: () => unknown, path: string, response?: unknown];

const queries: QueryCase[] = [
  ['useNetworkAnalytics', () => useNetworkAnalytics(7), '/api/analytics/network', emptyMetrics],
  ['useRestaurantAnalytics', () => useRestaurantAnalytics(7, 'r1'), '/api/analytics/restaurant', emptyMetrics],
  ['useAiSettings', () => useAiSettings(), '/api/chat/admin/settings/', {}],
  ['useRestaurantMenu', () => menu.useRestaurantMenu('r1'), '/api/menu'],
  ['useDishSearch', () => menu.useDishSearch(' pizza '), '/api/menu/search'],
  ['useMenuItemsByIds', () => menu.useMenuItemsByIds(['a']), '/api/menu/by-ids'],
  ['useMyMenu', () => menu.useMyMenu(), '/api/menu/manage'],
  ['useRestaurantMenuPlans', () => menu.useRestaurantMenuPlans('r1'), '/api/menu-plans'],
  ['useMyMenuPlans', () => menu.useMyMenuPlans(), '/api/menu-plans/manage'],
  ['useCategories', () => menu.useCategories(), '/api/menu-categories'],
  ['useRecipe', () => menu.useRecipe('m1'), '/api/menu/m1/recipe', {}],
  ['useFavorites', () => fav.useFavorites(), '/api/users/me/favorites'],
  ['usePayouts', () => payouts.usePayouts('pending' as never), '/api/courier-profile/admin/withdrawals'],
  ['useWelcomeOffer', () => promos.useWelcomeOffer(), '/api/promos/welcome', { available: false }],
  ['usePromoCodes', () => promos.usePromoCodes(), '/api/promos'],
  ['useAvailableDeliveries', () => delivery.useAvailableDeliveries(), '/api/deliveries/available'],
  ['useMyDeliveries', () => delivery.useMyDeliveries(), '/api/deliveries/mine'],
  ['useOrderDelivery', () => delivery.useOrderDelivery('o1', true), '/api/deliveries/o1', {}],
  ['useCourierOverview', () => delivery.useCourierOverview(), '/api/deliveries/history', {}],
  ['useCourierProfile', () => delivery.useCourierProfile(), '/api/courier-profile', {}],
  ['useMyOrders', () => orders.useMyOrders(), '/api/orders'],
  ['useOrder', () => orders.useOrder('o1'), '/api/orders/o1', {}],
  ['useRestaurantOrders', () => orders.useRestaurantOrders('r1', ['pending' as never]), '/api/orders'],
  ['useRestaurants', () => restaurants.useRestaurants(), '/api/restaurants'],
  ['useAllRestaurants', () => restaurants.useAllRestaurants(), '/api/restaurants'],
  ['useDeliveryQuote', () => restaurants.useDeliveryQuote('r1', '1 rue X', true), '/api/restaurants/r1/quote', {}],
  ['useRestaurant', () => restaurants.useRestaurant('r1'), '/api/restaurants/r1', {}],
  ['useStocks', () => stock.useStocks(), '/api/stocks'],
  ['useNetworkStocks', () => stock.useNetworkStocks(['t1', 't2']), '/api/stocks'],
  ['useReplenishments', () => stock.useReplenishments(), '/api/replenishment-requests'],
  ['useStockUsage', () => stock.useStockUsage('s1', true), '/api/stocks/s1/usage', {}],
  ['useMyProfile', () => profile.useMyProfile(), '/api/users/me', {}],
  ['useNotificationPreferences', () => profile.useNotificationPreferences(), '/api/users/me/notifications', {}],
  ['useMyAddresses', () => profile.useMyAddresses(), '/api/users/me/addresses'],
  ['usePaymentHistory', () => payments.usePaymentHistory(), '/api/payments/me'],
  ['usePaymentMethods', () => payments.usePaymentMethods(), '/api/payments/methods'],
  ['useStaff', () => staff.useStaff(1, 'x'), '/api/admin/users', {}],
  ['useMyReservations', () => reservations.useMyReservations(), '/api/reservations/mine'],
  ['useReservationAvailability', () => reservations.useReservationAvailability('r1', '2026-01-01'), '/api/reservations/availability'],
  ['useRestaurantReservations', () => reservations.useRestaurantReservations(), '/api/reservations/restaurant'],
  ['useSuppliers', () => suppliers.useSuppliers(), '/api/franchise/suppliers'],
  ['useOAuthProviders', () => auth.useOAuthProviders(), '/api/auth/oauth/providers'],
];

describe('hooks de lecture : appellent le bon endpoint', () => {
  it.each(queries)('%s', async (_n, hook, path, response = []) => {
    const f = mockFetch({ [`GET ${path}`]: response });
    renderQueryHook(hook as () => unknown);
    await waitFor(() => expect(f.calls.some((c) => c.path === path)).toBe(true));
  });
});

describe('hooks de lecture : requêtes désactivées sans paramètre', () => {
  it('n\'appelle rien sans identifiant ni recherche assez longue', async () => {
    const f = mockFetch();
    renderQueryHook(() => {
      menu.useRestaurantMenu(undefined);
      menu.useDishSearch('a');
      menu.useMenuItemsByIds([]);
      menu.useRecipe(undefined);
      orders.useOrder(undefined);
      orders.useRestaurantOrders(null);
      restaurants.useRestaurant(undefined);
      restaurants.useDeliveryQuote(null, 'x', true);
      reservations.useReservationAvailability('r1', null);
      delivery.useOrderDelivery('o1', false);
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(f.calls).toHaveLength(0);
  });

  it('les favoris et le profil ne sont chargés que connecté', async () => {
    useAuthStore.getState().logout();
    const f = mockFetch();
    renderQueryHook(() => {
      fav.useFavorites();
      profile.useMyAddresses();
      payments.usePaymentMethods();
      payments.usePaymentHistory();
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(f.calls).toHaveLength(0);
  });
});

type MutationCase = [name: string, hook: () => { mutateAsync: (v: never) => Promise<unknown> }, vars: unknown, method: string, path: string, response?: unknown];

const mutations: MutationCase[] = [
  ['useSaveAiSettings', () => useSaveAiSettings() as never, { model: 'm' }, 'PUT', '/api/chat/admin/settings/', {}],
  ['useResetAiSettings', () => useResetAiSettings() as never, undefined, 'DELETE', '/api/chat/admin/settings/', {}],
  ['useTestAiSettings', () => useTestAiSettings() as never, undefined, 'POST', '/api/chat/admin/settings/test', {}],
  ['useCreateMenuItem', () => menu.useCreateMenuItem() as never, { name: 'x' }, 'POST', '/api/menu', {}],
  ['useUpdateMenuItem', () => menu.useUpdateMenuItem() as never, { id: 'm1', form: { name: 'x' } }, 'PATCH', '/api/menu/m1', {}],
  ['useDeleteMenuItem', () => menu.useDeleteMenuItem() as never, 'm1', 'DELETE', '/api/menu/m1', null],
  ['useToggleMenuItem', () => menu.useToggleMenuItem() as never, 'm1', 'PATCH', '/api/menu/m1/toggle', {}],
  ['useCreateMenuPlan', () => menu.useCreateMenuPlan() as never, { name: 'x' }, 'POST', '/api/menu-plans', {}],
  ['useUpdateMenuPlan', () => menu.useUpdateMenuPlan() as never, { id: 'p1', form: { name: 'x' } }, 'PATCH', '/api/menu-plans/p1', {}],
  ['useDeleteMenuPlan', () => menu.useDeleteMenuPlan() as never, 'p1', 'DELETE', '/api/menu-plans/p1', null],
  ['useToggleMenuPlan', () => menu.useToggleMenuPlan() as never, 'p1', 'PATCH', '/api/menu-plans/p1/toggle', {}],
  ['useCreateCategory', () => menu.useCreateCategory() as never, 'Boissons', 'POST', '/api/menu-categories', {}],
  ['useDeleteCategory', () => menu.useDeleteCategory() as never, 'c1', 'DELETE', '/api/menu-categories/c1', null],
  ['useSaveRecipe', () => menu.useSaveRecipe() as never, { itemId: 'm1', lines: [] }, 'PUT', '/api/menu/m1/recipe', {}],
  ['useAddFavorite', () => fav.useAddFavorite() as never, { kind: 'dish', targetId: 'd1' }, 'POST', '/api/users/me/favorites', { id: 'f', kind: 'dish', target_id: 'd1', created_at: '' }],
  ['useRemoveFavorite', () => fav.useRemoveFavorite() as never, { kind: 'dish', targetId: 'd1' }, 'DELETE', '/api/users/me/favorites/dish/d1', null],
  ['useMarkPayoutPaid', () => payouts.useMarkPayoutPaid() as never, 'w1', 'PATCH', '/api/courier-profile/admin/withdrawals/w1/paid', {}],
  ['useCreatePromoCode', () => promos.useCreatePromoCode() as never, { code: 'A' }, 'POST', '/api/promos', {}],
  ['useUpdatePromoCode', () => promos.useUpdatePromoCode() as never, { id: 'p1', form: { code: 'A' } }, 'PUT', '/api/promos/p1', {}],
  ['useDeletePromoCode', () => promos.useDeletePromoCode() as never, 'p1', 'DELETE', '/api/promos/p1', null],
  ['usePreviewPromoCode', () => promos.usePreviewPromoCode() as never, { code: 'A', amountCents: 100 }, 'GET', '/api/promos/preview', {}],
  ['useAcceptDelivery', () => delivery.useAcceptDelivery() as never, 'd1', 'POST', '/api/deliveries/d1/accept', {}],
  ['usePickupDelivery', () => delivery.usePickupDelivery() as never, 'd1', 'POST', '/api/deliveries/d1/pickup', {}],
  ['useDropoffDelivery', () => delivery.useDropoffDelivery() as never, { id: 'd1', code: '12' }, 'POST', '/api/deliveries/d1/dropoff', {}],
  ['useReleaseDelivery', () => delivery.useReleaseDelivery() as never, 'd1', 'POST', '/api/deliveries/d1/release', {}],
  ['useRateDelivery', () => delivery.useRateDelivery() as never, { id: 'd1', rating: 5 }, 'POST', '/api/deliveries/d1/rating', {}],
  ['useSaveCourierProfile', () => delivery.useSaveCourierProfile() as never, { vehicle: 'bike' }, 'PUT', '/api/courier-profile', {}],
  ['useSetAvailability', () => delivery.useSetAvailability() as never, true, 'PATCH', '/api/courier-profile/availability', {}],
  ['useRequestPayout', () => delivery.useRequestPayout() as never, undefined, 'POST', '/api/courier-profile/withdrawals', {}],
  ['useUpdateOrderStatus', () => orders.useUpdateOrderStatus() as never, { id: 'o1', status: 'ready' }, 'PATCH', '/api/orders/o1/status', {}],
  ['useCancelOrder', () => orders.useCancelOrder() as never, { id: 'o1', reason: 'r', comment: 'c' }, 'POST', '/api/orders/o1/cancel', {}],
  ['useCreateRestaurant', () => restaurants.useCreateRestaurant() as never, { name: 'n' }, 'POST', '/api/restaurants', {}],
  ['useUpdateRestaurant', () => restaurants.useUpdateRestaurant() as never, { id: 'r1', form: { name: 'n' } }, 'PATCH', '/api/restaurants/r1', {}],
  ['useUpdateOperations', () => restaurants.useUpdateOperations() as never, { id: 'r1', form: { a: 1 } }, 'PUT', '/api/restaurants/r1/operations', {}],
  ['useSetOrderIntake', () => restaurants.useSetOrderIntake() as never, { id: 'r1', acceptingOrders: true }, 'PUT', '/api/restaurants/r1/order-intake', {}],
  ['useCreateStock', () => stock.useCreateStock() as never, { name: 'x' }, 'POST', '/api/stocks', {}],
  ['useUpdateStock', () => stock.useUpdateStock() as never, { id: 's1', payload: { name: 'y' } }, 'PUT', '/api/stocks/s1', {}],
  ['useDeleteStock', () => stock.useDeleteStock() as never, 's1', 'DELETE', '/api/stocks/s1', null],
  ['useRegisterMovement', () => stock.useRegisterMovement() as never, { id: 's1', payload: { delta: 1 } }, 'POST', '/api/stocks/s1/movements', {}],
  ['useCreateReplenishment', () => stock.useCreateReplenishment() as never, { stockItemId: 's1', quantity: 3 }, 'POST', '/api/replenishment-requests', {}],
  ['useUpdateReplenishmentStatus', () => stock.useUpdateReplenishmentStatus() as never, { id: 'r1', status: 'done' }, 'PATCH', '/api/replenishment-requests/r1/status', {}],
  ['useUpdateProfile', () => profile.useUpdateProfile() as never, { firstName: 'a' }, 'PUT', '/api/users/me', {}],
  ['useUploadAvatar', () => profile.useUploadAvatar() as never, new File(['x'], 'a.png'), 'POST', '/api/users/me/avatar', {}],
  ['useUpdateNotificationPreferences', () => profile.useUpdateNotificationPreferences() as never, { email: true }, 'PUT', '/api/users/me/notifications', {}],
  ['useAddAddress', () => profile.useAddAddress() as never, { city: 'x' }, 'POST', '/api/users/me/addresses', {}],
  ['useDeleteAddress', () => profile.useDeleteAddress() as never, 'a1', 'DELETE', '/api/users/me/addresses/a1', null],
  ['useAddPaymentMethod', () => payments.useAddPaymentMethod() as never, { payment_method_id: 'pm' }, 'POST', '/api/payments/methods', {}],
  ['useRemovePaymentMethod', () => payments.useRemovePaymentMethod() as never, 'pm1', 'DELETE', '/api/payments/methods/pm1', null],
  ['useSetStaffAccess', () => staff.useSetStaffAccess() as never, { userId: 'u2', role: 'admin', restaurantId: 'r1' }, 'PUT', '/api/admin/users/u2/role', {}],
  ['useCreateReservation', () => reservations.useCreateReservation() as never, { guests: 2 }, 'POST', '/api/reservations', {}],
  ['useUpdateReservationStatus', () => reservations.useUpdateReservationStatus() as never, { id: 'v1', status: 'confirmed' }, 'PATCH', '/api/reservations/v1/status', {}],
  ['useCancelMyReservation', () => reservations.useCancelMyReservation() as never, 'v1', 'PATCH', '/api/reservations/v1/cancel', {}],
  ['useCreateSupplier', () => suppliers.useCreateSupplier() as never, { name: 'F' }, 'POST', '/api/franchise/suppliers', {}],
  ['useDeleteSupplier', () => suppliers.useDeleteSupplier() as never, 'f1', 'DELETE', '/api/franchise/suppliers/f1', null],
  ['useLogin', () => auth.useLogin() as never, { email: 'a@b.fr', password: 'x' }, 'POST', '/api/auth/login', { access_token: 'a.b.c' }],
];

describe('hooks de mutation : appellent le bon endpoint', () => {
  it.each(mutations)('%s', async (_n, hook, vars, method, path, response = {}) => {
    const f = mockFetch({ [`${method} ${path}`]: response });
    const { result } = renderQueryHook(hook);
    await act(async () => {
      await result.current.mutateAsync(vars as never).catch(() => undefined);
    });
    const call = f.calls.find((c) => c.path === path);
    expect(call?.method).toBe(method);
  });
});

describe('hooks : logique propre', () => {
  it('useWelcomeOffer : offre pour un visiteur, masquée si déjà utilisée', async () => {
    useAuthStore.getState().logout();
    mockFetch({ 'GET /api/promos/welcome': { available: true, code: 'BIENVENUE', percent_off: 10, eligible: false } });
    const guest = renderQueryHook(() => promos.useWelcomeOffer());
    await waitFor(() => expect(guest.result.current).toEqual({ code: 'BIENVENUE', percentOff: 10, signedIn: false }));
    guest.unmount();

    useAuthStore.setState({ userId: 'u9' });
    const member = renderQueryHook(() => promos.useWelcomeOffer());
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(member.result.current).toBeNull();
  });

  it('useCourierProfile : 404 signifie "pas de profil"', async () => {
    mockFetch({});
    const { result } = renderQueryHook(() => delivery.useCourierProfile());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('useToggleFavorite : ajoute puis retire', async () => {
    const f = mockFetch({
      'GET /api/users/me/favorites': [{ id: 'f1', kind: 'dish', target_id: 'd1', created_at: '' }],
      'DELETE /api/users/me/favorites/dish/d1': null,
      'POST /api/users/me/favorites': { id: 'f2', kind: 'dish', target_id: 'd2', created_at: '' },
    });
    const on = renderQueryHook(() => fav.useToggleFavorite('dish', 'd1'));
    await waitFor(() => expect(on.result.current.isFavorite).toBe(true));
    act(() => on.result.current.toggle());
    await waitFor(() => expect(f.find('DELETE', '/api/users/me/favorites/dish/d1')).toHaveLength(1));

    const off = renderQueryHook(() => fav.useToggleFavorite('dish', 'd2'));
    await waitFor(() => expect(off.result.current.isFavorite).toBe(false));
    act(() => off.result.current.toggle());
    await waitFor(() => expect(f.find('POST', '/api/users/me/favorites')).toHaveLength(1));

    const none = renderQueryHook(() => fav.useToggleFavorite('dish', undefined));
    const before = f.calls.length;
    act(() => none.result.current.toggle());
    expect(f.calls.length).toBe(before);
  });

  it('useMyOrders : page suivante seulement si la page est pleine', async () => {
    const full = Array.from({ length: orders.ORDERS_PAGE }, (_, i) => ({ id: `o${i}` }));
    const f = mockFetch({ 'GET /api/orders': (url: URL) => (url.searchParams.get('offset') === '0' ? full : []) });
    const { result } = renderQueryHook(() => orders.useMyOrders());
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
    expect(f.calls.map((c) => c.url.searchParams.get('offset'))).toEqual(['0', String(orders.ORDERS_PAGE)]);
  });

  it('useLogout : vide la session et revient à la connexion', async () => {
    mockFetch({ 'POST /api/auth/logout': null });
    const { result } = renderQueryHook(() => auth.useLogout());
    act(() => result.current());
    expect(useAuthStore.getState().userId).toBeNull();
  });

  it('useRegister : ouvre la session sauf si l\'email doit être confirmé', async () => {
    const token = 'h.' + btoa(JSON.stringify({ sub: 'u5', email: 'a@b.fr', roles: ['user'] })) + '.s';
    const f = mockFetch({
      'POST /api/auth/register': { email_verification_required: false },
      'POST /api/auth/login': { access_token: token },
    });
    const { result } = renderQueryHook(() => auth.useRegister());
    await act(async () => { await result.current.mutateAsync({ email: 'a@b.fr', password: 'x' }); });
    expect(f.find('POST', '/api/auth/login')).toHaveLength(1);

    mockFetch({ 'POST /api/auth/register': { email_verification_required: true } });
    const second = renderQueryHook(() => auth.useRegister());
    let out: unknown;
    await act(async () => { out = await second.result.current.mutateAsync({ email: 'a@b.fr', password: 'x' }); });
    expect(out).toEqual({ verificationRequired: true });
  });

  it('useChangePassword et useDeleteAccount : déconnectent après succès', async () => {
    mockFetch({ 'PUT /api/user/me/password': {}, 'DELETE /api/user/me': {}, 'POST /api/auth/logout': null });
    const a = renderQueryHook(() => auth.useChangePassword());
    await act(async () => { await a.result.current.mutateAsync({ currentPassword: 'a', newPassword: 'b' }); });
    expect(useAuthStore.getState().userId).toBeNull();

    useAuthStore.setState({ userId: 'u1' });
    const b = renderQueryHook(() => auth.useDeleteAccount());
    await act(async () => { await b.result.current.mutateAsync('pwd'); });
    expect(useAuthStore.getState().userId).toBeNull();
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { menuApi, menuPlanApi, recipeApi } from './menuApi';

const dto = (extra: Record<string, unknown> = {}) => ({
  id: 'd1', restaurant_id: 'r1', name: 'Burger', description: 'Bon', price_cents: 1099, category: 'Burgers', emoji: '🍔',
  rating: 4.5, available: true, ingredients: ['pain'], allergens: ['gluten'], is_global: false, hidden_for_viewer: false,
  image_data_url: 'data:image/jpeg;base64,xx', ...extra,
});

function respond(body: unknown, status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(status === 204 ? null : JSON.stringify(body), { status }));
}
const called = (f: ReturnType<typeof respond>, i = 0) => ({ url: String(f.mock.calls[i][0]), init: (f.mock.calls[i][1] ?? {}) as RequestInit });

afterEach(() => vi.restoreAllMocks());

describe('menuApi', () => {
  it('maps the snake_case answer of menu-service to the app’s model', async () => {
    const f = respond([dto()]);

    const [item] = await menuApi.byRestaurant('r 1');

    expect(called(f).url).toContain('/api/menu?restaurantId=r 1'.replace(' ', '%20'));
    expect(item).toEqual({
      id: 'd1', restaurantId: 'r1', name: 'Burger', description: 'Bon', priceCents: 1099, category: 'Burgers', emoji: '🍔',
      rating: 4.5, available: true, ingredients: ['pain'], allergens: ['gluten'], isGlobal: false, hiddenForViewer: false,
      imageUrl: 'data:image/jpeg;base64,xx',
    });
  });

  it('copes with the nulls menu-service may send', async () => {
    respond([dto({ ingredients: null, allergens: null, image_data_url: undefined })]);
    const [item] = await menuApi.byRestaurant('r1');
    expect(item.ingredients).toEqual([]);
    expect(item.allergens).toEqual([]);
    expect(item.imageUrl).toBe('');
  });

  it('search escapes the query and keeps where a dish is hidden', async () => {
    const f = respond([{ ...dto(), hidden_in: ['r2'] }, dto({ id: 'd2' })]);

    const matches = await menuApi.search('crème & fraise');

    expect(called(f).url).toContain('/api/menu/search?q=cr%C3%A8me%20%26%20fraise');
    expect(matches.map((m) => m.hiddenIn)).toEqual([['r2'], []]);
  });

  it('asks nothing for no ids, and one request for several', async () => {
    const f = respond([dto()]);
    expect(await menuApi.byIds([])).toEqual([]);
    expect(f).not.toHaveBeenCalled();

    await menuApi.byIds(['a', 'b']);
    expect(called(f).url).toContain('/api/menu/by-ids?ids=a,b');
  });

  it('sends the form as JSON to create and update', async () => {
    const f = respond(dto());
    const form = { name: 'Burger' } as never;

    await menuApi.create(form);
    await menuApi.update('d1', form);
    await menuApi.toggleAvailability('d1');
    await menuApi.remove('d1').catch(() => undefined);

    expect(called(f, 0).init).toMatchObject({ method: 'POST', body: JSON.stringify(form) });
    expect(called(f, 1)).toMatchObject({ url: expect.stringContaining('/api/menu/d1'), init: { method: 'PATCH' } });
    expect(called(f, 2).url).toContain('/api/menu/d1/toggle');
    expect(called(f, 3).init.method).toBe('DELETE');
  });
});

describe('menuPlanApi', () => {
  it('maps a formule and its dishes', async () => {
    respond([{ id: 'p1', restaurant_id: 'r1', name: 'Menu', description: '', price_cents: 1500, emoji: '🍽️', available: true, dish_ids: null, is_global: true, hidden_for_viewer: false }]);
    const [plan] = await menuPlanApi.byRestaurant('r1');
    expect(plan).toMatchObject({ id: 'p1', priceCents: 1500, dishIds: [], isGlobal: true, imageUrl: '' });
  });
});

describe('recipeApi', () => {
  it('reads and writes a recipe in the service’s format', async () => {
    const f = respond({ lines: [{ stock_item_id: 's1', stock_item_name: 'Steak', unit: 'kg', quantity: 0.25 }] });

    const lines = await recipeApi.get('d1');
    expect(lines).toEqual([{ stockItemId: 's1', stockItemName: 'Steak', unit: 'kg', quantity: 0.25 }]);

    await recipeApi.save('d1', lines);
    expect(called(f, 1).init.method).toBe('PUT');
    expect(JSON.parse(String(called(f, 1).init.body))).toEqual({ lines: [{ stock_item_id: 's1', stock_item_name: 'Steak', unit: 'kg', quantity: 0.25 }] });
  });

  it('an empty answer is an empty recipe', async () => {
    respond({});
    expect(await recipeApi.get('d1')).toEqual([]);
  });
});

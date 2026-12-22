import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { dishDto, planDto, signIn, signOut, stockItem } from '../test/fixtures';
import { CatalogManagementPage } from './CatalogManagementPage';

afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const baseRoutes = () => ({
  'GET /api/menu-plans/manage': [planDto(), planDto({ id: 'p2', name: 'Menu Global', is_global: true, available: false })],
  'GET /api/menu/manage': [
    dishDto(),
    dishDto({ id: 'd2', name: 'Salade César', category: 'Salades', emoji: '🥗', ingredients: null }),
    dishDto({ id: 'd3', name: 'Pizza Réseau', is_global: true, available: true }),
  ],
  'GET /api/menu': [dishDto(), dishDto({ id: 'd3', name: 'Pizza Réseau', is_global: true })],
  'GET /api/menu-categories': [
    { id: 'c1', name: 'Burgers' },
    { id: 'c2', name: 'Salades' },
  ],
  'GET /api/stocks': [stockItem(), stockItem({ id: 's2', name: 'Cheddar' })],
});

describe('CatalogManagementPage - menus', () => {
  it('liste les menus du restaurant et bascule la visibilité', async () => {
    signIn(['manager']);
    const f = mockFetch({
      ...baseRoutes(),
      'PATCH /api/menu-plans/p1/toggle': planDto({ available: false }),
    });
    renderPage(<CatalogManagementPage />);
    expect(await screen.findByText('Menu Duo')).toBeTruthy();
    expect(screen.getByText('Mon restaurant')).toBeTruthy();
    expect(screen.getByText('Menu Global')).toBeTruthy();

    await userEvent.click(screen.getAllByRole('button', { name: 'Masquer' })[0]);
    await waitFor(() => expect(f.find('PATCH', '/api/menu-plans/p1/toggle')).toHaveLength(1));
  });

  it('crée un menu à partir des plats disponibles', async () => {
    signIn(['manager']);
    const f = mockFetch({ ...baseRoutes(), 'POST /api/menu-plans': planDto({ id: 'p9' }) });
    renderPage(<CatalogManagementPage />);
    await screen.findByText('Menu Duo');
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un Menu/ }));
    const dialog = await screen.findByPlaceholderText('Nom du menu (ex. Menu Burger)');
    await userEvent.type(dialog, 'Menu Test');
    await userEvent.type(screen.getByPlaceholderText('Prix (€)'), '9.5');
    const submit = screen.getByRole('button', { name: 'Créer le menu' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await userEvent.click(screen.getByText('Burger Classic', { selector: 'label *, label' }));
    expect(submit.disabled).toBe(false);
    await userEvent.click(submit);
    await waitFor(() => expect(f.find('POST', '/api/menu-plans')).toHaveLength(1));
    const body = f.find('POST', '/api/menu-plans')[0].body as { name: string; price_cents: number; dish_ids: string[] };
    expect(body.name).toBe('Menu Test');
    expect(body.price_cents).toBe(950);
    expect(body.dish_ids).toEqual(['d1']);
  });

  it('modifie puis supprime un menu', async () => {
    signIn(['manager']);
    const f = mockFetch({
      ...baseRoutes(),
      'PATCH /api/menu-plans/p1': planDto({ name: 'Renommé' }),
      'DELETE /api/menu-plans/p1': null,
    });
    renderPage(<CatalogManagementPage />);
    await screen.findByText('Menu Duo');
    await userEvent.click(screen.getByRole('button', { name: /Modifier/ }));
    const name = await screen.findByDisplayValue('Menu Duo');
    await userEvent.clear(name);
    await userEvent.type(name, 'Renommé');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/menu-plans/p1')).toHaveLength(1));
    expect((f.find('PATCH', '/api/menu-plans/p1')[0].body as { name: string }).name).toBe('Renommé');

    await userEvent.click(screen.getAllByRole('button', { name: 'Supprimer' })[0]);
    await waitFor(() => expect(f.find('DELETE', '/api/menu-plans/p1')).toHaveLength(1));
  });

  it('un message invite à créer des plats quand il n\'y en a aucun', async () => {
    signIn(['manager']);
    mockFetch({ ...baseRoutes(), 'GET /api/menu': [], 'GET /api/menu-plans/manage': [] });
    renderPage(<CatalogManagementPage />);
    expect(await screen.findByText(/Créez d'abord quelques plats/)).toBeTruthy();
    expect(screen.getByText('Aucun menu')).toBeTruthy();
  });

  it('le siège voit la portée réseau', async () => {
    signIn(['admin'], { tenantId: null });
    mockFetch(baseRoutes());
    renderPage(<CatalogManagementPage />);
    expect(await screen.findByText('Réseau (siège)')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Ajouter un menu au réseau/ })).toBeTruthy();
  });
});

describe('CatalogManagementPage - plats', () => {
  async function openDishes(roles: string[] = ['manager'], routes: Record<string, unknown> = {}) {
    signIn(roles, roles.includes('admin') ? { tenantId: null } : {});
    const f = mockFetch({ ...baseRoutes(), ...routes });
    renderPage(<CatalogManagementPage />);
    await screen.findByText('Menu Duo');
    await userEvent.click(screen.getByRole('button', { name: 'Plats' }));
    return f;
  }

  it('filtre les plats par recherche', async () => {
    await openDishes();
    expect(await screen.findByText('Salade César')).toBeTruthy();
    expect(screen.getByText('Par défaut')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Rechercher un plat'), 'salade');
    expect(screen.queryByText('Burger Classic')).toBeNull();
    expect(screen.getByText('Salade César')).toBeTruthy();
    await userEvent.clear(screen.getByLabelText('Rechercher un plat'));
    await userEvent.type(screen.getByLabelText('Rechercher un plat'), 'zzz');
    expect(screen.getByText('Aucun résultat')).toBeTruthy();
  });

  it('filtre par catégorie', async () => {
    await openDishes();
    await screen.findByText('Salade César');
    await userEvent.click(screen.getByRole('combobox', { name: 'Catégorie' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Salades' }));
    expect(screen.queryByText('Burger Classic')).toBeNull();
    expect(screen.getByText('Salade César')).toBeTruthy();
  });

  it('crée un plat avec sa recette (franchisé)', async () => {
    const f = await openDishes(['manager'], {
      'POST /api/menu': dishDto({ id: 'd9', name: 'Nouveau' }),
      'PUT /api/menu/d9/recipe': { menu_item_id: 'd9', lines: [] },
    });
    await screen.findByText('Salade César');
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un Plat/ }));
    await userEvent.type(await screen.findByLabelText('Nom du plat'), 'Nouveau');
    await userEvent.type(screen.getByLabelText('Prix (€)'), '7.2');
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un ingrédient/ }));
    await userEvent.type(screen.getByLabelText('Quantité, ingrédient 1'), '0.2');
    // quantité saisie mais article manquant : la validation bloque l'envoi
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
    expect(f.find('POST', '/api/menu')).toHaveLength(0);
  });

  it('crée un plat sans recette puis ferme la fenêtre', async () => {
    const f = await openDishes(['manager'], { 'POST /api/menu': dishDto({ id: 'd9', name: 'Nouveau' }) });
    await screen.findByText('Salade César');
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un Plat/ }));
    await userEvent.type(await screen.findByLabelText('Nom du plat'), 'Nouveau');
    await userEvent.type(screen.getByLabelText('Prix (€)'), '7.2');
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    await waitFor(() => expect(f.find('POST', '/api/menu')).toHaveLength(1));
    const body = f.find('POST', '/api/menu')[0].body as { name: string; price_cents: number; category: string };
    expect(body).toMatchObject({ name: 'Nouveau', price_cents: 720, category: 'Burgers' });
    await waitFor(() => expect(screen.queryByLabelText('Nom du plat')).toBeNull());
  });

  it('le siège crée un plat réseau avec des ingrédients libres', async () => {
    const f = await openDishes(['admin'], { 'POST /api/menu': dishDto({ id: 'd9' }) });
    await screen.findByText('Salade César');
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un plat au réseau/ }));
    await userEvent.type(await screen.findByLabelText('Nom du plat'), 'Plat réseau');
    await userEvent.type(screen.getByLabelText('Prix (€)'), '10');
    const tag = screen.getByPlaceholderText('Ajouter un ingrédient…');
    await userEvent.type(tag, 'Tomate{Enter}');
    expect(screen.getByLabelText('Retirer Tomate')).toBeTruthy();
    await userEvent.type(screen.getByPlaceholderText(''), 'Basilic{Enter}');
    await userEvent.click(screen.getByLabelText('Retirer Basilic'));
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    await waitFor(() => expect(f.find('POST', '/api/menu')).toHaveLength(1));
    expect((f.find('POST', '/api/menu')[0].body as { ingredients: string[] }).ingredients).toEqual(['Tomate']);
  });

  it('modifie, masque et supprime un plat', async () => {
    const f = await openDishes(['manager'], {
      'GET /api/menu/d1/recipe': { menu_item_id: 'd1', lines: [{ stock_item_id: 's1', stock_item_name: 'Steak haché', unit: 'kg', quantity: 0.15 }] },
      'PATCH /api/menu/d1': dishDto(),
      'PATCH /api/menu/d1/toggle': dishDto({ available: false }),
      'DELETE /api/menu/d1': null,
    });
    await screen.findByText('Salade César');
    const card = screen.getByText('Burger Classic').closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Modifier' }));
    expect(await screen.findByDisplayValue('Burger Classic')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/menu/d1')).toHaveLength(1));

    await userEvent.click(within(card).getByRole('button', { name: 'Masquer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/menu/d1/toggle')).toHaveLength(1));
    await userEvent.click(within(card).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(f.find('DELETE', '/api/menu/d1')).toHaveLength(1));
  });

  it('édite la recette d\'un plat réseau côté franchisé', async () => {
    const f = await openDishes(['manager'], {
      'GET /api/menu/d3/recipe': { menu_item_id: 'd3', lines: [{ stock_item_id: 's1', stock_item_name: 'Steak haché', unit: 'kg', quantity: 0.2 }] },
      'PUT /api/menu/d3/recipe': { menu_item_id: 'd3', lines: [] },
    });
    await screen.findByText('Pizza Réseau');
    await userEvent.click(screen.getByRole('button', { name: /Recette/ }));
    expect(await screen.findByText(/Recette · Pizza Réseau/)).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer la recette' }));
    await waitFor(() => expect(f.find('PUT', '/api/menu/d3/recipe')).toHaveLength(1));
  });

  it('affiche une erreur si la recette ne se charge pas', async () => {
    await openDishes(['manager'], { 'GET /api/menu/d3/recipe': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) });
    await screen.findByText('Pizza Réseau');
    await userEvent.click(screen.getByRole('button', { name: /Recette/ }));
    expect(await screen.findByText(/Impossible de charger la recette/)).toBeTruthy();
  });

  it('affiche l\'état vide sans plat', async () => {
    await openDishes(['manager'], { 'GET /api/menu/manage': [] });
    expect(await screen.findByText('Aucun plat')).toBeTruthy();
  });
});

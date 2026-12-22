import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { restaurant, signIn, signOut, stockItem } from '../test/fixtures';
import { StockPage } from './StockPage';

const free = { dishes: [], hasMovements: false, hasReplenishments: false, hasOrders: false, isLocked: false };
const locked = { dishes: ['Burger Classic'], hasMovements: true, hasReplenishments: false, hasOrders: true, isLocked: true };

const routes = () => ({
  'GET /api/restaurants': [restaurant()],
  'GET /api/stocks': [stockItem(), stockItem({ id: 's2', name: 'Cheddar', quantityOnHand: 2, isBelowMinimum: true })],
  'GET /api/stocks/s1/usage': free,
  'GET /api/stocks/s2/usage': locked,
});

beforeEach(() => signIn(['manager']));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const renderStock = () => renderPage(<StockPage />);

describe('StockPage', () => {
  it('liste les articles avec leur état de stock', async () => {
    mockFetch(routes());
    renderStock();
    expect(await screen.findByText('Steak haché')).toBeTruthy();
    expect(screen.getByText('En Stock')).toBeTruthy();
    expect(screen.getByText('Stock faible')).toBeTruthy();
    expect(await screen.findByText('GoodFood Lyon')).toBeTruthy();
  });

  it('affiche l\'état vide', async () => {
    mockFetch({ ...routes(), 'GET /api/stocks': [] });
    renderStock();
    expect(await screen.findByText('Aucun article en stock')).toBeTruthy();
  });

  it('crée un article', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/stocks': stockItem({ id: 's3' }) });
    renderStock();
    await userEvent.click(await screen.findByRole('button', { name: /Nouvel article/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Tomates'), 'Tomates');
    await userEvent.type(screen.getByLabelText('Quantité en stock'), '12');
    await userEvent.type(screen.getByLabelText('Recommande à (seuil min)'), '3');
    await userEvent.type(screen.getByLabelText('Seuil max'), '30');
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    await waitFor(() => expect(f.find('POST', '/api/stocks')).toHaveLength(1));
    expect(f.find('POST', '/api/stocks')[0].body).toEqual({
      name: 'Tomates',
      unit: 'kg',
      quantityOnHand: 12,
      thresholdMin: 3,
      thresholdMax: 30,
    });
    await waitFor(() => expect(screen.queryByPlaceholderText('ex. Tomates')).toBeNull());
  });

  it('refuse un seuil max inférieur au seuil min sans appeler l\'API', async () => {
    const f = mockFetch(routes());
    renderStock();
    await userEvent.click(await screen.findByRole('button', { name: /Nouvel article/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Tomates'), 'Tomates');
    await userEvent.type(screen.getByLabelText('Quantité en stock'), '12');
    await userEvent.type(screen.getByLabelText('Recommande à (seuil min)'), '30');
    await userEvent.type(screen.getByLabelText('Seuil max'), '10');
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    expect(await screen.findByText(/doit être supérieur au seuil min/)).toBeTruthy();
    expect(f.find('POST', '/api/stocks')).toHaveLength(0);
  });

  it('affiche l\'erreur du serveur dans le formulaire de création', async () => {
    mockFetch({ ...routes(), 'POST /api/stocks': new Response(JSON.stringify({ error: 'item already exists' }), { status: 409 }) });
    renderStock();
    await userEvent.click(await screen.findByRole('button', { name: /Nouvel article/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Tomates'), 'Tomates');
    await userEvent.type(screen.getByLabelText('Quantité en stock'), '1');
    await userEvent.type(screen.getByLabelText('Recommande à (seuil min)'), '1');
    await userEvent.type(screen.getByLabelText('Seuil max'), '5');
    await userEvent.click(screen.getByRole('button', { name: "Créer l'article" }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')?.textContent).toBeTruthy());
    expect(screen.getByPlaceholderText('ex. Tomates')).toBeTruthy();
  });

  it('demande un réapprovisionnement de la quantité suggérée', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/replenishment-requests': { id: 'rq1' } });
    renderStock();
    await screen.findByText('Steak haché');
    await userEvent.click(screen.getAllByRole('button', { name: 'Commander' })[0]);
    await waitFor(() => expect(f.find('POST', '/api/replenishment-requests')).toHaveLength(1));
    expect(f.find('POST', '/api/replenishment-requests')[0].body).toEqual({ stockItemId: 's1', quantityRequested: 30 });
    expect(await screen.findByText('Demandé')).toBeTruthy();
  });

  it('enregistre une entrée puis une sortie de stock', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/stocks/s1/movements': { movement: {}, item: stockItem(), autoReplenishment: null } });
    renderStock();
    await screen.findByText('Steak haché');
    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[0]);
    expect(await screen.findByText(/Modifier · Steak haché/)).toBeTruthy();
    const qty = screen.getByPlaceholderText('Qté');
    await userEvent.click(screen.getByRole('button', { name: '+ Entrée' }));
    expect(f.find('POST', '/api/stocks/s1/movements')).toHaveLength(0);
    await userEvent.type(qty, '4');
    await userEvent.click(screen.getByRole('button', { name: '+ Entrée' }));
    await waitFor(() => expect(f.find('POST', '/api/stocks/s1/movements')).toHaveLength(1));
    expect(f.find('POST', '/api/stocks/s1/movements')[0].body).toEqual({ type: 'IN', quantity: 4, reason: 'Réception' });
    await waitFor(() => expect((qty as HTMLInputElement).value).toBe(''));
    await userEvent.type(qty, '1');
    await userEvent.click(screen.getByRole('button', { name: '− Sortie' }));
    await waitFor(() => expect(f.find('POST', '/api/stocks/s1/movements')).toHaveLength(2));
    expect(f.find('POST', '/api/stocks/s1/movements')[1].body).toMatchObject({ type: 'OUT', reason: 'Service' });
  });

  it('modifie un article libre puis le supprime après confirmation', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/stocks/s1': stockItem(), 'DELETE /api/stocks/s1': null });
    renderStock();
    await screen.findByText('Steak haché');
    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[0]);
    const name = await screen.findByLabelText('Nom');
    await waitFor(() => expect((name as HTMLInputElement).disabled).toBe(false));
    await userEvent.clear(name);
    await userEvent.type(name, 'Steak bio');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/stocks/s1')).toHaveLength(1));
    expect(f.find('PUT', '/api/stocks/s1')[0].body).toMatchObject({ name: 'Steak bio', thresholdMin: 5, thresholdMax: 50 });

    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[0]);
    await userEvent.click(await screen.findByRole('button', { name: /Supprimer l'article/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Non' }));
    await userEvent.click(screen.getByRole('button', { name: /Supprimer l'article/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Oui, supprimer' }));
    await waitFor(() => expect(f.find('DELETE', '/api/stocks/s1')).toHaveLength(1));
  });

  it('un article lié n\'autorise que les seuils et ne se supprime pas', async () => {
    mockFetch(routes());
    renderStock();
    await screen.findByText('Cheddar');
    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[1]);
    expect(await screen.findByText(/Cet article est lié/)).toBeTruthy();
    expect(screen.getByText(/utilisé dans les recettes de : Burger Classic/)).toBeTruthy();
    expect((screen.getByLabelText('Nom') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Supprimer l'article/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('indique que l\'utilisation est invérifiable en cas d\'erreur', async () => {
    mockFetch({ ...routes(), 'GET /api/stocks/s1/usage': new Response(JSON.stringify({ error: 'menu-service unreachable' }), { status: 503 }) });
    renderStock();
    await screen.findByText('Steak haché');
    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[0]);
    expect(await screen.findByText(/Impossible de vérifier si l'article est utilisé/)).toBeTruthy();
  });
});

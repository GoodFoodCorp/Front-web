import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { metricsDto, restaurant, reviewSummary, signIn, signOut } from '../test/fixtures';
import { AdminFranchisesPage } from './AdminFranchisesPage';

const routes = () => ({
  'GET /api/restaurants': [
    restaurant(),
    restaurant({ id: 'r2', name: 'GoodFood Paris', city: 'Paris', isActive: false, acceptingOrders: true, openState: 'INACTIVE', isOpenNow: false }),
    restaurant({ id: 'r3', name: 'GoodFood Nice', city: 'Nice', acceptingOrders: false, openState: 'CLOSED_BY_RESTAURANT', isOpenNow: false }),
  ],
  'GET /api/analytics/network': metricsDto(),
  'GET /api/analytics/restaurant': metricsDto({ revenue_cents: 5000, orders_count: 7 }),
  'GET /api/reviews/summary': [reviewSummary()],
});

beforeEach(() => signIn(['admin'], { tenantId: null }));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

describe('AdminFranchisesPage', () => {
  it('affiche les compteurs du réseau et les cartes', async () => {
    mockFetch(routes());
    renderPage(<AdminFranchisesPage />);
    expect(await screen.findByText('GoodFood Lyon')).toBeTruthy();
    expect(screen.getByText('Total Franchisés').nextElementSibling?.textContent).toBe('3');
    expect(screen.getByText('Actifs').nextElementSibling?.textContent).toBe('2');
    expect(screen.getByText('Inactifs').nextElementSibling?.textContent).toBe('1');
    await waitFor(() => expect(screen.getByText('Revenu du réseau (30 j)').nextElementSibling?.textContent).toMatch(/1\s?234,00/));
  });

  it('filtre par nom puis par statut', async () => {
    mockFetch(routes());
    renderPage(<AdminFranchisesPage />);
    await screen.findByText('GoodFood Lyon');
    await userEvent.type(screen.getByLabelText('Rechercher un franchisé'), 'nice');
    expect(screen.queryByText('GoodFood Lyon')).toBeNull();
    expect(screen.getByText('GoodFood Nice')).toBeTruthy();
    await userEvent.clear(screen.getByLabelText('Rechercher un franchisé'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Filtrer par statut' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Inactif' }));
    expect(screen.getByText('GoodFood Paris')).toBeTruthy();
    expect(screen.queryByText('GoodFood Lyon')).toBeNull();
    await userEvent.type(screen.getByLabelText('Rechercher un franchisé'), 'zzz');
    expect(screen.getByText('Aucun résultat')).toBeTruthy();
  });

  it('affiche l\'état vide', async () => {
    mockFetch({ ...routes(), 'GET /api/restaurants': [] });
    renderPage(<AdminFranchisesPage />);
    expect(await screen.findByText('Aucun franchisé')).toBeTruthy();
  });

  it('crée un franchisé', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/restaurants': restaurant({ id: 'r9' }) });
    renderPage(<AdminFranchisesPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter un Franchisé/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Good Food Nice'), 'GoodFood Lille');
    await userEvent.type(screen.getByPlaceholderText('ex. good-food-nice'), 'lille');
    await userEvent.type(screen.getByPlaceholderText('ex. 12 avenue Jean Médecin, Nice'), '3 rue Faidherbe');
    await userEvent.type(screen.getByLabelText('Ville'), 'Lille');
    await userEvent.click(screen.getByRole('button', { name: 'Créer le franchisé' }));
    await waitFor(() => expect(f.find('POST', '/api/restaurants')).toHaveLength(1));
    expect(f.find('POST', '/api/restaurants')[0].body).toEqual({
      name: 'GoodFood Lille',
      slug: 'lille',
      address: '3 rue Faidherbe',
      city: 'Lille',
      plan: 'standard',
    });
  });

  it('montre l\'erreur de création', async () => {
    mockFetch({ ...routes(), 'POST /api/restaurants': new Response(JSON.stringify({ error: "A restaurant with slug 'lille' already exists" }), { status: 409 }) });
    renderPage(<AdminFranchisesPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter un Franchisé/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Good Food Nice'), 'X');
    await userEvent.type(screen.getByPlaceholderText('ex. good-food-nice'), 'lille');
    await userEvent.type(screen.getByPlaceholderText('ex. 12 avenue Jean Médecin, Nice'), 'rue');
    await userEvent.type(screen.getByLabelText('Ville'), 'Lille');
    await userEvent.click(screen.getByRole('button', { name: 'Créer le franchisé' }));
    expect(await screen.findByText(/Un restaurant existe déjà avec cet identifiant/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Ajouter un franchisé')).toBeNull();
  });

  it('modifie un franchisé', async () => {
    const f = mockFetch({ ...routes(), 'PATCH /api/restaurants/r1': restaurant() });
    renderPage(<AdminFranchisesPage />);
    const card = (await screen.findByText('GoodFood Lyon')).closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Modifier' }));
    const name = await screen.findByDisplayValue('GoodFood Lyon');
    await userEvent.clear(name);
    await userEvent.type(name, 'GoodFood Lyon 2');
    await userEvent.click(screen.getByLabelText('Restaurant actif'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/restaurants/r1')).toHaveLength(1));
    expect(f.find('PATCH', '/api/restaurants/r1')[0].body).toMatchObject({ name: 'GoodFood Lyon 2', isActive: false });
  });

  it('ferme puis rouvre temporairement la prise de commandes', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/restaurants/r1/order-intake': restaurant(), 'PUT /api/restaurants/r3/order-intake': restaurant() });
    renderPage(<AdminFranchisesPage />);
    await screen.findByText('GoodFood Lyon');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer temporairement GoodFood Lyon' }));
    await waitFor(() => expect(f.find('PUT', '/api/restaurants/r1/order-intake')).toHaveLength(1));
    expect(f.find('PUT', '/api/restaurants/r1/order-intake')[0].body).toEqual({ acceptingOrders: false });
    await userEvent.click(screen.getByRole('button', { name: 'Rouvrir GoodFood Nice' }));
    await waitFor(() => expect(f.find('PUT', '/api/restaurants/r3/order-intake')).toHaveLength(1));
    expect(f.find('PUT', '/api/restaurants/r3/order-intake')[0].body).toEqual({ acceptingOrders: true });
  });

  it('affiche les détails d\'exploitation', async () => {
    mockFetch(routes());
    renderPage(<AdminFranchisesPage />);
    const card = (await screen.findByText('GoodFood Lyon')).closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Détails' }));
    expect(within(card).getByText(/rayon 5 km/)).toBeTruthy();
    expect(within(card).getByText(/Préparation ~15 min/)).toBeTruthy();
    expect(within(card).getByText('0400000000')).toBeTruthy();
    await waitFor(() => expect(within(card).getByText('7')).toBeTruthy());
  });
});

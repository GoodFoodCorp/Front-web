import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { restaurant, signIn, signOut } from '../test/fixtures';
import { RestaurantSettingsPage } from './RestaurantSettingsPage';

beforeEach(() => signIn(['manager']));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const lundi = restaurant({ openingHours: [{ day: 1, opens: '09:00', closes: '18:00' }] });
const routes = (r = restaurant()) => ({ 'GET /api/restaurants/r1': r });

describe('RestaurantSettingsPage', () => {
  it('affiche l\'état d\'ouverture et les réglages actuels', async () => {
    mockFetch(routes());
    renderPage(<RestaurantSettingsPage />);
    expect(await screen.findByText('Réglages du restaurant')).toBeTruthy();
    expect((screen.getByLabelText('Rayon de livraison (km)') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('Frais de livraison (€)') as HTMLInputElement).value).toBe('2.5');
    expect((screen.getByLabelText('Temps de préparation (min)') as HTMLInputElement).value).toBe('15');
    expect(screen.getByText(/Les clients peuvent commander/)).toBeTruthy();
  });

  it('ferme puis rouvre temporairement le restaurant', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/restaurants/r1/order-intake': restaurant({ acceptingOrders: false }) });
    renderPage(<RestaurantSettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fermer temporairement' }));
    await waitFor(() => expect(f.find('PUT', '/api/restaurants/r1/order-intake')).toHaveLength(1));
    expect(f.find('PUT', '/api/restaurants/r1/order-intake')[0].body).toEqual({ acceptingOrders: false });
  });

  it('propose de rouvrir un restaurant fermé temporairement', async () => {
    mockFetch(routes(restaurant({ acceptingOrders: false, isOpenNow: false, openState: 'CLOSED_BY_RESTAURANT' })));
    renderPage(<RestaurantSettingsPage />);
    expect(await screen.findByRole('button', { name: 'Rouvrir le restaurant' })).toBeTruthy();
    expect(screen.getByText(/Fermé temporairement/, { selector: 'p' })).toBeTruthy();
  });

  it('modifie les horaires : jour, plages, copie du lundi', async () => {
    const f = mockFetch({ ...routes(lundi), 'PUT /api/restaurants/r1/operations': lundi });
    renderPage(<RestaurantSettingsPage />);
    await screen.findByText('Réglages du restaurant');
    const open = (t: string) => screen.getByRole('switch', { name: new RegExp(t) });
    expect(open('Lundi').getAttribute('aria-checked')).toBe('true');
    expect(open('Mardi').getAttribute('aria-checked')).toBe('false');

    await userEvent.click(open('Mardi'));
    expect(open('Mardi').getAttribute('aria-checked')).toBe('true');
    await userEvent.click(open('Mardi'));
    expect(open('Mardi').getAttribute('aria-checked')).toBe('false');

    await userEvent.click(screen.getAllByRole('button', { name: /Plage/ })[0]);
    const second = screen.getByLabelText('Lundi, ouverture 2');
    expect((second as HTMLInputElement).value).toBe('19:00');
    await userEvent.click(screen.getAllByRole('button', { name: /Retirer cette plage du lundi/ })[1]);
    expect(screen.queryByLabelText('Lundi, ouverture 2')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /Appliquer les horaires du lundi/ }));
    expect(open('Dimanche').getAttribute('aria-checked')).toBe('true');
    await userEvent.type(screen.getByLabelText('Téléphone'), '5');
    const fee = screen.getByLabelText('Frais de livraison (€)');
    await userEvent.clear(fee);
    await userEvent.type(fee, '3.5');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/restaurants/r1/operations')).toHaveLength(1));
    const body = f.find('PUT', '/api/restaurants/r1/operations')[0].body as { openingHours: unknown[]; deliveryFeeCents: number; phone: string };
    expect(body.openingHours).toHaveLength(7);
    expect(body.deliveryFeeCents).toBe(350);
    expect(body.phone).toBe('04000000005');
    expect(await screen.findByText('Réglages enregistrés.')).toBeTruthy();
  });

  it('avertit quand aucun jour n\'est ouvert', async () => {
    mockFetch(routes(restaurant({ openingHours: [], isOpenNow: false, openState: 'NO_HOURS' })));
    renderPage(<RestaurantSettingsPage />);
    expect(await screen.findByText(/Aucun jour d’ouverture/)).toBeTruthy();
  });

  it('affiche l\'erreur du serveur', async () => {
    mockFetch({ ...routes(), 'PUT /api/restaurants/r1/operations': new Response('{"error":"opening hours must use the hh:mm format"}', { status: 400 }) });
    renderPage(<RestaurantSettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Heures invalides/);
  });
});

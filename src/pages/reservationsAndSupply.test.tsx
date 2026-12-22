import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { restaurant, signIn, signOut, stockItem } from '../test/fixtures';
import { ReservationsPage } from './ReservationsPage';
import { PortalReservationsPage } from './PortalReservationsPage';
import { ReplenishmentsPage } from './ReplenishmentsPage';
import { SuppliersPage } from './SuppliersPage';

beforeEach(() => signIn(['user']));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const reservation = (over: Record<string, unknown> = {}) => ({
  _id: 'rs1',
  restaurantId: 'r1',
  customerId: 'u1',
  customerName: 'Marie Dupont',
  phone: '0601020304',
  partySize: 4,
  reservationAt: '2030-03-01T19:30:00Z',
  status: 'PENDING',
  notes: '',
  ...over,
});

describe('ReservationsPage', () => {
  const routes = (over: Record<string, unknown> = {}) => ({
    'GET /api/restaurants': [restaurant()],
    'GET /api/reservations/mine': [reservation(), reservation({ _id: 'rs2', status: 'CANCELLED' }), reservation({ _id: 'rs3', status: 'SEATED' })],
    ...over,
  });

  it('liste mes réservations et annule celles qui le peuvent', async () => {
    const f = mockFetch(routes({ 'PATCH /api/reservations/rs1/cancel': reservation({ status: 'CANCELLED' }) }));
    renderPage(<ReservationsPage />);
    expect((await screen.findAllByText('GoodFood Lyon')).length).toBe(3);
    const cancel = screen.getAllByRole('button', { name: 'Annuler' });
    expect(cancel).toHaveLength(1);
    await userEvent.click(cancel[0]);
    await waitFor(() => expect(f.find('PATCH', '/api/reservations/rs1/cancel')).toHaveLength(1));
  });

  it('affiche l\'état vide', async () => {
    mockFetch(routes({ 'GET /api/reservations/mine': [] }));
    renderPage(<ReservationsPage />);
    expect(await screen.findByText('Aucune réservation')).toBeTruthy();
  });

  it('réserve une table : restaurant, date, créneau, couverts', async () => {
    const f = mockFetch(routes({
      'GET /api/reservations/availability': [{ time: '19:00', hour: 19, full: false, remainingCovers: 1 }],
      'POST /api/reservations': reservation(),
    }));
    renderPage(<ReservationsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Réserver une table/ }));
    const submit = screen.getByRole('button', { name: 'Réserver' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    await userEvent.click(screen.getByRole('combobox', { name: 'Restaurant' }));
    await userEvent.click(await screen.findByRole('option', { name: /GoodFood Lyon/ }));
    await userEvent.type(screen.getByPlaceholderText('Marie Dupont'), 'Marie Dupont');
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    await userEvent.click(screen.getByRole('button', { name: '15' }));
    const slots = await screen.findAllByRole('button', { name: /^\d{2}:\d{2}(, complet)?$/ });
    expect(slots.length).toBeGreaterThan(3);
    await waitFor(() => expect(f.calls.some((c) => c.path === '/api/reservations/availability' && c.search.includes('restaurantId=r1'))).toBe(true));
    const full = await screen.findByRole('button', { name: '19:00, complet' });
    expect((full as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByPlaceholderText('06 01 02 03 04'), '0601020304');
    const free = slots.find((s) => !s.getAttribute('aria-label')?.includes('complet')) as HTMLElement;
    await userEvent.click(free);
    expect(submit.disabled).toBe(false);
    await userEvent.click(submit);
    await waitFor(() => expect(f.find('POST', '/api/reservations')).toHaveLength(1));
    expect(f.find('POST', '/api/reservations')[0].body).toMatchObject({ restaurantId: 'r1', customerName: 'Marie Dupont', partySize: 2, phone: '0601020304' });
    await waitFor(() => expect(screen.queryByPlaceholderText('Marie Dupont')).toBeNull());
  });

  it('montre l\'erreur du serveur à la réservation', async () => {
    mockFetch(routes({ 'GET /api/reservations/availability': [], 'POST /api/reservations': new Response('{"error":"complet"}', { status: 409 }) }));
    renderPage(<ReservationsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Réserver une table/ }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Restaurant' }));
    await userEvent.click(await screen.findByRole('option', { name: /GoodFood Lyon/ }));
    await userEvent.type(screen.getByPlaceholderText('Marie Dupont'), 'Marie');
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    await userEvent.click(screen.getByRole('button', { name: '15' }));
    const slots = await screen.findAllByRole('button', { name: /^\d{2}:\d{2}$/ });
    await userEvent.click(slots[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Réserver' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
  });
});

describe('PortalReservationsPage', () => {
  beforeEach(() => signIn(['manager']));

  it('fait avancer une réservation selon son statut', async () => {
    const f = mockFetch({
      'GET /api/reservations/restaurant': [reservation(), reservation({ _id: 'rs2', customerName: 'Paul', status: 'CONFIRMED' }), reservation({ _id: 'rs3', customerName: 'Zoé', status: 'NO_SHOW' })],
      'PATCH /api/reservations/rs1/status': reservation({ status: 'CONFIRMED' }),
      'PATCH /api/reservations/rs2/status': reservation({ status: 'SEATED' }),
    });
    renderPage(<PortalReservationsPage />);
    expect(await screen.findByText('Marie Dupont')).toBeTruthy();
    expect(screen.getAllByText('4 couverts', { exact: false })).toHaveLength(3);
    expect(screen.getAllByRole('button')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/reservations/rs1/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/reservations/rs1/status')[0].body).toEqual({ status: 'CONFIRMED' });
    await userEvent.click(screen.getByRole('button', { name: 'Installer' }));
    await waitFor(() => expect(f.find('PATCH', '/api/reservations/rs2/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/reservations/rs2/status')[0].body).toEqual({ status: 'SEATED' });
  });

  it('affiche l\'état vide', async () => {
    mockFetch({ 'GET /api/reservations/restaurant': [] });
    renderPage(<PortalReservationsPage />);
    expect(await screen.findByText('Aucune réservation')).toBeTruthy();
  });
});

describe('ReplenishmentsPage', () => {
  const request = (over: Record<string, unknown> = {}) => ({
    id: 'q1',
    tenantId: 'r1',
    stockItemId: 's1',
    quantityRequested: 25,
    status: 'PENDING',
    requestedBy: 'u1',
    isAutomatic: true,
    requestedAt: '2025-03-02T10:00:00Z',
    updatedAt: '2025-03-02T10:00:00Z',
    ...over,
  });
  const routes = () => ({
    'GET /api/replenishment-requests': [request(), request({ id: 'q2', status: 'ORDERED', isAutomatic: false })],
    'GET /api/stocks': [stockItem()],
  });

  it('un gérant consulte les demandes sans pouvoir les traiter', async () => {
    signIn(['manager']);
    mockFetch(routes());
    renderPage(<ReplenishmentsPage />);
    expect((await screen.findAllByText('Steak haché')).length).toBe(2);
    expect(screen.getByText('Auto')).toBeTruthy();
    expect(screen.getByText('En attente')).toBeTruthy();
    expect(screen.getByText('Commandée')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('le siège fait avancer ou annule une demande', async () => {
    signIn(['admin'], { tenantId: null });
    const f = mockFetch({ ...routes(), 'PATCH /api/replenishment-requests/q1/status': request(), 'PATCH /api/replenishment-requests/q2/status': request() });
    renderPage(<ReplenishmentsPage />);
    await userEvent.click(await screen.findByRole('button', { name: '→ Approuvée' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q1/status')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q1/status')).toHaveLength(2));
    expect(f.find('PATCH', '/api/replenishment-requests/q1/status')[1].body).toEqual({ status: 'CANCELLED' });
    await userEvent.click(screen.getByRole('button', { name: '→ Reçue' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q2/status')).toHaveLength(1));
  });

  it('affiche l\'état vide', async () => {
    signIn(['manager']);
    mockFetch({ ...routes(), 'GET /api/replenishment-requests': [] });
    renderPage(<ReplenishmentsPage />);
    expect(await screen.findByText('Aucune demande')).toBeTruthy();
  });
});

describe('SuppliersPage', () => {
  beforeEach(() => signIn(['manager']));
  const supplier = { id: 'sp1', restaurantId: 'r1', name: 'Metro', contactName: 'Jean', email: 'jean@metro.fr', phone: '0102030405', createdAt: '2025-01-01T00:00:00Z' };

  it('liste les fournisseurs et supprime l\'un d\'eux', async () => {
    const f = mockFetch({ 'GET /api/franchise/suppliers': [supplier], 'DELETE /api/franchise/suppliers/sp1': null });
    renderPage(<SuppliersPage />);
    expect(await screen.findByText('Metro')).toBeTruthy();
    expect(screen.getByText('jean@metro.fr')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Supprimer le fournisseur'));
    await waitFor(() => expect(f.find('DELETE', '/api/franchise/suppliers/sp1')).toHaveLength(1));
  });

  it('crée un fournisseur', async () => {
    const f = mockFetch({ 'GET /api/franchise/suppliers': [], 'POST /api/franchise/suppliers': supplier });
    renderPage(<SuppliersPage />);
    expect(await screen.findByText('Aucun fournisseur')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Nouveau fournisseur/ }));
    const dialog = screen.getByPlaceholderText('ex. Metro').closest('form') as HTMLElement;
    await userEvent.type(within(dialog).getByPlaceholderText('ex. Metro'), 'Metro');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'jean@metro.fr');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(f.find('POST', '/api/franchise/suppliers')).toHaveLength(1));
    expect(f.find('POST', '/api/franchise/suppliers')[0].body).toEqual({ name: 'Metro', contactName: '', email: 'jean@metro.fr', phone: '' });
    await waitFor(() => expect(screen.queryByPlaceholderText('ex. Metro')).toBeNull());
  });

  it('montre l\'erreur de création et permet d\'annuler', async () => {
    mockFetch({ 'GET /api/franchise/suppliers': [], 'POST /api/franchise/suppliers': new Response('{"error":"x"}', { status: 500 }) });
    renderPage(<SuppliersPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Nouveau fournisseur/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Metro'), 'Metro');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByPlaceholderText('ex. Metro')).toBeNull();
  });
});

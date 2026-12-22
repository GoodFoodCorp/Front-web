import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { signIn, signOut } from '../test/fixtures';
import { useAuthStore } from '../store/authStore';

vi.mock('../services/realtime', () => ({
  realtime: () => ({ on: vi.fn(), off: vi.fn() }),
  ask: vi.fn().mockResolvedValue({ ok: false }),
  closeRealtime: vi.fn(),
}));
vi.mock('../features/tracking/LiveMap', () => ({
  LiveMap: ({ towards }: { towards: string }) => <div data-testid="live-map">carte vers {towards}</div>,
}));

import { CourierPage } from './CourierPage';

const geo = { address: '1 rue du Resto', lat: 45.7, lng: 4.8 };
const delivery = (over: Record<string, unknown> = {}) => ({
  _id: 'dl1',
  orderId: 'abcdef1234567890',
  customerId: 'c1',
  restaurantId: 'r1',
  livreurId: 'u1',
  status: 'ASSIGNED',
  pickup: geo,
  dropoff: { address: '9 rue du Client', lat: 45.8, lng: 4.9 },
  assignedAt: null,
  pickedUpAt: null,
  deliveredAt: null,
  estimatedDeliveryTime: null,
  courierFeeCents: 400,
  ...over,
});
const offer = (over: Record<string, unknown> = {}) => ({
  id: 'av1',
  orderId: 'ffffffff00000000',
  pickup: { address: '3 rue Offre', lat: 1, lng: 2 },
  dropoffArea: { lat: 1, lng: 2 },
  distanceKm: 2.5,
  courierFeeCents: 300,
  tipCents: 100,
  estimatedDeliveryTime: null,
  ...over,
});
const profile = (over: Record<string, unknown> = {}) => ({
  id: 'cp1',
  userId: 'u1',
  vehicleType: 'bike',
  siret: '123456789',
  city: 'Lyon',
  hasBagEquipped: true,
  isAvailable: true,
  ...over,
});
const overview = (over: Record<string, unknown> = {}) => ({
  totalEarned: 120,
  availableBalance: 60,
  withdrawnTotal: 40,
  pendingAmount: 0,
  minWithdrawal: 20,
  completedTrips: 12,
  trips: [{ id: 't1', orderId: 'o1', pickupAddress: 'Resto A', dropoffAddress: 'Client B', deliveredAt: '2025-03-01T12:00:00Z', amount: 5 }],
  ibanMasked: 'FR76 **** 1234',
  rating: { average: 4.6, count: 8 },
  withdrawals: [{ id: 'w1', amount: 40, ibanMasked: 'FR76 **** 1234', status: 'PAID', requestedAt: '2025-02-01T10:00:00Z' }],
  ...over,
});

const routes = () => ({
  'GET /api/courier-profile': profile(),
  'GET /api/deliveries/mine': [],
  'GET /api/deliveries/available': [],
  'GET /api/deliveries/history': overview(),
  'POST /api/auth/logout': null,
});

beforeEach(() => signIn(['livreur']));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const renderCourier = () => renderPage(<CourierPage />, { route: '/courier', path: '/courier' });
const tab = (name: string) => screen.getAllByRole('button', { name: new RegExp(name) })[0];

describe('CourierPage - courses', () => {
  it('affiche les états vides quand rien n\'est proposé', async () => {
    mockFetch(routes());
    renderCourier();
    expect(await screen.findByText('Aucune course en cours')).toBeTruthy();
    expect(await screen.findByText('Aucune course pour le moment')).toBeTruthy();
  });

  it('liste les offres par gain décroissant et accepte une course', async () => {
    const f = mockFetch({
      ...routes(),
      'GET /api/deliveries/available': [offer({ id: 'low', courierFeeCents: 100, tipCents: 0, pickup: { address: 'Petite offre', lat: 1, lng: 2 } }), offer()],
      'POST /api/deliveries/av1/accept': delivery(),
    });
    renderCourier();
    const buttons = await screen.findAllByRole('button', { name: /Accepter la course/ });
    expect(buttons).toHaveLength(2);
    const titles = screen.getAllByText(/Offre|3 rue/).map((e) => e.textContent);
    expect(titles[0]).toContain('3 rue Offre');
    expect(screen.getByText(/dont .* de pourboire/)).toBeTruthy();
    await userEvent.click(buttons[0]);
    await waitFor(() => expect(f.find('POST', '/api/deliveries/av1/accept')).toHaveLength(1));
  });

  it('hors ligne, invite à passer en ligne', async () => {
    const f = mockFetch({ ...routes(), 'GET /api/courier-profile': profile({ isAvailable: false }), 'PATCH /api/courier-profile/availability': profile() });
    renderCourier();
    expect(await screen.findByText('Vous êtes hors ligne')).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'Disponible pour des courses' }));
    await waitFor(() => expect(f.find('PATCH', '/api/courier-profile/availability')).toHaveLength(1));
    expect(f.find('PATCH', '/api/courier-profile/availability')[0].body).toEqual({ isAvailable: true });
  });

  it('course assignée : récupérer la commande, ou la libérer', async () => {
    const f = mockFetch({
      ...routes(),
      'GET /api/deliveries/mine': [delivery()],
      'GET /api/deliveries/dl1/route': { route: null, etaAt: null },
      'POST /api/deliveries/dl1/pickup': delivery({ status: 'PICKED_UP' }),
      'POST /api/deliveries/dl1/release': delivery(),
    });
    renderCourier();
    expect(await screen.findByText('Commande #abcdef12')).toBeTruthy();
    expect(screen.getByTestId('live-map').textContent).toContain('restaurant');
    expect(screen.getByText('Localisation indisponible sur cet appareil')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Google Maps/ });
    expect(link.getAttribute('href')).toContain('destination=45.7,4.8');
    await userEvent.click(screen.getByRole('button', { name: /J'ai récupéré la commande/ }));
    await waitFor(() => expect(f.find('POST', '/api/deliveries/dl1/pickup')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Libérer la course' }));
    await waitFor(() => expect(f.find('POST', '/api/deliveries/dl1/release')).toHaveLength(1));
  });

  it('en route vers le client : le code à 4 chiffres est exigé', async () => {
    const f = mockFetch({
      ...routes(),
      'GET /api/deliveries/mine': [delivery({ status: 'IN_TRANSIT' })],
      'GET /api/deliveries/dl1/route': { route: null, etaAt: new Date(Date.now() + 10 * 60_000).toISOString() },
      'POST /api/deliveries/dl1/dropoff': new Response(JSON.stringify({ error: 'code invalide' }), { status: 400 }),
    });
    renderCourier();
    const input = await screen.findByLabelText('Code donné par le client');
    const submit = screen.getByRole('button', { name: /Commande livrée/ }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await userEvent.type(input, '12a345');
    expect((input as HTMLInputElement).value).toBe('1234');
    expect(submit.disabled).toBe(false);
    expect(await screen.findByText(/Arrivée client/)).toBeTruthy();
    await userEvent.click(submit);
    await waitFor(() => expect(f.find('POST', '/api/deliveries/dl1/dropoff')).toHaveLength(1));
    expect(f.find('POST', '/api/deliveries/dl1/dropoff')[0].body).toEqual({ code: '1234' });
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
  });
});

describe('CourierPage - gains', () => {
  it('affiche le solde, les courses et demande un virement', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/courier-profile/withdrawals': {} });
    renderCourier();
    await userEvent.click(tab('Gains'));
    expect(await screen.findByText('Client B')).toBeTruthy();
    expect(screen.getByText('4,6 / 5')).toBeTruthy();
    expect(screen.getByText('8 avis')).toBeTruthy();
    expect(screen.getByText('Versé')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Demander/ }));
    await waitFor(() => expect(f.find('POST', '/api/courier-profile/withdrawals')).toHaveLength(1));
  });

  it('bloque le virement sous le minimum ou quand un virement est en cours', async () => {
    mockFetch({
      ...routes(),
      'GET /api/deliveries/history': overview({
        availableBalance: 5,
        pendingAmount: 30,
        trips: [],
        ibanMasked: null,
        rating: { average: null, count: 0 },
        withdrawals: [{ id: 'w2', amount: 30, ibanMasked: 'x', status: 'PENDING', requestedAt: '2025-02-01T10:00:00Z' }],
      }),
    });
    renderCourier();
    await userEvent.click(tab('Gains'));
    expect(await screen.findByText('Aucune course livrée')).toBeTruthy();
    expect(screen.getByText('Ajoutez votre IBAN dans le profil.', { exact: false })).toBeTruthy();
    expect(screen.getByText(/en cours de traitement/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Demander/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('indique quand les gains sont indisponibles', async () => {
    mockFetch({ ...routes(), 'GET /api/deliveries/history': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) });
    renderCourier();
    await userEvent.click(tab('Gains'));
    expect(await screen.findByText('Gains indisponibles')).toBeTruthy();
  });
});

describe('CourierPage - profil', () => {
  it('enregistre le profil livreur, permis exigé pour un scooter', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/courier-profile': profile({ vehicleType: 'scooter' }) });
    renderCourier();
    await userEvent.click(tab('Profil'));
    expect(await screen.findByText('Mon profil livreur')).toBeTruthy();
    expect(screen.queryByText('N° de permis')).toBeNull();
    await userEvent.click(screen.getByRole('combobox', { name: 'Véhicule' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Scooter' }));
    await userEvent.type(screen.getByLabelText('N° de permis'), 'P123');
    await userEvent.type(screen.getByLabelText('IBAN'), 'fr7630006000011234567890189');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/courier-profile')).toHaveLength(1));
    expect(f.find('PUT', '/api/courier-profile')[0].body).toMatchObject({
      vehicleType: 'scooter',
      iban: 'FR7630006000011234567890189',
      drivingLicenseNumber: 'P123',
      siret: '123456789',
    });
    expect(await screen.findByText('Profil enregistré.')).toBeTruthy();
  });

  it('la déconnexion ferme la session', async () => {
    mockFetch(routes());
    renderCourier();
    await userEvent.click(await screen.findByLabelText('Déconnexion'));
    await waitFor(() => expect(useAuthStore.getState().userId).toBeNull());
    expect(within(document.body).getByText('autre page')).toBeTruthy();
  });
});

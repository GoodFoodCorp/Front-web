import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { order, restaurant, reviewSummary, signIn, signOut } from '../test/fixtures';
import { useLocationStore } from '../store/locationStore';
import { RestaurantsPage } from './RestaurantsPage';
import { MyOrdersPage } from './MyOrdersPage';

const place = (over: Record<string, unknown> = {}) => ({
  label: 'Paris 75006',
  street: '',
  postalCode: '75006',
  city: 'Paris',
  country: 'France',
  countryCode: 'FR',
  latitude: 48.85,
  longitude: 2.33,
  ...over,
});

const restaurants = () => [
  restaurant(),
  restaurant({ id: 'r2', name: 'GoodFood Paris', city: 'Paris', address: '5 rue Bonaparte', latitude: 48.853, longitude: 2.333, deliveryFeeCents: 0 }),
  restaurant({ id: 'r3', name: 'GoodFood Nice', city: 'Nice', isOpenNow: false, openState: 'OUTSIDE_HOURS', nextOpeningDay: 2, nextOpeningTime: '10:00', latitude: 43.7, longitude: 7.26 }),
];

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /api/restaurants': restaurants(),
  'GET /api/reviews/summary': [reviewSummary({ restaurant_id: 'r2' })],
  'GET /api/promos/welcome': { code: 'BIENVENUE', percent_off: 15, available: true, eligible: true },
  'GET /api/restaurants/address-suggestions': [place()],
  ...over,
});

beforeEach(() => useLocationStore.getState().setPlace(null));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  signOut();
  useLocationStore.getState().setPlace(null);
});

describe('RestaurantsPage', () => {
  it('affiche l\'accueil, les restaurants et l\'offre de bienvenue pour un visiteur', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />, { route: '/', path: '/' });
    expect(await screen.findByText('Bienvenue chez Good Food !')).toBeTruthy();
    expect(await screen.findByText(/−15 % sur votre première commande avec le code/)).toBeTruthy();
    expect(screen.getByText('Tous nos restaurants (3)')).toBeTruthy();
    expect(screen.getByText('GoodFood Nice')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });

  it('un client connecté copie le code de bienvenue', async () => {
    signIn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Profiter maintenant' }));
    expect(writeText).toHaveBeenCalledWith('BIENVENUE');
    expect(await screen.findByText('Code copié ✓')).toBeTruthy();
  });

  it('masque l\'offre pour qui ne peut plus l\'utiliser', async () => {
    signIn();
    mockFetch(routes({ 'GET /api/promos/welcome': { code: 'BIENVENUE', percent_off: 15, available: true, eligible: false } }));
    renderPage(<RestaurantsPage />);
    await screen.findByText('Bienvenue chez Good Food !');
    expect(screen.queryByText('Offre de bienvenue')).toBeNull();
  });

  it('affiche l\'état vide sans restaurant', async () => {
    mockFetch(routes({ 'GET /api/restaurants': [] }));
    renderPage(<RestaurantsPage />);
    expect(await screen.findByText('Aucun restaurant')).toBeTruthy();
  });

  it('le bouton de réservation ouvre la page de réservation', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />, { route: '/', path: '/' });
    await userEvent.click(await screen.findByRole('button', { name: /Réserver une table/ }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });
});

describe('RestaurantFinder', () => {
  const finder = () => screen.findByLabelText('Ville, code postal, adresse ou nom du restaurant');

  it('propose les restaurants par nom et ouvre celui choisi', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />, { route: '/', path: '/' });
    await userEvent.type(await finder(), 'nice');
    await userEvent.click(await screen.findByRole('option', { name: /GoodFood Nice/ }));
    expect(screen.getByText('autre page')).toBeTruthy();
  });

  it('classe par distance après le choix d\'un lieu puis efface le lieu', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await userEvent.type(await finder(), 'Paris 750');
    await userEvent.click(await screen.findByRole('option', { name: 'Paris 75006' }));
    expect(await screen.findByText('Paris 75006', { selector: 'span.text-brand' })).toBeTruthy();
    expect(screen.getByText('Le plus proche')).toBeTruthy();
    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(names.indexOf('GoodFood Paris')).toBeLessThan(names.indexOf('GoodFood Nice'));
    expect(useLocationStore.getState().place?.label).toBe('Paris 75006');
    await userEvent.click(screen.getByRole('button', { name: /Effacer le lieu/ }));
    expect(useLocationStore.getState().place).toBeNull();
  });

  it('navigue au clavier dans les suggestions', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    const input = await finder();
    await userEvent.type(input, 'goodfood');
    await screen.findAllByRole('option');
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{ArrowDown}{Escape}');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Effacer' }));
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('indique qu\'aucun résultat ne correspond', async () => {
    mockFetch(routes({ 'GET /api/restaurants/address-suggestions': [] }));
    renderPage(<RestaurantsPage />);
    await userEvent.type(await finder(), 'qqqqqq');
    expect(await screen.findByText(/Aucun résultat : essayez une ville/)).toBeTruthy();
  });

  it('filtre les restaurants ouverts maintenant', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await screen.findByText('GoodFood Nice');
    await userEvent.click(screen.getByRole('button', { name: 'Ouverts maintenant' }));
    expect(screen.queryByText('GoodFood Nice')).toBeNull();
    expect(screen.getByText('GoodFood Lyon')).toBeTruthy();
  });

  it('propose de lever le filtre quand rien n\'est ouvert', async () => {
    mockFetch(routes({ 'GET /api/restaurants': [restaurant({ isOpenNow: false, openState: 'OUTSIDE_HOURS' })] }));
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ouverts maintenant' }));
    expect(screen.getByText('Aucun restaurant ouvert en ce moment')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Voir tous les restaurants' }));
    expect(screen.getByText('GoodFood Lyon')).toBeTruthy();
  });

  it('pagine la liste de plus de neuf restaurants', async () => {
    const many = Array.from({ length: 11 }, (_, i) => restaurant({ id: `r${i}`, name: `Resto ${String(i).padStart(2, '0')}`, city: 'Lyon' }));
    mockFetch(routes({ 'GET /api/restaurants': many }));
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Voir plus de restaurants \(2 autres\)/ }));
    expect(screen.getByText('Resto 10')).toBeTruthy();
  });

  it('« Autour de moi » utilise la position du navigateur', async () => {
    const getCurrentPosition = vi.fn((ok: (p: unknown) => void) => ok({ coords: { latitude: 45.76, longitude: 4.84 } }));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Autour de moi/ }));
    expect(await screen.findByText('votre position')).toBeTruthy();
    expect(useLocationStore.getState().place).toMatchObject({ lat: 45.76, lng: 4.84 });
  });

  it('« Autour de moi » signale un refus de localisation', async () => {
    const getCurrentPosition = vi.fn((_ok: unknown, err: () => void) => err());
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Autour de moi/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Position indisponible/);
  });

  it('« Autour de moi » signale un navigateur sans géolocalisation', async () => {
    mockFetch(routes());
    renderPage(<RestaurantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Autour de moi/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/ne permet pas de vous localiser/);
  });
});

describe('MyOrdersPage', () => {
  beforeEach(() => signIn());

  it('sépare les commandes en cours et passées', async () => {
    mockFetch({
      'GET /api/restaurants': restaurants(),
      'GET /api/orders': [
        order({ id: 'aaaaaaaa1', status: 'PAYMENT_PENDING' }),
        order({ id: 'bbbbbbbb2', status: 'DELIVERED', fulfillment: 'PICKUP', items: [1, 2, 3, 4, 5].map((n) => ({ id: `i${n}`, menu_item_id: `d${n}`, menu_item_name: `Plat ${n}`, quantity: 1, unit_price_cents: 500 })) }),
      ],
    });
    renderPage(<MyOrdersPage />);
    expect(await screen.findByText('En cours')).toBeTruthy();
    expect(screen.getByText('Passées')).toBeTruthy();
    expect(screen.getByText('À payer')).toBeTruthy();
    expect(screen.getByText(/et 2 autres/)).toBeTruthy();
    expect(screen.getByText(/À emporter · .* · #bbbbbbbb/)).toBeTruthy();
    expect((await screen.findAllByText('GoodFood Lyon')).length).toBe(2);
    expect(screen.getAllByRole('link')[0].getAttribute('href')).toBe('/orders/aaaaaaaa1');
  });

  it('charge la page suivante', async () => {
    const page = Array.from({ length: 20 }, (_, i) => order({ id: `ord-${String(i).padStart(4, '0')}`, status: 'DELIVERED' }));
    const f = mockFetch({
      'GET /api/restaurants': restaurants(),
      'GET /api/orders': (url: URL) => (url.searchParams.get('offset') === '0' ? page : [order({ id: 'ord-last', status: 'DELIVERED' })]),
    });
    renderPage(<MyOrdersPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Afficher plus de commandes' }));
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('offset=20'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Afficher plus de commandes' })).toBeNull());
  });

  it('affiche l\'état vide', async () => {
    mockFetch({ 'GET /api/restaurants': restaurants(), 'GET /api/orders': [] });
    renderPage(<MyOrdersPage />);
    expect(await screen.findByText('Aucune commande')).toBeTruthy();
  });
});

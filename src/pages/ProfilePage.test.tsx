import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { field } from '../test/dom';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { dishDto, restaurant, signIn, signOut } from '../test/fixtures';
import { useAuthStore } from '../store/authStore';
import { ProfilePage } from './ProfilePage';

const profile = {
  user_id: 'u1',
  first_name: 'Ada',
  last_name: 'Lovelace',
  phone: '0600000000',
  avatar_url: '',
  age: 36,
  updated_at: '2025-01-01T00:00:00Z',
};

const card = {
  id: 'pm1',
  cardholder_name: 'Ada',
  brand: 'Visa',
  last4: '4242',
  exp_month: 12,
  exp_year: 2030,
  is_default: true,
  created_at: '2025-01-01T00:00:00Z',
};

const routes = () => ({
  'GET /api/users/me': profile,
  'GET /api/users/me/addresses': [
    { id: 'a1', label: 'Domicile', street: '1 rue A', zip_code: '69001', city: 'Lyon', country_code: 'FR', is_default: true, full_address: '1 rue A, 69001 Lyon' },
    { id: 'a2', label: 'Bureau', street: '2 rue B', zip_code: '75001', city: 'Paris', country_code: 'FR', is_default: false, full_address: '2 rue B, 75001 Paris' },
  ],
  'GET /api/users/me/notifications': { email_orders: true, email_promos: false, sms_orders: false },
  'GET /api/payments/methods': [card],
  'GET /api/payments/me': [
    { id: 'pay1', order_id: 'abcdef123456', status: 'SUCCEEDED', amount_cents: 2400, currency: 'EUR', paid_at: '2025-03-01T12:00:00Z' },
    { id: 'pay2', order_id: 'fedcba654321', status: 'FAILED', amount_cents: 900, currency: 'EUR' },
  ],
  'GET /api/users/me/favorites': [
    { id: 'f1', kind: 'restaurant', target_id: 'r1', created_at: '2025-01-01T00:00:00Z' },
    { id: 'f2', kind: 'dish', target_id: 'd1', created_at: '2025-01-01T00:00:00Z' },
  ],
  'GET /api/restaurants': [restaurant()],
  'GET /api/menu/by-ids': [dishDto()],
  'POST /api/auth/logout': null,
});

beforeEach(() => signIn(['user', 'manager']));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  signOut();
});

async function open(tab?: string, extra: Record<string, unknown> = {}) {
  const f = mockFetch({ ...routes(), ...extra });
  renderPage(<ProfilePage />, { route: '/profile', path: '/profile' });
  await screen.findByText('Informations personnelles');
  if (tab) await userEvent.click(screen.getByRole('button', { name: tab }));
  return f;
}

describe('ProfilePage - profil', () => {
  it('affiche l\'identité, les rôles et les informations', async () => {
    await open();
    expect(screen.getAllByText('Ada Lovelace').length).toBeGreaterThan(0);
    expect(screen.getByText('Client')).toBeTruthy();
    expect(screen.getByText('Gérant(e)')).toBeTruthy();
    expect(screen.getByText('0600000000')).toBeTruthy();
    expect(screen.getByText('36')).toBeTruthy();
  });

  it('modifie les informations personnelles', async () => {
    const f = await open(undefined, { 'PUT /api/users/me': { ...profile, first_name: 'Grace' } });
    await userEvent.click(screen.getByRole('button', { name: /Modifier/ }));
    const first = await screen.findByDisplayValue('Ada');
    await userEvent.clear(first);
    await userEvent.type(first, 'Grace');
    const age = screen.getByDisplayValue('36');
    await userEvent.clear(age);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/users/me')).toHaveLength(1));
    expect(f.find('PUT', '/api/users/me')[0].body).toMatchObject({ first_name: 'Grace', age: null });
    await waitFor(() => expect(screen.queryByText('Modifier mes informations')).toBeNull());
  });

  it('montre l\'erreur du serveur à l\'enregistrement', async () => {
    await open(undefined, { 'PUT /api/users/me': new Response(JSON.stringify({ error: 'refusé' }), { status: 400 }) });
    await userEvent.click(screen.getByRole('button', { name: /Modifier/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Modifier mes informations')).toBeNull();
  });

  it('envoie une photo de profil', async () => {
    const f = await open(undefined, { 'POST /api/users/me/avatar': { ...profile, avatar_url: 'http://x/a.png' } });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['x'], 'a.png', { type: 'image/png' }));
    await waitFor(() => expect(f.find('POST', '/api/users/me/avatar')).toHaveLength(1));
  });

  it('une rubrique à venir affiche « Bientôt »', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: /Livraison/ }));
    expect(screen.getByText('Bientôt')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Livraison/ }));
    expect(screen.queryByText('Bientôt')).toBeNull();
  });

  it('la déconnexion vide la session', async () => {
    const f = await open();
    await userEvent.click(screen.getByRole('button', { name: /Déconnexion/ }));
    await waitFor(() => expect(useAuthStore.getState().userId).toBeNull());
    await waitFor(() => expect(f.find('POST', '/api/auth/logout')).toHaveLength(1));
    expect(screen.getByText('autre page')).toBeTruthy();
  });
});

describe('ProfilePage - adresses', () => {
  it('liste, ajoute puis supprime une adresse', async () => {
    const f = await open('Mes Adresses', {
      'POST /api/users/me/addresses': { id: 'a3' },
      'DELETE /api/users/me/addresses/a2': null,
      'GET /api/restaurants/address-suggestions': [
        { label: '10 rue de Rennes, Paris', street: '10 rue de Rennes', postalCode: '75006', city: 'Paris', country: 'France', countryCode: 'FR', latitude: 1, longitude: 2 },
      ],
    });
    expect(await screen.findByText('Domicile')).toBeTruthy();
    expect(screen.getByText('Par défaut')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /Ajouter/ }));
    await userEvent.type(await screen.findByPlaceholderText('Domicile…'), 'Maison');
    await userEvent.type(screen.getByPlaceholderText('Ex. 10 rue de Rennes, Paris'), '10 rue de Re');
    await userEvent.click(await screen.findByRole('option', { name: /10 rue de Rennes/ }));
    expect((field('Rue') as HTMLInputElement).value).toBe('10 rue de Rennes');
    expect((field('Ville') as HTMLInputElement).value).toBe('Paris');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: "Ajouter l'adresse" }));
    await waitFor(() => expect(f.find('POST', '/api/users/me/addresses')).toHaveLength(1));
    expect(f.find('POST', '/api/users/me/addresses')[0].body).toMatchObject({
      label: 'Maison',
      street: '10 rue de Rennes',
      zip_code: '75006',
      is_default: true,
    });

    await userEvent.click(screen.getAllByLabelText("Supprimer l'adresse")[1]);
    await waitFor(() => expect(f.find('DELETE', '/api/users/me/addresses/a2')).toHaveLength(1));
  });

  it('affiche l\'état vide', async () => {
    await open('Mes Adresses', { 'GET /api/users/me/addresses': [] });
    expect(await screen.findByText('Aucune adresse')).toBeTruthy();
  });
});

describe('ProfilePage - paiements', () => {
  it('liste les cartes et l\'historique, supprime une carte', async () => {
    const f = await open('Paiements', { 'DELETE /api/payments/methods/pm1': null });
    expect(await screen.findByText(/4242/)).toBeTruthy();
    expect(screen.getByText(/Commande #abcdef12/)).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Supprimer la carte'));
    await waitFor(() => expect(f.find('DELETE', '/api/payments/methods/pm1')).toHaveLength(1));
  });

  it('ajoute une carte de test en mode démonstration', async () => {
    const f = await open('Paiements', { 'POST /api/payments/methods': card });
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter une carte/ }));
    await userEvent.click(await screen.findByLabelText(/Mastercard/));
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la carte' }));
    await waitFor(() => expect(f.find('POST', '/api/payments/methods')).toHaveLength(1));
    expect(f.find('POST', '/api/payments/methods')[0].body).toEqual({ payment_method_id: 'pm_card_mastercard', is_default: true });
  });

  it('affiche les états vides', async () => {
    await open('Paiements', { 'GET /api/payments/methods': [], 'GET /api/payments/me': [] });
    expect(await screen.findByText('Aucun moyen de paiement')).toBeTruthy();
    expect(screen.getByText('Aucun paiement')).toBeTruthy();
  });
});

describe('ProfilePage - favoris', () => {
  it('liste et retire les favoris', async () => {
    const f = await open('Favoris', {
      'DELETE /api/users/me/favorites/restaurant/r1': null,
      'DELETE /api/users/me/favorites/dish/d1': null,
    });
    expect(await screen.findByText('GoodFood Lyon')).toBeTruthy();
    expect(await screen.findByText('Burger Classic')).toBeTruthy();
    const [removeRestaurant, removeDish] = screen.getAllByLabelText('Retirer des favoris');
    await userEvent.click(removeRestaurant);
    await waitFor(() => expect(f.find('DELETE', '/api/users/me/favorites/restaurant/r1')).toHaveLength(1));
    await userEvent.click(removeDish);
    await waitFor(() => expect(f.find('DELETE', '/api/users/me/favorites/dish/d1')).toHaveLength(1));
  });

  it('affiche les états vides', async () => {
    await open('Favoris', { 'GET /api/users/me/favorites': [] });
    expect(await screen.findByText('Aucun restaurant favori')).toBeTruthy();
    expect(screen.getByText('Aucun plat favori')).toBeTruthy();
  });
});

describe('ProfilePage - paramètres', () => {
  it('met à jour les notifications', async () => {
    const f = await open('Paramètres', { 'PUT /api/users/me/notifications': { email_orders: true, email_promos: true, sms_orders: false } });
    await userEvent.click(await screen.findByRole('switch', { name: 'Emails promotionnels' }));
    await waitFor(() => expect(f.find('PUT', '/api/users/me/notifications')).toHaveLength(1));
    expect(f.find('PUT', '/api/users/me/notifications')[0].body).toMatchObject({ email_promos: true });
  });

  it('change le mot de passe puis déconnecte', async () => {
    const f = await open('Paramètres', { 'PUT /api/user/me/password': { message: 'ok' } });
    await userEvent.type((await screen.findByText('Mot de passe actuel'), field('Mot de passe actuel')), 'Ancien1234!');
    await userEvent.type(field('Nouveau mot de passe'), 'Nouveau1234!');
    await userEvent.type(field('Confirmer'), 'Nouveau1234!');
    await userEvent.click(screen.getByRole('button', { name: 'Changer le mot de passe' }));
    await waitFor(() => expect(f.find('PUT', '/api/user/me/password')).toHaveLength(1));
    expect(f.find('PUT', '/api/user/me/password')[0].body).toMatchObject({ current_password: 'Ancien1234!', new_password: 'Nouveau1234!' });
    await waitFor(() => expect(useAuthStore.getState().userId).toBeNull());
  });

  it('refuse un mot de passe de confirmation différent', async () => {
    const f = await open('Paramètres');
    await userEvent.type((await screen.findByText('Mot de passe actuel'), field('Mot de passe actuel')), 'Ancien1234!');
    await userEvent.type(field('Nouveau mot de passe'), 'Nouveau1234!');
    await userEvent.type(field('Confirmer'), 'Autre12345!');
    await userEvent.click(screen.getByRole('button', { name: 'Changer le mot de passe' }));
    expect(f.find('PUT', '/api/user/me/password')).toHaveLength(0);
  });

  it('supprime le compte après confirmation du mot de passe', async () => {
    const f = await open('Paramètres', { 'DELETE /api/user/me': { message: 'ok' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }));
    await userEvent.type(field('Confirmez avec votre mot de passe'), 'Secret123!');
    const submit = document.querySelector('form.bg-red-50 button[type="submit"]') as HTMLButtonElement;
    await userEvent.click(submit);
    await waitFor(() => expect(f.find('DELETE', '/api/user/me')).toHaveLength(1));
    expect(f.find('DELETE', '/api/user/me')[0].body).toEqual({ password: 'Secret123!' });
  });

  it('annule la suppression du compte', async () => {
    await open('Paramètres');
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByRole('button', { name: 'Supprimer mon compte' })).toBeTruthy();
  });

  it('télécharge les données personnelles', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const f = await open('Paramètres', { 'GET /api/users/me/export': { email: 'a@b.fr' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger mes données' }));
    await waitFor(() => expect(f.find('GET', '/api/users/me/export')).toHaveLength(1));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
  });
});

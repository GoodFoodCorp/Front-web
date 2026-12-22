import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { metricsDto, restaurant, signIn, signOut } from '../test/fixtures';
import { AdminStaffPage } from './AdminStaffPage';
import { AdminSettingsPage } from './AdminSettingsPage';
import { AdminDashboardPage } from './AdminDashboardPage';
import { AdminPayoutsPage } from './AdminPayoutsPage';

beforeEach(() => signIn(['admin'], { tenantId: null, userId: 'me' }));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

const member = (over: Record<string, unknown> = {}) => ({
  id: 'm1',
  email: 'gerant@example.com',
  tenant_id: 'r1',
  is_email_verified: true,
  roles: [{ id: 2, name: 'Manager', slug: 'manager' }],
  created_at: '2025-02-01T10:00:00Z',
  ...over,
});

describe('AdminStaffPage', () => {
  const routes = () => ({
    'GET /api/restaurants': [restaurant(), restaurant({ id: 'r2', name: 'GoodFood Paris', city: 'Paris' })],
    'GET /api/admin/users': {
      data: [
        member(),
        member({ id: 'me', email: 'moi@example.com', tenant_id: null, roles: [{ id: 1, name: 'Admin', slug: 'admin' }] }),
        member({ id: 'm3', email: 'client@example.com', tenant_id: null, is_email_verified: false, roles: [] }),
      ],
      total: 45,
    },
  });

  it('liste les comptes avec rôle, restaurant et pagination', async () => {
    const f = mockFetch(routes());
    renderPage(<AdminStaffPage />);
    expect(await screen.findByText('gerant@example.com')).toBeTruthy();
    expect(screen.getByText('(non confirmé)')).toBeTruthy();
    expect(await screen.findByText('GoodFood Lyon')).toBeTruthy();
    expect(screen.getByText('Page 1 / 2')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Suivant' }));
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('page=2'))).toBe(true));
    expect(await screen.findByText('Page 2 / 2')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Précédent' }));
    expect(await screen.findByText('Page 1 / 2')).toBeTruthy();
  });

  it('recherche par email après une courte pause', async () => {
    const f = mockFetch(routes());
    renderPage(<AdminStaffPage />);
    await screen.findByText('gerant@example.com');
    await userEvent.type(screen.getByLabelText('Rechercher un compte par email'), 'gerant');
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('q=gerant'))).toBe(true));
  });

  it('affiche l\'état vide d\'une recherche sans résultat', async () => {
    mockFetch({ ...routes(), 'GET /api/admin/users': { data: [], total: 0 } });
    renderPage(<AdminStaffPage />);
    expect(await screen.findByText('Aucun compte')).toBeTruthy();
  });

  it('rattache un gérant à un autre restaurant', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/admin/users/m1/role': member() });
    renderPage(<AdminStaffPage />);
    const row = (await screen.findByText('gerant@example.com')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Modifier' }));
    await userEvent.click(await screen.findByRole('combobox', { name: 'Restaurant' }));
    await userEvent.click(await screen.findByRole('option', { name: /GoodFood Paris/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/admin/users/m1/role')).toHaveLength(1));
    expect(f.find('PUT', '/api/admin/users/m1/role')[0].body).toEqual({ role: 'manager', restaurant_id: 'r2' });
  });

  it('passe un compte en livreur sans restaurant', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/admin/users/m3/role': member({ id: 'm3' }) });
    renderPage(<AdminStaffPage />);
    const row = (await screen.findByText('client@example.com')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Modifier' }));
    await userEvent.click(await screen.findByRole('combobox', { name: 'Rôle' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Livreur' }));
    expect(screen.queryByText('Restaurant', { selector: 'label' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/admin/users/m3/role')).toHaveLength(1));
    expect(f.find('PUT', '/api/admin/users/m3/role')[0].body).toEqual({ role: 'livreur', restaurant_id: '' });
  });

  it('interdit de modifier son propre rôle', async () => {
    mockFetch(routes());
    renderPage(<AdminStaffPage />);
    const row = (await screen.findByText('moi@example.com')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Modifier' }));
    expect(await screen.findByText('Vous ne pouvez pas modifier votre propre rôle.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Enregistrer' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Vous ne pouvez pas modifier votre propre rôle.')).toBeNull();
  });
});

describe('AdminSettingsPage', () => {
  const ai = (over: Record<string, unknown> = {}) => ({
    provider: 'demo',
    base_url: '',
    model: '',
    timeout_seconds: 60,
    has_key: false,
    key_hint: '',
    source: 'env',
    ...over,
  });
  const routes = () => ({
    'GET /api/menu-categories': [
      { id: 'c1', name: 'Burgers' },
      { id: 'c2', name: 'Pizzas' },
    ],
    'GET /api/chat/admin/settings/': {
      settings: ai(),
      providers: [
        { name: 'openai', base_url: 'https://api.openai.com/v1', model: 'gpt-5-mini', needs_key: true },
        { name: 'ollama', base_url: 'http://localhost:11434', model: 'llama', needs_key: false },
      ],
    },
  });

  it('ajoute et supprime une catégorie', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/menu-categories': { id: 'c3', name: 'Tacos' }, 'DELETE /api/menu-categories/c2': null });
    renderPage(<AdminSettingsPage />);
    expect(await screen.findByText('Burgers')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Nouvelle catégorie/ }));
    const add = screen.getByRole('button', { name: 'Ajouter' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await userEvent.type(screen.getByPlaceholderText('ex. Tacos'), '  Tacos ');
    await userEvent.click(add);
    await waitFor(() => expect(f.find('POST', '/api/menu-categories')).toHaveLength(1));
    expect(f.find('POST', '/api/menu-categories')[0].body).toEqual({ name: 'Tacos' });
    await userEvent.click(screen.getByLabelText('Supprimer Pizzas'));
    await waitFor(() => expect(f.find('DELETE', '/api/menu-categories/c2')).toHaveLength(1));
  });

  it('affiche l\'état vide et l\'erreur d\'ajout', async () => {
    mockFetch({ ...routes(), 'GET /api/menu-categories': [], 'POST /api/menu-categories': new Response(JSON.stringify({ error: 'this category already exists' }), { status: 409 }) });
    renderPage(<AdminSettingsPage />);
    expect(await screen.findByText('Aucune catégorie')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Nouvelle catégorie/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. Tacos'), 'Burgers');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Cette catégorie existe déjà.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByPlaceholderText('ex. Tacos')).toBeNull();
  });

  it('configure le fournisseur IA : la clé est exigée', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/chat/admin/settings/': ai({ provider: 'openai', source: 'admin' }) });
    renderPage(<AdminSettingsPage />);
    await screen.findByText('Assistant IA (chat)');
    await userEvent.click(await screen.findByRole('combobox', { name: 'Fournisseur' }));
    await userEvent.click(await screen.findByRole('option', { name: /openai/ }));
    const save = screen.getByRole('button', { name: 'Enregistrer' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByText('Ce fournisseur demande une clé API.')).toBeTruthy();
    await userEvent.type(screen.getByPlaceholderText('sk-…'), 'sk-secret');
    await userEvent.type(screen.getByPlaceholderText('gpt-5-mini'), 'gpt-5-mini');
    expect(save.disabled).toBe(false);
    await userEvent.click(save);
    await waitFor(() => expect(f.find('PUT', '/api/chat/admin/settings/')).toHaveLength(1));
    expect(f.find('PUT', '/api/chat/admin/settings/')[0].body).toMatchObject({ provider: 'openai', api_key: 'sk-secret', model: 'gpt-5-mini' });
    expect(await screen.findByText(/le chat utilise maintenant ce modèle/)).toBeTruthy();
  });

  it('teste le modèle actuel et revient à la config serveur', async () => {
    const f = mockFetch({
      ...routes(),
      'GET /api/chat/admin/settings/': { settings: ai({ provider: 'openai', source: 'admin', has_key: true, key_hint: 'abcd', model: 'gpt' }), providers: [{ name: 'openai', base_url: '', model: 'gpt', needs_key: true }] },
      'POST /api/chat/admin/settings/test': { ok: true, message: 'Modèle joignable', latency_ms: 1500 },
      'DELETE /api/chat/admin/settings/': ai(),
    });
    renderPage(<AdminSettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tester le modèle actuel' }));
    expect(await screen.findByText(/Modèle joignable \(1\.5 s\)/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Revenir à la config serveur' }));
    await waitFor(() => expect(f.find('DELETE', '/api/chat/admin/settings/')).toHaveLength(1));
  });

  it('signale un test de modèle en échec', async () => {
    mockFetch({ ...routes(), 'POST /api/chat/admin/settings/test': { ok: false, message: 'Clé refusée', latency_ms: 300 } });
    renderPage(<AdminSettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tester le modèle actuel' }));
    expect(await screen.findByText(/Clé refusée/)).toBeTruthy();
  });
});

describe('AdminDashboardPage', () => {
  it('affiche les indicateurs du réseau et change de période', async () => {
    const f = mockFetch({ 'GET /api/analytics/network': metricsDto() });
    renderPage(<AdminDashboardPage />);
    expect(await screen.findByText("Chiffre d'affaires")).toBeTruthy();
    expect(screen.getByText('Panier moyen').parentElement?.parentElement?.textContent).toMatch(/29,38/);
    expect(screen.getByText('Top restaurants')).toBeTruthy();
    expect(screen.getAllByText('GoodFood Lyon').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Burger Classic').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: '7 jours' }));
    await waitFor(() => expect(f.calls.some((c) => c.search.includes('days=7'))).toBe(true));
    expect(screen.getByRole('button', { name: '7 jours' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('affiche les listes vides quand rien n\'a été vendu', async () => {
    mockFetch({ 'GET /api/analytics/network': metricsDto({ top_dishes: [], top_restaurants: [], revenue_by_day: [], orders_count: 0, cancelled_count: 0 }) });
    renderPage(<AdminDashboardPage />);
    expect(await screen.findByText('Aucune vente sur la période')).toBeTruthy();
    expect(screen.getByText('Aucun plat vendu sur la période')).toBeTruthy();
  });

  it('signale des indicateurs indisponibles', async () => {
    mockFetch({ 'GET /api/analytics/network': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) });
    renderPage(<AdminDashboardPage />);
    expect(await screen.findByText('Indicateurs indisponibles')).toBeTruthy();
  });
});

describe('AdminPayoutsPage', () => {
  const payout = (over: Record<string, unknown> = {}) => ({
    id: 'w1',
    livreurId: 'abcdef1234',
    amount: 42.5,
    iban: 'FR7630006000011234567890189',
    ibanMasked: 'FR76 **** 0189',
    status: 'PENDING',
    requestedAt: '2025-03-01T10:00:00Z',
    paidAt: null,
    ...over,
  });

  it('liste les demandes à payer et marque une demande payée', async () => {
    const f = mockFetch({
      'GET /api/courier-profile/admin/withdrawals': [payout(), payout({ id: 'w2', amount: 10 })],
      'PATCH /api/courier-profile/admin/withdrawals/w1/paid': payout({ status: 'PAID' }),
    });
    renderPage(<AdminPayoutsPage />);
    expect((await screen.findAllByText('FR7630006000011234567890189')).length).toBe(2);
    expect(screen.getByText(/2 demande\(s\)/)).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'Marquer comme payée' })[0]);
    await waitFor(() => expect(f.find('PATCH', '/api/courier-profile/admin/withdrawals/w1/paid')).toHaveLength(1));
    expect(f.calls[0].search).toContain('status=PENDING');
  });

  it('bascule sur les paiements effectués', async () => {
    const f = mockFetch({ 'GET /api/courier-profile/admin/withdrawals': (url: URL) => (url.searchParams.get('status') === 'PAID' ? [payout({ status: 'PAID', paidAt: '2025-03-02T10:00:00Z' })] : []) });
    renderPage(<AdminPayoutsPage />);
    expect(await screen.findByText('Aucune demande à payer')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Payées' }));
    expect(await screen.findByText(/payé le/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Marquer comme payée' })).toBeNull();
    expect(f.calls.some((c) => c.search.includes('status=PAID'))).toBe(true);
  });

  it('affiche l\'état vide des paiements enregistrés', async () => {
    mockFetch({ 'GET /api/courier-profile/admin/withdrawals': [] });
    renderPage(<AdminPayoutsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payées' }));
    expect(await screen.findByText('Aucun paiement enregistré')).toBeTruthy();
  });
});

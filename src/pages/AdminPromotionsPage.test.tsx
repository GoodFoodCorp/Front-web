import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { signIn, signOut } from '../test/fixtures';
import { AdminPromotionsPage } from './AdminPromotionsPage';

const promo = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  code: 'WELCOME10',
  percent_off: 10,
  min_order_amount_cents: 1500,
  max_redemptions: 100,
  redemptions_used: 0,
  starts_at: '2025-01-01T00:00:00Z',
  is_active: true,
  once_per_customer: true,
  created_at: '2025-01-01T00:00:00Z',
  ...over,
});

const routes = () => ({ 'GET /api/promos': [promo(), promo({ id: 'p2', code: 'ETE20', percent_off: 20, redemptions_used: 5, max_redemptions: null, min_order_amount_cents: 0, is_active: false, once_per_customer: false })] });

beforeEach(() => signIn(['admin'], { tenantId: null }));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

describe('AdminPromotionsPage', () => {
  it('affiche les compteurs et la liste des codes', async () => {
    mockFetch(routes());
    renderPage(<AdminPromotionsPage />);
    expect(await screen.findByText('WELCOME10')).toBeTruthy();
    expect(screen.getByText('Codes créés').nextElementSibling?.textContent).toBe('2');
    expect(screen.getByText('Codes actifs').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('Utilisations totales').nextElementSibling?.textContent).toBe('5');
    expect(screen.getByText('0 / 100')).toBeTruthy();
    expect(screen.getByText('1 par client')).toBeTruthy();
    expect(screen.getByText('Inactif')).toBeTruthy();
  });

  it('affiche l\'état vide', async () => {
    mockFetch({ 'GET /api/promos': [] });
    renderPage(<AdminPromotionsPage />);
    expect(await screen.findByText('Aucun code promo')).toBeTruthy();
  });

  it('crée un code promo', async () => {
    const f = mockFetch({ ...routes(), 'POST /api/promos': promo({ id: 'p3' }) });
    renderPage(<AdminPromotionsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Créer un code promo/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. WELCOME10'), 'noel25');
    const percent = screen.getByLabelText('Remise (%)');
    await userEvent.clear(percent);
    await userEvent.type(percent, '25');
    await userEvent.type(screen.getByPlaceholderText('vide = illimité'), '50');
    await userEvent.click(screen.getByLabelText('Une seule utilisation par client (offre de bienvenue)'));
    await userEvent.click(screen.getByRole('button', { name: 'Créer le code promo' }));
    await waitFor(() => expect(f.find('POST', '/api/promos')).toHaveLength(1));
    expect(f.find('POST', '/api/promos')[0].body).toMatchObject({
      code: 'NOEL25',
      percent_off: 25,
      max_redemptions: 50,
      once_per_customer: true,
      is_active: true,
    });
  });

  it('modifie un code : le code lui-même est verrouillé', async () => {
    const f = mockFetch({ ...routes(), 'PUT /api/promos/p1': promo() });
    renderPage(<AdminPromotionsPage />);
    const row = (await screen.findByText('WELCOME10')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Modifier' }));
    expect((await screen.findByDisplayValue('WELCOME10') as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText('Code actif'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(f.find('PUT', '/api/promos/p1')).toHaveLength(1));
    expect(f.find('PUT', '/api/promos/p1')[0].body).toMatchObject({ code: 'WELCOME10', is_active: false });
  });

  it('montre l\'erreur du serveur et permet d\'annuler', async () => {
    mockFetch({ ...routes(), 'POST /api/promos': new Response(JSON.stringify({ error: 'a promo code with this name already exists' }), { status: 409 }) });
    renderPage(<AdminPromotionsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Créer un code promo/ }));
    await userEvent.type(screen.getByPlaceholderText('ex. WELCOME10'), 'dup');
    await userEvent.click(screen.getByRole('button', { name: 'Créer le code promo' }));
    expect(await screen.findByText('Un code promo porte déjà ce nom.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Créer le code promo')).toBeNull();
  });

  it('supprime un code non utilisé après confirmation, jamais un code utilisé', async () => {
    const f = mockFetch({ ...routes(), 'DELETE /api/promos/p1': null });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPage(<AdminPromotionsPage />);
    await screen.findByText('WELCOME10');
    expect((screen.getByLabelText('Supprimer le code ETE20') as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText('Supprimer le code WELCOME10'));
    expect(f.find('DELETE', '/api/promos/p1')).toHaveLength(0);
    await userEvent.click(screen.getByLabelText('Supprimer le code WELCOME10'));
    await waitFor(() => expect(f.find('DELETE', '/api/promos/p1')).toHaveLength(1));
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

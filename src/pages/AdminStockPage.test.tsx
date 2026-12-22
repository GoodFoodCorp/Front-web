import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { restaurant, signIn, signOut, stockItem } from '../test/fixtures';
import { AdminStockPage } from './AdminStockPage';

const request = (over: Record<string, unknown> = {}) => ({
  id: 'q1',
  tenantId: 'r1',
  stockItemId: 's1',
  quantityRequested: 25,
  status: 'PENDING',
  requestedBy: 'u1',
  isAutomatic: false,
  requestedAt: '2025-03-02T10:00:00Z',
  updatedAt: '2025-03-02T10:00:00Z',
  ...over,
});

const routes = () => ({
  'GET /api/restaurants': [restaurant(), restaurant({ id: 'r2', name: 'GoodFood Paris' })],
  'GET /api/stocks': (url: URL) =>
    url.searchParams.get('tenantId') === 'r1'
      ? [stockItem(), stockItem({ id: 's2', name: 'Cheddar', quantityOnHand: 1, isBelowMinimum: true })]
      : [stockItem({ id: 's3', tenantId: 'r2', name: 'Pain', isBelowMinimum: false })],
  'GET /api/replenishment-requests': [
    request(),
    request({ id: 'q2', status: 'APPROVED', stockItemId: 's2', isAutomatic: true, requestedAt: '2025-03-01T10:00:00Z' }),
    request({ id: 'q3', status: 'RECEIVED', stockItemId: 's3', tenantId: 'r2' }),
  ],
});

beforeEach(() => signIn(['admin'], { tenantId: null }));
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

describe('AdminStockPage', () => {
  it('consolide le stock du réseau avec les alertes en premier', async () => {
    mockFetch(routes());
    renderPage(<AdminStockPage />);
    expect(await screen.findByRole('cell', { name: 'Cheddar' })).toBeTruthy();
    expect(screen.getByText('Articles suivis').nextElementSibling?.textContent).toBe('3');
    expect(screen.getByText('Sous le seuil minimum').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('1 restaurant concerné')).toBeTruthy();
    expect(screen.getByText('Réappros en attente').nextElementSibling?.textContent).toBe('1');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('Cheddar');
  });

  it('filtre par restaurant, par recherche et par alertes', async () => {
    mockFetch(routes());
    renderPage(<AdminStockPage />);
    await screen.findByRole('cell', { name: 'Cheddar' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Restaurant' }));
    await userEvent.click(await screen.findByRole('option', { name: 'GoodFood Paris' }));
    expect(screen.queryByRole('cell', { name: 'Cheddar' })).toBeNull();
    expect(screen.getByRole('cell', { name: 'Pain' })).toBeTruthy();

    await userEvent.click(screen.getByLabelText('Alertes uniquement'));
    expect(screen.getByText('Aucune alerte de stock')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Alertes uniquement'));
    await userEvent.type(screen.getByLabelText('Rechercher un article'), 'zzz');
    expect(screen.getByText('Aucun article')).toBeTruthy();
  });

  it('fait avancer une demande de réapprovisionnement', async () => {
    const f = mockFetch({ ...routes(), 'PATCH /api/replenishment-requests/q1/status': request({ status: 'APPROVED' }), 'PATCH /api/replenishment-requests/q2/status': request({ status: 'ORDERED' }) });
    renderPage(<AdminStockPage />);
    await screen.findByRole('cell', { name: 'Cheddar' });
    await userEvent.click(await screen.findByRole('button', { name: '→ Approuvée' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q1/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/replenishment-requests/q1/status')[0].body).toEqual({ status: 'APPROVED' });
    expect(screen.getByText('Auto')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '→ Commandée' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q2/status')).toHaveLength(1));
  });

  it('refuse une demande en attente', async () => {
    const f = mockFetch({ ...routes(), 'PATCH /api/replenishment-requests/q1/status': request({ status: 'CANCELLED' }) });
    renderPage(<AdminStockPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser' }));
    await waitFor(() => expect(f.find('PATCH', '/api/replenishment-requests/q1/status')).toHaveLength(1));
    expect(f.find('PATCH', '/api/replenishment-requests/q1/status')[0].body).toEqual({ status: 'CANCELLED' });
  });

  it('signale les restaurants dont le stock n\'a pas pu être chargé', async () => {
    mockFetch({
      ...routes(),
      'GET /api/stocks': (url: URL) => (url.searchParams.get('tenantId') === 'r2' ? new Response('{"error":"x"}', { status: 500 }) : [stockItem()]),
      'GET /api/replenishment-requests': [],
    });
    renderPage(<AdminStockPage />);
    expect(await screen.findByText(/Le stock de 1 restaurant n'a pas pu être chargé/)).toBeTruthy();
    expect(screen.getByText('Aucune demande')).toBeTruthy();
  });
});

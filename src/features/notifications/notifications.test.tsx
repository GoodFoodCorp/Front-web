import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { mockFetch } from '../../test/fetchMock';
import { newQueryClient } from '../../test/render';
import { signIn, signOut } from '../../test/fixtures';
import { useNotificationStore, type AppNotification } from './notificationStore';

const sock = vi.hoisted(() => {
  const handlers = new Map<string, Set<(...a: unknown[]) => void>>();
  return {
    handlers,
    on: (e: string, h: (...a: unknown[]) => void) => {
      if (!handlers.has(e)) handlers.set(e, new Set());
      handlers.get(e)!.add(h);
    },
    off: (e: string, h: (...a: unknown[]) => void) => void handlers.get(e)?.delete(h),
    emit: (e: string, ...a: unknown[]) => handlers.get(e)?.forEach((h) => h(...a)),
    close: undefined as unknown as ReturnType<typeof vi.fn>,
  };
});
const closeRealtime = vi.hoisted(() => vi.fn());
vi.mock('../../services/realtime', () => ({ realtime: () => sock, closeRealtime }));

import { NotificationBell } from './NotificationBell';
import { Toaster } from './Toaster';
import { RealtimeBridge } from './RealtimeBridge';

const note = (over: Partial<AppNotification> = {}): AppNotification => ({
  id: 'n1',
  title: 'Commande prête',
  body: 'Votre commande est prête',
  link: '/orders/o1',
  at: new Date().toISOString(),
  ...over,
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function mount(ui: React.ReactElement, client = newQueryClient()) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          {ui}
          <Routes>
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

beforeEach(() => {
  sock.handlers.clear();
  closeRealtime.mockClear();
  useNotificationStore.setState({ items: [], toasts: [], ownerId: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  signOut();
  useNotificationStore.setState({ items: [], toasts: [], ownerId: null });
});

describe('NotificationBell', () => {
  it('affiche le nombre de notifications non lues puis les marque lues à la fermeture', async () => {
    const f = mockFetch({ 'POST /api/notifications/read': null });
    useNotificationStore.setState({ items: [{ ...note(), read: false }, { ...note({ id: 'n2', at: new Date(Date.now() - 3 * 3600_000).toISOString() }), read: false }] });
    mount(<NotificationBell />);
    const bell = screen.getByRole('button', { name: 'Notifications, 2 non lues' });
    expect(bell.textContent).toBe('2');
    await userEvent.click(bell);
    expect(screen.getAllByText('Commande prête')).toHaveLength(2);
    expect(screen.getByText("à l'instant")).toBeTruthy();
    expect(screen.getByText('il y a 3 h')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(useNotificationStore.getState().items.some((i) => !i.read)).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(useNotificationStore.getState().items.every((i) => i.read)).toBe(true);
    await waitFor(() => expect(f.find('POST', '/api/notifications/read')).toHaveLength(1));
  });

  it('affiche « 9+ » au-delà de neuf et l\'état vide', async () => {
    useNotificationStore.setState({ items: Array.from({ length: 11 }, (_, i) => ({ ...note({ id: `n${i}` }), read: false })) });
    const { unmount } = mount(<NotificationBell />);
    expect(screen.getByRole('button', { name: /Notifications, 11 non lues/ }).textContent).toBe('9+');
    unmount();
    useNotificationStore.setState({ items: [] });
    mount(<NotificationBell tone="dark" />);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('Aucune notification')).toBeTruthy();
  });

  it('ouvre la page liée à une notification', async () => {
    mockFetch({ 'POST /api/notifications/read': null });
    useNotificationStore.setState({ items: [{ ...note(), read: false }] });
    mount(<NotificationBell />);
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await userEvent.click(screen.getByText('Commande prête'));
    expect(screen.getByTestId('where').textContent).toBe('/orders/o1');
    expect(screen.queryByText('Aucune notification')).toBeNull();
  });

  it('se ferme au clic à l\'extérieur', async () => {
    useNotificationStore.setState({ items: [{ ...note(), read: true }] });
    mount(<NotificationBell />);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('Votre commande est prête')).toBeTruthy();
    await userEvent.click(document.body);
    expect(screen.queryByText('Votre commande est prête')).toBeNull();
  });

  it('propose d\'activer les notifications système', async () => {
    const requestPermission = vi.fn().mockResolvedValue('granted');
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default', requestPermission }));
    mount(<NotificationBell />);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await userEvent.click(screen.getByRole('button', { name: /Recevoir les notifications même quand/ }));
    expect(requestPermission).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: /Recevoir les notifications même quand/ })).toBeNull());
  });
});

describe('Toaster', () => {
  it('affiche les toasts, ouvre le lien puis disparaît', async () => {
    useNotificationStore.setState({ toasts: [note()] });
    mount(<Toaster />);
    await userEvent.click(screen.getByText('Commande prête'));
    expect(screen.getByTestId('where').textContent).toBe('/orders/o1');
    expect(useNotificationStore.getState().toasts).toHaveLength(0);
  });

  it('se ferme à la main', async () => {
    useNotificationStore.setState({ toasts: [note()] });
    mount(<Toaster />);
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByText('Commande prête')).toBeNull();
  });

  it('disparaît seul après quelques secondes', () => {
    vi.useFakeTimers();
    try {
      useNotificationStore.setState({ toasts: [note()] });
      mount(<Toaster />);
      expect(screen.getByText('Commande prête')).toBeTruthy();
      act(() => void vi.advanceTimersByTime(6100));
      expect(useNotificationStore.getState().toasts).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RealtimeBridge', () => {
  const oscillator = { frequency: { value: 0 }, connect: vi.fn(() => ({ connect: vi.fn() })), start: vi.fn(), stop: vi.fn() };
  const audio = vi.fn(function () {
    return {
      currentTime: 0,
      destination: {},
      createOscillator: () => oscillator,
      createGain: () => ({ gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
    };
  });

  beforeEach(() => {
    oscillator.start.mockClear();
    vi.stubGlobal('AudioContext', audio);
  });

  it('ne se connecte pas hors session et coupe le canal', async () => {
    mockFetch();
    mount(<RealtimeBridge />);
    await waitFor(() => expect(closeRealtime).toHaveBeenCalled());
    expect(sock.handlers.size).toBe(0);
  });

  it('écoute le canal, synchronise la cloche et transforme les messages en notifications', async () => {
    signIn(['user']);
    const f = mockFetch({ 'GET /api/notifications': { items: [{ ...note({ id: 'old' }), read: true }], unread: 0 } });
    mount(<RealtimeBridge />);
    await waitFor(() => expect(f.find('GET', '/api/notifications')).toHaveLength(1));
    await waitFor(() => expect(useNotificationStore.getState().items.map((i) => i.id)).toEqual(['old']));
    expect(['notification', 'delivery:available', 'delivery:withdrawn', 'delivery:cancelled', 'connect'].every((e) => sock.handlers.get(e)?.size === 1)).toBe(true);

    act(() => sock.emit('notification', note({ id: 'live1' })));
    expect(useNotificationStore.getState().items[0].id).toBe('live1');
    expect(useNotificationStore.getState().toasts.map((t) => t.id)).toEqual(['live1']);
    expect(oscillator.start).not.toHaveBeenCalled();
    // un doublon rejoué après reconnexion est ignoré
    act(() => sock.emit('notification', note({ id: 'live1' })));
    expect(useNotificationStore.getState().items.filter((i) => i.id === 'live1')).toHaveLength(1);
  });

  it('une reconnexion recharge les listes et les notifications', async () => {
    signIn(['user']);
    const f = mockFetch({ 'GET /api/notifications': { items: [], unread: 0 } });
    const { client } = mount(<RealtimeBridge />);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await waitFor(() => expect(f.find('GET', '/api/notifications')).toHaveLength(1));
    act(() => sock.emit('connect'));
    await waitFor(() => expect(f.find('GET', '/api/notifications')).toHaveLength(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['orders'] });
    act(() => sock.emit('delivery:available'));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['deliveries'] });
  });

  it('un gérant est alerté par un son pour une nouvelle commande confirmée', async () => {
    signIn(['manager']);
    mockFetch({ 'GET /api/notifications': { items: [], unread: 0 } });
    mount(<RealtimeBridge />);
    await waitFor(() => expect(sock.handlers.get('notification')?.size).toBe(1));
    act(() => sock.emit('notification', note({ id: 'c1', status: 'CONFIRMED' })));
    expect(audio).toHaveBeenCalled();
    expect(oscillator.start).toHaveBeenCalled();
  });

  it('un livreur est alerté par un son pour une course disponible', async () => {
    signIn(['livreur']);
    mockFetch({ 'GET /api/notifications': { items: [], unread: 0 } });
    mount(<RealtimeBridge />);
    await waitFor(() => expect(sock.handlers.get('notification')?.size).toBe(1));
    act(() => sock.emit('notification', note({ id: 'd1', status: 'AVAILABLE' })));
    expect(oscillator.start).toHaveBeenCalled();
  });

  it('affiche une notification système quand l\'onglet est en arrière-plan', async () => {
    signIn(['user']);
    const shown = { onclick: null as null | (() => void) };
    const NotificationMock = vi.fn(function () {
      return shown;
    }) as unknown as typeof Notification;
    Object.assign(NotificationMock, { permission: 'granted' });
    vi.stubGlobal('Notification', NotificationMock);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    mockFetch({ 'GET /api/notifications': { items: [], unread: 0 } });
    mount(<RealtimeBridge />);
    await waitFor(() => expect(sock.handlers.get('notification')?.size).toBe(1));
    act(() => sock.emit('notification', note({ id: 's1' })));
    expect(NotificationMock).toHaveBeenCalledWith('Commande prête', expect.objectContaining({ body: 'Votre commande est prête', tag: 's1' }));
    expect(typeof shown.onclick).toBe('function');
  });

  it('se désabonne au démontage', async () => {
    signIn(['user']);
    mockFetch({ 'GET /api/notifications': { items: [], unread: 0 } });
    const { unmount } = mount(<RealtimeBridge />);
    await waitFor(() => expect(sock.handlers.get('notification')?.size).toBe(1));
    unmount();
    expect(sock.handlers.get('notification')?.size).toBe(0);
  });
});

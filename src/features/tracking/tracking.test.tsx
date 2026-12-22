import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { mockFetch } from '../../test/fetchMock';
import { renderQueryHook } from '../../test/render';

const handlers = new Map<string, (...a: never[]) => void>();
const socket = {
  on: vi.fn((e: string, h: (...a: never[]) => void) => handlers.set(e, h)),
  off: vi.fn((e: string) => handlers.delete(e)),
};
const ask = vi.fn();
vi.mock('../../services/realtime', () => ({ realtime: () => socket, ask: (...a: unknown[]) => ask(...a) }));

import { formatEta, navigationLinks, useDeliveryRoute, useLiveDelivery } from './useLiveDelivery';
import { useShareLocation } from './useShareLocation';

beforeEach(() => {
  handlers.clear();
  ask.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('formatEta', () => {
  it('rien sans date', () => {
    expect(formatEta(null)).toBeNull();
    expect(formatEta(undefined)).toBeNull();
  });
  it('imminent quand moins de deux minutes', () => {
    expect(formatEta(new Date(Date.now() + 30_000).toISOString())).toMatch(/· imminent$/);
    expect(formatEta(new Date(Date.now() - 600_000).toISOString())).toMatch(/· imminent$/);
  });
  it('indique les minutes restantes', () => {
    expect(formatEta(new Date(Date.now() + 15 * 60_000 + 1000).toISOString())).toMatch(/· dans 15 min$/);
  });
});

describe('navigationLinks', () => {
  it('construit les trois liens de navigation vers la destination', () => {
    const l = navigationLinks({ lat: 48.85, lng: 2.35 });
    expect(l.google).toContain('destination=48.85,2.35');
    expect(l.waze).toContain('ll=48.85,2.35');
    expect(l.apple).toContain('daddr=48.85,2.35');
  });
});

describe('useDeliveryRoute / useLiveDelivery', () => {
  it('ne charge rien tant que la livraison n\'est pas active', async () => {
    const f = mockFetch();
    renderQueryHook(() => useDeliveryRoute('d1', false));
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(f.calls).toHaveLength(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('charge l\'itinéraire initial, s\'abonne et applique les positions reçues', async () => {
    mockFetch({
      'GET /api/deliveries/d1/route': { route: [[1, 1], [2, 2]], etaAt: 'E0', remainingKm: 4, phase: 'TO_RESTAURANT' },
    });
    const { result, unmount } = renderQueryHook(() => useLiveDelivery('d1', true));
    await waitFor(() => expect(result.current.route).toEqual([[1, 1], [2, 2]]));
    expect(result.current.etaAt).toBe('E0');
    expect(ask).toHaveBeenCalledWith('delivery:subscribe', { deliveryId: 'd1' });

    act(() => handlers.get('position:broadcast')?.({ deliveryId: 'autre', lat: 0, lng: 0 } as never));
    expect(result.current.position).toBeNull();

    act(() =>
      handlers.get('position:broadcast')?.({
        deliveryId: 'd1', lat: 1, lng: 2, timestamp: 't', status: 'x', etaAt: 'E1', remainingKm: 1, phase: 'TO_CUSTOMER', route: [[9, 9]],
      } as never),
    );
    expect(result.current.position).toMatchObject({ lat: 1, lng: 2 });
    expect(result.current).toMatchObject({ route: [[9, 9]], etaAt: 'E1', remainingKm: 1, phase: 'TO_CUSTOMER' });

    act(() => handlers.get('connect')?.());
    expect(ask).toHaveBeenCalledTimes(2);
    unmount();
    expect(handlers.has('position:broadcast')).toBe(false);
  });

  it('absorbe un échec d\'abonnement', async () => {
    ask.mockRejectedValue(new Error('timeout'));
    mockFetch({ 'GET /api/deliveries/d1/route': { route: null } });
    const { result } = renderQueryHook(() => useLiveDelivery('d1', true));
    await waitFor(() => expect(ask).toHaveBeenCalled());
    expect(result.current.route).toBeNull();
  });
});

describe('useShareLocation', () => {
  type Watch = (pos: unknown) => void;
  let onPosition: Watch;
  let onError: (e: { code: number; PERMISSION_DENIED: number }) => void;
  const clearWatch = vi.fn();

  function stubGeolocation() {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (ok: Watch, ko: typeof onError) => {
          onPosition = ok;
          onError = ko;
          return 7;
        },
        clearWatch,
      },
    });
  }
  const fix = (lat: number, lng: number) => ({ coords: { latitude: lat, longitude: lng } });

  it('reste éteint sans livraison', () => {
    stubGeolocation();
    const { result } = renderHook(() => useShareLocation([]));
    expect(result.current.state).toBe('off');
  });

  it('partage la position, limite le débit et mémorise la route', async () => {
    stubGeolocation();
    ask.mockResolvedValue({ ok: true, position: { deliveryId: 'd1', lat: 1, lng: 2, timestamp: 't', status: 's', route: [[1, 2]] } });
    const { result, unmount } = renderHook(() => useShareLocation(['d1']));
    act(() => onPosition(fix(1, 2)));
    expect(result.current.state).toBe('on');
    expect(result.current.position).toEqual({ lat: 1, lng: 2 });
    await waitFor(() => expect(result.current.live.d1?.route).toEqual([[1, 2]]));
    expect(ask).toHaveBeenCalledWith('position:update', { deliveryId: 'd1', lat: 1, lng: 2 });

    act(() => onPosition(fix(3, 4)));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.current.position).toEqual({ lat: 3, lng: 4 });
    unmount();
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('ignore une réponse refusée ou en erreur', async () => {
    stubGeolocation();
    ask.mockResolvedValueOnce({ ok: false });
    const { result } = renderHook(() => useShareLocation(['d1']));
    act(() => onPosition(fix(1, 2)));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.live).toEqual({});
  });

  it('signale un refus de permission et un autre échec', () => {
    stubGeolocation();
    const { result } = renderHook(() => useShareLocation(['d1']));
    act(() => onError({ code: 1, PERMISSION_DENIED: 1 }));
    expect(result.current.state).toBe('denied');
    act(() => onError({ code: 2, PERMISSION_DENIED: 1 }));
    expect(result.current.state).toBe('off');
  });

  it('signale un navigateur sans géolocalisation', () => {
    const desc = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    // @ts-expect-error suppression volontaire pour le test
    delete navigator.geolocation;
    const { result } = renderHook(() => useShareLocation(['d1']));
    expect(result.current.state).toBe('unsupported');
    if (desc) Object.defineProperty(navigator, 'geolocation', desc);
  });
});

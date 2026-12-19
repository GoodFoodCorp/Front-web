import { beforeEach, describe, expect, it, vi } from 'vitest';

const emitWithAck = vi.fn();
const timeout = vi.fn(() => ({ emitWithAck }));
const disconnect = vi.fn();
const socket = { timeout, disconnect, on: vi.fn(), off: vi.fn() };
const io = vi.fn(() => socket);

vi.mock('socket.io-client', () => ({ io: (...a: unknown[]) => (io as (...x: unknown[]) => unknown)(...a) }));

import { ask, closeRealtime, realtime } from './realtime';

beforeEach(() => {
  closeRealtime();
  vi.clearAllMocks();
});

describe('realtime', () => {
  it('ouvre une seule connexion partagée vers /tracking avec les cookies', () => {
    const a = realtime();
    const b = realtime();
    expect(a).toBe(b);
    expect(io).toHaveBeenCalledOnce();
    const [url, opts] = io.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(url.endsWith('/tracking')).toBe(true);
    expect(opts).toMatchObject({ withCredentials: true });
  });

  it('closeRealtime déconnecte puis permet de rouvrir', () => {
    realtime();
    closeRealtime();
    expect(disconnect).toHaveBeenCalledOnce();
    realtime();
    expect(io).toHaveBeenCalledTimes(2);
    closeRealtime();
    closeRealtime();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('ask attend l\'accusé avec le délai demandé', async () => {
    emitWithAck.mockResolvedValue({ ok: true });
    await expect(ask('position:update', { a: 1 }, 1234)).resolves.toEqual({ ok: true });
    expect(timeout).toHaveBeenCalledWith(1234);
    expect(emitWithAck).toHaveBeenCalledWith('position:update', { a: 1 });
    await ask('x', {});
    expect(timeout).toHaveBeenLastCalledWith(8000);
  });
});

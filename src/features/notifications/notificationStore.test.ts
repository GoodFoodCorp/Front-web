// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { selectUnread, useNotificationStore, type AppNotification } from './notificationStore';

const note = (id: string, extra: Partial<AppNotification> = {}): AppNotification => ({
  id, title: `title ${id}`, body: '', link: '/orders/1', at: '2026-10-10T12:00:00Z', ...extra,
});
const store = () => useNotificationStore.getState();
const fetchOk = (body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

describe('notificationStore', () => {
  beforeEach(() => useNotificationStore.setState({ items: [], toasts: [], ownerId: 'u1' }));
  afterEach(() => vi.restoreAllMocks());

  it('adds a live notification once: a reconnection may replay it', () => {
    expect(store().push(note('n1'))).toBe(true);
    expect(store().push(note('n1'))).toBe(false);
    expect(store().items).toHaveLength(1);
    expect(selectUnread(store())).toBe(1);
  });

  it('shows the newest first, keeps 50, and at most 3 toasts', () => {
    for (let i = 0; i < 60; i++) store().push(note(`n${i}`));
    expect(store().items).toHaveLength(50);
    expect(store().items[0].id).toBe('n59');
    expect(store().toasts.map((t) => t.id)).toEqual(['n57', 'n58', 'n59']);
  });

  it('dismisses a toast without touching the bell', () => {
    store().push(note('n1'));
    store().dismissToast('n1');
    expect(store().toasts).toEqual([]);
    expect(store().items).toHaveLength(1);
  });

  it('marking all read tells the server once, and not at all when nothing is unread', () => {
    const f = fetchOk({});
    store().markAllRead();
    expect(f).not.toHaveBeenCalled();

    store().push(note('n1'));
    store().markAllRead();
    expect(selectUnread(store())).toBe(0);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toContain('/api/notifications/read');
    expect((f.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });

  it('a failing server never breaks marking as read', () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    store().push(note('n1'));
    expect(() => store().markAllRead()).not.toThrow();
    expect(selectUnread(store())).toBe(0);
  });

  it('sync keeps live notifications that arrived while the request was in flight', async () => {
    store().push(note('live'));
    fetchOk({ items: [note('s1', { read: true }), note('s2')], unread: 1 });

    await store().sync();

    expect(store().items.map((i) => i.id)).toEqual(['live', 's1', 's2']);
  });

  it('sync does not duplicate what the server already returned', async () => {
    store().push(note('n1'));
    fetchOk({ items: [note('n1', { read: true })], unread: 0 });

    await store().sync();

    expect(store().items).toHaveLength(1);
    expect(store().items[0].read).toBe(true);
  });

  it('sync keeps what the bell has when the server is unreachable', async () => {
    store().push(note('n1'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    await store().sync();
    expect(store().items.map((i) => i.id)).toEqual(['n1']);
  });

  it('sync drops the answer when the user signed out meanwhile', async () => {
    let release: (r: Response) => void = () => undefined;
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((resolve) => (release = resolve)));

    const pending = store().sync();
    store().claimFor('u2'); // another account takes over
    release(new Response(JSON.stringify({ items: [note('of-u1')], unread: 1 })));
    await pending;

    expect(store().items).toEqual([]);
  });

  it('a new owner starts with an empty bell; the same owner keeps theirs', () => {
    store().push(note('n1'));
    store().claimFor('u1');
    expect(store().items).toHaveLength(1);
    store().claimFor('u2');
    expect(store().items).toEqual([]);
    expect(store().toasts).toEqual([]);
  });
});

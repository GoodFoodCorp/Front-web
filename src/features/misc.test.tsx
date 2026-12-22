import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { mockFetch } from '../test/fetchMock';
import { newQueryClient, renderQueryHook } from '../test/render';
import { useChatStore } from '../store/chatStore';
import { useCartStore } from '../store/cartStore';
import { useLocationStore } from '../store/locationStore';
import { useChat } from './chat/hooks/useChat';
import { formatRating, RATING_LABELS } from './reviews/rating';
import { REVIEWS_PAGE } from './reviews/reviewsApi';
import { useOrderReview, useRemoveReview, useReviewOrder, useReviewSummaries, useRestaurantReviews } from './reviews/useReviews';
import { NEXT_STATUS, STATUS_META } from './stock/replenishmentStatus';
import { ALLERGENS, allergenIcon, allergenLabel } from './catalog/allergens';
import { fileToCompressedDataUrl } from '../utils/imageUpload';
import { LEGAL } from '../config/legal';
import { queryClient } from '../config/queryClient';

afterEach(() => vi.restoreAllMocks());

describe('rating', () => {
  it('formate la note avec une décimale à la française', () => {
    expect(formatRating(4)).toBe('4,0');
    expect(formatRating(3.46)).toBe('3,5');
    expect(RATING_LABELS[5]).toBe('Excellent');
  });
});

describe('replenishmentStatus', () => {
  it('chaque statut a un libellé et les transitions suivent le cycle', () => {
    for (const meta of Object.values(STATUS_META)) expect(meta.label.length).toBeGreaterThan(0);
    expect(NEXT_STATUS.PENDING).toBe('APPROVED');
    expect(NEXT_STATUS.APPROVED).toBe('ORDERED');
    expect(NEXT_STATUS.ORDERED).toBe('RECEIVED');
    expect(NEXT_STATUS.RECEIVED).toBeUndefined();
    expect(NEXT_STATUS.CANCELLED).toBeUndefined();
  });
});

describe('allergènes', () => {
  it('libellé et icône par code, avec repli sur le code inconnu', () => {
    expect(ALLERGENS).toHaveLength(14);
    expect(allergenLabel('lait')).toBe('Lait');
    expect(allergenIcon('lait')).toBe('🥛');
    expect(allergenLabel('inconnu')).toBe('inconnu');
    expect(allergenIcon('inconnu')).toBe('•');
  });
});

describe('configuration', () => {
  it('valeurs légales par défaut et client de requêtes', () => {
    expect(LEGAL.company.length).toBeGreaterThan(0);
    expect(LEGAL.updatedAt).toBeTruthy();
    expect(queryClient.getDefaultOptions().queries).toMatchObject({ retry: 1, refetchOnWindowFocus: false });
  });
});

describe('stores persistés', () => {
  beforeEach(() => {
    useChatStore.setState({ isOpen: false, messages: [], ownerId: null });
    useLocationStore.setState({ place: null });
  });

  it('chatStore : ouvre, ajoute, met à jour une proposition, réinitialise', () => {
    const s = useChatStore.getState();
    s.toggle();
    expect(useChatStore.getState().isOpen).toBe(true);
    s.addMessage({ role: 'assistant', content: 'salut', proposalStatus: 'pending' } as never);
    const id = useChatStore.getState().messages[0].id;
    expect(id).toBeTruthy();
    s.setProposalStatus(id, 'accepted' as never);
    expect(useChatStore.getState().messages[0].proposalStatus).toBe('accepted');
    s.setProposalStatus('autre', 'declined' as never);
    expect(useChatStore.getState().messages[0].proposalStatus).toBe('accepted');
    s.close();
    expect(useChatStore.getState().isOpen).toBe(false);
    s.reset();
    expect(useChatStore.getState().messages).toEqual([]);
  });

  it('chatStore : la conversation appartient à un seul compte', () => {
    const s = useChatStore.getState();
    s.claimFor('u1');
    s.addMessage({ role: 'user', content: 'x' } as never);
    s.claimFor('u1');
    expect(useChatStore.getState().messages).toHaveLength(1);
    s.claimFor('u2');
    expect(useChatStore.getState().messages).toHaveLength(0);
    expect(useChatStore.getState().ownerId).toBe('u2');
  });

  it('locationStore : mémorise puis efface le lieu', () => {
    const place = { label: 'Paris', lat: 1, lng: 2 } as never;
    useLocationStore.getState().setPlace(place);
    expect(useLocationStore.getState().place).toEqual(place);
    useLocationStore.getState().setPlace(null);
    expect(useLocationStore.getState().place).toBeNull();
  });
});

describe('useChat', () => {
  function wrapper(route = '/') {
    const client = newQueryClient();
    return ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path="*" element={<>{children}</>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  beforeEach(() => {
    useChatStore.setState({ isOpen: false, messages: [], ownerId: null });
    useCartStore.getState().clear();
  });

  it('ignore un message vide', () => {
    const f = mockFetch();
    const { result } = renderHook(() => useChat(), { wrapper: wrapper() });
    act(() => result.current.sendMessage('   '));
    expect(f.calls).toHaveLength(0);
    expect(result.current.messages).toHaveLength(0);
  });

  it('envoie l\'historique et ajoute la réponse avec sa proposition', async () => {
    const f = mockFetch({
      'POST /api/chat/messages': { content: 'Voici', proposal: { kind: 'add' }, choices: ['a'], dishes: [], signature: 'sig' },
    });
    const { result } = renderHook(() => useChat(), { wrapper: wrapper('/restaurants/r7') });
    act(() => result.current.sendMessage('  bonjour  '));
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(f.last().body).toEqual({ messages: [{ role: 'user', content: 'bonjour' }], restaurant_id: 'r7' });
    expect(result.current.messages[1]).toMatchObject({ role: 'assistant', content: 'Voici', proposalStatus: 'pending', signature: 'sig' });
  });

  it('retombe sur le restaurant du panier et sur un message d\'excuse en cas d\'erreur', async () => {
    useCartStore.setState({ restaurantId: 'r9' } as never);
    const f = mockFetch({ 'POST /api/chat/messages': new Response('{}', { status: 500 }) });
    const { result } = renderHook(() => useChat(), { wrapper: wrapper() });
    act(() => result.current.sendMessage('hello'));
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect((f.last().body as { restaurant_id: string }).restaurant_id).toBe('r9');
    expect(result.current.messages[1]).toMatchObject({ ui: true });
    expect(result.current.messages[1].content).toMatch(/Désolé/);
  });
});

describe('useReviews', () => {
  it('pagine les avis d\'un restaurant par pages pleines', async () => {
    const full = Array.from({ length: REVIEWS_PAGE }, (_, i) => ({ id: `a${i}` }));
    mockFetch({ 'GET /api/reviews': (u: URL) => ({ items: u.searchParams.get('offset') === '0' ? full : [] }) });
    const { result } = renderQueryHook(() => useRestaurantReviews('r1'));
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
  });

  it('résumés : dédoublonne, trie, découpe par 100 et indexe par restaurant', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `r${String(i).padStart(3, '0')}`);
    const f = mockFetch({
      'GET /api/reviews/summary': (u: URL) => u.searchParams.get('restaurantIds')!.split(',').map((id) => ({ restaurant_id: id, count: 1, average: 4 })),
    });
    const { result } = renderQueryHook(() => useReviewSummaries([...ids, ...ids]));
    await waitFor(() => expect(result.current.data?.size).toBe(150));
    expect(f.calls).toHaveLength(2);
    expect(f.calls[0].url.searchParams.get('restaurantIds')!.split(',')).toHaveLength(100);
  });

  it('résumés : aucune requête sans restaurant', async () => {
    const f = mockFetch();
    renderQueryHook(() => useReviewSummaries([]));
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(f.calls).toHaveLength(0);
  });

  it('avis de commande : 404 vaut "pas d\'avis"', async () => {
    mockFetch({});
    const { result } = renderQueryHook(() => useOrderReview('o1', true));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('avis de commande : une autre erreur remonte', async () => {
    mockFetch({ 'GET /api/orders/o1/review': new Response('{}', { status: 500 }) });
    const { result } = renderQueryHook(() => useOrderReview('o1', true));
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('publier et retirer un avis', async () => {
    const f = mockFetch({
      'POST /api/orders/o1/review': { id: 'v1', rating: 5, comment: 'top' },
      'DELETE /api/reviews/o1': null,
    });
    const { result } = renderQueryHook(() => ({ create: useReviewOrder(), remove: useRemoveReview() }));
    await act(async () => { await result.current.create.mutateAsync({ orderId: 'o1', rating: 5, comment: 'top' }); });
    expect(f.find('POST', '/api/orders/o1/review')[0].body).toEqual({ rating: 5, comment: 'top' });
    await act(async () => { await result.current.remove.mutateAsync('o1'); });
    expect(f.find('DELETE', '/api/reviews/o1')).toHaveLength(1);
  });
});

describe('fileToCompressedDataUrl', () => {
  type Handler = (() => void) | null;
  class FakeImage {
    onload: Handler = null;
    onerror: Handler = null;
    width = 2000;
    height = 1000;
    set src(_v: string) {
      queueMicrotask(() => (FakeImage.fail ? this.onerror?.() : this.onload?.()));
    }
    static fail = false;
  }
  const ctx = { drawImage: vi.fn() };

  beforeEach(() => {
    FakeImage.fail = false;
    vi.stubGlobal('Image', FakeImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,xx');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('réduit à la dimension maximale et encode en JPEG', async () => {
    const out = await fileToCompressedDataUrl(new File(['a'], 'a.png', { type: 'image/png' }), 1000, 0.5);
    expect(out).toBe('data:image/jpeg;base64,xx');
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1000, 500);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.5);
  });

  it('refuse un fichier qui n\'est pas une image', async () => {
    FakeImage.fail = true;
    await expect(fileToCompressedDataUrl(new File(['a'], 'a.txt'))).rejects.toThrow('Fichier image invalide');
  });

  it('signale un navigateur sans canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(fileToCompressedDataUrl(new File(['a'], 'a.png'))).rejects.toThrow(/indisponible/);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../../test/fetchMock';
import { renderPage } from '../../test/render';
import { dishDto, order, restaurant, signIn, signOut } from '../../test/fixtures';
import { useChatStore } from '../../store/chatStore';
import { useCartStore } from '../../store/cartStore';
import { ChatWidget } from './components/ChatWidget';
import { ChatText } from './components/ChatText';

const proposal = (over: Record<string, unknown> = {}) => ({
  restaurant_id: 'r1',
  restaurant_name: 'GoodFood Lyon',
  items: [{ menu_item_id: 'd1', menu_item_name: 'Burger Classic', quantity: 2, unit_price_cents: 1200 }],
  delivery_address: '2 rue Victor Hugo, Lyon',
  total_amount_cents: 2400,
  delivery_fee_cents: 250,
  estimated_minutes: 35,
  ...over,
});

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

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /api/payments/methods': [card],
  'GET /api/restaurants': [restaurant()],
  'GET /api/menu': [dishDto()],
  ...over,
});

beforeEach(() => {
  useChatStore.setState({ isOpen: false, messages: [], ownerId: null });
  useCartStore.getState().clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  useChatStore.setState({ isOpen: false, messages: [], ownerId: null });
  useCartStore.getState().clear();
});

const renderChat = (route = '/') => renderPage(<ChatWidget />, { route, path: '*' });

async function openChat() {
  await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le chat' }));
}

describe('ChatWidget - visiteur', () => {
  it('invite à se connecter', async () => {
    mockFetch(routes());
    renderChat();
    await openChat();
    expect(screen.getByText(/Connectez-vous pour me poser vos questions/)).toBeTruthy();
    expect(screen.queryByPlaceholderText('Écrivez votre message…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Créer un compte' })).toBeTruthy();
  });

  it('se ferme avec le bouton de fermeture', async () => {
    mockFetch(routes());
    renderChat();
    await openChat();
    await userEvent.click(screen.getAllByRole('button', { name: 'Fermer le chat' })[0]);
    expect(useChatStore.getState().isOpen).toBe(false);
  });
});

describe('ChatWidget - connecté', () => {
  it.each([
    [['user'], /question sur votre commande/],
    [['manager'], /portail franchisé/],
    [['livreur'], /vos courses/],
    [['admin'], /portail siège/],
  ] as const)('accueille %s avec son message', async (roles, text) => {
    signIn([...roles]);
    mockFetch(routes());
    renderChat();
    await openChat();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('envoie un message et affiche la réponse formatée', async () => {
    signIn();
    const f = mockFetch(routes({ 'POST /api/chat/messages': { role: 'assistant', content: 'Voici **mon conseil**\n- un\n- deux', signature: 'sig' } }));
    renderChat();
    await openChat();
    const input = screen.getByPlaceholderText('Écrivez votre message…');
    const send = input.closest('form')?.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await userEvent.type(input, 'Bonjour{Enter}');
    expect(await screen.findByText('mon conseil')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(f.find('POST', '/api/chat/messages')[0].body).toEqual({ messages: [{ role: 'user', content: 'Bonjour' }] });
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('transmet le restaurant consulté', async () => {
    signIn();
    const f = mockFetch(routes({ 'POST /api/chat/messages': { role: 'assistant', content: 'ok' } }));
    renderChat('/restaurants/r1');
    await openChat();
    await userEvent.type(screen.getByPlaceholderText('Écrivez votre message…'), 'Menu ?{Enter}');
    await waitFor(() => expect(f.find('POST', '/api/chat/messages')).toHaveLength(1));
    expect(f.find('POST', '/api/chat/messages')[0].body).toMatchObject({ restaurant_id: 'r1' });
  });

  it('répond par un message d\'erreur quand l\'assistant échoue', async () => {
    signIn();
    mockFetch(routes({ 'POST /api/chat/messages': new Response('{"error":"x"}', { status: 500 }) }));
    renderChat();
    await openChat();
    await userEvent.type(screen.getByPlaceholderText('Écrivez votre message…'), 'Salut{Enter}');
    expect(await screen.findByText(/une erreur est survenue en essayant de vous répondre/)).toBeTruthy();
  });

  it('propose des restaurants en un clic, seulement pour la dernière question', async () => {
    signIn();
    const f = mockFetch(routes({
      'POST /api/chat/messages': { role: 'assistant', content: 'Quel restaurant ?', choices: [{ id: 'r1', name: 'GoodFood Lyon', city: 'Lyon' }] },
    }));
    renderChat();
    await openChat();
    await userEvent.type(screen.getByPlaceholderText('Écrivez votre message…'), 'Je veux commander{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /GoodFood Lyon/ }));
    await waitFor(() => expect(f.find('POST', '/api/chat/messages')).toHaveLength(2));
    expect((f.find('POST', '/api/chat/messages')[1].body as { messages: { content: string }[] }).messages.at(-1)?.content).toBe('GoodFood Lyon');
  });

  it('affiche des cartes de plats et ajoute un plat au panier', async () => {
    signIn();
    mockFetch(routes({
      'POST /api/chat/messages': {
        role: 'assistant',
        content: 'Je vous conseille :',
        dishes: [{ id: 'd1', restaurant_id: 'r1', restaurant_name: 'GoodFood Lyon', name: 'Burger Classic', description: 'Steak', category: 'Burgers', price_cents: 1200 }],
      },
    }));
    renderChat();
    await openChat();
    await userEvent.type(screen.getByPlaceholderText('Écrivez votre message…'), 'idée ?{Enter}');
    await userEvent.click(within(await screen.findByRole('listitem')).getByRole('button'));
    expect(await screen.findByText('Composition')).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter au panier/ }));
    expect(useCartStore.getState().count()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Voir le panier' }));
    expect(useChatStore.getState().isOpen).toBe(false);
  });

  it('confirme une commande proposée et la paie avec la carte par défaut', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'assistant', content: 'Voici la commande', proposal: proposal(), proposalStatus: 'pending' }] });
    const f = mockFetch(routes({
      'POST /api/orders': order({ id: 'o77aaaaa' }),
      'POST /api/orders/o77aaaaa/payment-intent': { intent_id: 'pi', amount_cents: 2650, currency: 'eur' },
      'POST /api/orders/o77aaaaa/confirm': order({ id: 'o77aaaaa', status: 'CONFIRMED' }),
    }));
    renderChat();
    expect(await screen.findByText('2× Burger Classic')).toBeTruthy();
    expect(screen.getByText(/environ 35 min/)).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmer et payer' }));
    expect(await screen.findByText(/Commande passée avec succès ! Numéro de commande #o77aaaaa/)).toBeTruthy();
    expect(f.find('POST', '/api/orders')[0].body).toMatchObject({ restaurant_id: 'r1', fulfillment: 'DELIVERY' });
    expect(useChatStore.getState().messages[0].proposalStatus).toBe('confirmed');
  });

  it('signale l\'échec du paiement d\'une commande proposée', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'assistant', content: 'Voici', proposal: proposal(), proposalStatus: 'pending' }] });
    mockFetch(routes({ 'POST /api/orders': new Response('{"error":"x"}', { status: 500 }) }));
    renderChat();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmer et payer' }));
    expect(await screen.findByText(/la commande n'a pas pu être passée/)).toBeTruthy();
  });

  it('annule une commande proposée', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'assistant', content: 'Voici', proposal: proposal(), proposalStatus: 'pending' }] });
    mockFetch(routes());
    renderChat();
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText("D'accord, commande annulée.")).toBeTruthy();
    expect(screen.queryByText('2× Burger Classic')).toBeNull();
  });

  it('sans carte enregistrée, remplit le panier pour payer là-bas', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'assistant', content: 'Voici', proposal: proposal({ needs_card: true }), proposalStatus: 'pending' }] });
    mockFetch(routes({ 'GET /api/payments/methods': [] }));
    renderChat();
    await userEvent.click(await screen.findByRole('button', { name: 'Payer dans le panier' }));
    await waitFor(() => expect(useCartStore.getState().count()).toBe(2));
    expect(useChatStore.getState().isOpen).toBe(false);
    expect(useChatStore.getState().messages[0].proposalStatus).toBe('in_cart');
  });

  it('prévient quand le panier ne peut pas être rempli', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'assistant', content: 'Voici', proposal: proposal({ needs_card: true }), proposalStatus: 'pending' }] });
    mockFetch(routes({ 'GET /api/menu': new Response('{"error":"x"}', { status: 500 }) }));
    renderChat();
    await userEvent.click(await screen.findByRole('button', { name: 'Payer dans le panier' }));
    expect(await screen.findByText(/n'arrive pas à remplir le panier/)).toBeTruthy();
  });

  it('la réinitialisation demande une confirmation', async () => {
    signIn();
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'user', content: 'Salut' }] });
    mockFetch(routes());
    renderChat();
    const reset = screen.getByRole('button', { name: 'Réinitialiser la conversation' });
    await userEvent.click(reset);
    expect(screen.getByText('Sûr ? Recliquez')).toBeTruthy();
    await userEvent.click(reset);
    expect(useChatStore.getState().messages).toHaveLength(0);
  });

  it('une conversation appartient à son compte : un autre compte repart de zéro', async () => {
    signIn(['user'], { userId: 'autre' });
    useChatStore.setState({ isOpen: true, ownerId: 'u1', messages: [{ id: 'm1', role: 'user', content: 'Secret' }] });
    mockFetch(routes());
    renderChat();
    await waitFor(() => expect(useChatStore.getState().messages).toHaveLength(0));
    expect(screen.queryByText('Secret')).toBeNull();
  });
});

describe('ChatText', () => {
  it('met en gras, liste les puces et espace les paragraphes sans produire de HTML', () => {
    const { container } = render(<ChatText content={'Titre **gras** fin\n\n- a\n• b\n<b>brut</b>'} />);
    expect(within(container).getByText('gras').tagName).toBe('STRONG');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('b')).toBeNull();
    expect(container.textContent).toContain('<b>brut</b>');
  });
});

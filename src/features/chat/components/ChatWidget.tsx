import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Clock, CreditCard, MapPin, MessageCircle, RotateCcw, Send, ShoppingCart, Store, X } from 'lucide-react';
import { Button } from '../../../components/Button';
import { Input } from '../../../components/Input';
import { selectIsLoggedIn, useAuthStore } from '../../../store/authStore';
import { useChatStore } from '../../../store/chatStore';
import { usePaymentMethods } from '../../payments/hooks/usePayments';
import { useCheckout } from '../../orders/hooks/useOrders';
import { formatPrice, orderNumber } from '../../../utils/format';
import { stripeEnabled } from '../../../services/stripe';
import { menuApi } from '../../catalog/api/menuApi';
import { useCartStore } from '../../../store/cartStore';
import { ChatText } from './ChatText';
import { DishCards } from './DishCards';
import { useChat } from '../hooks/useChat';
import type { ChatMessage, RestaurantChoice } from '../types/chat.types';

const GREETINGS = {
  customer: "Bonjour ! Je suis l'assistant Good Food. Posez-moi une question sur votre commande, un menu, ou le service — je suis là pour vous aider.",
  manager: "Bonjour ! Je suis l'assistant Good Food. Je peux vous guider dans votre portail franchisé : commandes, menus, stocks, horaires, fermeture temporaire…",
  livreur: "Bonjour ! Je suis l'assistant Good Food. Une question sur vos courses, le code de remise, vos gains ou votre profil ? Je suis là.",
  admin: "Bonjour ! Je suis l'assistant Good Food. Je peux vous guider dans le portail siège : restaurants, catalogue, promotions, personnel…",
  visitor: "Bonjour ! Je suis l'assistant Good Food. Connectez-vous pour me poser vos questions : vos commandes, les menus, le service.",
};

/** The greeting of the account's own space (the assistant answers the same way). */
function greetingFor(roles: string[]): string {
  if (roles.length === 0 || roles.includes('user')) return GREETINGS.customer;
  if (roles.includes('admin')) return GREETINGS.admin;
  if (roles.includes('manager')) return GREETINGS.manager;
  if (roles.includes('livreur')) return GREETINGS.livreur;
  return GREETINGS.customer;
}

/** Floating assistant, bottom-right on every page, for everyone: customers
 *  (their orders, menus, ordering), staff (help with their own space) and
 *  visitors (invited to sign in, the assistant needs an account). */
export function ChatWidget() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isLoggedIn = useAuthStore(selectIsLoggedIn);
  const roles = useAuthStore((s) => s.roles);
  const userId = useAuthStore((s) => s.userId);
  const claimFor = useChatStore((s) => s.claimFor);
  // A conversation is private to the account that had it: switching account (or
  // signing out) must never show the previous person's messages.
  useEffect(() => {
    claimFor(isLoggedIn ? userId : null);
  }, [isLoggedIn, userId, claimFor]);
  const isOpen = useChatStore((s) => s.isOpen);
  const toggle = useChatStore((s) => s.toggle);
  const reset = useChatStore((s) => s.reset);
  const { messages, sendMessage, isPending } = useChat();
  const [draft, setDraft] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const confirmingResetRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const resetClick = () => {
    if (messages.length === 0) return;
    // Guard on a ref, not the confirmingReset state: two clicks fired in
    // quick succession can both read the same stale state closure before
    // React re-renders, which would make the second click re-arm the
    // confirmation instead of actually resetting.
    if (!confirmingResetRef.current) {
      confirmingResetRef.current = true;
      setConfirmingReset(true);
      setTimeout(() => {
        confirmingResetRef.current = false;
        setConfirmingReset(false);
      }, 3000);
      return;
    }
    confirmingResetRef.current = false;
    setConfirmingReset(false);
    reset();
    setConfirmingReset(false);
  };

  useEffect(() => {
    if (isOpen) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [isOpen, messages, isPending]);

  // Clear of the courier's tab bar (phone) and of a restaurant's cart bar.
  const lifted = pathname.startsWith('/courier') ? 'bottom-24 md:bottom-6' : pathname.startsWith('/restaurants/') ? 'bottom-24' : 'bottom-6';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || isPending) return;
    sendMessage(draft);
    setDraft('');
  };

  return (
    <div className={`fixed right-6 z-50 flex flex-col items-end gap-3 ${lifted}`}>
      {isOpen && (
        <div className="flex h-[34rem] max-h-[calc(100vh-7rem)] w-[24rem] max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-2xl border border-brand/10 bg-white shadow-[var(--shadow-lift)]">
          <div className="flex items-center justify-between bg-brand px-4 py-3">
            <p className="font-display font-bold text-white">Assistant Good Food</p>
            <div className="flex items-center gap-1.5">
              {confirmingReset && <span className="text-xs text-white/80">Sûr ? Recliquez</span>}
              {isLoggedIn && (
                <button
                  onClick={resetClick}
                  aria-label="Réinitialiser la conversation"
                  title="Réinitialiser la conversation"
                  className={`grid h-7 w-7 place-items-center rounded-lg transition hover:bg-white/10 ${
                    confirmingReset ? 'text-accent' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <RotateCcw size={15} />
                </button>
              )}
              <button
                onClick={toggle}
                aria-label="Fermer le chat"
                className="grid h-7 w-7 place-items-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            <ChatBubble role="assistant" content={isLoggedIn ? greetingFor(roles) : GREETINGS.visitor} />
            {messages.map((m, i) => (
              <div key={m.id}>
                <ChatBubble role={m.role} content={m.content} />
                {m.dishes && m.dishes.length > 0 && <DishCards dishes={m.dishes} />}
                {m.proposal && m.proposalStatus === 'pending' && <OrderProposalCard message={m} />}
                {/* Only the latest question is still open: older buttons would
                    answer something the conversation already moved past. */}
                {m.choices && m.choices.length > 0 && i === messages.length - 1 && (
                  <RestaurantChoices choices={m.choices} disabled={isPending} onPick={sendMessage} />
                )}
              </div>
            ))}
            {isPending && <TypingIndicator />}
          </div>

          {!isLoggedIn ? (
            <div className="flex gap-2 border-t border-brand/10 p-3">
              <Button className="flex-1" onClick={() => navigate('/login', { state: { from: pathname } })}>
                Se connecter
              </Button>
              <Button variant="ghost" className="flex-1" onClick={() => navigate('/register')}>
                Créer un compte
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="flex items-center gap-2 border-t border-brand/10 p-3">
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Écrivez votre message…"
                className="flex-1"
                disabled={isPending}
              />
              <Button type="submit" disabled={isPending || !draft.trim()} className="shrink-0 px-3">
                <Send size={16} />
              </Button>
            </form>
          )}
        </div>
      )}

      <button
        onClick={toggle}
        aria-label={isOpen ? 'Fermer le chat' : 'Ouvrir le chat'}
        className="grid h-14 w-14 place-items-center rounded-full bg-brand text-white shadow-[var(--shadow-lift)] transition active:scale-95 hover:bg-brand-dark"
      >
        {isOpen ? <X size={22} /> : <MessageCircle size={22} />}
      </button>
    </div>
  );
}

/** The assistant only ever *proposes* an order (see assistant-service) — it
 *  is placed for real here, through the exact same checkout flow the cart
 *  uses, only once the customer clicks "Confirmer". */
function OrderProposalCard({ message }: { message: ChatMessage }) {
  const proposal = message.proposal;
  const setProposalStatus = useChatStore((s) => s.setProposalStatus);
  const addMessage = useChatStore((s) => s.addMessage);
  const checkout = useCheckout();
  const { data: cards } = usePaymentMethods();
  const defaultCard = cards?.find((c) => c.isDefault) ?? cards?.[0];
  const navigate = useNavigate();
  const closeChat = useChatStore((s) => s.close);
  const cart = useCartStore();
  const [moving, setMoving] = useState(false);
  if (!proposal) return null;
  // With Stripe, the order is paid with a saved card here, or in the cart.
  const payInCart = proposal.needs_card || (stripeEnabled && cards !== undefined && !defaultCard);
  const fee = proposal.delivery_fee_cents ?? 0;

  /** Puts the proposal in the cart, to pay with a new card or change it. */
  const finishInCart = async () => {
    setMoving(true);
    try {
      const menu = await menuApi.byRestaurant(proposal.restaurant_id);
      cart.clear();
      for (const line of proposal.items) {
        const item = menu.find((m) => m.id === line.menu_item_id);
        if (!item) continue;
        for (let n = 0; n < line.quantity; n++) {
          cart.add(item, { id: proposal.restaurant_id, name: proposal.restaurant_name ?? 'Restaurant' });
        }
      }
      setProposalStatus(message.id, 'in_cart');
      closeChat();
      void navigate('/cart', { state: { address: proposal.delivery_address } });
    } catch {
      addMessage({ role: 'assistant', content: "Je n'arrive pas à remplir le panier pour le moment. Réessayez dans un instant.", ui: true });
    } finally {
      setMoving(false);
    }
  };

  const confirm = () => {
    checkout.mutate(
      {
        order: {
          restaurant_id: proposal.restaurant_id,
          delivery_address: proposal.delivery_address,
          items: proposal.items.map((it) => ({
            menu_item_id: it.menu_item_id,
            menu_item_name: it.menu_item_name,
            quantity: it.quantity,
            unit_price_cents: it.unit_price_cents,
          })),
          fulfillment: 'DELIVERY',
          tip_cents: 0,
        },
        paymentMethodId: defaultCard?.id,
        // One proposal is one order, whatever the number of clicks.
        idempotencyKey: `chat-${message.id}`,
      },
      {
        onSuccess: ({ order }) => {
          setProposalStatus(message.id, 'confirmed');
          addMessage({
            role: 'assistant',
            content: `Commande passée avec succès ! Numéro de commande ${orderNumber(order.id)}.`,
            ui: true,
          });
        },
        onError: () => {
          addMessage({
            role: 'assistant',
            content: "Désolé, la commande n'a pas pu être passée. Réessayez depuis le panier ou dans un instant.",
            ui: true,
          });
        },
      },
    );
  };

  const cancel = () => {
    setProposalStatus(message.id, 'cancelled');
    addMessage({ role: 'assistant', content: "D'accord, commande annulée.", ui: true });
  };

  return (
    <div className="mt-1.5 space-y-2 rounded-2xl border border-brand/15 bg-white p-3">
      <ul className="space-y-1 text-sm">
        {proposal.items.map((it) => (
          <li key={it.menu_item_id} className="flex justify-between gap-2">
            <span>
              {it.quantity}× {it.menu_item_name}
            </span>
            <span className="shrink-0 text-neutral-500">{formatPrice(it.unit_price_cents * it.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="space-y-1 border-t border-brand/10 pt-1.5 text-xs text-neutral-500">
        {proposal.estimated_minutes ? (
          <p className="flex justify-between gap-2">
            <span className="inline-flex items-center gap-1">
              <Clock size={12} aria-hidden /> Livraison, environ {proposal.estimated_minutes} min
            </span>
            <span>{fee > 0 ? formatPrice(fee) : 'Offerte'}</span>
          </p>
        ) : null}
        <p className="flex items-start gap-1">
          <MapPin size={12} className="mt-0.5 shrink-0" aria-hidden /> {proposal.delivery_address}
        </p>
        <p className="flex items-center gap-1">
          <CreditCard size={12} aria-hidden /> {payInCart ? 'Paiement par carte dans le panier' : (proposal.payment_method ?? `${defaultCard?.brand ?? 'Carte'} •••• ${defaultCard?.last4 ?? ''}`)}
        </p>
      </div>
      <div className="flex justify-between border-t border-brand/10 pt-1.5 text-sm font-semibold text-brand">
        <span>Total</span>
        <span>{formatPrice(proposal.total_amount_cents + fee)}</span>
      </div>
      {checkout.isError && <p className="text-xs text-red-600">{(checkout.error as Error).message}</p>}
      <div className="flex gap-2">
        {payInCart ? (
          <Button type="button" onClick={finishInCart} disabled={moving} className="flex-1 py-1.5 text-xs">
            <ShoppingCart size={14} /> {moving ? 'Préparation…' : 'Payer dans le panier'}
          </Button>
        ) : (
          <Button type="button" onClick={confirm} disabled={checkout.isPending} className="flex-1 py-1.5 text-xs">
            {checkout.isPending ? 'Paiement en cours…' : 'Confirmer et payer'}
          </Button>
        )}
        <Button
          type="button"
          onClick={cancel}
          variant="ghost"
          disabled={checkout.isPending}
          className="flex-1 py-1.5 text-xs"
        >
          Annuler
        </Button>
      </div>
    </div>
  );
}

/** One-click answers to "which restaurant?". Picking one just sends its name as
 *  the customer's message, so the conversation (and the server-side check that
 *  the *customer* named the restaurant) works exactly as if they had typed it. */
function RestaurantChoices({
  choices,
  disabled,
  onPick,
}: {
  choices: RestaurantChoice[];
  disabled: boolean;
  onPick: (name: string) => void;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Choisir un restaurant">
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          disabled={disabled}
          onClick={() => onPick(c.name)}
          className="inline-flex items-center gap-1.5 rounded-full border border-brand/25 bg-white px-3 py-1.5 text-xs font-semibold text-brand transition hover:bg-brand-pale active:scale-95 disabled:opacity-50"
        >
          <Store size={13} aria-hidden />
          <span>
            {c.name}
            {c.city ? <span className="font-normal text-neutral-500"> · {c.city}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/** "L'assistant écrit…" — three dots bouncing in sequence. */
function TypingIndicator() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-1 rounded-2xl bg-brand-pale px-4 py-3">
        {[0, 150, 300].map((delayMs) => (
          <span
            key={delayMs}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand/50"
            style={{ animationDelay: `${delayMs}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

function ChatBubble({ role, content }: { role: 'user' | 'assistant'; content: string }) {
  const isUser = role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
          isUser ? 'whitespace-pre-wrap bg-brand text-white' : 'bg-brand-pale text-neutral-700'
        }`}
      >
        {isUser ? content : <ChatText content={content} />}
      </div>
    </div>
  );
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { mockFetch } from '../../test/fetchMock';
import { Providers } from '../../test/render';
import { order, signIn, signOut } from '../../test/fixtures';

const stripe = vi.hoisted(() => {
  const card = { mount: vi.fn(), destroy: vi.fn(), on: vi.fn() };
  return {
    card,
    confirmCardPayment: vi.fn(),
    confirmCardSetup: vi.fn(),
    elements: vi.fn(() => ({ create: vi.fn(() => card) })),
  };
});

vi.mock('../../services/stripe', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../services/stripe')>();
  return {
    ...original,
    stripeEnabled: true,
    getStripe: () =>
      Promise.resolve({ elements: stripe.elements, confirmCardPayment: stripe.confirmCardPayment, confirmCardSetup: stripe.confirmCardSetup }),
  };
});

import { NEW_CARD, PaymentPicker } from './components/PaymentPicker';
import { AddCardForm } from './components/AddCardForm';
import { payOrder } from '../orders/hooks/useOrders';
import { stripeErrorMessage } from '../../services/stripe';

const methods = [
  { id: 'pm1', cardholderName: 'Ada', brand: 'visa', last4: '4242', expMonth: 3, expYear: 2031, isDefault: true, createdAt: '' },
  { id: 'pm2', cardholderName: 'Ada', brand: 'mastercard', last4: '4444', expMonth: 11, expYear: 2029, isDefault: false, createdAt: '' },
];

beforeEach(() => {
  stripe.card.mount.mockClear();
  stripe.card.destroy.mockClear();
  stripe.card.on.mockReset();
  stripe.confirmCardPayment.mockReset();
  stripe.confirmCardSetup.mockReset();
  signIn();
});
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
});

function PickerHarness({ initial = 'pm1', onNewCard = vi.fn(), onComplete = vi.fn() }: { initial?: string; onNewCard?: (c: unknown) => void; onComplete?: (c: boolean) => void }) {
  const [value, setValue] = useState(initial);
  const [save, setSave] = useState(false);
  return (
    <PaymentPicker cards={methods} value={value} onChange={setValue} onNewCard={onNewCard} onNewCardComplete={onComplete} saveCard={save} onSaveCardChange={setSave} />
  );
}

describe('PaymentPicker', () => {
  it('liste les cartes enregistrées et choisit celle sélectionnée', async () => {
    render(<PickerHarness />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(screen.getByText(/visa •••• 4242/i)).toBeTruthy();
    expect(screen.getByText(/Expire 03\/31 · par défaut/)).toBeTruthy();
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    await userEvent.click(radios[1]);
    expect(radios[1].getAttribute('aria-checked')).toBe('true');
    expect(radios[0].getAttribute('aria-checked')).toBe('false');
  });

  it('monte le champ Stripe pour une nouvelle carte et signale quand elle est complète', async () => {
    const onNewCard = vi.fn();
    const onComplete = vi.fn();
    render(<PickerHarness onNewCard={onNewCard} onComplete={onComplete} />);
    await userEvent.click(screen.getByRole('radio', { name: /Nouvelle carte/ }));
    await waitFor(() => expect(stripe.card.mount).toHaveBeenCalledTimes(1));
    expect(onNewCard).toHaveBeenCalledWith(stripe.card);
    const change = stripe.card.on.mock.calls.find((c) => c[0] === 'change')?.[1] as (e: { complete: boolean }) => void;
    change({ complete: true });
    expect(onComplete).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByLabelText('Enregistrer cette carte pour mes prochaines commandes'));
    expect((screen.getByLabelText('Enregistrer cette carte pour mes prochaines commandes') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getAllByRole('radio')[0]);
    expect(stripe.card.destroy).toHaveBeenCalled();
    expect(onNewCard).toHaveBeenLastCalledWith(null);
  });
});

describe('AddCardForm avec Stripe', () => {
  const renderForm = (onDone = vi.fn(), onCancel = vi.fn()) =>
    render(
      <Providers>
        <AddCardForm onDone={onDone} onCancel={onCancel} />
      </Providers>,
    );

  it('confirme la carte auprès de Stripe puis l\'enregistre', async () => {
    stripe.confirmCardSetup.mockResolvedValue({ setupIntent: { payment_method: 'pm_new' } });
    const f = mockFetch({
      'POST /api/payments/methods/setup-intent': { client_secret: 'seti_secret' },
      'POST /api/payments/methods': { id: 'pm9' },
    });
    const onDone = vi.fn();
    renderForm(onDone);
    await waitFor(() => expect(stripe.card.mount).toHaveBeenCalled());
    await userEvent.click(screen.getByLabelText('Définir comme moyen de paiement par défaut'));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la carte' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(stripe.confirmCardSetup).toHaveBeenCalledWith('seti_secret', { payment_method: { card: stripe.card } });
    expect(f.find('POST', '/api/payments/methods')[0].body).toEqual({ payment_method_id: 'pm_new', is_default: true });
  });

  it('affiche le refus de la banque', async () => {
    stripe.confirmCardSetup.mockResolvedValue({ error: { code: 'card_declined', message: 'declined' } });
    mockFetch({ 'POST /api/payments/methods/setup-intent': { client_secret: 's' } });
    const onDone = vi.fn();
    renderForm(onDone);
    await waitFor(() => expect(stripe.card.mount).toHaveBeenCalled());
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la carte' }));
    expect(await screen.findByText('Votre banque a refusé cette carte. Utilisez une autre carte.')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('annule', async () => {
    const onCancel = vi.fn();
    renderForm(vi.fn(), onCancel);
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('payOrder avec Stripe', () => {
  const intent = { intent_id: 'pi', client_secret: 'pi_secret', amount_cents: 2400, currency: 'eur' };

  it('paie avec une carte enregistrée', async () => {
    stripe.confirmCardPayment.mockResolvedValue({});
    const f = mockFetch({
      'POST /api/orders/o1/payment-intent': intent,
      'POST /api/orders/o1/confirm': order({ status: 'CONFIRMED' }),
    });
    const result = await payOrder('o1', { paymentMethodId: 'pm1' });
    expect(f.find('POST', '/api/orders/o1/payment-intent')[0].body).toEqual({ payment_method_id: 'pm1' });
    expect(stripe.confirmCardPayment).toHaveBeenCalledWith('pi_secret');
    expect(result.order.status).toBe('CONFIRMED');
    expect(result.cardSaved).toBeUndefined();
  });

  it('paie avec une nouvelle carte puis la conserve si demandé', async () => {
    stripe.confirmCardPayment.mockResolvedValue({});
    stripe.confirmCardSetup.mockResolvedValue({ setupIntent: { payment_method: 'pm_saved' } });
    const f = mockFetch({
      'POST /api/orders/o1/payment-intent': intent,
      'POST /api/orders/o1/confirm': order({ status: 'CONFIRMED' }),
      'POST /api/payments/methods/setup-intent': { client_secret: 'seti' },
      'POST /api/payments/methods': { id: 'pm9' },
    });
    const result = await payOrder('o1', { newCard: stripe.card as never, saveCard: true });
    expect(f.find('POST', '/api/orders/o1/payment-intent')[0].body).toEqual({ payment_method_id: '' });
    expect(stripe.confirmCardPayment).toHaveBeenCalledWith('pi_secret', { payment_method: { card: stripe.card } });
    expect(result.cardSaved).toBe(true);
    expect(f.find('POST', '/api/payments/methods')[0].body).toEqual({ payment_method_id: 'pm_saved', is_default: false });
  });

  it('le paiement réussit même si la carte ne peut pas être conservée', async () => {
    stripe.confirmCardPayment.mockResolvedValue({});
    stripe.confirmCardSetup.mockResolvedValue({ error: { message: 'non' } });
    mockFetch({
      'POST /api/orders/o1/payment-intent': intent,
      'POST /api/orders/o1/confirm': order({ status: 'CONFIRMED' }),
      'POST /api/payments/methods/setup-intent': { client_secret: 'seti' },
    });
    const result = await payOrder('o1', { newCard: stripe.card as never, saveCard: true });
    expect(result.cardSaved).toBe(false);
  });

  it('échoue avec le message de la banque', async () => {
    stripe.confirmCardPayment.mockResolvedValue({ error: { decline_code: 'insufficient_funds', message: 'x' } });
    mockFetch({ 'POST /api/orders/o1/payment-intent': intent });
    await expect(payOrder('o1', { paymentMethodId: 'pm1' })).rejects.toThrow('Fonds insuffisants sur cette carte. Utilisez une autre carte.');
  });

  it('échoue quand le serveur ne fournit pas de secret de paiement', async () => {
    mockFetch({ 'POST /api/orders/o1/payment-intent': { intent_id: 'pi', amount_cents: 1, currency: 'eur' } });
    await expect(payOrder('o1', { paymentMethodId: 'pm1' })).rejects.toThrow('Paiement indisponible pour le moment.');
  });

  it('réessaie la confirmation quand le paiement n\'est pas encore connu', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stripe.confirmCardPayment.mockResolvedValue({});
      let attempts = 0;
      mockFetch({
        'POST /api/orders/o1/payment-intent': intent,
        'POST /api/orders/o1/confirm': () => (++attempts < 2 ? new Response('{"error":"payment not completed"}', { status: 502 }) : order({ status: 'CONFIRMED' })),
      });
      const promise = payOrder('o1', { paymentMethodId: 'pm1' });
      await vi.advanceTimersByTimeAsync(2000);
      const result = await promise;
      expect(attempts).toBe(2);
      expect(result.order.status).toBe('CONFIRMED');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('stripeErrorMessage', () => {
  it('traduit un code de refus connu, sinon garde le message de Stripe puis le texte par défaut', () => {
    expect(stripeErrorMessage({ code: 'expired_card', message: 'x' } as never)).toBe('Cette carte a expiré. Utilisez une autre carte.');
    expect(stripeErrorMessage({ code: 'inconnu', message: 'Message Stripe' } as never)).toBe('Message Stripe');
    expect(stripeErrorMessage({ code: 'inconnu' } as never, 'Défaut')).toBe('Défaut');
    expect(stripeErrorMessage(undefined)).toBe('Paiement refusé.');
    expect(NEW_CARD).toBe('new');
  });
});

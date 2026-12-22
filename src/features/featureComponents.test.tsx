import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { useAuthStore } from '../store/authStore';
import { PeriodPicker } from './analytics/components/PeriodPicker';
import { TopList } from './analytics/components/TopList';
import { OrdersTrendChart, RevenueTrendChart } from './analytics/components/TrendChart';
import { RatingBadge } from './reviews/components/RatingBadge';
import { Stars } from './reviews/components/Stars';
import { StarPicker } from './reviews/components/StarPicker';
import { RestaurantReviews } from './reviews/components/RestaurantReviews';
import { ReviewOrderCard } from './reviews/components/ReviewOrderCard';
import { AllergenList } from './catalog/components/AllergenList';
import { AllergenPicker } from './catalog/components/AllergenPicker';
import { OrderStatusBadge } from './orders/components/OrderStatusBadge';
import { DeliveryStatusBadge } from './delivery/components/DeliveryStatusBadge';
import { ReservationStatusBadge } from './reservations/components/ReservationStatusBadge';
import { CancelOrderDialog } from './orders/components/CancelOrderDialog';

afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.getState().logout();
});

describe('analytics', () => {
  it('PeriodPicker marque la période active et notifie le changement', async () => {
    const onChange = vi.fn();
    render(<PeriodPicker days={30} onChange={onChange} />);
    expect(screen.getByRole('button', { name: '30 jours' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '7 jours' }).getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: '90 jours' }));
    expect(onChange).toHaveBeenCalledWith(90);
  });

  it('TopList classe les lignes ou affiche l\'état vide', () => {
    const { rerender } = render(
      <TopList title="Top" subtitle="sous" emptyIcon="x" emptyTitle="Vide"
        rows={[{ id: 'a', label: 'Pizza', caption: '10 €', value: 10 }, { id: 'b', label: 'Pâtes', caption: '5 €', value: 5 }]} />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Pizza');
    expect((items[1].querySelector('[style]') as HTMLElement).style.width).toBe('50%');
    rerender(<TopList title="Top" subtitle="sous" emptyIcon="x" emptyTitle="Vide" rows={[]} />);
    expect(screen.getByText('Vide')).toBeTruthy();
  });

  it('les graphiques affichent leur titre', () => {
    const points = [{ day: '2026-01-02', revenueCents: 1000, ordersCount: 2 }];
    render(
      <>
        <RevenueTrendChart points={points} />
        <OrdersTrendChart points={points} title="Commandes" subtitle="par jour" />
      </>,
    );
    expect(screen.getByText('Aperçu des ventes')).toBeTruthy();
    expect(screen.getByText("Chiffre d'affaires par jour")).toBeTruthy();
    expect(screen.getByText('Commandes')).toBeTruthy();
  });
});

describe('avis', () => {
  it('RatingBadge : nouveau sans avis, sinon note et nombre', () => {
    const { rerender } = render(<RatingBadge summary={undefined} />);
    expect(screen.getByText(/Nouveau/)).toBeTruthy();
    rerender(<RatingBadge summary={{ restaurant_id: 'r', count: 0, average: 0, stars: [0, 0, 0, 0, 0] }} />);
    expect(screen.getByText(/Nouveau/)).toBeTruthy();
    rerender(<RatingBadge summary={{ restaurant_id: 'r', count: 12, average: 4.25, stars: [0, 0, 0, 0, 12] }} />);
    expect(screen.getByText(/12 avis/)).toBeTruthy();
    expect(screen.getByText(/4,3|4,2/)).toBeTruthy();
  });

  it('Stars expose la note aux lecteurs d\'écran', () => {
    render(<Stars value={3.5} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Note : 3,5 sur 5');
  });

  it('StarPicker choisit une note et affiche son libellé', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<StarPicker name="n" value={0} onChange={onChange} />);
    await userEvent.click(screen.getByLabelText('4 étoiles : Très bien'));
    expect(onChange).toHaveBeenCalledWith(4);
    fireEvent.mouseEnter(screen.getByLabelText('2 étoiles : Moyen').closest('label')!);
    expect(screen.getByText('Moyen', { selector: '[aria-live]' })).toBeTruthy();
    fireEvent.mouseLeave(screen.getByRole('group').querySelector('div')!);
    rerender(<StarPicker name="n" value={5} onChange={onChange} />);
    expect(screen.getByText('Excellent', { selector: '[aria-live]' })).toBeTruthy();
  });

  const page = (items: unknown[], count = items.length) => ({
    restaurant_id: 'r1', count, average: 4, stars: [0, 0, 0, 1, count - 1 < 0 ? 0 : count - 1], items,
  });
  const review = { id: 'o9', rating: 5, comment: 'Excellent', ordered_at: '2026-01-01T10:00:00Z', created_at: '2026-01-02T10:00:00Z' };

  it('RestaurantReviews : liste les avis', async () => {
    mockFetch({ 'GET /api/reviews': page([review], 2) });
    renderPage(<RestaurantReviews restaurantId="r1" />);
    expect(await screen.findByText('Excellent')).toBeTruthy();
    expect(screen.getByLabelText('Répartition des notes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Retirer/ })).toBeNull();
  });

  it('RestaurantReviews : état vide', async () => {
    mockFetch({ 'GET /api/reviews': page([], 0) });
    renderPage(<RestaurantReviews restaurantId="r1" />);
    expect(await screen.findByText(/Pas encore d’avis/)).toBeTruthy();
  });

  it('RestaurantReviews : l\'admin peut retirer un avis après confirmation', async () => {
    useAuthStore.setState({ userId: 'a', roles: ['admin'] });
    const f = mockFetch({ 'GET /api/reviews': page([review], 1), 'DELETE /api/reviews/o9': null });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPage(<RestaurantReviews restaurantId="r1" />);
    const btn = await screen.findByRole('button', { name: /Retirer l’avis/ });
    await userEvent.click(btn);
    expect(f.find('DELETE', '/api/reviews/o9')).toHaveLength(0);
    await userEvent.click(btn);
    await waitFor(() => expect(f.find('DELETE', '/api/reviews/o9')).toHaveLength(1));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('RestaurantReviews : "Voir plus" charge la page suivante', async () => {
    const full = Array.from({ length: 10 }, (_, i) => ({ ...review, id: `o${i}` }));
    const f = mockFetch({ 'GET /api/reviews': (u: URL) => page(u.searchParams.get('offset') === '0' ? full : [], 10) });
    renderPage(<RestaurantReviews restaurantId="r1" />);
    await userEvent.click(await screen.findByRole('button', { name: /Voir plus/ }));
    await waitFor(() => expect(f.calls).toHaveLength(2));
  });

  it('ReviewOrderCard : publie un avis noté avec commentaire', async () => {
    const f = mockFetch({ 'POST /api/orders/o1/review': { ...review, id: 'o1', rating: 4, comment: 'Bon' } });
    renderPage(<ReviewOrderCard orderId="o1" restaurantName="République" />);
    const publish = await screen.findByRole('button', { name: 'Publier mon avis' });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText('4 étoiles : Très bien'));
    await userEvent.type(screen.getByLabelText(/Un commentaire/), 'Bon');
    expect(screen.getByText('3 / 500')).toBeTruthy();
    await userEvent.click(publish);
    expect(await screen.findByText(/Merci/)).toBeTruthy();
    expect(f.find('POST', '/api/orders/o1/review')[0].body).toEqual({ rating: 4, comment: 'Bon' });
  });

  it('ReviewOrderCard : affiche l\'avis déjà publié', async () => {
    mockFetch({ 'GET /api/orders/o1/review': review });
    renderPage(<ReviewOrderCard orderId="o1" restaurantName="République" />);
    expect(await screen.findByText(/Votre avis sur République/)).toBeTruthy();
    expect(screen.getByText(/« Excellent »/)).toBeTruthy();
  });

  it('ReviewOrderCard : affiche l\'erreur d\'envoi', async () => {
    mockFetch({ 'POST /api/orders/o1/review': new Response(JSON.stringify({ error: 'déjà noté' }), { status: 409 }) });
    renderPage(<ReviewOrderCard orderId="o1" restaurantName="R" />);
    await userEvent.click(await screen.findByLabelText('5 étoiles : Excellent'));
    await userEvent.click(screen.getByRole('button', { name: 'Publier mon avis' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('allergènes (composants)', () => {
  it('AllergenList : liste ou mention d\'absence', () => {
    const { rerender } = render(<AllergenList allergens={[]} />);
    expect(screen.getByText(/Aucun des 14/)).toBeTruthy();
    rerender(<AllergenList allergens={['lait', 'gluten']} />);
    expect(screen.getByText('Lait', { exact: false })).toBeTruthy();
    expect(screen.getByText(/Gluten/)).toBeTruthy();
  });

  it('AllergenPicker ajoute et retire un allergène', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<AllergenPicker value={[]} onChange={onChange} />);
    await userEvent.click(screen.getByLabelText(/Lait/));
    expect(onChange).toHaveBeenLastCalledWith(['lait']);
    rerender(<AllergenPicker value={['lait', 'soja']} onChange={onChange} />);
    await userEvent.click(screen.getByLabelText(/Lait/));
    expect(onChange).toHaveBeenLastCalledWith(['soja']);
  });
});

describe('badges de statut', () => {
  it.each([
    ['PLACED', 'Passée'], ['PAYMENT_PENDING', 'Paiement en attente'], ['CONFIRMED', 'Confirmée'],
    ['IN_PREPARATION', 'En préparation'], ['READY_FOR_PICKUP', 'Prête'], ['IN_DELIVERY', 'En livraison'],
    ['DELIVERED', 'Livrée'], ['CANCELLED', 'Annulée'],
  ])('commande %s', (status, label) => {
    render(<OrderStatusBadge status={status as never} />);
    expect(screen.getByText(label)).toBeTruthy();
  });

  it.each([
    ['UNASSIGNED', 'En attente de livreur'], ['ASSIGNED', 'Livreur en route vers le restaurant'],
    ['PICKED_UP', 'Récupérée par le livreur'], ['IN_TRANSIT', 'En cours de livraison'],
    ['DELIVERED', 'Livrée'], ['CANCELLED', 'Annulée'],
  ])('livraison %s', (status, label) => {
    render(<DeliveryStatusBadge status={status as never} />);
    expect(screen.getByText(label)).toBeTruthy();
  });

  it.each([
    ['PENDING', 'En attente'], ['CONFIRMED', 'Confirmée'], ['SEATED', 'Installée'],
    ['CANCELLED', 'Annulée'], ['NO_SHOW', 'Non honorée'],
  ])('réservation %s', (status, label) => {
    render(<ReservationStatusBadge status={status as never} />);
    expect(screen.getByText(label)).toBeTruthy();
  });
});

describe('CancelOrderDialog', () => {
  const reasons = [{ code: 'CHANGED_MIND', label: 'J’ai changé d’avis' }, { code: 'OTHER', label: 'Autre' }] as never[];
  const setup = (extra: Partial<Parameters<typeof CancelOrderDialog>[0]> = {}) => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<CancelOrderDialog reasons={reasons} warning="Attention" pending={false} onConfirm={onConfirm} onClose={onClose} {...extra} />);
    return { onConfirm, onClose };
  };

  it('exige un motif avant de confirmer', async () => {
    const { onConfirm } = setup();
    const submit = screen.getByRole('button', { name: 'Annuler la commande' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await userEvent.click(screen.getByLabelText('J’ai changé d’avis'));
    await userEvent.type(screen.getByLabelText(/Commentaire/), '  pressé  ');
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledWith('CHANGED_MIND', 'pressé');
  });

  it('le motif "Autre" impose un commentaire d\'au moins 3 caractères', async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByLabelText('Autre'));
    const submit = screen.getByRole('button', { name: 'Annuler la commande' }) as HTMLButtonElement;
    await userEvent.type(screen.getByLabelText('Précisez la raison'), 'ab');
    expect(submit.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Précisez la raison'), 'c');
    expect(submit.disabled).toBe(false);
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledWith('OTHER', 'abc');
  });

  it('affiche l\'avertissement, l\'erreur et se ferme', async () => {
    const { onClose } = setup({ error: 'Trop tard', pending: true });
    expect(screen.getByText('Attention')).toBeTruthy();
    expect(screen.getByText('Trop tard')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Annulation…' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Retour' }));
    expect(onClose).toHaveBeenCalled();
  });
});

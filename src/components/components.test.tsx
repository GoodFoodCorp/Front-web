import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, MemoryRouter } from 'react-router-dom';
import { Package } from 'lucide-react';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { useAuthStore } from '../store/authStore';
import { useWelcomeStore } from '../store/welcomeStore';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { EmptyState } from './EmptyState';
import { Input } from './Input';
import { Spinner } from './Spinner';
import { StatTile } from './StatTile';
import { Switch } from './Switch';
import { Modal } from './Modal';
import { Select } from './Select';
import { Calendar } from './Calendar';
import { TimeSlotPicker } from './TimeSlotPicker';
import { RequireRole } from './RequireRole';
import { LocationBadge } from './LocationBadge';
import { FavoriteButton } from './FavoriteButton';
import { WelcomeOverlay } from './WelcomeOverlay';
import { Footer } from './Footer';
import { RecipeEditor } from './RecipeEditor';
import { MAX_RECIPE_LINES, parseQuantity, validateRecipe } from './RecipeEditor/recipeLines';

afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.getState().logout();
  useWelcomeStore.setState({ phase: 'idle' });
});

describe('composants d\'affichage', () => {
  it('Badge applique la teinte demandée, gris par défaut', () => {
    const { rerender } = render(<Badge>ok</Badge>);
    expect(screen.getByText('ok').className).toContain('bg-neutral-100');
    rerender(<Badge tone="red">ko</Badge>);
    expect(screen.getByText('ko').className).toContain('bg-red-100');
  });

  it('Button transmet ses props et sa variante', async () => {
    const onClick = vi.fn();
    render(<Button variant="danger" onClick={onClick}>Supprimer</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('button').className).toContain('bg-red-600');
  });

  it('Card, Input, Spinner, EmptyState, StatTile', () => {
    render(
      <>
        <Card className="extra">contenu</Card>
        <Input aria-label="champ" className="x" />
        <Spinner label="Chargement" />
        <EmptyState icon="🍽" title="Rien ici" hint="Revenez plus tard" />
        <StatTile label="CA" value="12 €" hint="7 jours" icon={Package} index={2} />
      </>,
    );
    expect(screen.getByText('contenu').className).toContain('extra');
    expect(screen.getByLabelText('champ').className).toContain('x');
    expect(screen.getByText('Chargement')).toBeTruthy();
    expect(screen.getByText('Rien ici')).toBeTruthy();
    expect(screen.getByText('Revenez plus tard')).toBeTruthy();
    expect(screen.getByText('12 €')).toBeTruthy();
    expect(screen.getByText('7 jours')).toBeTruthy();
  });

  it('Switch inverse sa valeur et respecte disabled', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked={false} onChange={onChange} label="Actif" />);
    await userEvent.click(screen.getByRole('switch', { name: 'Actif' }));
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<Switch checked onChange={onChange} label="Actif" disabled />);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('Footer liste les liens légaux', () => {
    renderPage(<Footer />);
    expect(screen.getByRole('link', { name: 'Mentions légales' }).getAttribute('href')).toBe('/legal');
    expect(screen.getByRole('link', { name: 'Connexion franchise' }).getAttribute('href')).toBe('/franchise-login');
  });

  it('WelcomeOverlay n\'apparaît que pendant la transition', () => {
    const { container } = render(<WelcomeOverlay />);
    expect(container.firstChild).toBeNull();
    useWelcomeStore.setState({ phase: 'in' });
    // zustand notifie hors act : on relit après rendu
    return waitFor(() => expect(screen.getByRole('status').getAttribute('data-phase')).toBe('in'));
  });
});

describe('Modal', () => {
  it('se ferme par la croix, le fond et Échap, et verrouille le défilement', async () => {
    const onClose = vi.fn();
    const { unmount } = render(<Modal title="Titre" onClose={onClose}>corps</Modal>);
    expect(screen.getByText('corps')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    const closers = screen.getAllByRole('button', { name: 'Fermer' });
    await userEvent.click(closers[0]);
    await userEvent.click(closers[1]);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'a' });
    expect(onClose).toHaveBeenCalledTimes(3);
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('Select', () => {
  const options = [
    { value: 'a', label: 'Alpha', hint: 'première' },
    { value: 'b', label: 'Bravo', disabled: true },
    { value: 'c', label: 'Charlie' },
  ];

  it('choisit une option à la souris', async () => {
    const onChange = vi.fn();
    render(<Select value="" onChange={onChange} options={options} aria-label="Lettre" />);
    const box = screen.getByRole('combobox', { name: 'Lettre' });
    expect(box.textContent).toContain('Choisir');
    await userEvent.click(box);
    expect(screen.getByText('première')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('option', { name: /Bravo/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('option', { name: /Charlie/ }));
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('se pilote au clavier en sautant les options désactivées', async () => {
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} options={options} />);
    const box = screen.getByRole('combobox');
    box.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeTruthy();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('c');
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{ArrowUp}');
    await userEvent.keyboard('c');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('se ferme au clic extérieur et ignore l\'ouverture si désactivé', async () => {
    render(<Select value="a" onChange={() => undefined} options={options} />);
    await userEvent.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('désactivé ou sans option', async () => {
    const empty = render(<Select value="" onChange={() => undefined} options={[]} />);
    await userEvent.click(screen.getByRole('combobox'));
    expect(screen.getByText('Aucun choix')).toBeTruthy();
    empty.unmount();
    render(<Select value="" onChange={() => undefined} options={options} disabled />);
    await userEvent.click(screen.getByRole('combobox'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('Calendar', () => {
  it('désactive les jours passés, sélectionne et navigue de mois en mois', async () => {
    const onChange = vi.fn();
    render(<Calendar value="2030-03-10" minDate="2030-03-05" onChange={onChange} />);
    expect(screen.getByText('Mars 2030')).toBeTruthy();
    expect((screen.getByRole('button', { name: '4' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: '20' }));
    expect(onChange).toHaveBeenCalledWith('2030-03-20');
    expect((screen.getByRole('button', { name: 'Mois précédent' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(screen.getByText('Avril 2030')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(screen.getByText('Mars 2030')).toBeTruthy();
  });

  it('passe de décembre à janvier', async () => {
    render(<Calendar value={null} minDate="2030-12-01" onChange={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(screen.getByText('Janvier 2031')).toBeTruthy();
  });
});

describe('TimeSlotPicker', () => {
  it('affiche les créneaux, marque les complets et ignore les groupes vides', async () => {
    const onChange = vi.fn();
    render(
      <TimeSlotPicker
        groups={[{ label: 'Midi', slots: ['12:00', '12:30'] }, { label: 'Soir', slots: [] }]}
        value="12:00"
        fullSlots={['12:30']}
        onChange={onChange}
      />,
    );
    expect(screen.queryByText('Soir')).toBeNull();
    expect((screen.getByRole('button', { name: '12:30, complet' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: '12:00' }));
    expect(onChange).toHaveBeenCalledWith('12:00');
  });

  it('indique l\'absence de créneau', () => {
    render(<TimeSlotPicker groups={[{ label: 'Midi', slots: [] }]} value={null} onChange={() => undefined} />);
    expect(screen.getByText(/Aucun créneau disponible/)).toBeTruthy();
  });
});

describe('RequireRole', () => {
  const app = (role?: string) => (
    <MemoryRouter initialEntries={['/secret']}>
      <Routes>
        <Route path="/secret" element={<RequireRole role={role}><p>zone privée</p></RequireRole>} />
        <Route path="/login" element={<p>connexion</p>} />
        <Route path="/" element={<p>accueil</p>} />
        <Route path="/portal" element={<p>portail</p>} />
      </Routes>
    </MemoryRouter>
  );

  it('renvoie un anonyme vers la connexion', () => {
    render(app());
    expect(screen.getByText('connexion')).toBeTruthy();
  });

  it('laisse passer un utilisateur connecté', () => {
    useAuthStore.setState({ userId: 'u1', roles: ['user'] });
    render(app());
    expect(screen.getByText('zone privée')).toBeTruthy();
  });

  it('renvoie un rôle insuffisant vers son propre espace', () => {
    useAuthStore.setState({ userId: 'u1', roles: ['manager'] });
    render(app('admin'));
    expect(screen.getByText('portail')).toBeTruthy();
  });

  it('accepte le rôle requis', () => {
    useAuthStore.setState({ userId: 'u1', roles: ['admin'] });
    render(app('admin'));
    expect(screen.getByText('zone privée')).toBeTruthy();
  });
});

describe('LocationBadge', () => {
  it('affiche le restaurant de l\'utilisateur, sinon un tiret', async () => {
    mockFetch({ 'GET /api/restaurants': [{ id: 'r1', name: 'République', isActive: true }] });
    useAuthStore.setState({ userId: 'u1', tenantId: 'r1' });
    renderPage(<LocationBadge />);
    expect(await screen.findByText('République')).toBeTruthy();
  });

  it('tiret sans restaurant', () => {
    mockFetch({ 'GET /api/restaurants': [] });
    renderPage(<LocationBadge />);
    expect(screen.getByText('—')).toBeTruthy();
  });
});

describe('FavoriteButton', () => {
  it('ne s\'affiche pas hors connexion', () => {
    mockFetch();
    const { container } = renderPage(<FavoriteButton kind={'restaurant' as never} targetId="r1" />);
    expect(container.querySelector('button')).toBeNull();
  });

  it('ajoute un favori puis reflète l\'état', async () => {
    useAuthStore.setState({ userId: 'u1' });
    const f = mockFetch({
      'GET /api/users/me/favorites': [],
      'POST /api/users/me/favorites': { id: 'f1', kind: 'restaurant', target_id: 'r1', created_at: '' },
    });
    renderPage(<FavoriteButton kind={'restaurant' as never} targetId="r1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter aux favoris' }));
    await waitFor(() => expect(f.find('POST', '/api/users/me/favorites')).toHaveLength(1));
    expect(f.find('POST', '/api/users/me/favorites')[0].body).toEqual({ kind: 'restaurant', target_id: 'r1' });
  });
});

describe('recipeLines', () => {
  it('parseQuantity accepte virgule et point, refuse le reste', () => {
    expect(parseQuantity('1,5')).toBe(1.5);
    expect(parseQuantity(' .25 ')).toBe(0.25);
    expect(parseQuantity('0.0004')).toBe(0);
    expect(parseQuantity('abc')).toBe(0);
    expect(parseQuantity('-2')).toBe(0);
    expect(parseQuantity('1e3')).toBe(0);
    expect(parseQuantity('9999999999')).toBe(0);
  });

  it('validateRecipe signale la première anomalie', () => {
    const ok = { stockItemId: 's', stockItemName: 'Farine', unit: 'kg', quantity: 1 };
    expect(validateRecipe([ok])).toBeNull();
    expect(validateRecipe([{ ...ok, stockItemId: '' }])).toMatch(/Choisissez un article/);
    expect(validateRecipe([{ ...ok, quantity: 0 }])).toMatch(/Farine/);
    expect(validateRecipe(Array(MAX_RECIPE_LINES + 1).fill(ok))).toMatch(/dépasser/);
  });
});

describe('RecipeEditor', () => {
  const stock = [
    { id: 's1', name: 'Farine', unit: 'kg' },
    { id: 's2', name: 'Sucre', unit: 'kg' },
  ] as never[];

  it('invite à créer du stock quand il n\'y en a pas', () => {
    render(<RecipeEditor value={[]} onChange={() => undefined} stockItems={[]} />);
    expect(screen.getByText(/aucun article en stock/)).toBeTruthy();
  });

  it('ajoute, renseigne et retire des ingrédients', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<RecipeEditor value={[]} onChange={onChange} stockItems={stock} />);
    expect(screen.getByText(/ne décrémente pas le stock/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un ingrédient/ }));
    expect(onChange).toHaveBeenLastCalledWith([{ stockItemId: '', stockItemName: '', unit: '', quantity: 0 }]);

    const line = { stockItemId: '', stockItemName: '', unit: '', quantity: 0 };
    rerender(<RecipeEditor value={[line]} onChange={onChange} stockItems={stock} />);
    expect((screen.getByLabelText('Quantité, ingrédient 1') as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('combobox'));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Farine' }));
    expect(onChange).toHaveBeenLastCalledWith([{ stockItemId: 's1', stockItemName: 'Farine', unit: 'kg', quantity: 0 }]);

    const picked = { stockItemId: 's1', stockItemName: 'Farine', unit: 'kg', quantity: 0 };
    rerender(<RecipeEditor value={[picked]} onChange={onChange} stockItems={stock} />);
    fireEvent.change(screen.getByLabelText('Quantité, ingrédient 1'), { target: { value: '2,5' } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...picked, quantity: 2.5 }]);
    await userEvent.click(screen.getByRole('button', { name: 'Retirer Farine' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('affiche l\'état de chargement et d\'erreur du stock et bloque l\'ajout', () => {
    const { rerender } = render(<RecipeEditor value={[]} onChange={() => undefined} stockItems={[]} stockStatus="loading" />);
    expect(screen.getByText('Chargement du stock…')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Ajouter/ }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<RecipeEditor value={[]} onChange={() => undefined} stockItems={[]} stockStatus="error" />);
    expect(screen.getByText('Impossible de charger votre stock.')).toBeTruthy();
  });

  it('empêche d\'ajouter quand tout le stock est déjà utilisé', () => {
    const lines = [
      { stockItemId: 's1', stockItemName: 'Farine', unit: 'kg', quantity: 1 },
      { stockItemId: 's2', stockItemName: 'Sucre', unit: 'kg', quantity: 1 },
    ];
    render(<RecipeEditor value={lines} onChange={() => undefined} stockItems={stock} />);
    expect((screen.getByRole('button', { name: /Ajouter/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

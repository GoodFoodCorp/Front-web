import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '../test/fetchMock';
import { renderPage } from '../test/render';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { ResetPasswordPage } from './ResetPasswordPage';
import { VerifyEmailPage } from './VerifyEmailPage';
import { OAuthCallbackPage } from './OAuthCallbackPage';

function jwt(claims: Record<string, unknown>) {
  return `h.${btoa(JSON.stringify(claims))}.s`;
}

beforeEach(() => {
  // Mouvement réduit : l'écran de bienvenue navigue sans attendre ses animations.
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAuthStore.getState().logout();
  useCartStore.getState().clear();
});

describe('LoginPage', () => {
  it('connecte un client et ouvre la boutique', async () => {
    const f = mockFetch({
      'POST /api/auth/login': { access_token: jwt({ sub: 'u1', email: 'a@b.fr', role_slugs: ['user'] }) },
      'GET /api/auth/oauth/providers': [{ provider: 'google', label: 'Google' }],
    });
    renderPage(<LoginPage />, { route: '/login', path: '/login' });
    expect(await screen.findByRole('link', { name: /Continuer avec Google/ })).toBeTruthy();

    await userEvent.type(screen.getByLabelText('Email'), 'a@b.fr');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Secret123!');
    await userEvent.click(screen.getByRole('button', { name: /Se connecter/ }));

    await waitFor(() => expect(screen.queryByText('autre page')).not.toBeNull());
    expect(f.find('POST', '/api/auth/login')[0].body).toEqual({ email: 'a@b.fr', password: 'Secret123!' });
    expect(useAuthStore.getState().userId).toBe('u1');
  });

  it('affiche le message d\'erreur du serveur', async () => {
    mockFetch({ 'POST /api/auth/login': new Response(JSON.stringify({ error: 'invalid credentials' }), { status: 401 }) });
    renderPage(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.fr');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'mauvais');
    await userEvent.click(screen.getByRole('button', { name: /Se connecter/ }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
    expect(useAuthStore.getState().userId).toBeNull();
  });

  it('un compte de démonstration pré-remplit le formulaire', async () => {
    mockFetch();
    renderPage(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Client' }));
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('user@example.com');
    expect((screen.getByLabelText('Mot de passe') as HTMLInputElement).value).toBe('User1234!');
  });
});

describe('RegisterPage', () => {
  it('bloque l\'envoi tant que mot de passe, confirmation et CGU ne sont pas valides', async () => {
    mockFetch();
    renderPage(<RegisterPage />);
    const submit = screen.getByRole('button', { name: /Créer|S'inscrire|inscri/i });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.fr');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'abc');
    expect(document.querySelector('.text-red-600')).not.toBeNull();
    await userEvent.clear(screen.getByLabelText('Mot de passe'));
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Secret123!');
    await userEvent.type(screen.getByLabelText(/Confirmer/), 'Autre1234!');
    expect(screen.queryByText(/ne correspondent pas/)).not.toBeNull();
    expect((submit as HTMLButtonElement).disabled).toBe(true);
  });

  it('inscrit puis ouvre la session', async () => {
    const f = mockFetch({
      'POST /api/auth/register': { user_id: 'u2' },
      'POST /api/auth/login': { access_token: jwt({ sub: 'u2', role_slugs: ['user'] }) },
    });
    renderPage(<RegisterPage />, { route: '/register', path: '/register' });
    await userEvent.type(screen.getByLabelText('Email'), 'n@b.fr');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Secret123!');
    await userEvent.type(screen.getByLabelText(/Confirmer/), 'Secret123!');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /Créer|S'inscrire|inscri/i }));
    await waitFor(() => expect(useAuthStore.getState().userId).toBe('u2'));
    expect(f.find('POST', '/api/auth/register')).toHaveLength(1);
  });

  it('demande de confirmer l\'email quand le serveur l\'exige', async () => {
    mockFetch({ 'POST /api/auth/register': { email_verification_required: true } });
    renderPage(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'n@b.fr');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Secret123!');
    await userEvent.type(screen.getByLabelText(/Confirmer/), 'Secret123!');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /Créer|S'inscrire|inscri/i }));
    expect(await screen.findByText('Confirmez votre email')).toBeTruthy();
    expect(screen.getByText('n@b.fr')).toBeTruthy();
  });
});

describe('ForgotPasswordPage', () => {
  it('envoie le lien puis permet d\'en redemander un', async () => {
    const f = mockFetch({ 'POST /api/auth/forgot-password': { message: 'ok' } });
    renderPage(<ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), ' a@b.fr ');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByText('Vérifiez vos emails')).toBeTruthy();
    expect(f.last().body).toEqual({ email: 'a@b.fr' });
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer un lien' }));
    expect(screen.getByText('Mot de passe oublié')).toBeTruthy();
  });

  it('affiche l\'erreur du serveur', async () => {
    mockFetch({ 'POST /api/auth/forgot-password': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) });
    renderPage(<ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    await waitFor(() => expect(document.querySelector('.bg-red-50')).not.toBeNull());
  });
});

describe('ResetPasswordPage', () => {
  it('sans jeton, propose de redemander un lien', () => {
    renderPage(<ResetPasswordPage />, { route: '/reset-password', path: '/reset-password' });
    expect(screen.getByText('Lien incomplet')).toBeTruthy();
  });

  it('refuse un mot de passe faible ou différent, accepte un valide', async () => {
    const f = mockFetch({ 'POST /api/auth/reset-password': { message: 'ok' } });
    renderPage(<ResetPasswordPage />, { route: '/reset-password?token=tok', path: '/reset-password' });
    await userEvent.type(screen.getByLabelText('Nouveau mot de passe'), 'abc');
    expect((screen.getByRole('button', { name: 'Enregistrer' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.clear(screen.getByLabelText('Nouveau mot de passe'));
    await userEvent.type(screen.getByLabelText('Nouveau mot de passe'), 'Secret123!');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'Autre');
    expect(screen.queryByText(/ne correspondent pas/)).not.toBeNull();
    await userEvent.clear(screen.getByLabelText('Confirmer le mot de passe'));
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'Secret123!');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Mot de passe modifié')).toBeTruthy();
    expect(f.last().body).toMatchObject({ token: 'tok', new_password: 'Secret123!' });
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(screen.queryByText('autre page')).not.toBeNull();
  });

  it('un jeton refusé propose un nouveau lien', async () => {
    mockFetch({ 'POST /api/auth/reset-password': new Response(JSON.stringify({ error: 'expired' }), { status: 400 }) });
    renderPage(<ResetPasswordPage />, { route: '/reset-password?token=old', path: '/reset-password' });
    await userEvent.type(screen.getByLabelText('Nouveau mot de passe'), 'Secret123!');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'Secret123!');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('link', { name: 'Demander un nouveau lien' })).toBeTruthy();
  });
});

describe('VerifyEmailPage', () => {
  it('confirme l\'email avec le jeton de l\'URL', async () => {
    const f = mockFetch({ 'GET /api/auth/verify-email': { message: 'ok' } });
    renderPage(<VerifyEmailPage />, { route: '/verify-email?token=a%2Fb', path: '/verify-email' });
    expect(await screen.findByText('Email confirmé')).toBeTruthy();
    expect(f.last().url.searchParams.get('token')).toBe('a/b');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(screen.queryByText('autre page')).not.toBeNull();
  });

  it('un lien sans jeton ou refusé est signalé invalide', async () => {
    renderPage(<VerifyEmailPage />, { route: '/verify-email', path: '/verify-email' });
    expect(screen.getByText('Lien invalide')).toBeTruthy();
  });

  it('jeton refusé par le serveur', async () => {
    mockFetch({ 'GET /api/auth/verify-email': new Response(JSON.stringify({ error: 'expired' }), { status: 400 }) });
    renderPage(<VerifyEmailPage />, { route: '/verify-email?token=x', path: '/verify-email' });
    expect(await screen.findByText('Lien invalide')).toBeTruthy();
  });
});

describe('OAuthCallbackPage', () => {
  const at = (hash: string) => {
    window.history.replaceState(null, '', `/oauth/callback${hash}`);
  };

  it('échange le refresh token et ouvre l\'espace du rôle', async () => {
    const f = mockFetch({ 'POST /api/auth/refresh': { access_token: jwt({ sub: 'u3', role_slugs: ['admin'] }) } });
    at('#access_token=a&refresh_token=r');
    renderPage(<OAuthCallbackPage />, { route: '/oauth/callback', path: '/oauth/callback' });
    await waitFor(() => expect(useAuthStore.getState().userId).toBe('u3'));
    expect(f.last().body).toEqual({ refresh_token: 'r' });
    expect(window.location.hash).toBe('');
  });

  it.each([
    ['#error=access_denied', /refusé le partage/],
    ['#error=state_invalide', /expiré/],
    ['#error=autre_chose', /autre_chose/],
    ['#access_token=a', /Réponse incomplète/],
  ])('affiche l\'échec pour %s', async (hash, message) => {
    mockFetch();
    at(hash);
    renderPage(<OAuthCallbackPage />, { route: '/oauth/callback', path: '/oauth/callback' });
    expect(await screen.findByText('Connexion impossible')).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Revenir à la connexion/ }));
    expect(screen.queryByText('autre page')).not.toBeNull();
  });

  it('session refusée par le serveur', async () => {
    mockFetch({ 'POST /api/auth/refresh': new Response('{}', { status: 401 }) });
    at('#access_token=a&refresh_token=r');
    renderPage(<OAuthCallbackPage />, { route: '/oauth/callback', path: '/oauth/callback' });
    expect(await screen.findByText(/session n'a pas pu être ouverte/)).toBeTruthy();
  });
});

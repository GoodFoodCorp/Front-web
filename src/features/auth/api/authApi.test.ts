// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi, oauthStartUrl } from './authApi';

function respond(body: unknown = {}) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
}
const req = (f: ReturnType<typeof respond>) => ({ url: String(f.mock.calls[0][0]), init: f.mock.calls[0][1] as RequestInit });

afterEach(() => vi.restoreAllMocks());

describe('authApi', () => {
  it('logs in with an email and a password', async () => {
    const f = respond({ access_token: 'x' });
    await authApi.login('a@b.fr', 'Secret123');
    expect(req(f).url).toContain('/api/auth/login');
    expect(req(f).init).toMatchObject({ method: 'POST', body: JSON.stringify({ email: 'a@b.fr', password: 'Secret123' }) });
  });

  it('a password reset sends the confirmation auth-service requires', async () => {
    const f = respond();
    await authApi.resetPassword('tok', 'NewPass123');
    expect(JSON.parse(String(req(f).init.body))).toEqual({ token: 'tok', new_password: 'NewPass123', confirm_password: 'NewPass123' });
  });

  it('changing the password sends the current one and the confirmation', async () => {
    const f = respond();
    await authApi.changePassword('Old123', 'New123');
    expect(req(f).url).toContain('/api/user/me/password');
    expect(req(f).init.method).toBe('PUT');
    expect(JSON.parse(String(req(f).init.body))).toEqual({ current_password: 'Old123', new_password: 'New123', confirm_password: 'New123' });
  });

  it('deleting the account asks for the password', async () => {
    const f = respond();
    await authApi.deleteAccount('Secret123');
    expect(req(f).init).toMatchObject({ method: 'DELETE', body: JSON.stringify({ password: 'Secret123' }) });
  });

  it('puts the verification token in the URL, encoded', async () => {
    const f = respond();
    await authApi.verifyEmail('a b&c');
    expect(req(f).url).toContain('/api/auth/verify-email?token=a%20b%26c');
  });

  it('adopts a refresh token received from the OAuth redirect', async () => {
    const f = respond({ access_token: 'x' });
    await authApi.adoptRefreshToken('rt');
    expect(req(f).url).toContain('/api/auth/refresh');
    expect(JSON.parse(String(req(f).init.body))).toEqual({ refresh_token: 'rt' });
  });

  it('the OAuth start is a page navigation, not an XHR', () => {
    expect(oauthStartUrl('google')).toBe('/api/auth/oauth/google');
  });
});

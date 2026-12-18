// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeJwt, selectIsLoggedIn, sessionFromToken, useAuthStore } from './authStore';

const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (claims: object) => `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;

const auth = () => useAuthStore.getState();

describe('decodeJwt / sessionFromToken', () => {
  it('reads the identity out of an access token', () => {
    const t = token({ sub: 'u1', email: 'a@b.fr', tenant_id: 't1', role_slugs: ['manager'] });
    expect(sessionFromToken(t)).toEqual({ accessToken: t, userId: 'u1', email: 'a@b.fr', tenantId: 't1', roles: ['manager'] });
  });

  it('a customer has no tenant: null, not an empty string', () => {
    expect(sessionFromToken(token({ sub: 'u1', tenant_id: '', role_slugs: ['user'] })).tenantId).toBeNull();
    expect(sessionFromToken(token({ sub: 'u1', role_slugs: ['user'] })).tenantId).toBeNull();
  });

  it('decodes the URL-safe base64 of a JWT', () => {
    // "?>" and "??>" encode with "/" and "+" in standard base64
    expect(decodeJwt(token({ sub: 'x', note: '??>>~~' }))).toMatchObject({ note: '??>>~~' });
  });

  it.each(['', 'garbage', 'a.b.c', 'a..c', 'only-one-part'])('a malformed token (%j) gives an empty identity, never an exception', (bad) => {
    expect(decodeJwt(bad)).toEqual({});
    expect(sessionFromToken(bad)).toMatchObject({ userId: null, email: null, tenantId: null, roles: [] });
  });
});

describe('authStore', () => {
  beforeEach(() => {
    localStorage.clear();
    auth().expire();
  });

  it('signing in from a token sets the identity and the roles', () => {
    auth().setAccessToken(token({ sub: 'u1', email: 'a@b.fr', role_slugs: ['admin', 'user'] }));
    expect(selectIsLoggedIn(auth())).toBe(true);
    expect(auth().hasRole('admin')).toBe(true);
    expect(auth().hasRole('manager')).toBe(false);
    expect(auth().signedOut).toBe(false);
  });

  it('never writes a credential to storage: identity only', () => {
    const t = token({ sub: 'u1', email: 'a@b.fr', tenant_id: 't1', role_slugs: ['manager'] });
    auth().setAccessToken(t);

    const raw = localStorage.getItem('goodfood.session') ?? '';
    expect(raw).not.toContain(t);
    expect(raw).not.toContain('accessToken');
    expect(JSON.parse(raw).state).toEqual({ userId: 'u1', email: 'a@b.fr', tenantId: 't1', roles: ['manager'] });
  });

  it('logout empties the session and remembers it was deliberate; expire does not', () => {
    auth().setAccessToken(token({ sub: 'u1', role_slugs: ['user'] }));
    auth().logout();
    expect(selectIsLoggedIn(auth())).toBe(false);
    expect(auth().accessToken).toBeNull();
    expect(auth().roles).toEqual([]);
    expect(auth().signedOut).toBe(true);

    auth().setAccessToken(token({ sub: 'u2', role_slugs: ['user'] }));
    expect(auth().signedOut).toBe(false);
    auth().expire();
    expect(auth().signedOut).toBe(false);
    expect(auth().userId).toBeNull();
  });

  it('setSession replaces the whole identity', () => {
    auth().setSession({ accessToken: 'tok', userId: 'u3', email: 'c@d.fr', tenantId: null, roles: ['user'] });
    expect(auth()).toMatchObject({ accessToken: 'tok', userId: 'u3', roles: ['user'] });
  });
});

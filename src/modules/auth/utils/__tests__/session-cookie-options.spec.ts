import { getSessionCookieOptions } from '../session-cookie-options';

describe('getSessionCookieOptions', () => {
  it('returns a host-only, lax, HttpOnly cookie by default', () => {
    expect(
      getSessionCookieOptions({
        NODE_ENV: 'development',
        COOKIE_DOMAIN: undefined,
      }),
    ).toEqual({ httpOnly: true, path: '/', sameSite: 'lax', secure: false });
  });

  it('marks the cookie Secure in production', () => {
    expect(
      getSessionCookieOptions({
        NODE_ENV: 'production',
        COOKIE_DOMAIN: undefined,
      }).secure,
    ).toBe(true);
  });

  it('adds the Domain attribute when COOKIE_DOMAIN is set', () => {
    expect(
      getSessionCookieOptions({
        NODE_ENV: 'production',
        COOKIE_DOMAIN: '.example.com',
      }).domain,
    ).toBe('.example.com');
  });
});

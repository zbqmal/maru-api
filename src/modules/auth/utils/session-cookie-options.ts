import type { CookieOptions } from 'express';
import type { EnvironmentVariables } from '../../../common/config/environment.variables';

type SessionCookieConfig = Pick<
  EnvironmentVariables,
  'NODE_ENV' | 'COOKIE_DOMAIN'
>;

/**
 * Attributes shared by setting and clearing the session cookie. Both must
 * match (notably `domain` and `path`) or the browser keeps the old cookie.
 */
export function getSessionCookieOptions(
  config: SessionCookieConfig,
): CookieOptions {
  return {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {}),
  };
}

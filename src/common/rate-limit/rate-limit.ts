import { applyDecorators, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Throttle,
  ThrottlerGuard,
  ThrottlerModuleOptions,
} from '@nestjs/throttler';
import type { EnvironmentVariables } from '../config/environment.variables';

const MINUTE_MS = 60 * 1000;

/**
 * Per-client-IP request budgets for endpoints that are attractive to abuse
 * (credential stuffing, account enumeration, email bombing). Limits are
 * deliberately generous for real people and only bite on automated traffic.
 */
export const RATE_LIMITS = {
  register: { limit: 10, ttl: 60 * MINUTE_MS },
  login: { limit: 10, ttl: MINUTE_MS },
  forgotPassword: { limit: 5, ttl: 15 * MINUTE_MS },
  resetPassword: { limit: 10, ttl: 15 * MINUTE_MS },
  createInvitation: { limit: 20, ttl: 60 * MINUTE_MS },
  invitationToken: { limit: 30, ttl: MINUTE_MS },
  deleteAccount: { limit: 5, ttl: 15 * MINUTE_MS },
} as const;

export function createThrottlerOptions(
  configService: ConfigService<EnvironmentVariables, true>,
): ThrottlerModuleOptions {
  return {
    // Only routes decorated with @RateLimit() are guarded; this default
    // applies if a route opts in without its own budget.
    throttlers: [{ name: 'default', limit: 60, ttl: MINUTE_MS }],
    errorMessage: 'Too many requests. Please try again later.',
    skipIf: () => !configService.get('RATE_LIMIT_ENABLED', { infer: true }),
  };
}

/** Applies a per-IP request budget to a single route. */
export function RateLimit(budget: { limit: number; ttl: number }) {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({ default: budget }),
  );
}

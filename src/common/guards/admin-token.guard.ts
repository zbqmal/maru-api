import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { EnvironmentVariables } from '../config/environment.variables';

export const ADMIN_TOKEN_HEADER = 'x-admin-token';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Protects operator-only endpoints with a shared secret sent in the
 * `X-Admin-Token` header. When `ADMIN_API_TOKEN` is not configured, every
 * request is rejected so the endpoint is effectively disabled.
 */
@Injectable()
export class AdminTokenGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.configService.get('ADMIN_API_TOKEN', {
      infer: true,
    });

    if (!expected) {
      throw new ForbiddenException('This endpoint is disabled.');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers[ADMIN_TOKEN_HEADER];

    // Compare fixed-length digests so neither content nor length leaks timing.
    if (
      typeof provided !== 'string' ||
      !timingSafeEqual(digest(provided), digest(expected))
    ) {
      throw new ForbiddenException('A valid admin token is required.');
    }

    return true;
  }
}

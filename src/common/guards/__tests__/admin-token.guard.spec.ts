import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminTokenGuard } from '../admin-token.guard';

const TOKEN = 'x'.repeat(40);

function createGuard(adminToken: string | undefined): AdminTokenGuard {
  const configService = {
    get: jest.fn().mockReturnValue(adminToken),
  } as unknown as ConfigService;
  return new AdminTokenGuard(configService as never);
}

function createContext(headers: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

describe('AdminTokenGuard', () => {
  it('rejects every request when ADMIN_API_TOKEN is not configured', () => {
    const guard = createGuard(undefined);

    expect(() =>
      guard.canActivate(createContext({ 'x-admin-token': TOKEN })),
    ).toThrow(new ForbiddenException('This endpoint is disabled.'));
  });

  it('rejects a missing header', () => {
    expect(() => createGuard(TOKEN).canActivate(createContext({}))).toThrow(
      ForbiddenException,
    );
  });

  it('rejects a wrong token, including one of a different length', () => {
    const guard = createGuard(TOKEN);

    expect(() =>
      guard.canActivate(createContext({ 'x-admin-token': 'y'.repeat(40) })),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(createContext({ 'x-admin-token': 'short' })),
    ).toThrow(ForbiddenException);
  });

  it('allows the matching token', () => {
    expect(
      createGuard(TOKEN).canActivate(createContext({ 'x-admin-token': TOKEN })),
    ).toBe(true);
  });
});

process.env.NODE_ENV = 'test';

// Lets e2e tests call operator-only endpoints with a known X-Admin-Token.
process.env.ADMIN_API_TOKEN ??= 'e2e-admin-token-0123456789abcdefghij';

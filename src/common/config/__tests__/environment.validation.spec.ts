import { validateEnvironment } from '../environment.validation';

const baseConfig = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/maru',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Maru <noreply@example.com>',
  AWS_REGION: 'ap-northeast-2',
  AWS_S3_BUCKET: 'bucket',
  AWS_ACCESS_KEY_ID: 'key',
  AWS_SECRET_ACCESS_KEY: 'secret',
};

describe('validateEnvironment (security settings)', () => {
  it('uses safe defaults when the security variables are unset', () => {
    const env = validateEnvironment(baseConfig);

    expect(env.ADMIN_API_TOKEN).toBeUndefined();
    expect(env.COOKIE_DOMAIN).toBeUndefined();
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.RATE_LIMIT_ENABLED).toBe(true);
  });

  it('disables rate limiting by default when NODE_ENV=test', () => {
    const env = validateEnvironment({
      ...baseConfig,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: baseConfig.DATABASE_URL,
    });

    expect(env.RATE_LIMIT_ENABLED).toBe(false);
  });

  it('parses explicit values', () => {
    const env = validateEnvironment({
      ...baseConfig,
      ADMIN_API_TOKEN: 'a'.repeat(32),
      COOKIE_DOMAIN: '.example.com',
      TRUST_PROXY: '2',
      RATE_LIMIT_ENABLED: 'false',
    });

    expect(env.ADMIN_API_TOKEN).toBe('a'.repeat(32));
    expect(env.COOKIE_DOMAIN).toBe('.example.com');
    expect(env.TRUST_PROXY).toBe(2);
    expect(env.RATE_LIMIT_ENABLED).toBe(false);
  });

  it('accepts TRUST_PROXY=true', () => {
    expect(
      validateEnvironment({ ...baseConfig, TRUST_PROXY: 'true' }).TRUST_PROXY,
    ).toBe(true);
  });

  it('rejects a short ADMIN_API_TOKEN', () => {
    expect(() =>
      validateEnvironment({ ...baseConfig, ADMIN_API_TOKEN: 'short' }),
    ).toThrow('ADMIN_API_TOKEN must be at least 32 characters long.');
  });

  it('rejects malformed TRUST_PROXY and RATE_LIMIT_ENABLED values', () => {
    expect(() =>
      validateEnvironment({ ...baseConfig, TRUST_PROXY: 'loopback' }),
    ).toThrow('TRUST_PROXY must be');
    expect(() =>
      validateEnvironment({ ...baseConfig, RATE_LIMIT_ENABLED: 'yes' }),
    ).toThrow('RATE_LIMIT_ENABLED must be "true" or "false"');
  });
});

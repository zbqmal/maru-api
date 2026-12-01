// Imported before AppModule so ConfigModule sees it when validating the
// environment. Rate limiting is off by default under NODE_ENV=test.
process.env.RATE_LIMIT_ENABLED = 'true';

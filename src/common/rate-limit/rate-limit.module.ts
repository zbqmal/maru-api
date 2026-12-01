import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { createThrottlerOptions } from './rate-limit';

/**
 * Registers the throttler once. Feature modules whose routes use
 * @RateLimit() import this module so they also work when bootstrapped on
 * their own (e.g. in integration tests); Nest shares a single instance, so
 * every route counts against the same storage.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createThrottlerOptions,
    }),
  ],
  exports: [ThrottlerModule],
})
export class RateLimitModule {}

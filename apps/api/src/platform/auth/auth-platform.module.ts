import { Global, Module } from '@nestjs/common';
import { AccessTokenVerifier } from '../../shared/auth/access-token-verifier.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';

/** Makes the access-token verifier available to the guard and to subscriptions. */
@Global()
@Module({
  providers: [
    {
      provide: AccessTokenVerifier,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new AccessTokenVerifier(config.auth.jwtSecret),
    },
  ],
  exports: [AccessTokenVerifier],
})
export class AuthPlatformModule {}

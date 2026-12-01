import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UserModule } from '../user/user.module';
import { MediaModule } from '../media/media.module';
import { DatabaseModule } from '../database/database.module';
import { GroupModule } from '../group/group.module';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { AccountDeletionService } from './account-deletion.service';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';

@Module({
  imports: [
    DatabaseModule,
    UserModule,
    AuthModule,
    MediaModule,
    GroupModule,
    RateLimitModule,
  ],
  controllers: [ProfileController],
  providers: [ProfileService, AccountDeletionService],
})
export class ProfileModule {}

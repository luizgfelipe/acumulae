import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlatformAuditInterceptor } from './platform-audit.interceptor';
import { PlatformController } from './platform.controller';
import { PlatformKeyGuard } from './platform-key.guard';
import { PlatformService } from './platform.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformKeyGuard, PlatformAuditInterceptor],
})
export class PlatformModule {}

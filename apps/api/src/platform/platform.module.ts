import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlatformAuditInterceptor } from './platform-audit.interceptor';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard, PlatformAuditInterceptor],
})
export class PlatformModule {}

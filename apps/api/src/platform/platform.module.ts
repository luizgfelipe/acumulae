import { Module } from '@nestjs/common';
import { CepModule } from '../cep/cep.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlatformAuditInterceptor } from './platform-audit.interceptor';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';
import { PlatformUsersService } from './platform-users.service';

@Module({
  imports: [NotificationsModule, CepModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformUsersService, PlatformGuard, PlatformAuditInterceptor],
})
export class PlatformModule {}

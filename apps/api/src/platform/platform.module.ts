import { Module } from '@nestjs/common';
import { CepService } from '../cep/cep.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlatformAuditInterceptor } from './platform-audit.interceptor';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';
import { PlatformUsersService } from './platform-users.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformUsersService, PlatformGuard, PlatformAuditInterceptor, CepService],
})
export class PlatformModule {}

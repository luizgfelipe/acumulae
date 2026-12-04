import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { CepModule } from '../cep/cep.module';
import { AdminService } from './admin.service';
import { InsightsService } from './insights.service';
import { ProgramsService } from './programs.service';
import { ReportsService } from './reports.service';

@Module({ imports: [CepModule], controllers: [AdminController], providers: [AdminService, ProgramsService, ReportsService, InsightsService] })
export class AdminModule {}

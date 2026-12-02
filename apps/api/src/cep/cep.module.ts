import { Module } from '@nestjs/common';
import { CepService } from './cep.service';

/** Uma instância só da consulta de CEP (e do cache dela) para o painel e a área da plataforma. */
@Module({ providers: [CepService], exports: [CepService] })
export class CepModule {}

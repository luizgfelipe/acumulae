import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

/**
 * Processo só de envio de push, sem HTTP (`node dist/worker.js`, mesma imagem da API). Serve para
 * tirar o envio de dentro da API quando o volume crescer. Com ele no ar, defina PUSH_LOOP=off na API.
 * Os dois enviando juntos também funciona e não duplica: a fila usa FOR UPDATE SKIP LOCKED.
 */
async function bootstrap() {
  process.env.PUSH_LOOP = 'on';
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  console.log('Acumulae: envio de push em processo separado');
}
bootstrap();

// Must stay first: cleans the environment before any module reads it.
import './env-line-endings';
// Demo build: pins every data source to sample data. Must come before AppModule.
import './demo-env';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  await app.listen(process.env.PORT ?? 3020);
}
void bootstrap();

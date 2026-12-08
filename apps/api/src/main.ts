import 'reflect-metadata';
import { AppModule } from './app.module';
import { ENV, Env } from './config/env';
import { createHttpApp } from './http-app';

async function bootstrap() {
  const app = await createHttpApp(AppModule);
  const env = app.get<Env>(ENV);
  await app.listen(env.PORT, '0.0.0.0');
}

void bootstrap();

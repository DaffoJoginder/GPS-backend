import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { AppExceptionFilter } from './common/filters/app-exception.filter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.setGlobalPrefix(config.get<string>('app.apiPrefix') ?? 'api/v1');
  app.use(helmet());
  app.use(cookieParser());

  app.enableCors({
    origin: config.get<string[]>('app.corsOrigins'),
    // Browser and the Next.js server both call this API with the httpOnly cookie.
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AppExceptionFilter());

  await app.listen(config.get<number>('app.port') ?? 4000);
}

void bootstrap();

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';

// Нужна запущенная база (DATABASE_URL). Проверяет подключение, защиту маршрутов и валидацию.
describe('API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health checks the database', () => {
    return request(app.getHttpServer()).get('/api/health').expect(200).expect({ status: 'ok', database: 'ok' });
  });

  it('rejects protected routes without a token', () => {
    return request(app.getHttpServer()).get('/api/employees').expect(401);
  });

  it('rejects unknown fields on signup', () => {
    return request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ orgName: 'Тест', email: 'x@test.local', password: 'long-enough-pass', name: 'Имя', role: 'ADMIN' })
      .expect(400);
  });
});

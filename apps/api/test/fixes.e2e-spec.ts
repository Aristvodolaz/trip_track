import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PlansService } from '../src/plans/plans.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

// Регрессионные тесты на найденные аудитом дефекты. Работает на отдельной базе (TEST_DATABASE_URL).
const TEST_DB = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";

describe('исправления аудита (e2e)', () => {
  let app: INestApplication<App>;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const suffix = Date.now().toString(36);
  let admin: string;
  let adminUserId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.JWT_SECRET ??= 'test-secret-at-least-thirty-two-characters-long';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    const signup = await http()
      .post('/api/auth/signup')
      .send({ orgName: `Фикс ${suffix}`, email: `fix-${suffix}@test.local`, password: 'fix-pass-long-enough', name: 'Админ' })
      .expect(201);
    admin = signup.body.token;
    const me = await http().get('/api/auth/me').set(auth(admin)).expect(200);
    adminUserId = me.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('окно работы нельзя сделать пустым: начало позже конца отклоняется', async () => {
    const emp = await http()
      .post('/api/employees')
      .set(auth(admin))
      .send({ code: `W-${suffix}`, name: 'Окно', workStartMinute: 540, workEndMinute: 1080 })
      .expect(201);
    await http().patch(`/api/employees/${emp.body.id}`).set(auth(admin)).send({ workStartMinute: 1200 }).expect(400);
    // Допустимое изменение проходит.
    await http().patch(`/api/employees/${emp.body.id}`).set(auth(admin)).send({ workStartMinute: 600 }).expect(200);
  });

  it('задачу, от которой зависят другие, нельзя удалить; после снятия зависимости — можно', async () => {
    await http().post('/api/tasks').set(auth(admin)).send({ code: `P-${suffix}`, title: 'Родитель' }).expect(201);
    const child = await http()
      .post('/api/tasks')
      .set(auth(admin))
      .send({ code: `C-${suffix}`, title: 'Потомок', dependsOn: [`P-${suffix}`] })
      .expect(201);
    const parent = (await http().get('/api/tasks').set(auth(admin))).body.find(
      (t: { code: string }) => t.code === `P-${suffix}`,
    );

    const blocked = await http().delete(`/api/tasks/${parent.id}`).set(auth(admin)).expect(409);
    expect(blocked.body.message).toContain(`C-${suffix}`);

    await http().patch(`/api/tasks/${child.body.id}`).set(auth(admin)).send({ dependsOn: [] }).expect(200);
    await http().delete(`/api/tasks/${parent.id}`).set(auth(admin)).expect(200);
  });

  it('после пяти неверных паролей вход блокируется, верный пароль после блокировки не помогает', async () => {
    const email = `lock-${suffix}@test.local`;
    await http()
      .post('/api/auth/signup')
      .send({ orgName: `Блок ${suffix}`, email, password: 'lock-pass-long-enough', name: 'Жертва' })
      .expect(201);

    for (let i = 0; i < 5; i++) {
      await http().post('/api/auth/login').send({ email, password: 'wrong-password-x' }).expect(401);
    }
    const locked = await http().post('/api/auth/login').send({ email, password: 'lock-pass-long-enough' });
    expect(locked.status).toBe(429);
  });

  it('успешный вход сбрасывает счётчик неудачных попыток', async () => {
    const email = `reset-${suffix}@test.local`;
    await http()
      .post('/api/auth/signup')
      .send({ orgName: `Сброс ${suffix}`, email, password: 'reset-pass-long-enough', name: 'Пользователь' })
      .expect(201);
    for (let i = 0; i < 3; i++) {
      await http().post('/api/auth/login').send({ email, password: 'wrong-password-x' }).expect(401);
    }
    await http().post('/api/auth/login').send({ email, password: 'reset-pass-long-enough' }).expect(200);
    const prisma = app.get(PrismaService);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.failedLogins).toBe(0);
  });

  it('расчёт, оставшийся в RUNNING после перезапуска, помечается как ошибка', async () => {
    const prisma = app.get(PrismaService);
    const plan = await prisma.plan.create({
      data: {
        orgId: (await prisma.user.findUniqueOrThrow({ where: { id: adminUserId } })).orgId,
        createdById: adminUserId,
        status: 'RUNNING',
        inputJson: '{}',
      },
    });
    await app.get(PlansService).onModuleInit();
    const after = await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } });
    expect(after.status).toBe('FAILED');
    expect(after.error).toBe('Прервано перезапуском API');
  });
});

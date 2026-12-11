import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';

// Права по ролям и изоляция организаций. Работает на отдельной базе (TEST_DATABASE_URL),
// чтобы не засорять разработческую. Каждый запуск создаёт уникальные организации.
const TEST_DB = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";

describe('RBAC и изоляция организаций (e2e)', () => {
  let app: INestApplication<App>;
  const http = () => request(app.getHttpServer());
  const suffix = Date.now().toString(36);
  let adminA: string;
  let adminB: string;
  let planner: string;
  let viewer: string;
  let employeeAId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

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
      .send({ orgName: `Орг A ${suffix}`, email: `a-${suffix}@test.local`, password: 'pass-a-long-enough', name: 'Админ A' })
      .expect(201);
    adminA = signup.body.token;

    const signupB = await http()
      .post('/api/auth/signup')
      .send({ orgName: `Орг B ${suffix}`, email: `b-${suffix}@test.local`, password: 'pass-b-long-enough', name: 'Админ B' })
      .expect(201);
    adminB = signupB.body.token;

    const emp = await http()
      .post('/api/employees')
      .set(auth(adminA))
      .send({ code: `A-${suffix}`, name: 'Сотрудник организации A' })
      .expect(201);
    employeeAId = emp.body.id;

    const invPlanner = await http()
      .post('/api/auth/invitations')
      .set(auth(adminA))
      .send({ email: `p-${suffix}@test.local`, role: 'PLANNER' })
      .expect(201);
    const accPlanner = await http()
      .post('/api/auth/accept-invitation')
      .send({ token: invPlanner.body.token, name: 'Планировщик', password: 'planner-pass-long' })
      .expect(201);
    planner = accPlanner.body.token;

    const invViewer = await http()
      .post('/api/auth/invitations')
      .set(auth(adminA))
      .send({ email: `v-${suffix}@test.local`, role: 'VIEWER' })
      .expect(201);
    const accViewer = await http()
      .post('/api/auth/accept-invitation')
      .send({ token: invViewer.body.token, name: 'Наблюдатель', password: 'viewer-pass-long' })
      .expect(201);
    viewer = accViewer.body.token;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('изоляция организаций', () => {
    it('организация B не видит сотрудника организации A по id', () => {
      return http().get(`/api/employees/${employeeAId}`).set(auth(adminB)).expect(404);
    });

    it('список сотрудников организации B не содержит сотрудников A', async () => {
      const res = await http().get('/api/employees').set(auth(adminB)).expect(200);
      expect(res.body.find((e: { code: string }) => e.code === `A-${suffix}`)).toBeUndefined();
    });

    it('организация B не может удалить сотрудника организации A', () => {
      return http().delete(`/api/employees/${employeeAId}`).set(auth(adminB)).expect(404);
    });

    it('зависимость задачи не может ссылаться на задачу другой организации', async () => {
      await http()
        .post('/api/tasks')
        .set(auth(adminA))
        .send({ code: `TA-${suffix}`, title: 'Задача A' })
        .expect(201);
      const res = await http()
        .post('/api/tasks')
        .set(auth(adminB))
        .send({ code: `TB-${suffix}`, title: 'Задача B', dependsOn: [`TA-${suffix}`] })
        .expect(400);
      expect(res.body.message).toContain('Неизвестные зависимости');
    });
  });

  describe('роли', () => {
    it('ПЛАНИРОВЩИК создаёт сотрудников', () => {
      return http().post('/api/employees').set(auth(planner)).send({ code: `P-${suffix}`, name: 'Новый' }).expect(201);
    });

    it('ПЛАНИРОВЩИК не может приглашать пользователей', () => {
      return http()
        .post('/api/auth/invitations')
        .set(auth(planner))
        .send({ email: `x-${suffix}@test.local`, role: 'VIEWER' })
        .expect(403);
    });

    it('ПЛАНИРОВЩИК не видит список пользователей', () => {
      return http().get('/api/auth/users').set(auth(planner)).expect(403);
    });

    it('НАБЛЮДАТЕЛЬ читает данные', () => {
      return http().get('/api/employees').set(auth(viewer)).expect(200);
    });

    it('НАБЛЮДАТЕЛЬ не создаёт сотрудников', () => {
      return http().post('/api/employees').set(auth(viewer)).send({ code: `V-${suffix}`, name: 'Нельзя' }).expect(403);
    });

    it('НАБЛЮДАТЕЛЬ не запускает расчёт', () => {
      return http()
        .post('/api/plans')
        .set(auth(viewer))
        .send({ settings: { strategy: 'BALANCED', mode: 'POOLED', horizonStart: '2026-12-14' } })
        .expect(403);
    });

    it('НАБЛЮДАТЕЛЬ не удаляет задачи', () => {
      return http().delete(`/api/tasks/00000000-0000-0000-0000-000000000000`).set(auth(viewer)).expect(403);
    });
  });

  describe('аутентификация', () => {
    it('без токена доступ закрыт', () => {
      return http().get('/api/plans').expect(401);
    });

    it('подделанный токен отклоняется', () => {
      return http().get('/api/employees').set(auth(`${adminA}x`)).expect(401);
    });

    it('приглашение нельзя принять дважды', async () => {
      const inv = await http()
        .post('/api/auth/invitations')
        .set(auth(adminA))
        .send({ email: `d-${suffix}@test.local`, role: 'VIEWER' })
        .expect(201);
      await http()
        .post('/api/auth/accept-invitation')
        .send({ token: inv.body.token, name: 'Первый', password: 'first-pass-long' })
        .expect(201);
      await http()
        .post('/api/auth/accept-invitation')
        .send({ token: inv.body.token, name: 'Второй', password: 'second-pass-long' })
        .expect(400);
    });
  });

  describe('журнал аудита', () => {
    it('администратор видит свои события: регистрацию, создание сотрудника, приглашение', async () => {
      const res = await http().get('/api/audit').set(auth(adminA)).expect(200);
      const actions = res.body.map((e: { action: string }) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['org.signup', 'employee.create', 'invitation.create']));
    });

    it('организация B не видит событий организации A', async () => {
      const res = await http().get('/api/audit?limit=200').set(auth(adminB)).expect(200);
      const hasA = res.body.some((e: { details?: { code?: string } | null }) => e.details?.code === `A-${suffix}`);
      expect(hasA).toBe(false);
    });

    it('планировщик и наблюдатель журнал не читают', async () => {
      await http().get('/api/audit').set(auth(planner)).expect(403);
      await http().get('/api/audit').set(auth(viewer)).expect(403);
    });

    it('параметры запроса проверяются: limit больше 200 отклоняется', () => {
      return http().get('/api/audit?limit=500').set(auth(adminA)).expect(400);
    });
  });
});

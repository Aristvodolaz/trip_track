// Загрузка синтетического демо-набора из database/seed в базу.
// Запуск: npm run seed:demo (нужны SEED_ADMIN_EMAIL и SEED_ADMIN_PASSWORD в окружении).
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '../generated/prisma/client.js';
import { PrismaMssql } from '@prisma/adapter-mssql';
import { toJson } from '../common/json.js';
import { hashPassword } from '../auth/password.js';

const ORG_NAME = 'Демо-организация (синтетическая)';
const SEED_FILE = fileURLToPath(new URL('../../../../database/seed/demo-no-history.json', import.meta.url));

interface SeedFile {
  employees: Array<Record<string, any>>;
  tasks: Array<Record<string, any>>;
}

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password || password.length < 10) {
    throw new Error('Задайте SEED_ADMIN_EMAIL и SEED_ADMIN_PASSWORD (пароль не короче 10 символов)');
  }

  const prisma = new PrismaClient({ adapter: new PrismaMssql(process.env.DATABASE_URL ?? '') });
  try {
    if (await prisma.organization.findFirst({ where: { name: ORG_NAME } })) {
      console.log('Демо-организация уже загружена, пропуск.');
      return;
    }
    const data = JSON.parse(readFileSync(SEED_FILE, 'utf8')) as SeedFile;
    const day = (s: string | null | undefined) => (s ? new Date(s) : null);

    await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name: ORG_NAME, synthetic: true } });
      await tx.user.create({
        data: {
          orgId: org.id,
          email: email.toLowerCase(),
          name: 'Администратор (демо)',
          passwordHash: await hashPassword(password),
          role: 'ADMIN',
        },
      });
      for (const e of data.employees) {
        await tx.employee.create({
          data: {
            orgId: org.id,
            code: e.id,
            name: e.name,
            department: e.department ?? '',
            role: e.role ?? '',
            skills: toJson(e.skills ?? {}),
            focusFactor: e.focus_factor,
            workStartMinute: e.work_start_minute,
            workEndMinute: e.work_end_minute,
            workingWeekdays: toJson(e.working_weekdays),
            utcOffsetMinutes: e.utc_offset_minutes,
            maxWip: e.max_wip,
            absences: { create: (e.absences ?? []).map((a: any) => ({ start: new Date(a.start), end: new Date(a.end) })) },
            meetings: {
              create: (e.meetings ?? []).map((m: any) => ({
                weekdays: toJson(m.weekdays),
                startMinute: m.start_minute,
                durationMinutes: m.duration_minutes,
              })),
            },
          },
        });
      }
      for (const t of data.tasks) {
        await tx.task.create({
          data: {
            orgId: org.id,
            code: t.id,
            title: t.title,
            project: t.project ?? 'DEFAULT',
            taskType: t.task_type ?? 'GENERAL',
            status: t.status ?? 'BACKLOG',
            priority: t.priority ?? 'MEDIUM',
            businessValue: t.business_value ?? 5,
            complexity: t.complexity ?? 3,
            estimateHours: t.estimate_hours ?? null,
            remainingHours: t.remaining_hours ?? null,
            requiredSkills: toJson(t.required_skills ?? {}),
            dependsOn: toJson(t.depends_on ?? []),
            deadline: day(t.deadline),
            deadlineType: t.deadline_type ?? 'NONE',
            earliestStart: day(t.earliest_start),
          },
        });
      }
    });
    console.log(`Загружено: ${data.employees.length} сотрудников, ${data.tasks.length} задач.`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();

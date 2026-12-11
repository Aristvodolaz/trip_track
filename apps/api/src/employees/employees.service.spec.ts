import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { EmployeesService } from './employees.service.js';

// Проверки выполняются до обращения к базе, поэтому Prisma здесь не нужна.
const service = new EmployeesService(null as never, null as never);
const actor = { id: 'u', orgId: 'o', role: 'PLANNER' as const };

describe('EmployeesService validation', () => {
  it('rejects work hours that are not on the 30-minute grid', async () => {
    await expect(service.create(actor, { code: 'A', name: 'Имя', workStartMinute: 545 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects a skill level outside 1..5', async () => {
    await expect(service.create(actor, { code: 'A', name: 'Имя', skills: { SQL: 9 } })).rejects.toThrow(
      'от 1 до 5',
    );
  });

  it('rejects a work window that ends before it starts', async () => {
    await expect(
      service.create(actor, { code: 'A', name: 'Имя', workStartMinute: 600, workEndMinute: 540 }),
    ).rejects.toThrow('позже начала');
  });
});

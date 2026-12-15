import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EmployeesService } from './employees.service.js';

const own = { id: 'emp-1', orgId: 'org', userId: 'user-v', code: 'EMP-1', name: 'Иван', department: '', role: '', skills: '{}', focusFactor: 0.8, workStartMinute: 540, workEndMinute: 1080, workingWeekdays: '[0,1,2,3,4]', utcOffsetMinutes: 0, maxWip: 3, availableForTasks: true, absences: [], meetings: [] };
const other = { ...own, id: 'emp-2', userId: 'user-x', code: 'EMP-2' };

function setup() {
  const prisma = {
    employee: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => [own, other].find((e) => e.id === where.id) ?? null),
      update: vi.fn(async () => own),
    },
  };
  const audit = { record: vi.fn() };
  return { service: new EmployeesService(prisma as never, audit as never), prisma };
}

const viewer = { id: 'user-v', orgId: 'org', role: 'VIEWER' as const };

describe('EmployeesService: VIEWER self-service', () => {
  it('lets a viewer read their own card', async () => {
    const { service } = setup();
    await expect(service.get(viewer, 'emp-1')).resolves.toMatchObject({ id: 'emp-1' });
  });

  it('hides another employee card from a viewer', async () => {
    const { service } = setup();
    await expect(service.get(viewer, 'emp-2')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets a viewer change working hours on their own card', async () => {
    const { service, prisma } = setup();
    await service.update(viewer, 'emp-1', { workStartMinute: 600, utcOffsetMinutes: 180 });
    expect(prisma.employee.update).toHaveBeenCalled();
  });

  it('rejects a viewer changing fields that belong to the planner', async () => {
    const { service, prisma } = setup();
    await expect(service.update(viewer, 'emp-1', { name: 'Другое имя' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(viewer, 'emp-1', { maxWip: 9 })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.employee.update).not.toHaveBeenCalled();
  });
});

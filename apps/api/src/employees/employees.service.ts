import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { decodeEmployee, toJson } from '../common/json.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { AbsenceDto, CreateEmployeeDto, MeetingDto, UpdateEmployeeDto } from './employees.dto.js';
import { AuditService } from '../audit/audit.service.js';

const SLOT = 30;

function checkGrid(values: Array<[string, number | undefined]>) {
  for (const [field, v] of values) {
    if (v !== undefined && v % SLOT !== 0) {
      throw new BadRequestException(`${field} должно быть кратно ${SLOT} минутам`);
    }
  }
}

function checkSkills(skills?: Record<string, number>) {
  for (const [name, level] of Object.entries(skills ?? {})) {
    if (!Number.isInteger(level) || level < 1 || level > 5) {
      throw new BadRequestException(`Уровень навыка «${name}» должен быть целым от 1 до 5`);
    }
  }
}

function checkWindow(start?: number, end?: number) {
  if (start !== undefined && end !== undefined && end <= start) {
    throw new BadRequestException('Конец рабочего дня должен быть позже начала');
  }
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser) {
    const rows = await this.prisma.employee.findMany({
      where: { orgId: actor.orgId, ...(actor.role === 'VIEWER' ? { userId: actor.id } : {}) },
      include: { absences: true, meetings: true },
      orderBy: { code: 'asc' },
    });
    return rows.map(decodeEmployee);
  }

  async get(actor: AuthUser, id: string) {
    const e = await this.prisma.employee.findFirst({
      where: { id, orgId: actor.orgId },
      include: { absences: true, meetings: true },
    });
    // Наблюдатель видит и меняет только свою карточку; чужая для него не существует.
    if (!e || (actor.role === 'VIEWER' && e.userId !== actor.id)) throw new NotFoundException('Сотрудник не найден');
    return decodeEmployee(e);
  }

  async create(actor: AuthUser, dto: CreateEmployeeDto) {
    checkSkills(dto.skills);
    checkGrid([
      ['workStartMinute', dto.workStartMinute],
      ['workEndMinute', dto.workEndMinute],
      ['utcOffsetMinutes', dto.utcOffsetMinutes],
    ]);
    checkWindow(dto.workStartMinute, dto.workEndMinute);
    if (await this.prisma.employee.findUnique({ where: { orgId_code: { orgId: actor.orgId, code: dto.code } } })) {
      throw new ConflictException(`Сотрудник с кодом ${dto.code} уже есть`);
    }
    const created = await this.prisma.employee.create({
      data: {
        orgId: actor.orgId,
        code: dto.code,
        name: dto.name,
        department: dto.department ?? '',
        role: dto.role ?? '',
        skills: toJson(dto.skills ?? {}),
        focusFactor: dto.focusFactor ?? 0.8,
        workStartMinute: dto.workStartMinute ?? 540,
        workEndMinute: dto.workEndMinute ?? 1080,
        workingWeekdays: toJson(dto.workingWeekdays ?? [0, 1, 2, 3, 4]),
        utcOffsetMinutes: dto.utcOffsetMinutes ?? 0,
        maxWip: dto.maxWip ?? 3,
        availableForTasks: dto.availableForTasks ?? true,
      },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'employee.create', entity: 'employee', entityId: created.id, details: { code: dto.code } });
    return decodeEmployee(created);
  }

  async update(actor: AuthUser, id: string, dto: UpdateEmployeeDto) {
    const current = await this.get(actor, id);
    if (actor.role === 'VIEWER') {
      // Самостоятельно меняется только рабочее время и часовой пояс; остальное — у планировщика.
      const own = new Set(['workStartMinute', 'workEndMinute', 'utcOffsetMinutes', 'workingWeekdays']);
      const forbidden = Object.keys(dto).filter((k) => dto[k as keyof UpdateEmployeeDto] !== undefined && !own.has(k));
      if (forbidden.length) throw new ForbiddenException('Наблюдатель может менять только рабочее время и часовой пояс');
    }
    checkSkills(dto.skills);
    checkGrid([
      ['workStartMinute', dto.workStartMinute],
      ['workEndMinute', dto.workEndMinute],
    ]);
    // Проверяем итоговое окно: новое значение одной границы сравнивается со старым значением другой.
    checkWindow(
      dto.workStartMinute ?? current.workStartMinute,
      dto.workEndMinute ?? current.workEndMinute,
    );
    const data: Prisma.EmployeeUpdateInput = {
      name: dto.name,
      department: dto.department,
      role: dto.role,
      skills: dto.skills === undefined ? undefined : toJson(dto.skills),
      focusFactor: dto.focusFactor,
      workStartMinute: dto.workStartMinute,
      workEndMinute: dto.workEndMinute,
      workingWeekdays: dto.workingWeekdays === undefined ? undefined : toJson(dto.workingWeekdays),
      utcOffsetMinutes: dto.utcOffsetMinutes,
      maxWip: dto.maxWip,
      availableForTasks: dto.availableForTasks,
    };
    const updated = await this.prisma.employee.update({ where: { id }, data });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'employee.update', entity: 'employee', entityId: id, details: { fields: Object.keys(dto) } });
    return decodeEmployee(updated);
  }

  async remove(actor: AuthUser, id: string) {
    await this.get(actor, id);
    await this.prisma.employee.delete({ where: { id } });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'employee.delete', entity: 'employee', entityId: id });
    return { deleted: true };
  }

  async addAbsence(actor: AuthUser, id: string, dto: AbsenceDto) {
    await this.get(actor, id);
    if (dto.end < dto.start) throw new BadRequestException('Конец отсутствия раньше начала');
    const absence = await this.prisma.absence.create({
      data: { employeeId: id, start: new Date(dto.start), end: new Date(dto.end), reason: dto.reason ?? '' },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'absence.create', entity: 'employee', entityId: id, details: { start: dto.start, end: dto.end } });
    return absence;
  }

  async removeAbsence(actor: AuthUser, id: string, absenceId: string) {
    await this.get(actor, id);
    await this.prisma.absence.deleteMany({ where: { id: absenceId, employeeId: id } });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'absence.delete', entity: 'employee', entityId: id, details: { absenceId } });
    return { deleted: true };
  }

  async addMeeting(actor: AuthUser, id: string, dto: MeetingDto) {
    await this.get(actor, id);
    checkGrid([
      ['startMinute', dto.startMinute],
      ['durationMinutes', dto.durationMinutes],
    ]);
    const meeting = await this.prisma.meeting.create({
      data: {
        employeeId: id,
        weekdays: toJson(dto.weekdays),
        startMinute: dto.startMinute,
        durationMinutes: dto.durationMinutes,
      },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'meeting.create', entity: 'employee', entityId: id });
    return { ...meeting, weekdays: dto.weekdays };
  }

  async removeMeeting(actor: AuthUser, id: string, meetingId: string) {
    await this.get(actor, id);
    await this.prisma.meeting.deleteMany({ where: { id: meetingId, employeeId: id } });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'meeting.delete', entity: 'employee', entityId: id, details: { meetingId } });
    return { deleted: true };
  }
}

import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { CreateTaskDto, UpdateTaskDto } from './tasks.dto.js';
import { AuditService } from '../audit/audit.service.js';
import { decodeTask, fromJson, toJson } from '../common/json.js';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser) {
    const rows = await this.prisma.task.findMany({ where: { orgId: actor.orgId }, orderBy: { code: 'asc' } });
    return rows.map(decodeTask);
  }

  async get(actor: AuthUser, id: string) {
    const t = await this.prisma.task.findFirst({ where: { id, orgId: actor.orgId } });
    if (!t) throw new NotFoundException('Задача не найдена');
    return decodeTask(t);
  }

  // Зависимости должны ссылаться на задачи той же организации; цикл проверяет расчётное ядро.
  private async checkDependencies(orgId: string, selfCode: string | null, deps: string[] | undefined) {
    if (!deps || deps.length === 0) return;
    if (selfCode && deps.includes(selfCode)) throw new BadRequestException('Задача не может зависеть от себя');
    const found = await this.prisma.task.findMany({ where: { orgId, code: { in: deps } }, select: { code: true } });
    const known = new Set(found.map((t) => t.code));
    const missing = deps.filter((d) => !known.has(d));
    if (missing.length) throw new BadRequestException(`Неизвестные зависимости: ${missing.join(', ')}`);
  }

  async create(actor: AuthUser, dto: CreateTaskDto) {
    if (await this.prisma.task.findUnique({ where: { orgId_code: { orgId: actor.orgId, code: dto.code } } })) {
      throw new ConflictException(`Задача с кодом ${dto.code} уже есть`);
    }
    await this.checkDependencies(actor.orgId, dto.code, dto.dependsOn);
    const created = await this.prisma.task.create({
      data: {
        orgId: actor.orgId,
        code: dto.code,
        title: dto.title,
        project: dto.project ?? 'DEFAULT',
        taskType: dto.taskType ?? 'GENERAL',
        status: dto.status ?? 'BACKLOG',
        priority: dto.priority ?? 'MEDIUM',
        businessValue: dto.businessValue,
        complexity: dto.complexity,
        estimateHours: dto.estimateHours,
        remainingHours: dto.remainingHours,
        requiredSkills: toJson(dto.requiredSkills ?? {}),
        dependsOn: toJson(dto.dependsOn ?? []),
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        deadlineType: dto.deadlineType ?? 'NONE',
        earliestStart: dto.earliestStart ? new Date(dto.earliestStart) : null,
      },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'task.create', entity: 'task', entityId: created.id, details: { code: dto.code } });
    return decodeTask(created);
  }

  async update(actor: AuthUser, id: string, dto: UpdateTaskDto) {
    const task = await this.get(actor, id);
    await this.checkDependencies(actor.orgId, task.code, dto.dependsOn);
    const updated = await this.prisma.task.update({
      where: { id },
      data: {
        title: dto.title,
        project: dto.project,
        taskType: dto.taskType,
        status: dto.status,
        priority: dto.priority,
        businessValue: dto.businessValue,
        complexity: dto.complexity,
        estimateHours: dto.estimateHours,
        remainingHours: dto.remainingHours,
        requiredSkills: dto.requiredSkills === undefined ? undefined : toJson(dto.requiredSkills),
        dependsOn: dto.dependsOn === undefined ? undefined : toJson(dto.dependsOn),
        deadline: dto.deadline === undefined ? undefined : dto.deadline ? new Date(dto.deadline) : null,
        deadlineType: dto.deadlineType,
        earliestStart: dto.earliestStart === undefined ? undefined : dto.earliestStart ? new Date(dto.earliestStart) : null,
      },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'task.update', entity: 'task', entityId: id, details: { code: task.code, fields: Object.keys(dto) } });
    return decodeTask(updated);
  }

  async remove(actor: AuthUser, id: string) {
    const task = await this.get(actor, id);
    // Удаление не переписывает чужие зависимости молча: сначала нужно убрать зависимость в зависимых задачах.
    // Список зависимостей хранится текстом, поэтому проверяем в коде, а не в запросе.
    const others = await this.prisma.task.findMany({ where: { orgId: actor.orgId }, select: { code: true, dependsOn: true } });
    const dependents = others.filter((t) => fromJson<string[]>(t.dependsOn, []).includes(task.code));
    if (dependents.length) {
      throw new ConflictException(`От задачи зависят: ${dependents.map((d) => d.code).join(', ')}. Сначала уберите зависимость.`);
    }
    await this.prisma.task.delete({ where: { id } });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'task.delete', entity: 'task', entityId: id });
    return { deleted: true };
  }
}

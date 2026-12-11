import { Injectable } from '@nestjs/common';
import { fromJson, toJson } from '../common/json.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEvent {
  orgId: string;
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  // Не должен ломать основное действие: сбой записи журнала только логируется.
  async record(event: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          orgId: event.orgId,
          actorId: event.actorId ?? null,
          action: event.action,
          entity: event.entity,
          entityId: event.entityId ?? null,
          details: event.details ? toJson(event.details) : null,
        },
      });
    } catch (err) {
      console.error('audit: запись не сохранена', event.action, err);
    }
  }

  async list(orgId: string, limit: number, offset: number) {
    const rows = await this.prisma.auditLog.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
    return rows.map((r) => ({ ...r, details: fromJson<Record<string, unknown> | null>(r.details, null) }));
  }
}

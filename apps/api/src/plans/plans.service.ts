import { Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { decodeEmployee, decodeTask, fromJson, toJson } from '../common/json.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { buildPlanningInput } from './plan-input.js';
import { DEFAULT_SETTINGS, type PlanSettingsDto } from './plans.dto.js';
import { AuditService } from '../audit/audit.service.js';

const POLL_MS = 1000;
const MAX_WAIT_MS = 15 * 60_000;

@Injectable()
export class PlansService implements OnModuleInit {
  private readonly log = new Logger(PlansService.name);
  private readonly optimizerUrl = process.env.OPTIMIZER_URL ?? 'http://127.0.0.1:8001';

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser) {
    return this.prisma.plan.findMany({
      where: { orgId: actor.orgId },
      select: { id: true, status: true, createdAt: true, finishedAt: true, error: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async latestAssignments(actor: AuthUser) {
    const plan = await this.prisma.plan.findFirst({
      where: { orgId: actor.orgId, status: 'DONE' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, resultJson: true },
    });
    if (!plan) return { planId: null, createdAt: null, assignments: [] };
    const result = fromJson<{ assignments?: unknown[] }>(plan.resultJson, {});
    return { planId: plan.id, createdAt: plan.createdAt, assignments: result.assignments ?? [] };
  }

  async get(actor: AuthUser, id: string) {
    const plan = await this.prisma.plan.findFirst({ where: { id, orgId: actor.orgId } });
    if (!plan) throw new NotFoundException('План не найден');
    return { ...plan, inputJson: fromJson(plan.inputJson, {}), resultJson: fromJson(plan.resultJson, null) };
  }

  private async snapshot(actor: AuthUser) {
    const [employees, tasks, org] = await Promise.all([
      this.prisma.employee.findMany({
        where: { orgId: actor.orgId },
        include: { absences: true, meetings: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.task.findMany({ where: { orgId: actor.orgId }, orderBy: { code: 'asc' } }),
      this.prisma.organization.findUniqueOrThrow({ where: { id: actor.orgId } }),
    ]);
    return { synthetic: org.synthetic, employees: employees.map(decodeEmployee), tasks: tasks.map(decodeTask) };
  }

  // Вход расчёта с настройками по умолчанию (для интерфейса).
  async input(actor: AuthUser) {
    return buildPlanningInput(await this.snapshot(actor), DEFAULT_SETTINGS);
  }

  // Оценка мощности: синхронный вызов расчётного ядра.
  async capacity(actor: AuthUser, settings: PlanSettingsDto) {
    const input = buildPlanningInput(await this.snapshot(actor), settings);
    return this.call('/api/capacity/estimate', { method: 'POST', body: JSON.stringify(input) });
  }

  // Создаёт план и запускает расчёт в фоне; ответ отдаётся сразу, статус читается опросом.
  async start(actor: AuthUser, body?: PlanSettingsDto) {
    const settings = body ?? DEFAULT_SETTINGS;
    const snap = await this.snapshot(actor);
    if (snap.tasks.length === 0) {
      throw new ServiceUnavailableException('В бэклоге нет задач: расчёт не запущен');
    }
    const input = buildPlanningInput(snap, settings);
    const plan = await this.prisma.plan.create({
      data: { orgId: actor.orgId, createdById: actor.id, inputJson: toJson(input), status: 'QUEUED' },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'plan.start', entity: 'plan', entityId: plan.id, details: { horizonStart: settings.horizonStart, horizonDays: settings.horizonDays ?? 28, mode: settings.mode, strategy: settings.strategy } });
    void this.run(plan.id, input, actor).catch((err) => this.log.error(`plan ${plan.id}: ${String(err)}`));
    return { id: plan.id, status: plan.status };
  }

  private async run(planId: string, input: unknown, actor: AuthUser): Promise<void> {
    await this.prisma.plan.update({ where: { id: planId }, data: { status: 'RUNNING' } });
    try {
      const started = await this.call('/api/plan', { method: 'POST', body: JSON.stringify(input) });
      const jobId = (started as { job_id: string }).job_id;
      const deadline = Date.now() + MAX_WAIT_MS;
      for (;;) {
        const job = (await this.call(`/api/plan/${jobId}`)) as { state: string; error?: string; result?: unknown };
        if (job.state === 'DONE') {
          await this.prisma.plan.update({
            where: { id: planId },
            data: { status: 'DONE', resultJson: toJson(job.result), finishedAt: new Date() },
          });
          await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'plan.done', entity: 'plan', entityId: planId });
          return;
        }
        if (job.state === 'FAILED') throw new Error(job.error ?? 'расчёт завершился с ошибкой');
        if (Date.now() > deadline) throw new Error('превышено время ожидания расчёта');
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    } catch (err) {
      await this.prisma.plan.update({
        where: { id: planId },
        data: { status: 'FAILED', error: err instanceof Error ? err.message : String(err), finishedAt: new Date() },
      });
      await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'plan.failed', entity: 'plan', entityId: planId, details: { error: err instanceof Error ? err.message : String(err) } });
    }
  }

  // Расчёт, который шёл в момент перезапуска API, сам не возобновится: помечаем его как ошибку.
  async onModuleInit() {
    await this.prisma.plan.updateMany({
      where: { status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'FAILED', error: 'Прервано перезапуском API', finishedAt: new Date() },
    });
  }

  private async call(path: string, init?: RequestInit): Promise<unknown> {
    const res = await fetch(`${this.optimizerUrl}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30_000), // ядро отвечает быстро; опрос расчёта ограничен отдельно
    });
    if (!res.ok) throw new Error(`расчётное ядро вернуло ${res.status}`);
    return res.json();
  }
}

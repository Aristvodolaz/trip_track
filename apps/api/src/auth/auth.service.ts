import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashPassword, verifyPassword } from './password.js';
import type { AuthUser, Role } from './auth.guards.js';
import { AuditService } from '../audit/audit.service.js';

// Автокод сотрудника: EMP-XXXXXX, уникален в организации.
async function freeEmployeeCode(tx: { employee: { findUnique: (args: any) => Promise<unknown> } }, orgId: string): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = `EMP-${randomBytes(3).toString('hex').toUpperCase()}`;
    if (!(await tx.employee.findUnique({ where: { orgId_code: { orgId, code } } }))) return code;
  }
  throw new ConflictException('Не удалось подобрать код сотрудника, повторите позже');
}

const INVITE_TTL_DAYS = 7;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  // Регистрация организации: первый пользователь становится администратором.
  async signup(input: { orgName: string; email: string; password: string; name: string }) {
    const email = input.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException('Пользователь с таким email уже есть');
    }
    const org = await this.prisma.organization.create({ data: { name: input.orgName } });
    const user = await this.prisma.user.create({
      data: {
        orgId: org.id,
        email,
        name: input.name,
        passwordHash: await hashPassword(input.password),
        role: 'ADMIN',
      },
    });
    await this.audit.record({ orgId: org.id, actorId: user.id, action: 'org.signup', entity: 'organization', entityId: org.id });
    return { token: await this.token(user.id, org.id, 'ADMIN'), orgId: org.id };
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Слишком много неверных входов. Попробуйте позже.', HttpStatus.TOO_MANY_REQUESTS);
    }
    // Одна и та же ошибка для неизвестного email и неверного пароля.
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      if (user) {
        const fails = user.failedLogins + 1;
        await this.prisma.user.update({
          where: { id: user.id },
          data: fails >= MAX_FAILED_LOGINS
            ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }
            : { failedLogins: fails },
        });
      }
      throw new UnauthorizedException('Неверный email или пароль');
    }
    if (user.failedLogins > 0 || user.lockedUntil) {
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
    await this.audit.record({ orgId: user.orgId, actorId: user.id, action: 'auth.login', entity: 'user', entityId: user.id });
    return { token: await this.token(user.id, user.orgId, user.role as Role) };
  }

  async createInvitation(actor: AuthUser, input: { email: string; role: Role }) {
    const email = input.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException('Пользователь с таким email уже есть');
    }
    // Токен показывается один раз; в базе хранится только хеш.
    const token = randomBytes(24).toString('base64url');
    const invitation = await this.prisma.invitation.create({
      data: {
        orgId: actor.orgId,
        email,
        role: input.role,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
      },
    });
    await this.audit.record({ orgId: actor.orgId, actorId: actor.id, action: 'invitation.create', entity: 'invitation', entityId: invitation.id, details: { email, role: input.role } });
    return { id: invitation.id, email, role: input.role, expiresAt: invitation.expiresAt, token };
  }

  async acceptInvitation(input: { token: string; name: string; password: string }) {
    const invitation = await this.prisma.invitation.findUnique({ where: { tokenHash: sha256(input.token) } });
    if (!invitation) throw new NotFoundException('Приглашение не найдено');
    if (invitation.acceptedAt) throw new BadRequestException('Приглашение уже использовано');
    if (invitation.expiresAt < new Date()) throw new BadRequestException('Срок приглашения истёк');
    if (await this.prisma.user.findUnique({ where: { email: invitation.email } })) {
      throw new ConflictException('Пользователь с таким email уже есть');
    }
    const passwordHash = await hashPassword(input.password);
    const user = await this.prisma.$transaction(async (tx) => {
      await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
      const created = await tx.user.create({
        data: {
          orgId: invitation.orgId,
          email: invitation.email,
          name: input.name,
          passwordHash,
          role: invitation.role,
        },
      });
      // Наблюдатель — это сотрудник команды: карточка создаётся сразу, ФИО он уже ввёл.
      if (created.role === 'VIEWER') {
        await tx.employee.create({
          data: { orgId: created.orgId, code: await freeEmployeeCode(tx, created.orgId), name: created.name, userId: created.id },
        });
      }
      return created;
    });
    await this.audit.record({ orgId: user.orgId, actorId: user.id, action: 'invitation.accept', entity: 'user', entityId: user.id, details: { role: user.role } });
    return { token: await this.token(user.id, user.orgId, user.role as Role) };
  }

  async me(actor: AuthUser) {
    const user = await this.prisma.user.findFirst({ where: { id: actor.id, orgId: actor.orgId } });
    if (!user) throw new NotFoundException('Пользователь не найден');
    return { id: user.id, email: user.email, name: user.name, role: user.role, orgId: user.orgId };
  }

  async listUsers(actor: AuthUser) {
    return this.prisma.user.findMany({
      where: { orgId: actor.orgId },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  private token(sub: string, orgId: string, role: Role) {
    return this.jwt.signAsync({ sub, orgId, role });
  }
}

import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { CreatePlanDto } from './plans.dto.js';
import { PlansService } from './plans.service.js';

@ApiTags('plans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  list(@CurrentUser() user: AuthUser) {
    return this.plans.list(user);
  }

  @Get('input')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  input(@CurrentUser() user: AuthUser) {
    return this.plans.input(user);
  }

  @Post('capacity')
  @HttpCode(200)
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  capacity(@CurrentUser() user: AuthUser, @Body() dto: CreatePlanDto) {
    return this.plans.capacity(user, dto.settings);
  }

  // Занятость всех сотрудников: назначения последнего готового плана (видят все роли).
  @Get('assignments')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  latestAssignments(@CurrentUser() user: AuthUser) {
    return this.plans.latestAssignments(user);
  }

  @Get(':id')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.plans.get(user, id);
  }

  @Post()
  @HttpCode(202)
  @Roles('ADMIN', 'PLANNER')
  start(@CurrentUser() user: AuthUser, @Body() dto: CreatePlanDto) {
    return this.plans.start(user, dto.settings);
  }
}

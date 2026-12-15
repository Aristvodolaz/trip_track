import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { CreateTaskDto, UpdateTaskDto } from './tasks.dto.js';
import { TasksService } from './tasks.service.js';

@ApiTags('tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  list(@CurrentUser() user: AuthUser) {
    return this.tasks.list(user);
  }

  @Get(':id')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tasks.get(user, id);
  }

  @Post(':id/claim')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  claim(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tasks.claim(user, id);
  }

  @Post(':id/release')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  release(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tasks.release(user, id);
  }

  @Post()
  @Roles('ADMIN', 'PLANNER')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTaskDto) {
    return this.tasks.create(user, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'PLANNER')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasks.update(user, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN', 'PLANNER')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tasks.remove(user, id);
  }
}

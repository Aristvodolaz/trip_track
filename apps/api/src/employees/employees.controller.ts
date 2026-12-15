import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards.js';
import type { AuthUser } from '../auth/auth.guards.js';
import { AbsenceDto, CreateEmployeeDto, MeetingDto, UpdateEmployeeDto } from './employees.dto.js';
import { EmployeesService } from './employees.service.js';

@ApiTags('employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  list(@CurrentUser() user: AuthUser) {
    return this.employees.list(user);
  }

  @Get(':id')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.employees.get(user, id);
  }

  @Post()
  @Roles('ADMIN', 'PLANNER')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateEmployeeDto) {
    return this.employees.create(user, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateEmployeeDto) {
    return this.employees.update(user, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN', 'PLANNER')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.employees.remove(user, id);
  }

  @Post(':id/absences')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  addAbsence(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AbsenceDto) {
    return this.employees.addAbsence(user, id, dto);
  }

  @Delete(':id/absences/:absenceId')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  removeAbsence(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('absenceId') absenceId: string) {
    return this.employees.removeAbsence(user, id, absenceId);
  }

  @Post(':id/meetings')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  addMeeting(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: MeetingDto) {
    return this.employees.addMeeting(user, id, dto);
  }

  @Delete(':id/meetings/:meetingId')
  @Roles('ADMIN', 'PLANNER', 'VIEWER')
  removeMeeting(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('meetingId') meetingId: string) {
    return this.employees.removeMeeting(user, id, meetingId);
  }
}

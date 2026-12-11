import { IsArray, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export const TASK_STATUSES = ['BACKLOG', 'READY', 'PLANNED', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED'] as const;
export const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const DEADLINE_TYPES = ['HARD', 'SOFT', 'NONE', 'INTERNAL_SLA'] as const;

export class CreateTaskDto {
  @IsString() @Length(1, 50) code!: string;
  @IsString() @Length(2, 200) title!: string;
  @IsOptional() @IsString() @Length(0, 120) project?: string;
  @IsOptional() @IsString() @Length(0, 60) taskType?: string;
  @IsOptional() @IsIn(TASK_STATUSES) status?: (typeof TASK_STATUSES)[number];
  @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @IsOptional() @IsInt() @Min(1) @Max(10) businessValue?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5) complexity?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2000) estimateHours?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2000) remainingHours?: number;
  @IsOptional() @IsObject() requiredSkills?: Record<string, number>;
  @IsOptional() @IsArray() @IsString({ each: true }) dependsOn?: string[];
  @IsOptional() @IsDateString() deadline?: string;
  @IsOptional() @IsIn(DEADLINE_TYPES) deadlineType?: (typeof DEADLINE_TYPES)[number];
  @IsOptional() @IsDateString() earliestStart?: string;
}

export class UpdateTaskDto {
  @IsOptional() @IsString() @Length(2, 200) title?: string;
  @IsOptional() @IsString() @Length(0, 120) project?: string;
  @IsOptional() @IsString() @Length(0, 60) taskType?: string;
  @IsOptional() @IsIn(TASK_STATUSES) status?: (typeof TASK_STATUSES)[number];
  @IsOptional() @IsIn(PRIORITIES) priority?: (typeof PRIORITIES)[number];
  @IsOptional() @IsInt() @Min(1) @Max(10) businessValue?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5) complexity?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2000) estimateHours?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2000) remainingHours?: number;
  @IsOptional() @IsObject() requiredSkills?: Record<string, number>;
  @IsOptional() @IsArray() @IsString({ each: true }) dependsOn?: string[];
  @IsOptional() @IsDateString() deadline?: string;
  @IsOptional() @IsIn(DEADLINE_TYPES) deadlineType?: (typeof DEADLINE_TYPES)[number];
  @IsOptional() @IsDateString() earliestStart?: string;
}

import { IsBoolean, IsDateString, IsInt, IsIn, IsNumber, IsOptional, Max, Min, ValidateNested, IsArray } from 'class-validator';
import { Type } from 'class-transformer';

export const STRATEGIES = [
  'EARLIEST_DEADLINE_FIRST',
  'BUSINESS_VALUE_FIRST',
  'SHORTEST_PROCESSING_TIME',
  'BALANCED_WORKLOAD',
  'MINIMUM_TARDINESS',
  'MAXIMUM_THROUGHPUT',
  'BALANCED',
] as const;

export class PlanSettingsDto {
  @IsIn(STRATEGIES) strategy: (typeof STRATEGIES)[number] = 'BALANCED';
  @IsIn(['POOLED', 'SPECIALIZED']) mode: 'POOLED' | 'SPECIALIZED' = 'POOLED';
  @IsDateString() horizonStart!: string; // YYYY-MM-DD
  @IsOptional() @IsInt() @Min(1) @Max(366) horizonDays?: number;
  @IsOptional() @IsInt() @Min(-720) @Max(840) orgUtcOffsetMinutes?: number;
  @IsOptional() @IsArray() @IsDateString({}, { each: true }) holidays?: string[];
  @IsOptional() @IsNumber() @Min(1) @Max(600) timeLimitSeconds?: number;
  @IsOptional() @IsInt() @Min(1) @Max(32) workers?: number;
  @IsOptional() @IsBoolean() hardDeadlines?: boolean;
  @IsOptional() @IsInt() @Min(10) @Max(10000) simulationRuns?: number;
  @IsOptional() @IsInt() seed?: number;
}

export class CreatePlanDto {
  @ValidateNested() @Type(() => PlanSettingsDto) settings!: PlanSettingsDto;
}

// Настройки по умолчанию совпадают с демо-набором database/seed/demo-no-history.json.
export const DEFAULT_SETTINGS: PlanSettingsDto = Object.assign(new PlanSettingsDto(), {
  strategy: 'BALANCED',
  mode: 'POOLED',
  horizonStart: '2026-12-14',
  horizonDays: 42,
  orgUtcOffsetMinutes: 180,
  holidays: ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'],
  timeLimitSeconds: 30,
  workers: 8,
  hardDeadlines: true,
  simulationRuns: 1000,
  seed: 42,
});

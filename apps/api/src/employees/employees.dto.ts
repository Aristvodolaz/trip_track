import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

// Рабочие минуты кратны 30 (сетка слотов расчёта): проверяется в сервисе.

export class AbsenceDto {
  @IsDateString() start!: string; // YYYY-MM-DD
  @IsDateString() end!: string; // включительно
  @IsOptional() @IsString() @Length(0, 200) reason?: string;
}

export class MeetingDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true })
  weekdays!: number[];
  @IsInt() @Min(0) @Max(1410) startMinute!: number;
  @IsInt() @Min(30) @Max(1440) durationMinutes!: number;
}

export class CreateEmployeeDto {
  @IsString() @Length(1, 50) code!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsString() @Length(0, 120) department?: string;
  @IsOptional() @IsString() @Length(0, 120) role?: string;
  @IsOptional() @IsObject() skills?: Record<string, number>; // навык -> уровень 1..5
  @IsOptional() @IsNumber() @Min(0.1) @Max(1) focusFactor?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1410) workStartMinute?: number;
  @IsOptional() @IsInt() @Min(30) @Max(1440) workEndMinute?: number;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workingWeekdays?: number[];
  @IsOptional() @IsInt() @Min(-720) @Max(840) utcOffsetMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxWip?: number;
  @IsOptional() @IsBoolean() availableForTasks?: boolean;
}

export class UpdateEmployeeDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 120) department?: string;
  @IsOptional() @IsString() @Length(0, 120) role?: string;
  @IsOptional() @IsObject() skills?: Record<string, number>;
  @IsOptional() @IsNumber() @Min(0.1) @Max(1) focusFactor?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1410) workStartMinute?: number;
  @IsOptional() @IsInt() @Min(30) @Max(1440) workEndMinute?: number;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workingWeekdays?: number[];
  @IsOptional() @IsInt() @Min(-720) @Max(840) utcOffsetMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxWip?: number;
  @IsOptional() @IsBoolean() availableForTasks?: boolean;
}

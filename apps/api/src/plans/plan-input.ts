import type { PlanSettingsDto } from './plans.dto.js';

// Сборка входа расчёта из данных организации. Формат — контракт расчётного ядра (snake_case).

export interface OrgSnapshot {
  synthetic: boolean;
  employees: Array<{
    id: string;
    code: string;
    name: string;
    department: string;
    role: string;
    skills: unknown;
    focusFactor: number;
    workStartMinute: number;
    workEndMinute: number;
    workingWeekdays: number[];
    utcOffsetMinutes: number;
    maxWip: number;
    availableForTasks: boolean;
    absences: Array<{ start: Date; end: Date }>;
    meetings: Array<{ weekdays: number[]; startMinute: number; durationMinutes: number }>;
  }>;
  tasks: Array<{
    code: string;
    title: string;
    project: string;
    taskType: string;
    status: string;
    priority: string;
    businessValue: number;
    complexity: number;
    estimateHours: number | null;
    remainingHours: number | null;
    requiredSkills: unknown;
    dependsOn: string[];
    deadline: Date | null;
    deadlineType: string;
    earliestStart: Date | null;
    assigneeId: string | null;
  }>;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export function buildPlanningInput(org: OrgSnapshot, s: PlanSettingsDto) {
  // Закреплённая задача идёт только к своему сотруднику: в расчёте он передаётся кодом.
  const codeById = new Map(org.employees.map((e) => [e.id, e.code]));
  return {
    settings: {
      strategy: s.strategy,
      mode: s.mode,
      horizon_start: s.horizonStart,
      horizon_days: s.horizonDays ?? 28,
      org_utc_offset_minutes: s.orgUtcOffsetMinutes ?? 0,
      holidays: s.holidays ?? [],
      time_limit_seconds: s.timeLimitSeconds ?? 10,
      workers: s.workers ?? 8,
      hard_deadlines: s.hardDeadlines ?? true,
      simulation_runs: s.simulationRuns ?? 1000,
      seed: s.seed ?? 42,
    },
    employees: org.employees.map((e) => ({
      id: e.code,
      name: e.name,
      department: e.department,
      role: e.role,
      skills: e.skills,
      focus_factor: e.focusFactor,
      work_start_minute: e.workStartMinute,
      work_end_minute: e.workEndMinute,
      working_weekdays: e.workingWeekdays,
      utc_offset_minutes: e.utcOffsetMinutes,
      max_wip: e.maxWip,
      available_for_project_tasks: e.availableForTasks,
      absences: e.absences.map((a) => ({ start: day(a.start), end: day(a.end) })),
      meetings: e.meetings.map((m) => ({
        weekdays: m.weekdays,
        start_minute: m.startMinute,
        duration_minutes: m.durationMinutes,
      })),
    })),
    tasks: org.tasks.map((t) => ({
      id: t.code,
      title: t.title,
      project: t.project,
      task_type: t.taskType,
      status: t.status,
      priority: t.priority,
      business_value: t.businessValue,
      complexity: t.complexity,
      estimate_hours: t.estimateHours,
      remaining_hours: t.remainingHours,
      required_skills: t.requiredSkills,
      depends_on: t.dependsOn,
      deadline: t.deadline ? day(t.deadline) : null,
      deadline_type: t.deadlineType,
      earliest_start: t.earliestStart ? day(t.earliestStart) : null,
      pinned_employee: t.assigneeId ? codeById.get(t.assigneeId) ?? null : null,
    })),
    history: [],
    synthetic: org.synthetic,
  };
}

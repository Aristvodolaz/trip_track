import { describe, expect, it } from 'vitest';
import { buildPlanningInput } from './plan-input.js';
import type { PlanSettingsDto } from './plans.dto.js';

const settings = { strategy: 'BALANCED', mode: 'POOLED', horizonStart: '2026-12-14' } as PlanSettingsDto;

describe('buildPlanningInput', () => {
  it('maps the organisation data to the optimizer contract in snake_case and ISO dates', () => {
    const input = buildPlanningInput(
      {
        synthetic: true,
        employees: [
          {
            id: 'emp-an-01',
            code: 'AN-01',
            name: 'Аналитик',
            department: '',
            role: '',
            skills: { SQL: 4 },
            focusFactor: 0.75,
            workStartMinute: 540,
            workEndMinute: 1080,
            workingWeekdays: [0, 1, 2, 3, 4],
            utcOffsetMinutes: 180,
            maxWip: 3,
            availableForTasks: true,
            absences: [{ start: new Date('2026-12-21'), end: new Date('2026-12-25') }],
            meetings: [{ weekdays: [0], startMinute: 600, durationMinutes: 30 }],
          },
        ],
        tasks: [
          {
            code: 'TASK-001',
            assigneeId: 'emp-an-01',
            title: 'Задача',
            project: 'P',
            taskType: 'GENERAL',
            status: 'BACKLOG',
            priority: 'HIGH',
            businessValue: 5,
            complexity: 3,
            estimateHours: 8,
            remainingHours: null,
            requiredSkills: {},
            dependsOn: [],
            deadline: new Date('2027-01-15'),
            deadlineType: 'HARD',
            earliestStart: null,
          },
        ],
      },
      settings,
    );

    expect(input.synthetic).toBe(true);
    expect(input.employees[0]).toMatchObject({
      id: 'AN-01',
      focus_factor: 0.75,
      utc_offset_minutes: 180,
      absences: [{ start: '2026-12-21', end: '2026-12-25' }],
      meetings: [{ weekdays: [0], start_minute: 600, duration_minutes: 30 }],
    });
    expect(input.tasks[0]).toMatchObject({
      id: 'TASK-001',
      deadline: '2027-01-15',
      deadline_type: 'HARD',
      earliest_start: null,
      estimate_hours: 8,
      pinned_employee: 'AN-01',
    });
    expect(input.settings).toMatchObject({ horizon_start: '2026-12-14', horizon_days: 28, hard_deadlines: true });
  });
});

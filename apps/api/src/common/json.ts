import type { Absence, Employee, Meeting, Task } from '../generated/prisma/client.js';

// SQL Server не хранит JSON-тип в Prisma: поля хранятся текстом. Эти функции — единственное место, где это делается.
export const toJson = (value: unknown): string => JSON.stringify(value ?? null);

export function fromJson<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined || text === '') return fallback;
  return JSON.parse(text) as T;
}

// Декодирование строк из базы в формат, который ждут API, ядро и интерфейс.
export function decodeEmployee(
  e: Employee & { absences?: Absence[]; meetings?: Meeting[] },
) {
  return {
    ...e,
    skills: fromJson<Record<string, number>>(e.skills, {}),
    workingWeekdays: fromJson<number[]>(e.workingWeekdays, [0, 1, 2, 3, 4]),
    absences: e.absences ?? [],
    meetings: (e.meetings ?? []).map((m) => ({ ...m, weekdays: fromJson<number[]>(m.weekdays, []) })),
  };
}

export function decodeTask(t: Task) {
  return {
    ...t,
    requiredSkills: fromJson<Record<string, number>>(t.requiredSkills, {}),
    dependsOn: fromJson<string[]>(t.dependsOn, []),
  };
}

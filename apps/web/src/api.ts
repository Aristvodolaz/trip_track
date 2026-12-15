import type { CapacityResult, PlanResult, PlanningInput, SettingsInput } from "./types";

// Запросы идут в NestJS API (порт 3055 через прокси /api). Токен хранится в localStorage.
const TOKEN_KEY = "rf_token";

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null): void => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

export interface Me {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "PLANNER" | "VIEWER";
  orgId: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { message?: unknown };
      if (body.message) message = Array.isArray(body.message) ? body.message.join("; ") : String(body.message);
    } catch {
      /* оставить текст статуса */
    }
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown): Promise<T> =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) });

export async function login(email: string, password: string): Promise<void> {
  const r = await post<{ token: string }>("/auth/login", { email, password });
  setToken(r.token);
}

export async function acceptInvitation(token: string, name: string, password: string): Promise<void> {
  const r = await post<{ token: string }>("/auth/accept-invitation", { token, name, password });
  setToken(r.token);
}

export const me = (): Promise<Me> => request<Me>("/auth/me");

export const listUsers = () =>
  request<Array<{ id: string; email: string; name: string; role: string; createdAt: string }>>("/auth/users");

export const invite = (email: string, role: "ADMIN" | "PLANNER" | "VIEWER") =>
  post<{ email: string; role: string; expiresAt: string; token: string }>("/auth/invitations", { email, role });

export interface EmployeeRow {
  id: string;
  code: string;
  name: string;
  department: string;
  role: string;
  focusFactor: number;
}

export const listEmployees = () => request<EmployeeRow[]>("/employees");

export const createEmployee = (code: string, name: string) =>
  post<EmployeeRow>("/employees", { code, name });

// Вход расчёта, собранный из данных организации на сервере (настройки по умолчанию).
export const loadInput = (): Promise<PlanningInput> => request<PlanningInput>("/plans/input");

// Перевод настроек страницы «Настройки» (формат ядра) в тело запроса API (camelCase).
function toSettings(s: SettingsInput) {
  return {
    strategy: s.strategy,
    mode: s.mode,
    horizonStart: s.horizon_start,
    horizonDays: s.horizon_days,
    orgUtcOffsetMinutes: s.org_utc_offset_minutes as number | undefined,
    holidays: s.holidays as string[] | undefined,
    timeLimitSeconds: s.time_limit_seconds,
    workers: s.workers,
    hardDeadlines: s.hard_deadlines,
    simulationRuns: s.simulation_runs,
    seed: s.seed,
  };
}

interface PlanRecord {
  id: string;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  error: string | null;
  resultJson: PlanResult | null;
}

export async function runPlan(input: PlanningInput, onStage: (stage: string) => void): Promise<PlanResult> {
  const started = await post<{ id: string }>("/plans", { settings: toSettings(input.settings) });
  for (;;) {
    await new Promise((r) => setTimeout(r, 700));
    const plan = await request<PlanRecord>(`/plans/${started.id}`);
    onStage(plan.status === "QUEUED" ? "В очереди" : plan.status === "RUNNING" ? "Расчёт" : plan.status);
    if (plan.status === "DONE" && plan.resultJson) return plan.resultJson;
    if (plan.status === "FAILED") throw new Error(plan.error ?? "Ошибка расчёта");
  }
}

export function estimateCapacity(input: PlanningInput): Promise<CapacityResult> {
  return post<CapacityResult>("/plans/capacity", { settings: toSettings(input.settings) });
}

// ---- Сотрудники: полные данные, редактирование, отсутствия и встречи ----

export interface AbsenceRow {
  id: string;
  start: string;
  end: string;
  reason: string;
}

export interface MeetingRow {
  id: string;
  weekdays: number[];
  startMinute: number;
  durationMinutes: number;
}

export interface EmployeeFull {
  id: string;
  code: string;
  name: string;
  department: string;
  role: string;
  skills: Record<string, number>;
  focusFactor: number;
  workStartMinute: number;
  workEndMinute: number;
  workingWeekdays: number[];
  utcOffsetMinutes: number;
  maxWip: number;
  availableForTasks: boolean;
  absences: AbsenceRow[];
  meetings: MeetingRow[];
}

export type EmployeePatch = Partial<Omit<EmployeeFull, "id" | "code" | "absences" | "meetings">>;

export const updateEmployee = (id: string, patch: EmployeePatch) =>
  request<EmployeeFull>(`/employees/${id}`, { method: "PATCH", body: JSON.stringify(patch) });

export const deleteEmployee = (id: string) => request<{ deleted: true }>(`/employees/${id}`, { method: "DELETE" });

export const addAbsence = (id: string, start: string, end: string, reason: string) =>
  post<AbsenceRow>(`/employees/${id}/absences`, { start, end, reason });

export const deleteAbsence = (id: string, absenceId: string) =>
  request<{ deleted: true }>(`/employees/${id}/absences/${absenceId}`, { method: "DELETE" });

export const addMeeting = (id: string, weekdays: number[], startMinute: number, durationMinutes: number) =>
  post<MeetingRow>(`/employees/${id}/meetings`, { weekdays, startMinute, durationMinutes });

export const deleteMeeting = (id: string, meetingId: string) =>
  request<{ deleted: true }>(`/employees/${id}/meetings/${meetingId}`, { method: "DELETE" });

export const listEmployeesFull = () => request<EmployeeFull[]>("/employees");

// ---- Задачи: управление (создание, редактирование, статус, зависимости) ----

export const TASK_STATUS_OPTIONS = ["BACKLOG", "READY", "PLANNED", "IN_PROGRESS", "BLOCKED", "REVIEW", "DONE", "CANCELLED"] as const;
export const PRIORITY_OPTIONS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export const DEADLINE_TYPE_OPTIONS = ["HARD", "SOFT", "NONE", "INTERNAL_SLA"] as const;

export interface TaskRow {
  id: string;
  code: string;
  title: string;
  project: string;
  taskType: string;
  status: (typeof TASK_STATUS_OPTIONS)[number];
  priority: (typeof PRIORITY_OPTIONS)[number];
  estimateHours: number | null;
  remainingHours: number | null;
  dependsOn: string[];
  deadline: string | null;
  deadlineType: (typeof DEADLINE_TYPE_OPTIONS)[number];
  assigneeId: string | null;
}

export interface TaskInputBody {
  code?: string;
  title?: string;
  project?: string;
  status?: string;
  priority?: string;
  estimateHours?: number | null;
  remainingHours?: number | null;
  dependsOn?: string[];
  deadline?: string | null;
  deadlineType?: string;
}

export const listTasks = () => request<TaskRow[]>("/tasks");
export const claimTask = (id: string) => request<TaskRow>(`/tasks/${id}/claim`, { method: "POST" });
export const releaseTask = (id: string) => request<TaskRow>(`/tasks/${id}/release`, { method: "POST" });

export interface AssignmentRow {
  task_id: string;
  title: string;
  employee_id: string;
  start: string;
  finish: string;
  hours: number;
}
export const listAssignments = () =>
  request<{ planId: string | null; createdAt: string | null; assignments: AssignmentRow[] }>("/plans/assignments");
export const createTask = (body: TaskInputBody & { code: string; title: string }) => post<TaskRow>("/tasks", body);
export const updateTask = (id: string, body: TaskInputBody) =>
  request<TaskRow>(`/tasks/${id}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteTask = (id: string) => request<{ deleted: true }>(`/tasks/${id}`, { method: "DELETE" });

// ---- История расчётов и журнал аудита ----

export interface PlanSummary {
  id: string;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  createdAt: string;
  finishedAt: string | null;
  error: string | null;
}

export const listPlans = () => request<PlanSummary[]>("/plans");

export const getPlanResult = async (id: string): Promise<PlanResult> => {
  const plan = await request<PlanRecord>(`/plans/${id}`);
  if (plan.status !== "DONE" || !plan.resultJson) throw new Error("Результат этого расчёта недоступен");
  return plan.resultJson;
};

export interface AuditRow {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export const listAudit = (limit = 100) => request<AuditRow[]>(`/audit?limit=${limit}`);

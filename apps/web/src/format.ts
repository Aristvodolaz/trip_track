export const STATUS_LABEL: Record<string, string> = {
  OPTIMAL: "Оптимально (доказано солвером)",
  FEASIBLE: "Допустимо, оптимальность не доказана",
  INFEASIBLE: "Нет допустимого решения",
  UNKNOWN: "Решение не найдено",
  EMPTY: "Бэклог пуст",
  NO_RESOURCES: "Нет сотрудников",
  INVALID_INPUT: "Некорректные данные",
};

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`;
}

export const PRIORITY_LABEL: Record<string, string> = {
  CRITICAL: "Критичный",
  HIGH: "Высокий",
  MEDIUM: "Средний",
  LOW: "Низкий",
};

export const DEADLINE_LABEL: Record<string, string> = {
  HARD: "Жёсткий",
  SOFT: "Желательный",
  INTERNAL_SLA: "Внутренний SLA",
  NONE: "Без даты",
};

export function toCsv(rows: Record<string, string | number | null | undefined>[]): string {
  if (rows.length === 0) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(";"), ...rows.map((r) => cols.map((c) => esc(r[c])).join(";"))].join("\n");
}

export const TASK_STATUS_LABEL: Record<string, string> = {
  BACKLOG: "Бэклог", READY: "Готова", PLANNED: "Запланирована", IN_PROGRESS: "В работе",
  BLOCKED: "Заблокирована", REVIEW: "На проверке", DONE: "Готово", CANCELLED: "Отменена",
};

export const RISK_LABEL: Record<string, string> = { HIGH: "Высокий", MEDIUM: "Средний", LOW: "Низкий", NONE: "—" };

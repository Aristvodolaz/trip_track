import { useEffect, useState } from "react";
import { getPlanResult, listAudit, listPlans, type AuditRow, type PlanSummary } from "../api";
import type { PlanResult } from "../types";

const STATUS_TEXT: Record<string, string> = { QUEUED: "В очереди", RUNNING: "Считается", DONE: "Готово", FAILED: "Ошибка" };
const ACTION_TEXT: Record<string, string> = {
  "org.signup": "Регистрация организации",
  "auth.login": "Вход",
  "invitation.create": "Создано приглашение",
  "invitation.accept": "Приглашение принято",
  "employee.create": "Добавлен сотрудник",
  "employee.update": "Изменён сотрудник",
  "employee.delete": "Удалён сотрудник",
  "absence.create": "Добавлено отсутствие",
  "absence.delete": "Удалено отсутствие",
  "meeting.create": "Добавлена встреча",
  "meeting.delete": "Удалена встреча",
  "task.create": "Создана задача",
  "task.update": "Изменена задача",
  "task.delete": "Удалена задача",
  "plan.start": "Запущен расчёт",
  "plan.done": "Расчёт завершён",
  "plan.failed": "Расчёт завершился ошибкой",
};

const fmt = (iso: string) => new Date(iso).toLocaleString("ru-RU");

export function History({
  isAdmin,
  onOpen,
}: {
  isAdmin: boolean;
  onOpen: (result: PlanResult) => void;
}) {
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    listPlans().then(setPlans).catch((e: Error) => setError(e.message));
    if (isAdmin) listAudit(100).then(setAudit).catch((e: Error) => setError(e.message));
  }, [isAdmin]);

  const open = async (id: string) => {
    setError(null);
    setOpening(id);
    try {
      onOpen(await getPlanResult(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="stack">
      {error && <div className="banner error" role="alert">{error}</div>}

      <div className="card">
        <h3>Расчёты ({plans.length})</h3>
        {plans.length === 0 && <p className="muted">Расчётов пока не было.</p>}
        {plans.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Запущен</th><th scope="col">Статус</th><th scope="col">Завершён</th><th scope="col"></th></tr></thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>{fmt(p.createdAt)}</td>
                    <td>{STATUS_TEXT[p.status] ?? p.status}{p.error ? ` · ${p.error}` : ""}</td>
                    <td>{p.finishedAt ? fmt(p.finishedAt) : "—"}</td>
                    <td>
                      {p.status === "DONE" && (
                        <button className="ghost small" onClick={() => void open(p.id)} disabled={opening === p.id}>
                          {opening === p.id ? "Открываю…" : "Открыть план"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="card">
          <h3>Журнал действий (последние 100)</h3>
          {audit.length === 0 && <p className="muted">Событий пока нет.</p>}
          {audit.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">Время</th><th scope="col">Действие</th><th scope="col">Объект</th><th scope="col">Детали</th></tr></thead>
                <tbody>
                  {audit.map((e) => (
                    <tr key={e.id}>
                      <td>{fmt(e.createdAt)}</td>
                      <td>{ACTION_TEXT[e.action] ?? e.action}</td>
                      <td>{e.entity}</td>
                      <td className="small">{e.details ? Object.entries(e.details).map(([k, v]) => `${k}: ${String(v)}`).join("; ") : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

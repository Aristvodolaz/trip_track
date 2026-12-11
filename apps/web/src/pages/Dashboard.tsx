import type { PlanResult, PlanningInput } from "../types";
import { Kpi } from "../components/Kpi";
import { Empty } from "../components/Empty";
import { fmtDate, fmtDateTime, pct, PRIORITY_LABEL } from "../format";

export function Dashboard({ input, result, onRun, running }: { input: PlanningInput; result: PlanResult | null; onRun: () => void; running: boolean }) {
  const tasks = input.tasks;
  const inProgress = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const backlog = tasks.filter((t) => t.status === "BACKLOG" || t.status === "READY").length;
  const critical = tasks.filter((t) => t.priority === "CRITICAL").length;
  const capacity = result ? Object.values(result.capacity).reduce((s, c) => s + c.capacity_hours, 0) : null;
  const demand = tasks.reduce((s, t) => s + (t.remaining_hours ?? t.estimate_hours ?? 0), 0);
  const load = capacity ? demand / capacity : null;
  const risky = result?.forecast ? Object.values(result.forecast.tasks).filter((t) => t.risk === "HIGH").length : null;
  const freeing = result
    ? [...result.assignments].sort((a, b) => a.finish.localeCompare(b.finish)).slice(0, 5)
    : [];

  return (
    <div className="stack">
      <div className="kpi-grid">
        <Kpi label="Сотрудники" value={input.employees.length} />
        <Kpi label="Задачи" value={tasks.length} />
        <Kpi label="В работе" value={inProgress} />
        <Kpi label="В бэклоге" value={backlog} />
        <Kpi label="Критичные" value={critical} tone={critical > 0 ? "warn" : undefined} />
        <Kpi label="Риск просрочки" value={risky ?? "—"} hint={risky === null ? "после расчёта" : "вероятность < 70%"} tone={risky ? "bad" : undefined} />
        <Kpi label="Доступная мощность, ч" value={capacity === null ? "—" : Math.round(capacity)} hint={capacity === null ? "после расчёта" : "с учётом календарей"} />
        <Kpi label="Загрузка (спрос / мощность)" value={load === null ? "—" : pct(load)} tone={load !== null && load > 1 ? "bad" : undefined} />
      </div>

      {!result ? (
        <Empty
          title="План ещё не построен"
          text="Нажмите «Распределить задачи»: система вычислит назначения, сроки и вероятности по выбранному набору данных."
          action={<button className="primary" onClick={onRun} disabled={running}>Распределить задачи</button>}
        />
      ) : (
        <div className="grid-2">
          <div className="card">
            <h3>Прогноз завершения бэклога</h3>
            <table className="compact">
              <tbody>
                <tr><td>P50</td><td>{fmtDateTime(result.forecast?.backlog.p50_finish)}</td></tr>
                <tr><td>P80</td><td>{fmtDateTime(result.forecast?.backlog.p80_finish)}</td></tr>
                <tr><td>P90</td><td>{fmtDateTime(result.forecast?.backlog.p90_finish)}</td></tr>
              </tbody>
            </table>
            <p className="muted small">{result.forecast?.disclaimer}</p>
          </div>
          <div className="card">
            <h3>Ближайшие завершения</h3>
            {freeing.length === 0 ? (
              <p className="muted">Назначений нет.</p>
            ) : (
              <ul className="list">
                {freeing.map((a) => (
                  <li key={a.task_id}>
                    <b>{a.task_id}</b> · {a.employee_id} · до {fmtDate(a.finish)} · {PRIORITY_LABEL[input.tasks.find((t) => t.id === a.task_id)?.priority ?? ""] ?? ""}
                  </li>
                ))}
              </ul>
            )}
            {result.unscheduled.length > 0 && (
              <p className="warn-text">Не назначено задач: {result.unscheduled.length}. См. «План ресурсов» → конфликты.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

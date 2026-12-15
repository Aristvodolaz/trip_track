import { useState } from "react";
import { estimateCapacity } from "../api";
import type { CapacityResult, PlanningInput } from "../types";
import { Kpi } from "../components/Kpi";
import { fmtDateTime } from "../format";

export function Capacity({ input }: { input: PlanningInput }) {
  const [res, setRes] = useState<CapacityResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      setRes(await estimateCapacity(input));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <button className="primary" onClick={run} disabled={busy}>{busy ? "Расчёт…" : "Оценить необходимую мощность"}</button>
        <span className="muted small">Сравнивает спрос с календарной мощностью и подбирает число дополнительных сотрудников.</span>
      </div>
      {err && <div className="banner error" role="alert">Ошибка: {err}</div>}
      {!res && !err && <p className="muted">Расчёт не выполнялся.</p>}
      {res && res.status !== "OK" && <div className="banner">{res.message}</div>}
      {res && res.status === "OK" && (
        <>
          <div className="kpi-grid">
            <Kpi label="Сотрудников" value={res.team_size ?? 0} />
            <Kpi label="Мощность команды, ч" value={Math.round(res.team_capacity_hours ?? 0)} />
            <Kpi label="Спрос, ч" value={Math.round(res.demand_hours ?? 0)} />
            <Kpi label="Дефицит, ч" value={Math.round(res.deficit_hours ?? 0)} tone={(res.deficit_hours ?? 0) > 0 ? "bad" : "ok"} />
            <Kpi label="Доп. FTE (оценка по мощности)" value={res.fte_extra_capacity_based ?? "—"} hint="нижняя оценка" />
            <Kpi label="Доп. сотрудников (расписание)" value={res.extra_employees_scheduling_based ?? "не найдено"} hint="верхняя оценка (эвристика)" />
            <Kpi label="Критический путь, ч" value={Math.round(res.critical_path_hours ?? 0)} hint="последовательные зависимости" />
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Доп. сотрудников</th><th scope="col">Все задачи назначены</th><th scope="col">Жёстких дедлайнов нарушено</th><th scope="col">Завершение бэклога</th></tr></thead>
              <tbody>
                {(res.scenarios ?? []).map((s) => (
                  <tr key={s.extra_employees}>
                    <td>{s.extra_employees}</td>
                    <td>{s.all_tasks_scheduled ? "да" : "нет"}</td>
                    <td title={s.missed_task_ids?.join(", ")}>{s.hard_deadlines_missed}</td>
                    <td>{s.finish ? fmtDateTime(s.finish) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {res.method?.capacity_based} · {res.method?.scheduling_based}
          </p>
        </>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import type { PlanResult, PlanningInput, Assignment } from "../types";
import { Empty } from "../components/Empty";
import { fmtDate, fmtDateTime, STATUS_LABEL } from "../format";

const DAY_MS = 86_400_000;

export function PlanView({ input, result, onRun, running }: { input: PlanningInput; result: PlanResult | null; onRun: () => void; running: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(22);

  const geometry = useMemo(() => {
    if (!result) return null;
    const start = new Date(`${result.horizon.start}T00:00:00`).getTime();
    return { start, days: result.horizon.days, total: result.horizon.days * DAY_MS };
  }, [result]);

  if (!result || !geometry) {
    return (
      <Empty
        title="Плана ещё нет"
        text="Нажмите «Распределить задачи», чтобы система вычислила назначения, календарные интервалы и объяснения."
        action={<button className="primary" onClick={onRun} disabled={running}>{running ? "Расчёт…" : "Распределить задачи"}</button>}
      />
    );
  }

  const byEmp = new Map<string, Assignment[]>();
  for (const a of result.assignments) {
    const list = byEmp.get(a.employee_id) ?? [];
    list.push(a);
    byEmp.set(a.employee_id, list);
  }
  const employees = input.employees.map((e) => e.id);
  const chosen = result.assignments.find((a) => a.task_id === selected) ?? null;
  const width = geometry.days * zoom;
  const pos = (iso: string) => ((new Date(iso).getTime() - geometry.start) / geometry.total) * 100;
  const dayLabels = Array.from({ length: geometry.days }, (_, i) => new Date(geometry.start + i * DAY_MS));

  return (
    <div className="stack">
      <div className="banner" role="status">
        <b>{STATUS_LABEL[result.status] ?? result.status}.</b> {result.message}
        {result.synthetic && <span className="tag">синтетические данные</span>}
        {result.relaxed && <span className="tag warn">дедлайны смягчены</span>}
      </div>

      <div className="toolbar">
        <label className="small">Масштаб
          <input type="range" min={10} max={40} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <span className="muted small">Ячейки: календарные дни. Полоса — интервал выполнения задачи (включая нерабочие дни внутри интервала).</span>
      </div>

      <div className="gantt-wrap" role="region" aria-label="Диаграмма ресурсов">
        <div className="gantt" style={{ width: width + 170 }}>
          <div className="gantt-head">
            <div className="gantt-label">Сотрудник</div>
            <div className="gantt-days" style={{ width }}>
              {dayLabels.map((d, i) => (
                <div key={i} className={`gantt-day ${d.getDay() === 0 || d.getDay() === 6 ? "weekend" : ""}`} style={{ width: zoom }}>
                  {d.getDate()}
                </div>
              ))}
            </div>
          </div>
          {employees.map((eid) => (
            <div key={eid} className="gantt-row">
              <div className="gantt-label">{eid}</div>
              <div className="gantt-track" style={{ width }}>
                {(byEmp.get(eid) ?? []).map((a) => {
                  const left = pos(a.start);
                  const w = Math.max(0.4, pos(a.finish) - left);
                  return (
                    <button
                      key={a.task_id}
                      className={`bar ${a.fixed ? "fixed" : ""} ${selected === a.task_id ? "sel" : ""}`}
                      style={{ left: `${left}%`, width: `${w}%` }}
                      title={`${a.task_id}: ${fmtDateTime(a.start)} → ${fmtDateTime(a.finish)}`}
                      onClick={() => setSelected(a.task_id)}
                    >
                      {a.task_id}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Объяснение назначения</h3>
          {!chosen ? (
            <p className="muted">Выберите задачу на диаграмме.</p>
          ) : (
            <>
              <p><b>{chosen.task_id}</b> · {chosen.title} → <b>{chosen.employee_id}</b></p>
              <p className="small">{fmtDateTime(chosen.start)} — {fmtDateTime(chosen.finish)} · {chosen.hours} ч · {chosen.slots} слотов по 30 мин</p>
              <ul className="list">
                {chosen.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
              {chosen.alternatives.length > 0 && (
                <>
                  <h4>Альтернативы (проверены по ограничениям)</h4>
                  <table className="compact">
                    <thead><tr><th scope="col">Исполнитель</th><th scope="col">Завершение</th><th scope="col">Дедлайн</th></tr></thead>
                    <tbody>
                      {chosen.alternatives.map((alt) => (
                        <tr key={alt.employee_id}>
                          <td>{alt.employee_id}</td>
                          <td>{alt.feasible ? fmtDateTime(alt.finish) : alt.reason}</td>
                          <td>{alt.feasible ? (alt.meets_deadline ? "в срок" : "срыв") : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
              {result.forecast?.tasks[chosen.task_id] && (
                <p className="small">
                  Прогноз: P50 {fmtDate(result.forecast.tasks[chosen.task_id].p50_finish)}, P80 {fmtDate(result.forecast.tasks[chosen.task_id].p80_finish)},
                  P90 {fmtDate(result.forecast.tasks[chosen.task_id].p90_finish)}
                  {result.forecast.tasks[chosen.task_id].deadline_probability !== null &&
                    ` · вероятность к сроку ${Math.round((result.forecast.tasks[chosen.task_id].deadline_probability ?? 0) * 100)}%`}
                  <br />Источник: {result.forecast.tasks[chosen.task_id].source}
                </p>
              )}
            </>
          )}
        </div>

        <div className="card">
          <h3>Проверка и решатель</h3>
          <p>
            Независимый валидатор: {result.validation?.valid ? <span className="ok-text">нарушений нет</span> : <span className="bad-text">есть нарушения</span>}
            {result.validation && ` (проверено назначений: ${result.validation.checked})`}
          </p>
          {result.solver && (
            <table className="compact">
              <tbody>
                <tr><td>Статус CP-SAT</td><td>{result.solver.status}</td></tr>
                <tr><td>Время</td><td>{result.solver.wall_time_s} с (лимит {result.solver.time_limit_s} с)</td></tr>
                <tr><td>Переменные / ограничения</td><td>{result.solver.num_variables} / {result.solver.num_constraints}</td></tr>
                <tr><td>Целевая функция</td><td>{result.solver.objective ?? "—"}</td></tr>
                <tr><td>Нижняя граница</td><td>{result.solver.best_bound ?? "—"}</td></tr>
                {result.comparison && (
                  <tr><td>Эвристика vs CP-SAT</td><td>{result.comparison.heuristic.objective} vs {result.comparison.cpsat?.objective ?? "—"}</td></tr>
                )}
              </tbody>
            </table>
          )}
          {result.solver?.candidate_restriction && (
            <p className="small warn-text">Модель ограничена набором кандидатов: оптимальность доказана только внутри него.</p>
          )}
          <h4>Конфликты и смягчения</h4>
          {result.conflicts.length === 0 ? (
            <p className="muted">Конфликтов нет.</p>
          ) : (
            <ul className="list">
              {result.conflicts.map((c, i) => (
                <li key={i}><b>{c.code}</b>{c.task_id ? ` · ${c.task_id}` : ""}{c.task_ids ? ` · ${c.task_ids.join(", ")}` : ""}: {c.message}</li>
              ))}
            </ul>
          )}
          {result.unscheduled.length > 0 && <p className="warn-text">Не назначены: {result.unscheduled.join(", ")}</p>}
          {result.warnings.length > 0 && (
            <>
              <h4>Предупреждения</h4>
              <ul className="list small">
                {result.warnings.slice(0, 12).map((w, i) => <li key={i}>{w.code}{w.task_id ? ` · ${w.task_id}` : ""}: {w.message}</li>)}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

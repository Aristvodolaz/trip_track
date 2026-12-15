import type { PlanResult } from "../types";
import { Empty } from "../components/Empty";
import { RISK_LABEL, fmtDateTime } from "../format";
import { ProbBar } from "../components/ProbBar";
import { Kpi } from "../components/Kpi";

export function Forecast({ result }: { result: PlanResult | null }) {
  if (!result || !result.forecast) {
    return <Empty title="Прогноза ещё нет" text="Прогноз считается вместе с планом (Monte Carlo по выбранному плану)." />;
  }
  const f = result.forecast;
  const rows = Object.entries(f.tasks).sort((a, b) => (a[1].deadline_probability ?? 2) - (b[1].deadline_probability ?? 2));
  const high = rows.filter(([, t]) => t.risk === "HIGH").length;
  return (
    <div className="stack">
      <div className={`banner ${f.confidence === "LOW" ? "warn" : ""}`}>
        <b>Уверенность: {f.confidence === "LOW" ? "низкая" : "средняя"}.</b> {f.disclaimer} Симуляций: {f.runs}, seed {f.seed}.
        Калибровка: {f.calibration.sufficient ? `по ${f.calibration.n} историческим задачам` : `истории недостаточно (${f.calibration.n} из ${f.calibration.min_required}), использованы оценочные коэффициенты`}.
      </div>
      <div className="kpi-grid">
        <Kpi label="Бэклог: P50" value={fmtDateTime(f.backlog.p50_finish)} />
        <Kpi label="Бэклог: P80" value={fmtDateTime(f.backlog.p80_finish)} />
        <Kpi label="Бэклог: P90" value={fmtDateTime(f.backlog.p90_finish)} />
        <Kpi label="Задач с высоким риском" value={high} tone={high ? "bad" : undefined} hint="вероятность к сроку < 70%" />
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Задача</th><th scope="col">Исполнитель</th><th scope="col">Источник оценки</th><th scope="col">P50 завершения</th><th scope="col">P80</th><th scope="col">P90</th>
              <th scope="col">Дедлайн</th><th scope="col">Вероятность к сроку</th><th scope="col">Риск</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, t]) => (
              <tr key={id}>
                <td>{id}</td>
                <td>{t.employee_id}</td>
                <td className="small">{t.source}</td>
                <td>{fmtDateTime(t.p50_finish)}</td>
                <td>{fmtDateTime(t.p80_finish)}</td>
                <td>{fmtDateTime(t.p90_finish)}</td>
                <td>{t.deadline ? fmtDateTime(t.deadline) : "—"}</td>
                <td><ProbBar value={t.deadline_probability} label={`Вероятность к сроку, задача ${id}`} /></td>
                <td><span className={`risk risk-${t.risk.toLowerCase()}`}>{RISK_LABEL[t.risk] ?? t.risk}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

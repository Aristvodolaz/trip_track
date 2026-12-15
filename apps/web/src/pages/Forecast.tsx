import { useMemo, useState } from "react";
import type { PlanResult } from "../types";
import { Empty } from "../components/Empty";
import { RISK_LABEL, fmtDateTime } from "../format";
import { ProbBar } from "../components/ProbBar";
import { Kpi } from "../components/Kpi";
import { SortTh, useSortable } from "../components/SortTable";

type Forecast = NonNullable<PlanResult["forecast"]>;
type Row = [string, Forecast["tasks"][string]];
type SortKey = "task" | "employee" | "p50" | "deadline" | "prob" | "risk";

const RISK_RANK: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1, NONE: 0 };

const rowValue = (r: Row, k: SortKey): string | number | null => {
  const t = r[1];
  switch (k) {
    case "task": return r[0];
    case "employee": return t.employee_id;
    case "p50": return t.p50_finish;
    case "deadline": return t.deadline;
    case "prob": return t.deadline_probability;
    case "risk": return RISK_RANK[t.risk] ?? 0;
  }
};

export function Forecast({ result }: { result: PlanResult | null }) {
  if (!result || !result.forecast) {
    return <Empty title="Прогноза ещё нет" text="Прогноз считается вместе с планом (Monte Carlo по выбранному плану)." />;
  }
  return <ForecastView forecast={result.forecast} />;
}

function ForecastView({ forecast: f }: { forecast: Forecast }) {
  const [query, setQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState("");

  const all = useMemo<Row[]>(() => Object.entries(f.tasks), [f]);
  const high = all.filter(([, t]) => t.risk === "HIGH").length;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      ([id, t]) => (!riskFilter || t.risk === riskFilter) && (!q || id.toLowerCase().includes(q) || t.employee_id.toLowerCase().includes(q)),
    );
  }, [all, query, riskFilter]);
  // По умолчанию — самые рискованные сверху: низкая вероятность к сроку первой.
  const { sorted, sort, toggle } = useSortable<Row, SortKey>(filtered, { key: "prob", asc: true }, rowValue);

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
      <div className="toolbar">
        <input aria-label="Поиск по задаче и исполнителю" placeholder="Поиск по задаче и исполнителю" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Фильтр по риску" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
          <option value="">Все риски</option>
          {["HIGH", "MEDIUM", "LOW", "NONE"].map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
        </select>
        <span className="muted small">{filtered.length} из {all.length}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <SortTh k="task" sort={sort} onSort={toggle}>Задача</SortTh>
              <SortTh k="employee" sort={sort} onSort={toggle}>Исполнитель</SortTh>
              <th scope="col">Источник оценки</th>
              <SortTh k="p50" sort={sort} onSort={toggle}>P50 завершения</SortTh>
              <th scope="col">P80</th>
              <th scope="col">P90</th>
              <SortTh k="deadline" sort={sort} onSort={toggle}>Дедлайн</SortTh>
              <SortTh k="prob" sort={sort} onSort={toggle}>Вероятность к сроку</SortTh>
              <SortTh k="risk" sort={sort} onSort={toggle}>Риск</SortTh>
            </tr>
          </thead>
          <tbody>
            {sorted.map(([id, t]) => (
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

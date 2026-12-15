import type { PlanningInput } from "../types";
import { HelpTip } from "../components/HelpTip";

const STRATEGIES: [string, string][] = [
  ["BALANCED", "Сбалансированная"],
  ["EARLIEST_DEADLINE_FIRST", "Earliest Deadline First"],
  ["BUSINESS_VALUE_FIRST", "Business Value First"],
  ["SHORTEST_PROCESSING_TIME", "Shortest Processing Time"],
  ["BALANCED_WORKLOAD", "Balanced Workload"],
  ["MINIMUM_TARDINESS", "Minimum Tardiness"],
  ["MAXIMUM_THROUGHPUT", "Maximum Throughput"],
];

export function Settings({ input, onChange }: { input: PlanningInput; onChange: (next: PlanningInput) => void }) {
  const s = input.settings;
  const set = (patch: Partial<PlanningInput["settings"]>) => onChange({ ...input, settings: { ...s, ...patch } });
  return (
    <div className="stack">
      <div className="card form">
        <h3>Стратегия оптимизации <HelpTip label="Стратегия оптимизации" text="Стратегия задаёт, что расчёт считает важнее. Если не уверены, оставьте значение по умолчанию." /></h3>
        <label>Стратегия
          <select value={s.strategy} onChange={(e) => set({ strategy: e.target.value })}>
            {STRATEGIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Режим назначения
          <select value={s.mode} onChange={(e) => set({ mode: e.target.value as "POOLED" | "SPECIALIZED" })}>
            <option value="POOLED">Взаимозаменяемые сотрудники (по умолчанию)</option>
            <option value="SPECIALIZED">С учётом компетенций</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={s.hard_deadlines} onChange={(e) => set({ hard_deadlines: e.target.checked })} />
          Жёсткие дедлайны — ограничения модели (иначе — штраф)
        </label>
      </div>
      <div className="card form">
        <h3>Горизонт и расчёт <HelpTip label="Горизонт и расчёт" text="Горизонт — на сколько календарных дней вперёд строится план. Лимит времени — сколько секунд решатель ищет лучший вариант." /></h3>
        <label>Начало горизонта
          <input type="date" value={s.horizon_start} onChange={(e) => set({ horizon_start: e.target.value })} />
        </label>
        <label>Горизонт, календарных дней
          <input type="number" min={7} max={120} value={s.horizon_days} onChange={(e) => set({ horizon_days: Number(e.target.value) })} />
        </label>
        <label>Лимит времени CP-SAT, с
          <input type="number" min={1} max={120} value={s.time_limit_seconds} onChange={(e) => set({ time_limit_seconds: Number(e.target.value) })} />
        </label>
        <label>Симуляций Monte Carlo
          <input type="number" min={100} max={10000} step={100} value={s.simulation_runs} onChange={(e) => set({ simulation_runs: Number(e.target.value) })} />
        </label>
        <label>Seed (воспроизводимость прогноза)
          <input type="number" value={s.seed} onChange={(e) => set({ seed: Number(e.target.value) })} />
        </label>
      </div>
      <p className="muted small">
        Изменения применяются при следующем расчёте. Веса целевой функции задаются стратегией (см. docs/OPTIMIZATION_MODEL.md).
        Фокус-фактор и календарь задаются для каждого сотрудника в данных.
      </p>
    </div>
  );
}

import { useMemo, useRef, useState } from "react";
import type { PlanResult, PlanningInput } from "../types";
import { DEADLINE_LABEL, PRIORITY_LABEL, RISK_LABEL, TASK_STATUS_LABEL, fmtDate, fmtDateTime, pct, toCsv } from "../format";
import { Empty } from "../components/Empty";

type SortKey = "id" | "priority" | "remaining" | "deadline" | "p50" | "prob" | "status";
const ROW_H = 37; // keep in sync with table.virt td height in styles.css
const OVERSCAN = 8;
const PRIORITY_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export function Backlog({ input, result }: { input: PlanningInput; result: PlanResult | null }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "priority", asc: true });
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, h: 600 });
  const [active, setActive] = useState(0);

  const rows = useMemo(() => {
    const assign = new Map(result?.assignments.map((a) => [a.task_id, a]) ?? []);
    const fc = result?.forecast?.tasks ?? {};
    return input.tasks.map((t) => {
      const a = assign.get(t.id);
      const f = fc[t.id];
      return {
        id: t.id,
        title: t.title ?? "",
        project: t.project ?? "",
        status: t.status ?? "",
        priority: t.priority ?? "MEDIUM",
        estimate: t.estimate_hours ?? null,
        remaining: t.remaining_hours ?? t.estimate_hours ?? null,
        assignee: a?.employee_id ?? t.pinned_employee ?? t.current_assignee ?? "",
        pinned: !a && !!t.pinned_employee,
        p50start: f?.p50_start ?? null,
        p50: f?.p50_finish ?? null,
        p80: f?.p80_finish ?? null,
        p90: f?.p90_finish ?? null,
        deadline: t.deadline ?? null,
        deadlineType: t.deadline_type ?? "NONE",
        prob: f?.deadline_probability ?? null,
        risk: f?.risk ?? "NONE",
      };
    });
  }, [input, result]);

  const filtered = rows
    .filter((r) => (status ? r.status === status : true))
    .filter((r) => (priority ? r.priority === priority : true))
    .filter((r) => (q ? `${r.id} ${r.title} ${r.project}`.toLowerCase().includes(q.toLowerCase()) : true))
    .sort((a, b) => {
      const dir = sort.asc ? 1 : -1;
      const val = (r: typeof a): number | string => {
        switch (sort.key) {
          case "id": return r.id;
          case "priority": return PRIORITY_ORDER[r.priority] ?? 9;
          case "remaining": return r.remaining ?? 0;
          case "deadline": return r.deadline ?? "9999";
          case "p50": return r.p50 ?? "9999";
          case "prob": return r.prob ?? 2;
          case "status": return r.status;
        }
      };
      const va = val(a);
      const vb = val(b);
      return va < vb ? -dir : va > vb ? dir : 0;
    });

  const header = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : "none"} className={key === "id" ? "sticky-col" : undefined}>
      <button className="link" onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : true })}>
        {label}{sort.key === key ? <span aria-hidden="true">{sort.asc ? " ▲" : " ▼"}</span> : ""}
      </button>
    </th>
  );

  if (input.tasks.length === 0) return <Empty title="Бэклог пуст" text="Загрузите задачи или выберите набор данных в боковой панели." />;

  const total = filtered.length;
  const first = Math.max(0, Math.floor(scroll.top / ROW_H) - OVERSCAN);
  const last = Math.min(total, Math.ceil((scroll.top + scroll.h) / ROW_H) + OVERSCAN);
  const visible = filtered.slice(first, last);

  const moveTo = (i: number) => {
    const el = wrapRef.current;
    if (!el || total === 0) return;
    const n = Math.max(0, Math.min(total - 1, i));
    setActive(n);
    const head = el.querySelector("thead")?.clientHeight ?? ROW_H;
    const top = n * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight - head) el.scrollTop = top + ROW_H - el.clientHeight + head;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("button")) return; // let header buttons keep Enter/Space
    const page = Math.max(1, Math.floor((wrapRef.current?.clientHeight ?? 600) / ROW_H) - 1);
    const next: Record<string, number> = {
      ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + page, PageUp: active - page, Home: 0, End: total - 1,
    };
    if (e.key in next) { e.preventDefault(); moveTo(next[e.key]); }
  };

  const exportCsv = () => {
    const csv = toCsv(filtered.map((r) => ({
      ID: r.id, Название: r.title, Проект: r.project, Приоритет: PRIORITY_LABEL[r.priority] ?? r.priority,
      Оценка_ч: r.estimate, Осталось_ч: r.remaining, Исполнитель: r.assignee, Прогноз_начала: r.p50start ?? "",
      P50: r.p50 ?? "", P80: r.p80 ?? "", P90: r.p90 ?? "", Дедлайн: r.deadline ?? "", Вероятность: r.prob ?? "", Риск: r.risk, Статус: r.status,
    })));
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "backlog.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <input aria-label="Поиск по ID, названию, проекту" placeholder="Поиск по ID, названию, проекту" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Фильтр по статусу" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все статусы</option>
          {Object.entries(TASK_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Фильтр по приоритету" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Все приоритеты</option>
          {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button onClick={exportCsv}>Экспорт CSV</button>
        <span className="muted small">{filtered.length} из {rows.length}</span>
      </div>
      <div
        className="table-wrap"
        role="region"
        ref={wrapRef}
        tabIndex={0}
        aria-label="Таблица бэклога. Стрелки, PageUp/PageDown, Home/End — навигация по строкам"
        onKeyDown={onKeyDown}
        onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, h: e.currentTarget.clientHeight })}
      >
        <table className="virt" aria-rowcount={total + 1}>
          <thead>
            <tr>
              {header("id", "ID")}
              <th scope="col">Название</th>
              <th scope="col">Проект</th>
              {header("priority", "Приоритет")}
              <th scope="col">Оценка, ч</th>
              {header("remaining", "Осталось, ч")}
              <th scope="col">Исполнитель</th>
              <th scope="col">Прогноз начала</th>
              {header("p50", "P50")}
              <th scope="col">P80</th>
              <th scope="col">P90</th>
              {header("deadline", "Дедлайн")}
              {header("prob", "Вероятность")}
              <th scope="col">Риск</th>
              {header("status", "Статус")}
            </tr>
          </thead>
          <tbody>
            {first > 0 && <tr aria-hidden="true" style={{ height: first * ROW_H }}><td colSpan={15} /></tr>}
            {visible.map((r, k) => (
              <tr key={r.id} aria-rowindex={first + k + 2} aria-selected={first + k === active} className={first + k === active ? "selected" : undefined} onClick={() => setActive(first + k)}>
                <td className="sticky-col">{r.id}</td>
                <td>{r.title}</td>
                <td>{r.project}</td>
                <td>{PRIORITY_LABEL[r.priority] ?? r.priority}</td>
                <td>{r.estimate ?? <span className="warn-text" title="Оценки нет">нет оценки</span>}</td>
                <td>{r.remaining ?? "—"}</td>
                <td>{r.pinned ? <span className="muted" title="Закреплена вручную, план ещё не пересчитан">{r.assignee} · закреплена</span> : (r.assignee || "—")}</td>
                <td>{result ? fmtDateTime(r.p50start) : "—"}</td>
                <td>{result ? fmtDateTime(r.p50) : "—"}</td>
                <td>{result ? fmtDateTime(r.p80) : "—"}</td>
                <td>{result ? fmtDateTime(r.p90) : "—"}</td>
                <td title={DEADLINE_LABEL[r.deadlineType]}>{r.deadline ? fmtDate(r.deadline) : "—"}</td>
                <td>{pct(r.prob)}</td>
                <td><span className={`risk risk-${r.risk.toLowerCase()}`}>{RISK_LABEL[r.risk] ?? r.risk}</span></td>
                <td>{TASK_STATUS_LABEL[r.status] ?? r.status}</td>
              </tr>
            ))}
            {last < total && <tr aria-hidden="true" style={{ height: (total - last) * ROW_H }}><td colSpan={15} /></tr>}
          </tbody>
        </table>
      </div>
      {!result && <p className="muted small">Прогнозы и исполнители появятся после расчёта «Распределить задачи».</p>}
    </div>
  );
}

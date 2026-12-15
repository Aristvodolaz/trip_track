import { useEffect, useMemo, useState } from "react";
import { SortTh, useSortable } from "../components/SortTable";
import { PRIORITY_LABEL, TASK_STATUS_LABEL } from "../format";
import {
  createTask,
  deleteTask,
  DEADLINE_TYPE_OPTIONS,
  claimTask,
  listEmployees,
  listTasks,
  releaseTask,
  PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
  updateTask,
  type TaskRow,
} from "../api";

const DEADLINE_LABEL: Record<string, string> = { HARD: "жёсткий", SOFT: "желательный", NONE: "нет", INTERNAL_SLA: "внутренний SLA" };
const STATUS_TEXT = TASK_STATUS_LABEL;
const PRIORITY_TEXT = PRIORITY_LABEL;

const PRIORITY_RANK: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
type TaskSortKey = "code" | "title" | "status" | "priority" | "estimate" | "deadline";
const taskSortValue = (t: TaskRow, k: TaskSortKey): string | number | null => {
  switch (k) {
    case "code": return t.code;
    case "title": return t.title;
    case "status": return TASK_STATUS_LABEL[t.status] ?? t.status;
    case "priority": return PRIORITY_RANK[t.priority] ?? 0;
    case "estimate": return t.estimateHours ?? null;
    case "deadline": return t.deadline;
  }
};

const dateOnly = (d: string | null) => (d ? d.slice(0, 10) : "");
const parseCodes = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function Tasks({ canEdit, isViewer = false }: { canEdit: boolean; isViewer?: boolean }) {
  const [ownId, setOwnId] = useState<string | null>(null);
  useEffect(() => {
    if (isViewer) void listEmployees().then((list) => setOwnId(list[0]?.id ?? null)).catch(() => setOwnId(null));
  }, [isViewer]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // форма создания
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [estimate, setEstimate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [deadlineType, setDeadlineType] = useState<string>("NONE");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [deps, setDeps] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter(
      (t) => (!statusFilter || t.status === statusFilter) && (!q || t.code.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)),
    );
  }, [tasks, query, statusFilter]);
  const { sorted, sort, toggle } = useSortable<TaskRow, TaskSortKey>(filtered, { key: "code", asc: true }, taskSortValue);

  useEffect(() => {
    listTasks()
      .then((list) => {
        setTasks(list);
        setSelectedId((cur) => (cur && list.some((t) => t.id === cur) ? cur : null));
      })
      .catch((e: Error) => setError(e.message));
  }, [refresh]);

  const selected = tasks.find((t) => t.id === selectedId) ?? null;
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    try {
      await fn();
      after?.();
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      () =>
        createTask({
          code,
          title,
          priority,
          estimateHours: estimate === "" ? undefined : Number(estimate),
          deadline: deadline || undefined,
          deadlineType,
          dependsOn: parseCodes(deps),
        }),
      () => {
        setCode(""); setTitle(""); setEstimate(""); setDeadline(""); setDeps("");
      },
    );
  };

  return (
    <div className="stack">
      {error && <div className="banner error" role="alert">{error}</div>}

      <div className="split-grid">
        <div className="card">
          <h3>Задачи ({filtered.length} из {tasks.length})</h3>
          <div className="toolbar">
            <input aria-label="Поиск по коду и названию" placeholder="Поиск по коду и названию" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="Фильтр по статусу" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Все статусы</option>
              {TASK_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_TEXT[s]}</option>)}
            </select>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortTh k="code" sort={sort} onSort={toggle}>Код</SortTh>
                  <SortTh k="title" sort={sort} onSort={toggle}>Название</SortTh>
                  <SortTh k="status" sort={sort} onSort={toggle}>Статус</SortTh>
                  <SortTh k="priority" sort={sort} onSort={toggle}>Приоритет</SortTh>
                  <SortTh k="estimate" sort={sort} onSort={toggle}>Оценка, ч</SortTh>
                  <SortTh k="deadline" sort={sort} onSort={toggle}>Срок</SortTh>
                </tr>
              </thead>
              <tbody>
                {sorted.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    aria-selected={t.id === selectedId}
                    onClick={() => setSelectedId(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(t.id);
                      }
                    }}
                    className={t.id === selectedId ? "selected" : undefined}
                    style={{ cursor: "pointer" }}
                  >
                    <td>{t.code}</td>
                    <td>{t.title}</td>
                    <td>{STATUS_TEXT[t.status] ?? t.status}</td>
                    <td>{PRIORITY_TEXT[t.priority] ?? t.priority}</td>
                    <td>{t.estimateHours ?? "—"}</td>
                    <td>{dateOnly(t.deadline) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <form className="stack" onSubmit={create}>
              <h4>Новая задача</h4>
              <input aria-label="код задачи" placeholder="код, например TASK-051" value={code} onChange={(e) => setCode(e.target.value)} required />
              <input aria-label="название задачи" placeholder="название" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} />
              <input aria-label="оценка, часов" placeholder="оценка, часов" type="number" min={0} step={0.5} value={estimate} onChange={(e) => setEstimate(e.target.value)} />
              <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="срок" />
              <select value={deadlineType} onChange={(e) => setDeadlineType(e.target.value)} aria-label="тип срока">
                {DEADLINE_TYPE_OPTIONS.map((d) => <option key={d} value={d}>{DEADLINE_LABEL[d]}</option>)}
              </select>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="приоритет">
                {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{PRIORITY_TEXT[p]}</option>)}
              </select>
              <input aria-label="зависимости, коды через запятую" placeholder="зависимости: коды через запятую" value={deps} onChange={(e) => setDeps(e.target.value)} />
              <button className="primary">Создать задачу</button>
            </form>
          )}
        </div>

        {selected ? (
          <TaskEditor
            key={selected.id}
            task={selected}
            canEdit={canEdit}
            claim={isViewer ? {
              ownId,
              onClaim: () => void run(() => claimTask(selected.id)),
              onRelease: () => void run(() => releaseTask(selected.id)),
            } : undefined}
            onSave={(body) => void run(() => updateTask(selected.id, body))}
            onDelete={() => {
              if (window.confirm(`Удалить задачу ${selected.code}?`)) {
                void run(() => deleteTask(selected.id), () => setSelectedId(null));
              }
            }}
          />
        ) : (
          <div className="card muted">Выберите задачу в таблице.</div>
        )}
      </div>
    </div>
  );
}

function TaskEditor({
  task,
  canEdit,
  claim,
  onSave,
  onDelete,
}: {
  task: TaskRow;
  canEdit: boolean;
  claim?: { ownId: string | null; onClaim: () => void; onRelease: () => void };
  onSave: (body: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [status, setStatus] = useState<string>(task.status);
  const [priority, setPriority] = useState<string>(task.priority);
  const [estimate, setEstimate] = useState(task.estimateHours?.toString() ?? "");
  const [remaining, setRemaining] = useState(task.remainingHours?.toString() ?? "");
  const [deadline, setDeadline] = useState(dateOnly(task.deadline));
  const [deadlineType, setDeadlineType] = useState<string>(task.deadlineType);
  const [deps, setDeps] = useState(task.dependsOn.join(", "));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      title,
      status,
      priority,
      estimateHours: estimate === "" ? null : Number(estimate),
      remainingHours: remaining === "" ? null : Number(remaining),
      deadline: deadline || null,
      deadlineType,
      dependsOn: parseCodes(deps),
    });
  };

  return (
    <div className="card">
      <h3>{task.code}</h3>
      {claim && (
        <div className="row">
          {task.assigneeId === null && <span className="muted">Не закреплена</span>}
          {task.assigneeId !== null && task.assigneeId === claim.ownId && <span>Закреплена за вами</span>}
          {task.assigneeId !== null && task.assigneeId !== claim.ownId && <span className="muted">Закреплена за другим сотрудником</span>}
          {(task.assigneeId === null || task.assigneeId === claim.ownId) && claim.ownId && (
            task.assigneeId === null
              ? <button type="button" className="primary" onClick={claim.onClaim}>Закрепить за собой</button>
              : <button type="button" className="ghost" onClick={claim.onRelease}>Снять с себя</button>
          )}
        </div>
      )}
      <form className="form" onSubmit={save}>
        <label>Название<input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} minLength={2} required /></label>
        <label>Статус
          <select value={status} onChange={(e) => setStatus(e.target.value)} disabled={!canEdit}>
            {TASK_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_TEXT[s]}</option>)}
          </select>
        </label>
        <label>Приоритет
          <select value={priority} onChange={(e) => setPriority(e.target.value)} disabled={!canEdit}>
            {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{PRIORITY_TEXT[p]}</option>)}
          </select>
        </label>
        <label>Оценка, часов<input type="number" min={0} step={0.5} value={estimate} onChange={(e) => setEstimate(e.target.value)} disabled={!canEdit} /></label>
        <label>Осталось, часов<input type="number" min={0} step={0.5} value={remaining} onChange={(e) => setRemaining(e.target.value)} disabled={!canEdit} /></label>
        <label>Срок<input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} disabled={!canEdit} /></label>
        <label>Тип срока
          <select value={deadlineType} onChange={(e) => setDeadlineType(e.target.value)} disabled={!canEdit}>
            {DEADLINE_TYPE_OPTIONS.map((d) => <option key={d} value={d}>{DEADLINE_LABEL[d]}</option>)}
          </select>
        </label>
        <label>Зависимости (коды через запятую)<input value={deps} onChange={(e) => setDeps(e.target.value)} disabled={!canEdit} /></label>
        {canEdit && (
          <div className="row">
            <button className="primary">Сохранить</button>
            <button type="button" className="ghost" onClick={onDelete}>Удалить задачу</button>
          </div>
        )}
      </form>
    </div>
  );
}

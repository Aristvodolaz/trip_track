import { useEffect, useState } from "react";
import { createEmployee, invite, listAssignments, listEmployeesFull, listUsers, type AssignmentRow, type EmployeeFull, type Me } from "../api";
import { fmtDateTime } from "../format";
import { EmployeeDetail } from "../components/EmployeeDetail";
import { HelpTip } from "../components/HelpTip";

type Role = "ADMIN" | "PLANNER" | "VIEWER";
const ROLE_LABEL: Record<Role, string> = { ADMIN: "Администратор", PLANNER: "Планировщик", VIEWER: "Наблюдатель" };

export function Team({ me }: { me: Me }) {
  const isAdmin = me.role === "ADMIN";
  const canEdit = me.role === "ADMIN" || me.role === "PLANNER";
  const [employees, setEmployees] = useState<EmployeeFull[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [users, setUsers] = useState<Array<{ id: string; email: string; name: string; role: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("PLANNER");
  const [issued, setIssued] = useState<{ email: string; token: string; expiresAt: string } | null>(null);

  useEffect(() => {
    listEmployeesFull()
      .then((list) => {
        setEmployees(list);
        setSelectedId((cur) => (cur && list.some((e) => e.id === cur) ? cur : list[0]?.id ?? null));
      })
      .catch((e: Error) => setError(e.message));
    if (isAdmin) listUsers().then(setUsers).catch((e: Error) => setError(e.message));
  }, [isAdmin, refresh]);

  const selected = employees.find((e) => e.id === selectedId) ?? null;

  const addEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await createEmployee(code, name);
      setCode("");
      setName("");
      setSelectedId(created.id);
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      setIssued(await invite(email, role));
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="stack">
      {error && <div className="banner error" role="alert">{error}</div>}

      {isAdmin && (
        <div className="card form">
          <h3>Пригласить пользователя</h3>
          <p className="section-note">
            Создайте код приглашения и передайте его коллеге. Он введёт код на экране входа, во вкладке «Принять приглашение».
          </p>
          <form onSubmit={sendInvite} className="row">
            <input type="email" aria-label="email нового пользователя" placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <select aria-label="роль нового пользователя" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
              ))}
            </select>
            <HelpTip label="Роль" text="Администратор — всё, включая пользователей. Планировщик — сотрудники, задачи и расчёт плана. Наблюдатель — только просмотр." />
            <button className="primary">Создать приглашение</button>
          </form>
          {issued && (
            <div className="banner">
              <p>Приглашение для {issued.email} создано, действует до {new Date(issued.expiresAt).toLocaleString("ru-RU")}.</p>
              <p>Код приглашения (показывается один раз, передайте сотруднику): <code>{issued.token}</code></p>
              <p className="muted small">Письма система не отправляет: код нужно передать вручную.</p>
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="card">
          <h3>Пользователи</h3>
          <p className="section-note">Люди, которые входят в систему. Роль определяет, что они могут менять.</p>
          <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Имя</th><th scope="col">Email</th><th scope="col">Роль</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{ROLE_LABEL[u.role as Role] ?? u.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      <div className="team-grid">
        <div className="card">
          <h3>Сотрудники ({employees.length})</h3>
          <p className="section-note">Те, кого планирует система. Выберите сотрудника, чтобы изменить его данные.</p>
          <ul className="plain selectable">
            {employees.map((e) => (
              <li key={e.id}>
                <button className={e.id === selectedId ? "nav active" : "nav"} onClick={() => setSelectedId(e.id)}>
                  {e.name} <span className="muted small">{e.code}</span>
                </button>
              </li>
            ))}
          </ul>
          {canEdit && (
            <form onSubmit={addEmployee} className="stack">
              <label>
                <span className="field-title">Код <HelpTip label="Код" text="Короткий уникальный идентификатор, например AN-14. Помогает различать сотрудников с одинаковыми именами." /></span>
                <input placeholder="например AN-14" value={code} onChange={(e) => setCode(e.target.value)} required />
              </label>
              <label>
                <span className="field-title">Имя <HelpTip label="Имя" text="Как сотрудник будет отображаться в плане и задачах. Минимум 2 символа." /></span>
                <input placeholder="ФИО или псевдоним" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
              </label>
              <button className="primary">Добавить сотрудника</button>
            </form>
          )}
        </div>

        {selected ? (
          <EmployeeDetail
            key={selected.id}
            employee={selected}
            canEdit={canEdit}
            selfService={me.role === "VIEWER"}
            onChanged={() => setRefresh((n) => n + 1)}
            onDeleted={() => {
              setSelectedId(null);
              setRefresh((n) => n + 1);
            }}
          />
        ) : (
          <div className="card muted">Выберите сотрудника слева. Здесь настраиваются его рабочее время, навыки, отсутствия и регулярные встречи.</div>
        )}
      </div>
      <BusyCard />
    </div>
  );
}

// Занятость всех сотрудников по назначениям последнего готового плана.
function BusyCard() {
  const [rows, setRows] = useState<AssignmentRow[] | null>(null);
  const [planAt, setPlanAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listAssignments()
      .then((r) => {
        setRows(r.assignments);
        setPlanAt(r.createdAt);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  const byEmployee = new Map<string, AssignmentRow[]>();
  for (const r of rows ?? []) byEmployee.set(r.employee_id, [...(byEmployee.get(r.employee_id) ?? []), r]);
  return (
    <div className="card">
      <h3>Занятость команды</h3>
      <p className="section-note">Назначения последнего готового плана. Закреплённые задачи остаются за своими исполнителями при следующем расчёте.</p>
      {error && <div className="banner error" role="alert">{error}</div>}
      {rows === null && !error && <p className="muted small">Загрузка…</p>}
      {rows !== null && rows.length === 0 && <p className="muted small">Плана ещё нет. Запустите расчёт, и здесь появится занятость.</p>}
      {rows !== null && rows.length > 0 && (
        <>
          <p className="muted small">План от {fmtDateTime(planAt)}</p>
          <table>
            <thead>
              <tr><th scope="col">Сотрудник</th><th scope="col">Задача</th><th scope="col">Начало</th><th scope="col">Конец</th><th scope="col">Часов</th></tr>
            </thead>
            <tbody>
              {[...byEmployee.entries()].flatMap(([emp, list]) =>
                list.map((r, k) => (
                  <tr key={r.task_id + r.start}>
                    <td>{k === 0 ? emp : ""}</td>
                    <td>{r.task_id} {r.title}</td>
                    <td>{fmtDateTime(r.start)}</td>
                    <td>{fmtDateTime(r.finish)}</td>
                    <td>{r.hours}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

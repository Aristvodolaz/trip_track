import { useEffect, useState } from "react";
import { createEmployee, invite, listEmployeesFull, listUsers, type EmployeeFull, type Me } from "../api";
import { EmployeeDetail } from "../components/EmployeeDetail";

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
          <form onSubmit={sendInvite} className="row">
            <input type="email" placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
              ))}
            </select>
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
          <table>
            <thead><tr><th>Имя</th><th>Email</th><th>Роль</th></tr></thead>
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
      )}

      <div className="team-grid">
        <div className="card">
          <h3>Сотрудники ({employees.length})</h3>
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
              <input placeholder="код, например AN-14" value={code} onChange={(e) => setCode(e.target.value)} required />
              <input placeholder="ФИО или псевдоним" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
              <button className="primary">Добавить сотрудника</button>
            </form>
          )}
        </div>

        {selected ? (
          <EmployeeDetail
            key={selected.id}
            employee={selected}
            canEdit={canEdit}
            onChanged={() => setRefresh((n) => n + 1)}
            onDeleted={() => {
              setSelectedId(null);
              setRefresh((n) => n + 1);
            }}
          />
        ) : (
          <div className="card muted">Выберите сотрудника или добавьте нового.</div>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { HelpTip } from "./HelpTip";
import {
  addAbsence,
  addMeeting,
  deleteAbsence,
  deleteEmployee,
  deleteMeeting,
  updateEmployee,
  type EmployeeFull,
} from "../api";

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

// Минуты дня <-> "ЧЧ:ММ". Рабочие минуты должны быть кратны 30 (сетка слотов расчёта).
const toHM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
function fromHM(v: string): number | null {
  const [h, m] = v.split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  const total = h * 60 + m;
  return total % 30 === 0 ? total : null;
}

const skillsToText = (s: Record<string, number>) => Object.entries(s).map(([k, v]) => `${k}:${v}`).join(", ");
function textToSkills(text: string): Record<string, number> | string {
  const out: Record<string, number> = {};
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const idx = part.lastIndexOf(":");
    const name = part.slice(0, idx).trim();
    const level = Number(part.slice(idx + 1));
    if (idx < 1 || !Number.isInteger(level) || level < 1 || level > 5) {
      return `Навык «${part}»: формат «Название:уровень», уровень от 1 до 5`;
    }
    out[name] = level;
  }
  return out;
}

export function EmployeeDetail({
  employee,
  canEdit,
  selfService = false,
  onChanged,
  onDeleted,
}: {
  employee: EmployeeFull;
  canEdit: boolean;
  // Наблюдатель: может менять только рабочее время и свои отсутствия/встречи.
  selfService?: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(employee.name);
  const [department, setDepartment] = useState(employee.department);
  const [role, setRole] = useState(employee.role);
  const [skills, setSkills] = useState(skillsToText(employee.skills));
  const [focus, setFocus] = useState(Math.round(employee.focusFactor * 100));
  const [start, setStart] = useState(toHM(employee.workStartMinute));
  const [end, setEnd] = useState(toHM(employee.workEndMinute));
  const [offset, setOffset] = useState(employee.utcOffsetMinutes / 60);
  const [maxWip, setMaxWip] = useState(employee.maxWip);
  const [workDays, setWorkDays] = useState<number[]>(employee.workingWeekdays);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fullEdit = canEdit;
  const hoursEdit = canEdit || selfService;
  const planEdit = canEdit || selfService;

  const [absStart, setAbsStart] = useState("");
  const [absEnd, setAbsEnd] = useState("");
  const [absReason, setAbsReason] = useState("");
  const [mWeekdays, setMWeekdays] = useState<number[]>([0]);
  const [mStart, setMStart] = useState("10:00");
  const [mDuration, setMDuration] = useState(30);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    setSaved(false);
    try {
      await fn();
      after?.();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const s = fromHM(start);
    const en = fromHM(end);
    if (s === null || en === null) return setError("Время работы — кратно 30 минутам (например, 09:00, 09:30)");
    if (en <= s) return setError("Конец рабочего дня должен быть позже начала");
    const parsed = textToSkills(skills);
    if (typeof parsed === "string") return setError(parsed);
    if (!fullEdit) {
      void run(() => updateEmployee(employee.id, { workStartMinute: s, workEndMinute: en, utcOffsetMinutes: Math.round(offset * 60), workingWeekdays: workDays }), () => setSaved(true));
      return;
    }
    void run(
      () =>
        updateEmployee(employee.id, {
          name,
          department,
          role,
          skills: parsed,
          focusFactor: focus / 100,
          workStartMinute: s,
          workEndMinute: en,
          workingWeekdays: workDays,
          utcOffsetMinutes: Math.round(offset * 60),
          maxWip,
        }),
      () => setSaved(true),
    );
  };

  const toggle = (list: number[], d: number) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort());

  return (
    <div className="card">
      <h3>{employee.name} <span className="muted small">· {employee.code}</span></h3>
      {error && <div className="banner error" role="alert">{error}</div>}
      {saved && <div className="banner">Сохранено</div>}

      <p className="section-note">Изменения попадут в следующий расчёт плана. Подсказка «?» объясняет каждое поле.</p>

      <form className="form" onSubmit={save}>
        <label><span className="field-title">Имя <HelpTip label="Имя" text="Как сотрудник отображается в плане и задачах." /></span><input value={name} onChange={(e) => setName(e.target.value)} disabled={!fullEdit} minLength={2} required /></label>
        <label><span className="field-title">Отдел <HelpTip label="Отдел" text="Необязательно. Для справки, например «Аналитика»." /></span><input value={department} onChange={(e) => setDepartment(e.target.value)} disabled={!fullEdit} /></label>
        <label><span className="field-title">Должность <HelpTip label="Должность" text="Например, «Аналитик». Это не роль доступа в системе: её задают в блоке «Пользователи»." /></span><input value={role} onChange={(e) => setRole(e.target.value)} disabled={!fullEdit} /></label>
        <label><span className="field-title">Навыки <HelpTip label="Навыки" text="Через запятую: название и уровень от 1 до 5, например SQL:4, BPMN:3. Учитываются, если в настройках выбран режим «С учётом компетенций»." /></span>
          <input value={skills} onChange={(e) => setSkills(e.target.value)} disabled={!fullEdit} placeholder="SQL:4, BPMN:3" />
        </label>
        <label><span className="field-title">Фокус-фактор, % <HelpTip label="Фокус-фактор" text="Какую долю рабочего времени можно занять задачами. 80% — остальное остаётся на встречи, почту и прочее." /></span>
          <input type="number" min={10} max={100} value={focus} onChange={(e) => setFocus(Number(e.target.value))} disabled={!fullEdit} />
        </label>
        <label><span className="field-title">Макс. задач в работе (WIP) <HelpTip label="Макс. задач в работе" text="Сколько задач сотрудник может вести одновременно. Больше задач планировщик не назначит." /></span>
          <input type="number" min={1} max={20} value={maxWip} onChange={(e) => setMaxWip(Number(e.target.value))} disabled={!fullEdit} />
        </label>
        <label><span className="field-title">Начало рабочего дня <HelpTip label="Начало рабочего дня" text="Задачи назначаются только внутри рабочего дня. Шаг — 30 минут." /></span>
          <input type="time" step={1800} value={start} onChange={(e) => setStart(e.target.value)} disabled={!hoursEdit} />
        </label>
        <label><span className="field-title">Конец рабочего дня <HelpTip label="Конец рабочего дня" text="Должен быть позже начала дня." /></span>
          <input type="time" step={1800} value={end} onChange={(e) => setEnd(e.target.value)} disabled={!hoursEdit} />
        </label>
        <label><span className="field-title">Смещение от часового пояса организации, ч <HelpTip label="Смещение часового пояса" text="Для сотрудников в другом часовом поясе. 0 — тот же пояс, +3 — на три часа вперёд." /></span>
          <input type="number" min={-12} max={14} step={0.5} value={offset} onChange={(e) => setOffset(Number(e.target.value))} disabled={!hoursEdit} />
        </label>
        <fieldset>
          <legend>Рабочие дни <HelpTip label="Рабочие дни" text="В отмеченные дни задачи могут назначаться. В выходные сотрудник не загружается, если не отмечен." /></legend>
          {WEEKDAYS.map((w, i) => (
            <label key={w} className="check">
              <input type="checkbox" checked={workDays.includes(i)} onChange={() => setWorkDays(toggle(workDays, i))} disabled={!hoursEdit} /> {w}
            </label>
          ))}
        </fieldset>
        {hoursEdit && (
          <div className="row">
            <button className="primary">Сохранить</button>
            {fullEdit && <button type="button" className="ghost" onClick={() => {
              if (window.confirm(`Удалить сотрудника ${employee.name}? Отсутствия и встречи тоже удалятся.`)) {
                void run(() => deleteEmployee(employee.id), onDeleted);
              }
            }}>Удалить сотрудника</button>}
          </div>
        )}
      </form>

      <h4>Отсутствия</h4>
      <p className="section-note">Отпуск, больничный или другой период недоступности. В эти даты задачи сотруднику не назначаются.</p>
      {employee.absences.length === 0 && <p className="muted small">Нет отсутствий. Добавьте, если сотрудник в отпуске или на больничном.</p>}
      <ul className="plain">
        {employee.absences.map((a) => (
          <li key={a.id}>
            {a.start.slice(0, 10)} — {a.end.slice(0, 10)} {a.reason && `· ${a.reason}`}
            {planEdit && <button className="ghost small" onClick={() => void run(() => deleteAbsence(employee.id, a.id))}>удалить</button>}
          </li>
        ))}
      </ul>
      {planEdit && (
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          void run(() => addAbsence(employee.id, absStart, absEnd, absReason), () => {
            setAbsStart(""); setAbsEnd(""); setAbsReason("");
          });
        }}>
          <label className="small">С <input type="date" value={absStart} onChange={(e) => setAbsStart(e.target.value)} required /></label>
          <label className="small">По <input type="date" value={absEnd} onChange={(e) => setAbsEnd(e.target.value)} required /></label>
          <label className="small">Причина <input placeholder="например, отпуск" value={absReason} onChange={(e) => setAbsReason(e.target.value)} /></label>
          <button className="primary">Добавить отсутствие</button>
        </form>
      )}

      <h4>Регулярные встречи</h4>
      <p className="section-note">Повторяются в выбранные дни недели. Это время занято, задачи в него не ставятся.</p>
      {employee.meetings.length === 0 && <p className="muted small">Нет встреч. Добавьте созвоны или совещания, чтобы они учитывались в плане.</p>}
      <ul className="plain">
        {employee.meetings.map((m) => (
          <li key={m.id}>
            {m.weekdays.map((d) => WEEKDAYS[d]).join(", ")} · {toHM(m.startMinute)} · {m.durationMinutes} мин
            {planEdit && <button className="ghost small" onClick={() => void run(() => deleteMeeting(employee.id, m.id))}>удалить</button>}
          </li>
        ))}
      </ul>
      {planEdit && (
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          const s = fromHM(mStart);
          if (s === null) return setError("Начало встречи — кратно 30 минутам");
          if (mWeekdays.length === 0) return setError("Выберите хотя бы один день");
          void run(() => addMeeting(employee.id, mWeekdays, s, mDuration));
        }}>
          {WEEKDAYS.map((w, i) => (
            <label key={w} className="check">
              <input type="checkbox" checked={mWeekdays.includes(i)} onChange={() => setMWeekdays(toggle(mWeekdays, i))} /> {w}
            </label>
          ))}
          <label className="small">Начало <input type="time" step={1800} value={mStart} onChange={(e) => setMStart(e.target.value)} /></label>
          <label className="small">Длительность, мин <input type="number" min={30} max={480} step={30} value={mDuration} onChange={(e) => setMDuration(Number(e.target.value))} /></label>
          <button className="primary">Добавить встречу</button>
        </form>
      )}
    </div>
  );
}

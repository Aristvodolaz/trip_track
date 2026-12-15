import { useCallback, useEffect, useRef, useState } from "react";
import { getToken, loadInput, me as fetchMe, runPlan, setToken, ApiError, type Me } from "./api";
import { Backlog } from "./pages/Backlog";
import { Capacity } from "./pages/Capacity";
import { Dashboard } from "./pages/Dashboard";
import { Forecast } from "./pages/Forecast";
import { Login } from "./pages/Login";
import { PlanView } from "./pages/PlanView";
import { Settings } from "./pages/Settings";
import { Team } from "./pages/Team";
import { Tasks } from "./pages/Tasks";
import { History } from "./pages/History";
import type { PlanResult, PlanningInput } from "./types";
import { STATUS_LABEL } from "./format";
import { HelpTip } from "./components/HelpTip";

type Page = "dashboard" | "backlog" | "tasks" | "history" | "plan" | "forecast" | "capacity" | "settings" | "team";

const PAGES: { id: Page; label: string; group: string; hint: string }[] = [
  { id: "dashboard", label: "Обзор", group: "Планирование", hint: "Загрузка команды, сроки и риски одним экраном." },
  { id: "backlog", label: "Бэклог", group: "Планирование", hint: "Все задачи по приоритету. Здесь видно, что важнее." },
  { id: "tasks", label: "Задачи", group: "Планирование", hint: "Создание и редактирование задач: срок, трудоёмкость, зависимости." },
  { id: "plan", label: "План ресурсов", group: "Планирование", hint: "Результат расчёта: кто и когда делает каждую задачу." },
  { id: "forecast", label: "Прогноз", group: "Анализ", hint: "Вероятность успеть в срок и диапазон дат (P50, P80, P90)." },
  { id: "capacity", label: "Мощность", group: "Анализ", hint: "Сколько часов доступно команде и сколько уже занято." },
  { id: "history", label: "История", group: "Администрирование", hint: "Прошлые расчёты и журнал действий (для администратора)." },
  { id: "settings", label: "Настройки", group: "Администрирование", hint: "Стратегия расчёта, горизонт и лимит времени решателя." },
  { id: "team", label: "Команда", group: "Администрирование", hint: "Сотрудники, рабочее время, отсутствия, встречи и приглашения." },
];
const GROUPS = ["Планирование", "Анализ", "Администрирование"];

// Что видит каждая роль в меню. Серверные права не меняются: это только навигация.
const HIDDEN_FOR: Record<string, Page[]> = {
  PLANNER: ["history"],
  VIEWER: ["plan", "forecast", "capacity", "history", "settings"],
};
const pageVisible = (id: Page, role: string) => !(HIDDEN_FOR[role] ?? []).includes(id);

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [page, setPage] = useState<Page>("dashboard");
  const [input, setInput] = useState<PlanningInput | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState("");
  const [runError, setRunError] = useState<string | null>(null);
  // Тема: сохранённый выбор, иначе системная. Выбор запоминается в браузере.
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  // Заголовок вкладки и фокус на заголовке страницы при смене раздела (не при первом открытии).
  const pageLabel = PAGES.find((p) => p.id === page)?.label;
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const pageMounted = useRef(false);
  useEffect(() => {
    document.title = pageLabel ? `${pageLabel} · ResourceFlow AI` : "ResourceFlow AI";
  }, [pageLabel]);
  useEffect(() => {
    if (!pageMounted.current) {
      pageMounted.current = true;
      return;
    }
    h1Ref.current?.focus();
  }, [page]);

  const logout = useCallback(() => {
    setToken(null);
    setMe(null);
    setInput(null);
    setResult(null);
  }, []);

  const loadData = useCallback(async () => {
    setLoadError(null);
    try {
      setInput(await loadInput());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) logout();
      else setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [logout]);

  // Проверка сохранённого токена при старте.
  useEffect(() => {
    if (!getToken()) {
      setAuthChecked(true);
      return;
    }
    fetchMe()
      .then(setMe)
      .catch(() => setToken(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (me) void loadData();
  }, [me, loadData]);

  const distribute = async () => {
    if (!input || running) return;
    setRunning(true);
    setRunError(null);
    setStage("Отправка задания");
    try {
      setResult(await runPlan(input, setStage));
      setPage("plan");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) logout();
      else setRunError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  if (!authChecked) return <div className="banner" role="status">Проверка входа…</div>;
  if (!me) return <Login onAuthed={() => void fetchMe().then(setMe)} />;

  return (
    <div className="app">
      <a className="skip-link" href="#main">Перейти к содержимому</a>
      <aside className="sidebar">
        <div className="brand">ResourceFlow AI</div>
        <nav aria-label="Основное меню">
          {GROUPS.map((g) => (
            <div key={g} className="nav-group">
              <div className="nav-group-title">{g}</div>
              {PAGES.filter((p) => p.group === g && pageVisible(p.id, me.role)).map((p) => (
                <button key={p.id} className={page === p.id ? "nav active" : "nav"} aria-current={page === p.id ? "page" : undefined} onClick={() => setPage(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p className="small">{me.name}<br /><span className="muted">{me.email}</span></p>
          <button className="ghost" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            {theme === "light" ? "Тёмная тема" : "Светлая тема"}
          </button>
          <button className="link" onClick={logout}>Выйти</button>
          <p className="muted small">Данные демонстрационные и синтетические.</p>
        </div>
      </aside>

      <main id="main" tabIndex={-1}>
        <header className="topbar">
          <div>
            <h1 ref={h1Ref} tabIndex={-1}>{pageLabel}</h1>
            <p className="page-hint">{PAGES.find((p) => p.id === page)?.hint}</p>
            {result && (
              <span className={`status status-${result.status.toLowerCase()}`}>
                {STATUS_LABEL[result.status] ?? result.status}
                {result.relaxed ? " · со смягчением дедлайнов" : ""}
              </span>
            )}
          </div>
          {me.role !== "VIEWER" && (
            <div className="toolbar">
              <button className="primary" onClick={distribute} disabled={!input || running}>
                <span role="status">{running ? `Расчёт: ${stage}…` : "Распределить задачи"}</span>
              </button>
              <HelpTip label="Запуск расчёта" text="Расчёт учитывает задачи, команду и настройки. Результат откроется на странице «План ресурсов»." />
            </div>
          )}
        </header>

        {runError && <div className="banner error" role="alert">Ошибка расчёта: {runError}</div>}
        {loadError && <div className="banner error" role="alert">Не удалось загрузить данные: {loadError}</div>}
        {!input && !loadError && (
          <div className="stack" role="status" aria-label="Загрузка данных">
            <div className="skeleton" style={{ height: 88 }} />
            <div className="skeleton" style={{ height: 220 }} />
          </div>
        )}

        {page === "team" && <section className="content"><Team me={me} /></section>}
        {page === "tasks" && <section className="content"><Tasks canEdit={me.role !== "VIEWER"} isViewer={me.role === "VIEWER"} /></section>}
        {page === "history" && (
          <section className="content">
            <History isAdmin={me.role === "ADMIN"} onOpen={(r) => { setResult(r); setPage("plan"); }} />
          </section>
        )}
        {input && page !== "team" && page !== "tasks" && page !== "history" && (
          <section className="content">
            {page === "dashboard" && <Dashboard input={input} result={result} onRun={distribute} running={running} />}
            {page === "backlog" && <Backlog input={input} result={result} />}
            {page === "plan" && <PlanView input={input} result={result} onRun={distribute} running={running} />}
            {page === "forecast" && <Forecast result={result} />}
            {page === "capacity" && <Capacity input={input} />}
            {page === "settings" && <Settings input={input} onChange={(next) => setInput(next)} />}
          </section>
        )}
      </main>
    </div>
  );
}

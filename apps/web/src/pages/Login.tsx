import { useState } from "react";
import { acceptInvitation, login } from "../api";

type Mode = "login" | "invite";

export function Login({ onAuthed }: { onAuthed: () => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await login(email, password);
      else await acceptInvitation(token, name, password);
      onAuthed();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card form login-card" onSubmit={submit}>
        <h1>ResourceFlow AI</h1>
        <div className="row">
          <button type="button" aria-pressed={mode === "login"} className={mode === "login" ? "primary" : "ghost"} onClick={() => setMode("login")}>
            Вход
          </button>
          <button type="button" aria-pressed={mode === "invite"} className={mode === "invite" ? "primary" : "ghost"} onClick={() => setMode("invite")}>
            Принять приглашение
          </button>
        </div>

        {mode === "login" ? (
          <>
            <label>Email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
            </label>
            <label>Пароль
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </label>
          </>
        ) : (
          <>
            <label>Код приглашения
              <input value={token} onChange={(e) => setToken(e.target.value)} required />
            </label>
            <label>Ваше имя
              <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
            </label>
            <label>Придумайте пароль (не короче 10 символов)
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} autoComplete="new-password" />
            </label>
          </>
        )}

        {error && <div className="banner error" role="alert">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? "Проверка…" : mode === "login" ? "Войти" : "Принять"}</button>
      </form>
    </div>
  );
}

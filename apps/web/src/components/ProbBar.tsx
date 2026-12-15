import { pct } from "../format";

// Полоса вероятности: значение всегда дублируется текстом, цвет — вторичный сигнал.
export function ProbBar({ value, label }: { value: number | null | undefined; label: string }) {
  if (value === null || value === undefined) return <span>—</span>;
  const p = Math.max(0, Math.min(1, value));
  const color = p < 0.7 ? "var(--bad)" : p < 0.9 ? "var(--warn)" : "var(--ok)";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span
        role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}
        style={{ position: "relative", width: 72, height: 8, borderRadius: 4, background: "var(--weekend)", overflow: "hidden" }}
      >
        <span style={{ position: "absolute", inset: 0, width: `${p * 100}%`, background: color }} />
        {/* отметка порога 70% (граница высокого риска) */}
        <span style={{ position: "absolute", left: "70%", top: 0, bottom: 0, width: 1, background: "var(--ink, currentColor)", opacity: 0.6 }} />
      </span>
      <span>{pct(p)}</span>
    </span>
  );
}

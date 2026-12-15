import { useEffect, useId, useRef, useState } from "react";

// Всплывающая подсказка по клику или клавишам Enter/Space. Закрывается по Escape и клику вне неё.
// Элемент — span с role="button", а не button: внутри <label> настоящая кнопка перехватила бы фокус поля.
export function HelpTip({ text, label }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className="help" ref={ref}>
      <span
        role="button"
        tabIndex={0}
        className="help-btn"
        aria-label={label ? `Подсказка: ${label}` : "Подсказка"}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault(); // не даём клику по подписи перевести фокус в поле
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        ?
      </span>
      {open && (
        <span role="tooltip" id={id} className="help-pop">
          {text}
        </span>
      )}
    </span>
  );
}

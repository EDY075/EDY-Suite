import { useEffect, useRef, useState } from "react";
import { Palette, Check } from "lucide-react";

const themes = [
  { id: "grafite", name: "Grafite", description: "Escuro · Coral" },
  { id: "nevoa", name: "Névoa", description: "Claro · Vinho" },
  { id: "ardosia", name: "Ardósia", description: "Intermediário · Amarelo" },
] as const;
type Theme = (typeof themes)[number];

function resolveTheme(value: string | null) {
  if (value === "light") return themes[1];
  return themes.find((theme) => theme.id === value) ?? themes[0];
}
function apply(value: string | null) {
  const theme = resolveTheme(value);
  document.documentElement.dataset.theme = theme.id;
  return theme;
}
apply(localStorage.getItem("theme"));

export function ThemePicker() {
  const [theme, select] = useState(() =>
    resolveTheme(document.documentElement.dataset.theme ?? null),
  );
  const [open, toggle] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function dismiss() {
    toggle(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(option: Theme) {
    select(apply(option.id));
    localStorage.setItem("theme", option.id);
    dismiss();
  }
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === "theme") select(apply(event.newValue));
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) toggle(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div
      className="themePicker"
      ref={panel}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) toggle(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="icon"
        aria-label="Alternar tema"
        title={"Tema atual · " + theme.name}
        aria-controls={open ? "theme-options" : undefined}
        aria-expanded={open}
        onClick={() => toggle((value) => !value)}
      >
        <Palette />
      </button>
      {open && (
        <div
          id="theme-options"
          role="group"
          aria-label="Aparência"
          className="themeOptions"
        >
          <strong>Aparência</strong>
          {themes.map((option) => (
            <button
              key={option.id}
              aria-pressed={theme.id === option.id}
              type="button"
              onClick={() => choose(option)}
            >
              <span
                data-theme={option.id}
                className="themeSample"
                aria-hidden="true"
              />
              <span>
                {option.name}
                <small>{option.description}</small>
              </span>
              {theme.id === option.id && <Check aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

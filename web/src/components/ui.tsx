import type { ReactNode } from "react";
import { useId } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("rounded-lg border border-line bg-white", className)}>{children}</section>;
}

export function PanelHeader({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-line pb-3">
      <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
      {note && <span className="text-xs text-muted">{note}</span>}
    </div>
  );
}

type Tone = "green" | "orange" | "red" | "grey" | "blue";
const DOT: Record<Tone, string> = {
  green: "bg-ok",
  orange: "bg-warn",
  red: "bg-bad",
  grey: "bg-slate-400",
  blue: "bg-accent",
};
const TEXT: Record<Tone, string> = {
  green: "text-ok",
  orange: "text-warn",
  red: "text-bad",
  grey: "text-muted",
  blue: "text-accent",
};

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-2 text-[13px] font-medium", TEXT[tone])}>
      <span className={cx("h-2 w-2 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

export function Button({
  children, onClick, variant = "secondary", disabled, type = "button", className, title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  title?: string;
}) {
  const v = {
    primary: "bg-accent text-white hover:bg-accent-dark border-accent",
    secondary: "bg-white text-ink border-line-strong hover:bg-slate-50",
    danger: "bg-white text-bad border-red-300 hover:bg-red-50",
    ghost: "bg-transparent text-muted border-transparent hover:text-ink",
  }[variant];
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-md border px-4 text-[13px] font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-50",
        v,
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] text-ink-soft">
        {label}
      </label>
      {children(id)}
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </div>
  );
}

const INPUT =
  "h-9 w-full rounded-md border border-line-strong bg-white px-3 text-[13px] text-ink outline-none " +
  "placeholder:text-slate-400 focus:border-accent focus:ring-2 focus:ring-accent/15 disabled:bg-slate-50 disabled:text-muted";

export function NumberInput({
  id, value, onChange, min = 0, max, step = "any", placeholder, disabled, label,
}: {
  id?: string;
  /** Accessible name when there is no visible <label>. */
  label?: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number | "any";
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      inputMode="decimal"
      className={INPUT}
      value={value ?? ""}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") return onChange(null);
        let n = Number(raw);
        if (Number.isNaN(n)) return;
        if (max !== undefined) n = Math.min(max, n);
        onChange(Math.max(min, n));
      }}
    />
  );
}

export function TextInput({
  id, value, onChange, placeholder, type = "text", disabled,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: "text" | "password";
  disabled?: boolean;
}) {
  return (
    <input
      id={id}
      type={type}
      className={INPUT}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Select<T extends string>({
  id, value, onChange, options, disabled,
}: {
  id?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        className={cx(INPUT, "appearance-none pr-9")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <svg className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-muted" viewBox="0 0 16 16" fill="none">
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={cx("inline-flex cursor-pointer select-none items-center gap-3 text-[13px] text-ink-soft", disabled && "opacity-50")}>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-slate-300")}
      >
        <span className={cx("absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
      </button>
    </label>
  );
}

export function Segmented<T extends string>({
  value, onChange, options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; badge?: boolean }[];
}) {
  return (
    <div className="inline-flex rounded-md border border-line-strong bg-slate-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "relative rounded px-3 py-1.5 text-[12px] font-medium transition-colors",
            value === o.value ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
          {o.badge && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-warn" />}
        </button>
      ))}
    </div>
  );
}

export function Disclosure({ title, note, open, onToggle, children }: { title: string; note?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-3">
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between text-left">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <svg className={cx("h-4 w-4 transition-transform", !open && "-rotate-90")} viewBox="0 0 16 16" fill="none">
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {title}
        </span>
        {note && <span className="text-xs text-muted">{note}</span>}
      </button>
      {open && <div className="pt-3">{children}</div>}
    </div>
  );
}

import { useId, type ReactNode } from "react";

interface FieldProps {
  label: string;
  value: string;
  onChange(value: string): void;
  // Said under it.
  note?: ReactNode;
}

export function Field({ label, value, onChange, note, number = false }: FieldProps & { number?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-describedby={note ? `${id}-note` : undefined}
        type="text"
        inputMode={number ? "numeric" : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {note && <small id={`${id}-note`}>{note}</small>}
    </div>
  );
}

// Several lines, where Return starts the next one.
export function LongField({ label, value, onChange }: FieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea rows={6} value={value} onChange={(event) => onChange(event.target.value)} spellCheck={false} />
    </label>
  );
}

export interface Choice {
  value: string;
  name: string;
}

export function ChoiceField({ label, value, onChange, choices }: FieldProps & { choices: Choice[] }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );
}

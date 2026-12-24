"use client";

import { useId } from "react";
import type { FieldSpec } from "@/core/contracts/operation";
import { isFieldVisible, type ParamValues } from "@/core/registry/defaults";

interface ParamsFormProps {
  fields: readonly FieldSpec[];
  values: ParamValues;
  onChange(name: string, value: unknown): void;
  errorField?: string | undefined;
  disabled?: boolean;
  /** One column, for narrow panels. */
  single?: boolean;
}

const inputClass =
  "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink shadow-[inset_0_1px_0_rgb(23_21_15/0.03)] transition-colors focus:border-ember focus:outline-none disabled:opacity-60";

/** Renders an operation's FieldSpec list. Validation happens in the operation's zod schema. */
export function ParamsForm({
  fields,
  values,
  onChange,
  errorField,
  disabled,
  single = false,
}: ParamsFormProps) {
  return (
    <div className={`grid gap-5 ${single ? "" : "sm:grid-cols-2"}`}>
      {fields
        .filter((f) => isFieldVisible(f.showWhen, values))
        .map((f) => (
          <Field
            key={f.name}
            field={f}
            value={values[f.name]}
            onChange={onChange}
            invalid={errorField === f.name}
            disabled={disabled}
          />
        ))}
    </div>
  );
}

function Field({
  field,
  value,
  onChange,
  invalid,
  disabled,
}: {
  field: FieldSpec;
  value: unknown;
  onChange(name: string, value: unknown): void;
  invalid: boolean;
  disabled?: boolean | undefined;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  const help = field.help ? (
    <p id={helpId} className="mt-1.5 text-xs leading-relaxed text-muted">
      {field.help}
    </p>
  ) : null;
  const describedBy = field.help ? helpId : undefined;

  switch (field.kind) {
    case "toggle":
      return (
        <div className="sm:col-span-2">
          <label
            htmlFor={id}
            className="flex cursor-pointer items-center gap-3"
          >
            <input
              id={id}
              type="checkbox"
              role="switch"
              checked={Boolean(value)}
              disabled={disabled}
              aria-describedby={describedBy}
              onChange={(e) => onChange(field.name, e.currentTarget.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-ember peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ember after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-on-ember"
            />
            <span className="text-sm font-medium text-ink">{field.label}</span>
          </label>
          {help && <div className="pl-[52px]">{help}</div>}
        </div>
      );
    case "range":
      return (
        <div className="sm:col-span-2">
          <div className="flex items-baseline justify-between">
            <label htmlFor={id} className="text-sm font-medium text-ink">
              {field.label}
            </label>
            <output
              htmlFor={id}
              className="font-mono text-sm tabular-nums text-ink-soft"
            >
              {String(value ?? "")}
            </output>
          </div>
          <input
            id={id}
            type="range"
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            value={Number(value ?? field.min)}
            disabled={disabled}
            aria-describedby={describedBy}
            onChange={(e) =>
              onChange(field.name, Number(e.currentTarget.value))
            }
            className="mt-2 w-full"
          />
          {help}
        </div>
      );
    case "number":
      return (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-ink">
            {field.label}
            {field.optional && (
              <span className="font-normal text-muted"> (optional)</span>
            )}
          </label>
          <div className="relative mt-1.5">
            <input
              id={id}
              name={field.name}
              type="number"
              inputMode="numeric"
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              value={value === undefined || value === null ? "" : String(value)}
              disabled={disabled}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => {
                const raw = e.currentTarget.value;
                onChange(field.name, raw === "" ? undefined : Number(raw));
              }}
              className={`${inputClass} ${field.unit ? "pr-10" : ""} ${invalid ? "border-bad" : ""} tabular-nums`}
            />
            {field.unit && (
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">
                {field.unit}
              </span>
            )}
          </div>
          {help}
        </div>
      );
    case "select":
      return (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-ink">
            {field.label}
          </label>
          <select
            id={id}
            name={field.name}
            value={String(value ?? "")}
            disabled={disabled}
            aria-describedby={describedBy}
            onChange={(e) => onChange(field.name, e.currentTarget.value)}
            className={`${inputClass} mt-1.5`}
          >
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
        </div>
      );
    case "text": {
      const common = {
        id,
        name: field.name,
        value: String(value ?? ""),
        placeholder: field.placeholder,
        disabled,
        "aria-invalid": invalid || undefined,
        "aria-describedby": describedBy,
        className: `${inputClass} mt-1.5 ${invalid ? "border-bad" : ""}`,
      };
      return (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-ink">
            {field.label}
            {field.optional && (
              <span className="font-normal text-muted"> (optional)</span>
            )}
          </label>
          {field.multiline ? (
            <textarea
              {...common}
              rows={3}
              onChange={(e) => onChange(field.name, e.currentTarget.value)}
            />
          ) : (
            <input
              {...common}
              type="text"
              onChange={(e) => onChange(field.name, e.currentTarget.value)}
            />
          )}
          {help}
        </div>
      );
    }
    case "color":
      return (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-ink">
            {field.label}
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              id={id}
              type="color"
              value={String(value ?? "#ffffff")}
              disabled={disabled}
              aria-describedby={describedBy}
              onChange={(e) => onChange(field.name, e.currentTarget.value)}
              className="h-9 w-12 cursor-pointer rounded-md border border-line-strong bg-surface p-1"
            />
            <span className="font-mono text-sm text-ink-soft">
              {String(value ?? "")}
            </span>
          </div>
          {help}
        </div>
      );
  }
}

/**
 * Campos accesibles: label asociado, ayuda y error enlazados con aria-describedby.
 * Úsalo con controles que reciban `id`, `aria-invalid` y `aria-describedby`.
 */
import type { ComponentProps, ReactNode } from 'react';
import { inputClass } from './ui';

export function fieldIds(id: string, hint?: ReactNode, error?: string | null) {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ');
  return { 'aria-describedby': ids || undefined, 'aria-invalid': error ? (true as const) : undefined };
}

export function Field({
  id,
  label,
  hint,
  error,
  required,
  children,
  className = '',
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
        {required ? <span className="text-ink-muted font-normal"> (obligatorio)</span> : null}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = ComponentProps<'input'> & { hint?: ReactNode; error?: string | null };

export function TextInput({ id, hint, error, className = '', ...rest }: InputProps & { id: string }) {
  return <input id={id} className={`${inputClass} ${className}`} {...fieldIds(id, hint, error)} {...rest} />;
}

export function SelectInput({ id, hint, error, className = '', children, ...rest }: ComponentProps<'select'> & { id: string; hint?: ReactNode; error?: string | null }) {
  return (
    <select id={id} className={`${inputClass} ${className}`} {...fieldIds(id, hint, error)} {...rest}>
      {children}
    </select>
  );
}

export function TextArea({ id, hint, error, className = '', ...rest }: ComponentProps<'textarea'> & { id: string; hint?: ReactNode; error?: string | null }) {
  return <textarea id={id} className={`${inputClass} min-h-24 ${className}`} {...fieldIds(id, hint, error)} {...rest} />;
}

/** Grupo de opciones (radios/checkbox) con legend. */
export function Fieldset({ legend, hint, error, id, children }: { legend: ReactNode; hint?: ReactNode; error?: string | null; id: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].join(' ').trim() || undefined}>
      <legend className="font-semibold text-ink">{legend}</legend>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function Choice({ type = 'radio', label, description, ...rest }: ComponentProps<'input'> & { label: ReactNode; description?: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2 hover:bg-canvas has-[:checked]:border-leaf has-[:checked]:bg-leaf-soft">
      <input type={type} className="mt-1 size-5 accent-leaf" {...rest} />
      <span>
        <span className="font-semibold text-ink">{label}</span>
        {description ? <span className="block text-sm text-ink-muted">{description}</span> : null}
      </span>
    </label>
  );
}

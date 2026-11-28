'use client';

import { createContext, startTransition, useActionState, useContext, type FormEvent, type ReactNode } from 'react';
import type { ActionState } from '@/lib/errors';
import { IconAlert, IconCheck } from './icons';

const PendingContext = createContext(false);

export function SubmitButton({
  children,
  variant = 'primary',
  name,
  value,
  pendingText = 'Enviando…',
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  name?: string;
  value?: string;
  pendingText?: string;
}) {
  const pending = useContext(PendingContext);
  return (
    <button type="submit" name={name} value={value} className={`btn btn-${variant}`} disabled={pending} aria-disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Formulario con Server Action + useActionState. Se envía en una transición manual para que React
 * no limpie los campos cuando el servidor devuelve un error de validación. Los botones se
 * deshabilitan mientras se envía (evita doble clic; las RPC de creación además son idempotentes).
 */
export function ActionForm({
  action,
  children,
  submit,
  className,
  fieldLabels = {},
}: {
  action: Action;
  children?: ReactNode;
  submit: ReactNode;
  className?: string;
  fieldLabels?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, { status: 'idle' });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => formAction(fd));
  }

  return (
    <PendingContext.Provider value={pending}>
      <form onSubmit={onSubmit} className={className ?? 'space-y-4'} noValidate aria-busy={pending}>
        {children}
        <div aria-live="polite">
          {state.status === 'error' ? (
            <div role="alert" className="flex gap-2 rounded-lg border border-err bg-err-soft p-3">
              <IconAlert className="mt-0.5 shrink-0 text-err" />
              <div>
                <p className="font-semibold">{state.message}</p>
                {state.fieldErrors ? (
                  <ul className="mt-1 list-disc pl-5">
                    {Object.entries(state.fieldErrors).map(([field, msg]) => (
                      <li key={field}>
                        <span className="font-semibold">{fieldLabels[field] ?? field}:</span> {msg}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          ) : null}
          {state.status === 'ok' ? (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-ok bg-leaf-soft p-3 font-semibold">
              <IconCheck className="text-ok" />
              {state.message}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">{submit}</div>
      </form>
    </PendingContext.Provider>
  );
}

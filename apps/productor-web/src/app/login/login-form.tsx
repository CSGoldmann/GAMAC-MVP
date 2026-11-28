'use client';
import { useActionState, useState } from 'react';
import { signIn, type LoginState } from '../actions';
import { Field, TextInput } from '@/components/form';
import { Button } from '@/components/ui';
import { IconEye, IconEyeOff } from '@/components/icons';

const initial: LoginState = { error: null, email: '' };

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, initial);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <Field id="email" label="Correo electrónico">
        <TextInput id="email" name="email" type="email" autoComplete="username" required defaultValue={state.email} />
      </Field>
      <Field id="password" label="Contraseña">
        <div className="flex gap-2">
          <TextInput id="password" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required error={state.error} />
          <Button variant="secondary" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-controls="password">
            {show ? <IconEyeOff /> : <IconEye />}
            <span>{show ? 'Ocultar' : 'Mostrar'}</span>
          </Button>
        </div>
      </Field>
      <div aria-live="assertive" className="empty:hidden">
        {state.error ? (
          <p id="password-error" className="font-semibold text-error">
            {state.error}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? 'Ingresando…' : 'Ingresar'}
      </Button>
    </form>
  );
}

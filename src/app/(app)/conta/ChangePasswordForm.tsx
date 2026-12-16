'use client';

import { useActionState } from 'react';

import { changeMyPassword } from '@/app/actions';
import { Button, Field, Input } from '@/components/ui';
import { onForm } from '@/components/form-submit';

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changeMyPassword, null);
  return (
    <form onSubmit={onForm(action)} key={state?.ok ? 'ok' : 'form'} className="grid gap-4">
      <Field label="Senha atual" htmlFor="current">
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="Nova senha, com pelo menos 10 caracteres" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Field label="Repita a nova senha" htmlFor="confirm" error={state && !state.ok ? state.message : undefined}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      {state?.ok ? <p className="text-[13px] text-ok">{state.message}</p> : null}
      <div><Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Trocar senha'}</Button></div>
    </form>
  );
}

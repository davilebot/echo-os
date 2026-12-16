'use client';

import { useActionState } from 'react';

import { login } from '@/app/actions';
import { Button, Field, Input } from '@/components/ui';
import { onForm } from '@/components/form-submit';

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form onSubmit={onForm(action)} className="mt-6 grid gap-4">
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </Field>
      <Field label="Senha" htmlFor="password" error={error ?? undefined}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" size="lg" capsule disabled={pending} className="mt-2 w-full">
        {pending ? 'Entrando…' : 'Entrar'}
      </Button>
    </form>
  );
}

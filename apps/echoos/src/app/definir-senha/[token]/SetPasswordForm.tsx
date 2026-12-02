'use client';

import { useActionState } from 'react';

import { setPasswordWithLink } from '@/app/actions';
import { Button, Field, Input } from '@/components/ui';

export function SetPasswordForm({ token }: { token: string }) {
  const [error, action, pending] = useActionState(setPasswordWithLink.bind(null, token), null);
  return (
    <form action={action} className="mt-6 grid gap-4">
      <Field label="Senha" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required autoFocus />
      </Field>
      <Field label="Repita a senha" htmlFor="confirm" error={error ?? undefined}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Button type="submit" size="lg" capsule disabled={pending} className="mt-2 w-full">
        {pending ? 'Salvando…' : 'Salvar e entrar'}
      </Button>
    </form>
  );
}

import { startTransition, type FormEvent } from 'react';

/**
 * Envia o formulário sem o reset automático do React 19. Com `<form action>` o
 * React limpa os campos ao terminar, mesmo quando o servidor devolve erro, e a
 * pessoa perde o que digitou. Aqui os campos só somem quando a folha fecha.
 */
export function onForm(fn: (form: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => fn(form));
  };
}

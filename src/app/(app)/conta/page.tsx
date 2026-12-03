import { Card, PageHeader } from '@/components/ui';
import { getMe } from '@/lib/session';

import { ChangePasswordForm } from './ChangePasswordForm';

export const metadata = { title: 'Minha conta' };

export default async function ContaPage() {
  const me = await getMe();
  return (
    <>
      <PageHeader title="Minha conta" />
      <div className="mx-auto grid w-full max-w-[640px] grid-cols-[minmax(0,1fr)] gap-6 px-5 pt-4 pb-36 md:px-12">
        <Card title="Seus dados">
          <dl className="grid gap-3 text-[14px] sm:grid-cols-[120px_minmax(0,1fr)]">
            <dt className="text-fg-3">Nome</dt><dd>{me.name}</dd>
            <dt className="text-fg-3">Email</dt><dd className="break-all">{me.email}</dd>
            <dt className="text-fg-3">Papel</dt><dd>{me.roleName}</dd>
          </dl>
          <p className="mt-4 text-[12.5px] text-fg-3">Nome, email e papel são mudados pela diretoria, em Ajustes, Equipe.</p>
        </Card>
        <Card title="Trocar senha">
          <ChangePasswordForm />
        </Card>
      </div>
    </>
  );
}

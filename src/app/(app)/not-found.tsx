import Link from 'next/link';

import { EmptyState, PageBody } from '@/components/ui';

/** Página que não existe ou que a pessoa não tem acesso: mesma resposta, sem dizer qual. */
export default function NaoEncontrado() {
  return (
    <PageBody className="pt-16">
      <EmptyState icon="busca" title="Nada por aqui" description="Esta página não existe ou não está aberta para você. Se acha que devia ver, fale com a diretoria." />
      <Link href="/inicio" className="justify-self-center text-[13px] font-medium text-accent hover:underline">Voltar para o início</Link>
    </PageBody>
  );
}

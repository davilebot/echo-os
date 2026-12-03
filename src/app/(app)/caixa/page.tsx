import { redirect } from 'next/navigation';

/** A antiga Caixa de entrada virou o bloco de avisos do Início. */
export default async function CaixaPage({ searchParams }: { searchParams: Promise<{ tarefa?: string }> }) {
  const { tarefa } = await searchParams;
  redirect(tarefa ? `/inicio?tarefa=${tarefa}` : '/inicio');
}

'use client';

import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui';
import type { Area } from '@/lib/knowledge';

/** As áreas como opções de um select: as da empresa primeiro, o Pessoal por último. */
export function AreaOptions({ areas }: { areas: Area[] }) {
  return (
    <>
      {[...areas.filter((a) => a.kind !== 'pessoal'), ...areas.filter((a) => a.kind === 'pessoal')].map((a) => (
        <option key={a.id} value={a.id}>
          {a.kind === 'pessoal' ? 'Pessoal (só você vê)' : a.name}
        </option>
      ))}
    </>
  );
}

/** Confirmação de apagar de vez, a mesma na lista e dentro da página. */
export function DeletePageSheet({ open, title, onClose, onConfirm }: { open: boolean; title: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Apagar esta página de vez?"
      description={`"${title}" some para todo mundo e não dá para desfazer. Se for só para tirar da frente, arquive.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" data-autofocus onClick={onConfirm}>
            Apagar de vez
          </Button>
        </>
      }
    >
      {null}
    </Sheet>
  );
}
